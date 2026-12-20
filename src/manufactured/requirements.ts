import { deepFreeze } from "../ontology-profile.js";
import {
  charTupleKey, isUnitValidForDef, resolveSubject, subjectKey,
  type CharacteristicDefRow, type CharacteristicRow, type SubjectRef,
} from "./characteristics.js";
import { issue, sortDiagnostics, type MfgDiagnostic } from "./diagnostics.js";
import {
  cmpRational, convertUnit, formatDecimal, minRational,
  parseDecimal, RATIONAL_ZERO, subRational, type Rational,
} from "./units.js";

export type Criticality = "critical" | "major" | "minor" | "informative";
export type VerificationMethod = "control-plan" | "calculation" | "incoming-inspection" | "none";

export interface RequirementRow {
  readonly id: string; readonly defId: string;
  readonly nominal: string | null; readonly lowerLimit: string | null; readonly upperLimit: string | null;
  readonly unit: string | null; readonly criticality: Criticality; readonly verificationMethod: VerificationMethod;
  readonly authority: string; readonly sourceRef: string;
  readonly itemId: string | null; readonly bomLineId: string | null; readonly occurrenceId: string | null;
  readonly featureId: string | null; readonly interfaceId: string | null; readonly operationId: string | null;
}

export interface EffectiveValue {
  readonly subject: SubjectRef; readonly defId: string;
  readonly value: string; readonly valueMax?: string | null;
  readonly unit: string | null; readonly origin: "direct" | "derived";
}

export interface RequirementEvaluation {
  readonly requirementId: string; readonly subject: SubjectRef;
  readonly status: "within-limits" | "out-of-limits" | "missing-value" | "unbounded" | "unit-mismatch";
  readonly origin: "direct" | "derived" | null;
  readonly value: string | null; readonly valueMax: string | null;
  readonly margin: string | null; readonly unit: string | null;
}

const pairKey = (subject: SubjectRef, defId: string) => `${subjectKey(subject)}|${defId}`;
const reqTupleKey = (s: SubjectRef, defId: string, authority: string) => JSON.stringify([s.type, s.id, defId, authority]);
const asRecord = (row: object) => row as Readonly<Record<string, unknown>>;
const toTarget = (val: Rational, fromUnit: string | null, toUnit: string, kind: string): Rational | null =>
  fromUnit === null ? null : kind === "money" ? (fromUnit === toUnit ? val : null) : convertUnit(val, fromUnit, toUnit);
const fmtHi = (lo: Rational, hi: Rational) => (cmpRational(lo, hi) === 0 ? null : formatDecimal(hi));

/** Validate Requirement rows: arity, §3.3 uniqueness, defId FK, decimals, limit rules, and unit match. */
export function checkRequirements(
  requirements: readonly RequirementRow[],
  defs: readonly CharacteristicDefRow[],
): MfgDiagnostic[] {
  const defsById = new Map(defs.map(d => [d.id, d]));
  const seen = new Set<string>();
  const out: MfgDiagnostic[] = [];
  requirements.forEach((req, i) => {
    const ref = `Requirement[${i}]`;
    const subject = resolveSubject("Requirement", asRecord(req));
    if (subject === null) { out.push(issue("error", "mfg-subject-arity", "nodes", ref)); return; }
    const key = reqTupleKey(subject, req.defId, req.authority);
    if (seen.has(key)) out.push(issue("error", "mfg-identity-duplicate", "nodes", ref));
    else seen.add(key);
    const [, lo, hi] = [req.nominal, req.lowerLimit, req.upperLimit].map(raw => {
      if (raw === null) return null;
      const parsed = parseDecimal(raw);
      if (parsed === null) out.push(issue("refusal", "mfg-decimal-invalid", "nodes", ref));
      return parsed;
    });
    if (lo != null && hi != null && cmpRational(lo, hi) > 0) out.push(issue("error", "mfg-range-invalid", "nodes", ref));
    const def = defsById.get(req.defId);
    if (def === undefined) { out.push(issue("refusal", "mfg-trace-unresolved", "nodes", ref)); return; }
    if (!isUnitValidForDef(def, req.unit)) out.push(issue("error", "mfg-unit-mismatch", "nodes", ref));
    const anyBound = req.nominal !== null || req.lowerLimit !== null || req.upperLimit !== null;
    if ((def.valueKind === "quantity" || def.valueKind === "money") && !anyBound) {
      out.push(issue("error", "mfg-range-invalid", "nodes", ref));
    } else if ((def.valueKind === "enum" || def.valueKind === "text") && anyBound) {
      out.push(issue("error", "mfg-range-invalid", "nodes", ref));
    }
  });
  return sortDiagnostics(out);
}

