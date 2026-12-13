// Lot 1 diagnostics — design note §6: the closed comparison-specific refusal
// set, sorted by the same (code, pointer) key the Sheet sorter uses. Only the
// codes lot 1 can raise are emitted here; the layout, XML and legacy codes
// belong to lots 3, 4 and 5 and stay listed so the set stays closed.
export const BPMN_COMPARISON_CODES = Object.freeze([
  "bpmn-comparison-state-invalid",
  "bpmn-comparison-scope-invalid",
  "bpmn-comparison-reference-invalid",
  "bpmn-comparison-correspondence-invalid",
  "bpmn-comparison-id-conflict",
  "bpmn-comparison-profile-invalid",
  "bpmn-comparison-unsupported-content",
  "bpmn-comparison-layout-missing",
  "bpmn-comparison-layout-invalid",
  "bpmn-comparison-xml-invalid",
  "bpmn-comparison-legacy-unsupported",
] as const);

export type BpmnComparisonCode = (typeof BPMN_COMPARISON_CODES)[number];

/** §3.2 derives the document id and refuses an over-long one with the Sheet code. */
export type BpmnComparisonDiagnosticCode = BpmnComparisonCode | "sheet-meta-field-invalid";

export interface BpmnComparisonDiagnostic {
  readonly origin: "engram";
  readonly severity: "error";
  readonly code: BpmnComparisonDiagnosticCode;
  readonly nativeCode?: string;
  readonly subjectRef: string;
  readonly path: string;
  readonly message: string;
}

/** One refusal diagnostic; `nativeCode` keeps the profile rule identifier when there is one. */
export function comparisonFault(
  code: BpmnComparisonDiagnosticCode,
  subjectRef: string,
  path: string,
  message: string,
  nativeCode?: string,
): BpmnComparisonDiagnostic {
  return { origin: "engram", severity: "error", code, subjectRef, path, message,
    ...(nativeCode === undefined ? {} : { nativeCode }) };
}

/** §6.1: deduplicated and ordered by code, then pointer; lot 1 carries no tab or row. */
export function sortComparisonDiagnostics(
  diagnostics: readonly BpmnComparisonDiagnostic[],
): BpmnComparisonDiagnostic[] {
  const seen = new Set<string>(), out: BpmnComparisonDiagnostic[] = [];
  for (const diagnostic of diagnostics) {
    const key = [diagnostic.code, diagnostic.path, diagnostic.subjectRef].join("|");
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(diagnostic);
  }
  const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
  return out.sort((a, b) => compare(a.code, b.code) || compare(a.path, b.path));
}
