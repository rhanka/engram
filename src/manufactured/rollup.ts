import { deepFreeze } from "../ontology-profile.js";
import {
  charTupleKey, checkCharacteristic, checkCharacteristicDefs, resolveSubject,
  type CharacteristicRow,
} from "./characteristics.js";
import { checkConfigurationSelection, checkDefaultChoices } from "./configuration.js";
import { issue, sortDiagnostics, type MfgDiagnostic } from "./diagnostics.js";
import {
  combine, emptyResult, fmtHi, isIntervalContained, lineQty, resolveSlots, toCanon,
  type CustomRollupChild, type DerivedValue, type DirectValue, type EffectiveRollupValue,
  type NodeEval, type Range, type RollupCoverage, type RollupInput, type RollupResult,
} from "./rollup-helpers.js";
import { checkBomAcyclicity, type BomLineRow } from "./structure-rules.js";
import { cmpRational, formatDecimal, maxRational, minRational, mulRational, parseDecimal, RATIONAL_ZERO } from "./units.js";

export type {
  CustomRollupChild, CustomRollupFn, DerivedValue, DirectValue,
  EffectiveRollupValue, RollupCoverage, RollupInput, RollupResult,
} from "./rollup-helpers.js";

/** Pure exact-decimal assembly rollup with variant selection, envelopes, and override coexistence (§6.1–§6.3). */
export function computeRollup(input: RollupInput): RollupResult {
  const { rootItemId, def, lines, characteristics, configuration = null, selects = [], customRules = {} } = input;
  const diags: MfgDiagnostic[] = [...checkCharacteristicDefs([def], customRules), ...checkBomAcyclicity(lines), ...checkDefaultChoices(lines)];
  if (def.rollupRule !== "none" && def.canonicalUnit === null) diags.push(issue("error", "mfg-unit-mismatch", "nodes", "CharacteristicDef[0]"));
  if (configuration !== null) diags.push(...checkConfigurationSelection(configuration, selects, lines));
  const tol = input.overrideTolerance == null ? RATIONAL_ZERO : parseDecimal(input.overrideTolerance);
  if (tol === null || cmpRational(tol, RATIONAL_ZERO) < 0) diags.push(issue("refusal", "mfg-decimal-invalid", "params", "overrideTolerance"));
  const seenChars = new Set<string>();
  const directByItem = new Map<string, { row: CharacteristicRow; index: number }>();
  characteristics.forEach((row, index) => {
    if (row.defId !== def.id) return;
    const ref = `Characteristic[${index}]`;
    const subject = resolveSubject("Characteristic", row as unknown as Readonly<Record<string, unknown>>);
    if (subject !== null) {
      const key = charTupleKey(subject, row.defId);
      if (seenChars.has(key)) diags.push(issue("error", "mfg-identity-duplicate", "nodes", ref));
      else seenChars.add(key);
    }
    diags.push(...checkCharacteristic(row, def, ref));
    // Spec gap (§6.2): rollups aggregate Item effective values; non-item (bomLineId/occurrenceId/...) rows are validated above and not aggregated here.
    if (row.itemId !== null && row.value !== null && (row.status === "known" || row.status === "unverified")) {
      directByItem.set(row.itemId, { row, index });
    }
  });
  if (diags.some(d => d.severity === "error" || d.severity === "refusal")) return emptyResult(diags);

  const tolerance = tol!;
  const canonUnit = def.canonicalUnit ?? "";
  const selected = new Set(configuration === null ? [] : selects.filter(s => s.src === configuration.id).map(s => s.dst));
  const byParent = new Map<string, BomLineRow[]>();
  // Spec gap (§6.2): spec does not exclude lineScope="manufacturing-only" lines from rollups; all supplied lines participate.
  for (const l of lines) byParent.set(l.parentItemId, [...(byParent.get(l.parentItemId) ?? []), l]);
  const memo = new Map<string, NodeEval>();
  const evalItem = (itemId: string): NodeEval => {
    const cached = memo.get(itemId);
    if (cached !== undefined) return cached;
    const hit = directByItem.get(itemId);
    const directRange: Range | null = hit === undefined ? null : [
      toCanon(parseDecimal(hit.row.value!)!, hit.row.unit!, def)!,
      toCanon(parseDecimal(hit.row.valueMax ?? hit.row.value!)!, hit.row.unit!, def)!,
    ];
    const direct: DirectValue | null = hit === undefined || directRange === null ? null : {
      origin: "direct", characteristicId: hit.row.id, value: formatDecimal(directRange[0]),
      valueMax: fmtHi(directRange), unit: canonUnit, status: hit.row.status as "known" | "unverified",
    };
    const outgoing = byParent.get(itemId) ?? [];
    let derived: DerivedValue | null = null, derivedRange: Range | null = null;
    if (def.rollupRule !== "none" && outgoing.length > 0) {
      const slots = resolveSlots(outgoing, selected);
      let known = 0, unverified = 0, unknown = 0, isEnvelope = false;
      const customKids: CustomRollupChild[] = [];
      for (const slot of slots) {
        if (slot.length > 1) isEnvelope = true;
        let bRange: Range | null = null, bUnver = false, bMissing = false;
        for (const l of slot) {
          const qty = lineQty(l, def.rollupBasis);
          if (qty === null) { diags.push(issue("refusal", "mfg-decimal-invalid", "nodes", `BomLine:${l.id}`)); break; }
          const child = evalItem(l.componentItemId);
          if (child.effectiveRange === null) { bMissing = true; continue; }
          if (child.status === "unverified") bUnver = true;
          const scaled: Range = def.rollupRule === "sum" ? [mulRational(child.effectiveRange[0], qty), mulRational(child.effectiveRange[1], qty)] : child.effectiveRange;
          bRange = bRange === null ? scaled : [minRational(bRange[0], scaled[0]), maxRational(bRange[1], scaled[1])];
          if (def.rollupRule === "custom") customKids.push({ line: l, value: scaled[0], valueMax: scaled[1], quantity: qty });
        }
        if (bRange === null || bMissing) unknown += 1; else if (bUnver) unverified += 1; else known += 1;
        if (bRange !== null && def.rollupRule !== "custom") derivedRange = combine(def.rollupRule, derivedRange, bRange);
      }
      if (def.rollupRule === "custom" && customKids.length > 0) {
        const res = customRules[def.customRuleId!]!(customKids, def);
        if (res !== null) derivedRange = [res, res];
      }
      const coverage: RollupCoverage = derivedRange === null ? "unknown" : unknown > 0 || unverified > 0 || isEnvelope ? "partial" : "complete";
      derived = {
        origin: "derived", value: derivedRange === null ? null : formatDecimal(derivedRange[0]),
        valueMax: derivedRange === null ? null : fmtHi(derivedRange), unit: canonUnit,
        configurationId: configuration?.id ?? null, costBasisId: input.costBasisId ?? null,
        coverage, isEnvelope, knownCount: known, unverifiedCount: unverified, unknownCount: unknown, totalCount: slots.length,
      };
    }
    if (hit !== undefined && directRange !== null && derivedRange !== null && !isIntervalContained(directRange, derivedRange, tolerance)) {
      diags.push(issue("warning", "mfg-override-divergence", "nodes", `Characteristic[${hit.index}]`));
    }
    const effectiveRange = directRange ?? derivedRange;
    const effective: EffectiveRollupValue | null = direct !== null ? { origin: "direct", value: direct.value, valueMax: direct.valueMax, unit: canonUnit }
      : derived !== null && derived.value !== null ? { origin: "derived", value: derived.value, valueMax: derived.valueMax, unit: canonUnit } : null;
    const status = direct !== null ? direct.status : derived === null || derived.coverage === "unknown" ? "unknown" : derived.unverifiedCount > 0 ? "unverified" : "known";
    const node: NodeEval = { direct, directRange, derived, effective, effectiveRange, status };
    memo.set(itemId, node);
    return node;
  };
  const root = evalItem(rootItemId);
  if (diags.some(d => d.severity === "refusal")) return emptyResult(diags);
  return deepFreeze({ diagnostics: sortDiagnostics(diags), direct: root.direct, derived: root.derived, effective: root.effective });
}