/** Evaluate T1 (mfg-requirement-without-value) and T2 (mfg-design-out-of-limits) against direct/derived values. */
export function evaluateRequirements(
  requirements: readonly RequirementRow[],
  defs: readonly CharacteristicDefRow[],
  characteristics: readonly CharacteristicRow[],
  derivedValues: readonly EffectiveValue[] = [],
): { readonly diagnostics: readonly MfgDiagnostic[]; readonly evaluations: readonly RequirementEvaluation[] } {
  const defsById = new Map(defs.map(d => [d.id, d]));
  const diags = checkRequirements(requirements, defs);
  const badRefs = new Set(diags.map(d => d.subjectRef));
  const values = new Map<string, EffectiveValue>();
  const seenChars = new Set<string>(), blockedPairs = new Set<string>();
  for (const dv of derivedValues) values.set(pairKey(dv.subject, dv.defId), dv);
  characteristics.forEach((ch, i) => {
    const subject = resolveSubject("Characteristic", asRecord(ch));
    if (subject === null) return;
    const pKey = pairKey(subject, ch.defId), cKey = charTupleKey(subject, ch.defId);
    if (seenChars.has(cKey)) {
      diags.push(issue("error", "mfg-identity-duplicate", "nodes", `Characteristic[${i}]`));
      blockedPairs.add(pKey); values.delete(pKey); return;
    }
    seenChars.add(cKey);
    const vLo = ch.value === null ? null : parseDecimal(ch.value);
    const vHi = ch.valueMax === null ? null : parseDecimal(ch.valueMax);
    if (vLo !== null && vHi !== null && cmpRational(vLo, vHi) > 0) {
      diags.push(issue("error", "mfg-range-invalid", "nodes", `Characteristic[${i}]`));
      blockedPairs.add(pKey); values.delete(pKey); return;
    }
    if (blockedPairs.has(pKey) || ch.value === null || (ch.status !== "known" && ch.status !== "unverified")) return;
    values.set(pKey, { subject, defId: ch.defId, value: ch.value, valueMax: ch.valueMax, unit: ch.unit, origin: "direct" });
  });
  const evaluations: RequirementEvaluation[] = [];
  requirements.forEach((req, i) => {
    const ref = `Requirement[${i}]`, subject = resolveSubject("Requirement", asRecord(req));
    if (subject === null || badRefs.has(ref) || blockedPairs.has(pairKey(subject, req.defId))) return;
    const def = defsById.get(req.defId), val = values.get(pairKey(subject, req.defId));
    const push = (status: RequirementEvaluation["status"], origin: RequirementEvaluation["origin"], value: string | null, valueMax: string | null, margin: string | null): void => {
      evaluations.push({ requirementId: req.id, subject, status, origin, value, valueMax, margin, unit: req.unit });
    };
    if (val === undefined) { diags.push(issue("info", "mfg-requirement-without-value", "nodes", ref)); return push("missing-value", null, null, null, null); }
    if (def === undefined || (def.valueKind !== "quantity" && def.valueKind !== "money") || req.unit === null) {
      return push("unbounded", val.origin, val.value, val.valueMax ?? null, null);
    }
    const rawLo = parseDecimal(val.value), rawHi = parseDecimal(val.valueMax ?? val.value);
    if (rawLo === null || rawHi === null) { diags.push(issue("refusal", "mfg-decimal-invalid", "nodes", ref)); return; }
    const lo = toTarget(rawLo, val.unit, req.unit, def.valueKind), hi = toTarget(rawHi, val.unit, req.unit, def.valueKind);
    if (lo === null || hi === null) { diags.push(issue("error", "mfg-unit-mismatch", "nodes", ref)); return push("unit-mismatch", val.origin, val.value, val.valueMax ?? null, null); }
    const margins: Rational[] = [];
    if (req.lowerLimit !== null) margins.push(subRational(lo, parseDecimal(req.lowerLimit)!));
    if (req.upperLimit !== null) margins.push(subRational(parseDecimal(req.upperLimit)!, hi));
    if (margins.length === 0) return push("unbounded", val.origin, formatDecimal(lo), fmtHi(lo, hi), null);
    const margin = margins.reduce(minRational), failed = cmpRational(margin, RATIONAL_ZERO) < 0;
    if (failed) diags.push(issue("error", "mfg-design-out-of-limits", "nodes", ref));
    push(failed ? "out-of-limits" : "within-limits", val.origin, formatDecimal(lo), fmtHi(lo, hi), formatDecimal(margin));
  });
  return deepFreeze({ diagnostics: sortDiagnostics(diags), evaluations });
}
