import { LinkedRefusal } from "../retrieval/linked/refusal.js";

/** §8.3 companion diagnostic codes implemented by the L2 structure rules. */
export const MFG_L2_CODES = [
  "mfg-bom-cycle", "mfg-config-conflict", "mfg-occurrence-overflow",
  "mfg-placement-invalid", "mfg-effectivity-range-invalid",
] as const;
export type MfgL2Code = (typeof MFG_L2_CODES)[number];

/** §8.1 / §8.3 diagnostic codes added by the L3 characteristics, requirements, and rollup modules. */
export const MFG_L3_CODES = [
  "mfg-subject-arity", "mfg-unit-mismatch", "mfg-decimal-invalid",
  "mfg-custom-rule-unknown", "mfg-requirement-without-value",
  "mfg-design-out-of-limits", "mfg-override-divergence",
  "mfg-identity-duplicate", "mfg-trace-unresolved",
  "mfg-range-invalid", "mfg-rollup-basis-invalid",
] as const;
/** §8.1 / §8.3 diagnostic codes added by the L4 interfaces, process, control-plan, view, and annotation modules. */
export const MFG_L4_CODES = [
  "mfg-interface-scope-invalid", "mfg-precedence-order-conflict", "mfg-annotation-target-missing",
  "mfg-requirement-unverified", "mfg-uninstalled-occurrence", "mfg-operation-scope-invalid",
  "mfg-plan-invalid",
] as const;
/** §8.3 diagnostic codes added by the L5 offers, FX, and cost rollup modules. */
export const MFG_L5_CODES = ["mfg-currency-mismatch"] as const;
export const MFG_CODES = [...MFG_L2_CODES, ...MFG_L3_CODES, ...MFG_L4_CODES, ...MFG_L5_CODES] as const;
export type MfgCode = (typeof MFG_CODES)[number];

/** Deterministic severity rank per §8.1 / §8.3: refusals, errors, warnings, then info. */
const severityRank = { refusal: 0, error: 1, warning: 2, info: 3 } as const;

export interface MfgDiagnostic {
  readonly severity: keyof typeof severityRank;
  readonly code: MfgCode;
  readonly path: string;
  readonly subjectRef: string;
}

/** Build one diagnostic. Raw private row values are never echoed (§8.3). */
export function issue(
  severity: MfgDiagnostic["severity"], code: MfgCode, path: string, subjectRef: string,
): MfgDiagnostic {
  return { severity, code, path, subjectRef };
}

/** Lexicographic string order, shared by every manufactured module (§8.3 deterministic sorting). */
export const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Sort deterministically: path, severity rank, code order, subjectRef — mirrors src/togaf/diagnostics.ts. */
export function sortDiagnostics(findings: readonly MfgDiagnostic[]): MfgDiagnostic[] {
  return [...findings].sort((a, b) =>
    compare(a.path, b.path)
    || severityRank[a.severity] - severityRank[b.severity]
    || MFG_CODES.indexOf(a.code) - MFG_CODES.indexOf(b.code)
    || compare(a.subjectRef, b.subjectRef));
}

export class ManufacturedStructureRefusal extends LinkedRefusal {
  constructor(readonly diagnostics: readonly MfgDiagnostic[]) { super("invalid_input"); }
}
