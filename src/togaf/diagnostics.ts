import { LinkedRefusal } from "../retrieval/linked/refusal.js";

const order = [
  "togaf-pack-invalid", "togaf-shape-invalid", "togaf-identity-invalid", "togaf-evidence-invalid",
  "togaf-gap-endpoints-invalid", "togaf-ref-invalid", "togaf-realization-invalid", "togaf-ends-invalid",
  "togaf-placement-invalid", "togaf-level-inversion", "togaf-specialization-cycle", "togaf-gap-invalid",
  "togaf-carrier-invalid", "togaf-realization-pair-denied", "togaf-matrix-denied", "togaf-realization-missing",
  "togaf-guidance-cross-level",
] as const;
export type Code = typeof order[number];
export interface Diagnostic {
  severity: "error" | "warning";
  code: Code;
  path: string;
  subjectRef: string;
  nativeCode?: string;
}

/** Keep private row values out of the report, including malformed or unresolved identifiers. */
export function issue(path: "pack" | "nodes" | "edges" | "bindings", index: number, code: Code): Diagnostic {
  return {
    severity: code === "togaf-realization-missing" || code === "togaf-guidance-cross-level" ? "warning" : "error",
    code, path, subjectRef: path + "[" + index + "]",
  };
}

export function invalidContainer(path: "data" | "nodes" | "edges" | "bindings" | "comparison"): Diagnostic {
  return { severity: "error", code: "togaf-shape-invalid", path, subjectRef: path };
}

export class TogafRefusal extends LinkedRefusal {
  constructor(readonly diagnostics: readonly Diagnostic[]) { super("invalid_input"); }
}

const compare = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;

/** Combine the findings for one operation. Projection is a separate operation. */
export function diagnose(findings: readonly Diagnostic[]) {
  const pack = findings.find(d => d.code === "togaf-pack-invalid");
  const first = new Map<string, Diagnostic>();
  for (const d of pack ? [pack] : findings) {
    const key = JSON.stringify([d.path, d.subjectRef]);
    const previous = first.get(key);
    if (!previous || order.indexOf(d.code) < order.indexOf(previous.code)) first.set(key, d);
  }
  const diagnostics = [...first.values()].sort((a, b) =>
    compare(a.path, b.path) || order.indexOf(a.code) - order.indexOf(b.code) || compare(a.subjectRef, b.subjectRef));
  const ok = diagnostics.every(d => d.severity !== "error");
  return { report: { ok, diagnostics }, refusal: ok ? undefined : new TogafRefusal(diagnostics) };
}
