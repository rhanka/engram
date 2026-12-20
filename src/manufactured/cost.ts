import { deepFreeze } from "../ontology-profile.js";
import { checkConfigurationSelection, checkDefaultChoices } from "./configuration.js";
import {
  addRange, computeOwnLabour, emptyCost, fmtRnd, hasFatal, mergeRange, scaleRange, SIXTY, ZERO_RANGE,
  type CostNode, type CostRollupInput, type CostRollupResult,
} from "./cost-helpers.js";
import { issue, sortDiagnostics, type MfgDiagnostic } from "./diagnostics.js";
import { checkCostBasis, checkOffers, selectOfferForItem } from "./offers.js";
import { fmtHi, lineQty, resolveSlots, type Range, type RollupCoverage } from "./rollup-helpers.js";
import { checkBomAcyclicity, type BomLineRow } from "./structure-rules.js";
import { cmpRational, divRational, formatDecimal, mulRational, parseDecimal, RATIONAL_ZERO } from "./units.js";

export type {
  CostAmount, CostRollupInput, CostRollupResult, LabourCostSummary, PartsCostSummary,
} from "./cost-helpers.js";

/** Pure exact-decimal parts + labour cost rollup under one CostBasis (§6.4–§6.5). */
export function computeCostRollup(input: CostRollupInput): CostRollupResult {
  const { rootItemId, items, lines, offers, costBasis, configuration = null, selects = [], plans = [], operations = [], roundingScale = 2 } = input;
  const activeSet = input.activePlanIds === undefined ? null : new Set(input.activePlanIds);
  const basisCheck = checkCostBasis(costBasis, configuration === null ? [] : [configuration]);
  const diags: MfgDiagnostic[] = [...basisCheck.diagnostics, ...checkOffers(offers, items), ...checkBomAcyclicity(lines), ...checkDefaultChoices(lines)];
  if (!Number.isInteger(roundingScale) || roundingScale < 0 || roundingScale > 10) diags.push(issue("error", "mfg-range-invalid", "params", "roundingScale"));
  if (configuration !== null) diags.push(...checkConfigurationSelection(configuration, selects, lines));
  if (hasFatal(diags)) return emptyCost(costBasis, configuration, diags);

  const laborRate = costBasis.laborRatePerHour === null ? null : parseDecimal(costBasis.laborRatePerHour)!;
  const toLabourCost = (mins: Range): Range | null =>
    laborRate === null ? null : [mulRational(divRational(mins[0], SIXTY), laborRate), mulRational(divRational(mins[1], SIXTY), laborRate)];
  const itemById = new Map(items.map(i => [i.id, i]));
  const selected = new Set(configuration === null ? [] : selects.filter(s => s.src === configuration.id).map(s => s.dst));
  const byParent = new Map<string, BomLineRow[]>();
  for (const l of lines) byParent.set(l.parentItemId, [...(byParent.get(l.parentItemId) ?? []), l]);

  const memo = new Map<string, CostNode>();
  const evalNode = (itemId: string): CostNode => {
    const cached = memo.get(itemId);
    if (cached !== undefined) return cached;
    const item = itemById.get(itemId);
    if (item === undefined) {
      diags.push(issue("refusal", "mfg-trace-unresolved", "nodes", `Item:${itemId}`));
      return { partsRange: null, labourMinutes: ZERO_RANGE, labourCost: toLabourCost(ZERO_RANGE), partsCoverage: "unknown", status: "unknown", knownCount: 0, unverifiedCount: 0, unknownCount: 1, totalCount: 1, isEnvelope: false, knownDurCount: 0, unknownDurCount: 0, totalOpCount: 0 };
    }
    const outgoing = byParent.get(itemId) ?? [];
    if (item.makeOrBuy === "buy" || outgoing.length === 0) {
      const pick = selectOfferForItem(itemId, offers, costBasis, basisCheck.fxRates);
      diags.push(...pick.diagnostics);
      const own = item.makeOrBuy === "buy" ? { mins: ZERO_RANGE, known: 0, unknown: 0, total: 0 } : computeOwnLabour(itemId, plans, operations, configuration, activeSet, diags);
      const s = pick.selected;
      const node: CostNode = {
        partsRange: s?.range ?? null, labourMinutes: own.mins, labourCost: toLabourCost(own.mins),
        partsCoverage: s === null ? "unknown" : s.isEnvelope || s.status === "unverified" ? "partial" : "complete",
        status: s === null ? "unknown" : s.status, knownCount: s?.status === "known" ? 1 : 0,
        unverifiedCount: s?.status === "unverified" ? 1 : 0, unknownCount: s === null ? 1 : 0, totalCount: 1,
        isEnvelope: s?.isEnvelope ?? false, knownDurCount: own.known, unknownDurCount: own.unknown, totalOpCount: own.total,
      };
      memo.set(itemId, node);
      return node;
    }
    const own = computeOwnLabour(itemId, plans, operations, configuration, activeSet, diags);
    const slots = resolveSlots(outgoing, selected);
    let partsRange: Range | null = null, childMins: Range = ZERO_RANGE;
    let known = 0, unverified = 0, unknown = 0, isEnvelope = false, anyPartial = false;
    let knownDur = own.known, unknownDur = own.unknown, totalOp = own.total;
    for (const slot of slots) {
      if (slot.length > 1) isEnvelope = true;
      let bParts: Range | null = null, bMins: Range | null = null, bUnver = false, bMiss = false, bPart = false;
      let bKnownDur = 0, bUnkDur = 0, bTotOp = 0;
      for (const l of slot) {
        const qty = lineQty(l, costBasis.quantityBasis);
        if (qty === null) { diags.push(issue("refusal", "mfg-decimal-invalid", "nodes", `BomLine:${l.id}`)); bMiss = true; continue; }
        if (cmpRational(qty, RATIONAL_ZERO) < 0) { diags.push(issue("error", "mfg-range-invalid", "nodes", `BomLine:${l.id}`)); bMiss = true; continue; }
        const child = evalNode(l.componentItemId);
        if (child.partsRange === null) bMiss = true;
        else bParts = mergeRange(bParts, scaleRange(child.partsRange, qty));
        if (child.status === "unverified") bUnver = true;
        if (child.isEnvelope) isEnvelope = true;
        if (child.partsCoverage === "partial") bPart = true;
        bMins = mergeRange(bMins, scaleRange(child.labourMinutes, qty));
        bKnownDur += child.knownDurCount;
        bUnkDur += child.unknownDurCount;
        bTotOp += child.totalOpCount;
      }
      if (bParts === null || bMiss) unknown += 1; else if (bUnver) unverified += 1; else known += 1;
      if (bParts !== null) partsRange = partsRange === null ? bParts : addRange(partsRange, bParts);
      if (bMins !== null) childMins = addRange(childMins, bMins);
      if (bPart || bMiss) anyPartial = true;
      knownDur += bKnownDur; unknownDur += bUnkDur; totalOp += bTotOp;
    }
    const labourMinutes = addRange(own.mins, childMins);
    const partsCoverage: RollupCoverage = partsRange === null ? "unknown" : unknown > 0 || unverified > 0 || isEnvelope || anyPartial ? "partial" : "complete";
    const status = partsRange === null ? "unknown" : unverified > 0 ? "unverified" : "known";
    const node: CostNode = {
      partsRange, labourMinutes, labourCost: toLabourCost(labourMinutes), partsCoverage, status,
      knownCount: known, unverifiedCount: unverified, unknownCount: unknown, totalCount: slots.length,
      isEnvelope, knownDurCount: knownDur, unknownDurCount: unknownDur, totalOpCount: totalOp,
    };
    memo.set(itemId, node);
    return node;
  };
  const root = evalNode(rootItemId);
  if (hasFatal(diags)) return emptyCost(costBasis, configuration, diags);
  const pRnd = root.partsRange === null ? null : fmtRnd(root.partsRange, roundingScale);
  const lRnd = root.labourCost === null ? null : fmtRnd(root.labourCost, roundingScale);
  const lCov: RollupCoverage = root.unknownDurCount > 0 || root.isEnvelope ? "partial" : "complete";
  const totRange = root.partsRange !== null && root.labourCost !== null ? addRange(root.partsRange, root.labourCost) : null;
  const tRnd = totRange === null ? null : fmtRnd(totRange, roundingScale);
  const coverage: RollupCoverage = root.partsCoverage === "unknown" ? "unknown" : root.partsCoverage === "partial" || lCov === "partial" ? "partial" : "complete";
  return deepFreeze({
    diagnostics: sortDiagnostics(diags),
    parts: { value: root.partsRange === null ? null : formatDecimal(root.partsRange[0]), valueMax: root.partsRange === null ? null : fmtHi(root.partsRange), roundedValue: pRnd?.lo ?? null, roundedValueMax: pRnd?.hi ?? null, currency: costBasis.currency, coverage: root.partsCoverage, isEnvelope: root.isEnvelope, knownCount: root.knownCount, unverifiedCount: root.unverifiedCount, unknownCount: root.unknownCount, totalCount: root.totalCount },
    labour: { personMinutes: formatDecimal(root.labourMinutes[0]), personMinutesMax: fmtHi(root.labourMinutes), cost: root.labourCost === null ? null : formatDecimal(root.labourCost[0]), costMax: root.labourCost === null ? null : fmtHi(root.labourCost), roundedCost: lRnd?.lo ?? null, roundedCostMax: lRnd?.hi ?? null, currency: costBasis.currency, coverage: lCov, isEnvelope: root.isEnvelope, knownDurationCount: root.knownDurCount, unknownDurationCount: root.unknownDurCount, totalOperationCount: root.totalOpCount },
    total: totRange === null ? null : { value: formatDecimal(totRange[0]), valueMax: fmtHi(totRange), roundedValue: tRnd!.lo, roundedValueMax: tRnd!.hi, currency: costBasis.currency },
    coverage, configurationId: configuration?.id ?? null, costBasisId: costBasis.id,
  });
}
