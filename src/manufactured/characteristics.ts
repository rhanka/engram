import {
  charTupleKey, isUnitValidForDef, resolveSubject,
  type CharacteristicDefRow, type CharacteristicRow,
} from "./characteristic-types.js";
import { issue, sortDiagnostics, type MfgDiagnostic } from "./diagnostics.js";
import { cmpRational, isAffineUnit, isIsoCurrency, parseDecimal, resolveUnit } from "./units.js";

export {
  charTupleKey, isUnitValidForDef, resolveSubject, SUBJECT_FKS, subjectKey,
  type CharacteristicDefRow, type CharacteristicRow, type CharBasis,
  type RollupBasis, type RollupRule, type SubjectRef, type SubjectType,
  type ValueKind, type ValueStatus,
} from "./characteristic-types.js";

/** Validate CharacteristicDef unit/dimension, affine sum, rollupBasis, and custom-rule registration (§3.3, §6.2). */
export function checkCharacteristicDefs(
  defs: readonly CharacteristicDefRow[],
  customRules: Readonly<Record<string, unknown>> = {},
): MfgDiagnostic[] {
  const out: MfgDiagnostic[] = [];
  defs.forEach((def, i) => {
    const ref = `CharacteristicDef[${i}]`;
    if (def.rollupRule === "custom") {
      if (def.customRuleId === null || !Object.hasOwn(customRules, def.customRuleId)) {
        out.push(issue("error", "mfg-custom-rule-unknown", "nodes", ref));
      }
    } else if (def.customRuleId !== null) {
      out.push(issue("error", "mfg-custom-rule-unknown", "nodes", ref));
    }
    if (def.rollupRule === "sum" && def.rollupBasis === "none") {
      out.push(issue("error", "mfg-rollup-basis-invalid", "nodes", ref));
    }
    if (def.valueKind === "quantity") {
      const resolved = def.canonicalUnit === null ? null : resolveUnit(def.canonicalUnit);
      if (resolved === null || (def.dimension !== null && resolved.dimension !== def.dimension)) {
        out.push(issue("error", "mfg-unit-mismatch", "nodes", ref));
      } else if (def.rollupRule === "sum" && isAffineUnit(def.canonicalUnit!)) {
        out.push(issue("error", "mfg-unit-mismatch", "nodes", ref));
      }
    } else if (def.valueKind === "money" && def.canonicalUnit !== null && !isIsoCurrency(def.canonicalUnit)) {
      out.push(issue("error", "mfg-unit-mismatch", "nodes", ref));
    }
  });
  return sortDiagnostics(out);
}

/** Validate one direct Characteristic row: arity, defId FK, decimals, value <= valueMax, and unit compatibility. */
export function checkCharacteristic(
  row: CharacteristicRow,
  def: CharacteristicDefRow | undefined,
  ref: string,
): MfgDiagnostic[] {
  if (resolveSubject("Characteristic", row as unknown as Readonly<Record<string, unknown>>) === null) {
    return [issue("error", "mfg-subject-arity", "nodes", ref)];
  }
  const out: MfgDiagnostic[] = [];
  if (def === undefined) out.push(issue("refusal", "mfg-trace-unresolved", "nodes", ref));
  const val = row.value === null ? null : parseDecimal(row.value);
  const valMax = row.valueMax === null ? null : parseDecimal(row.valueMax);
  if (row.value !== null && val === null) out.push(issue("refusal", "mfg-decimal-invalid", "nodes", ref));
  if (row.valueMax !== null && valMax === null) out.push(issue("refusal", "mfg-decimal-invalid", "nodes", ref));
  if (val !== null && valMax !== null && cmpRational(val, valMax) > 0) {
    out.push(issue("error", "mfg-range-invalid", "nodes", ref));
  }
  if (def !== undefined && (row.value !== null || row.valueMax !== null || row.unit !== null) && !isUnitValidForDef(def, row.unit)) {
    out.push(issue("error", "mfg-unit-mismatch", "nodes", ref));
  }
  return out;
}

/** Validate direct Characteristic rows including §3.3 (subjectType, subjectId, defId) uniqueness. */
export function checkCharacteristics(
  chars: readonly CharacteristicRow[],
  defs: readonly CharacteristicDefRow[],
  _customRules: Readonly<Record<string, unknown>> = {},
): MfgDiagnostic[] {
  const defsById = new Map(defs.map(d => [d.id, d]));
  const seen = new Set<string>();
  const out: MfgDiagnostic[] = [];
  chars.forEach((row, i) => {
    const ref = `Characteristic[${i}]`;
    const subject = resolveSubject("Characteristic", row as unknown as Readonly<Record<string, unknown>>);
    if (subject !== null) {
      const key = charTupleKey(subject, row.defId);
      if (seen.has(key)) out.push(issue("error", "mfg-identity-duplicate", "nodes", ref));
      else seen.add(key);
    }
    out.push(...checkCharacteristic(row, defsById.get(row.defId), ref));
  });
  return sortDiagnostics(out);
}
