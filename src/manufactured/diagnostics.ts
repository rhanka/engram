import { LinkedRefusal } from "../retrieval/linked/refusal.js";

/** §8.3 companion diagnostic codes implemented by the L2 structure rules. */
export const MFG_L2_CODES = [
  "mfg-bom-cycle", "mfg-config-conflict", "mfg-occurrence-overflow",
  "mfg-placement-invalid", "mfg-effectivity-range-invalid",
] as const;
export type MfgL2Code = (typeof MFG_L2_CODES)[number];

/** Deterministic severity rank per §8.3: refusals first, then errors, then warnings. */
const severityRank = { refusal: 0, error: 1, warning: 2 } as const;

export interface MfgDiagnostic {
  readonly severity: "refusal" | "error" | "warning";
  readonly code: MfgL2Code;
  readonly path: string;
  readonly subjectRef: string;
}

/** Build one diagnostic. Raw private row values are never echoed (§8.3). */
export function issue(
  severity: MfgDiagnostic["severity"], code: MfgL2Code, path: string, subjectRef: string,
): MfgDiagnostic {
  return { severity, code, path, subjectRef };
}

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Sort deterministically: path, severity rank, code order, subjectRef — mirrors src/togaf/diagnostics.ts. */
export function sortDiagnostics(findings: readonly MfgDiagnostic[]): MfgDiagnostic[] {
  return [...findings].sort((a, b) =>
    compare(a.path, b.path)
    || severityRank[a.severity] - severityRank[b.severity]
    || MFG_L2_CODES.indexOf(a.code) - MFG_L2_CODES.indexOf(b.code)
    || compare(a.subjectRef, b.subjectRef));
}

export class ManufacturedStructureRefusal extends LinkedRefusal {
  constructor(readonly diagnostics: readonly MfgDiagnostic[]) { super("invalid_input"); }
}
