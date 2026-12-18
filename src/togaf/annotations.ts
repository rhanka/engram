import { LinkedRefusal } from "../retrieval/linked/refusal.js";
import { subjectKeyOf } from "../status-confidence/annotation.js";
import { parseAnnotation } from "../status-confidence/annotation-parse.js";
import { computeConfidence, type FormulaDoc, type FormulaPin } from "../status-confidence/confidence.js";
import type { Result } from "../status-confidence/diagnostics.js";
import { resolveAnnotations } from "../status-confidence/resolve.js";
import { CANONICAL, VOCAB_FORMAT } from "../status-confidence/vocabulary.js";

export class ReviewRefusal extends LinkedRefusal {
  readonly diagnostics = [{
    severity: "error", code: "togaf-evidence-invalid", path: "review", subjectRef: "snapshot",
  }] as const;
  constructor() { super("invalid_input"); }
}

export function invalid(): never { throw new ReviewRefusal(); }

function checked<T>(result: Result<T>): T {
  return result.ok ? result.value : invalid();
}

// The 0.1.0 profile uses the closed v1 axis tables, never a vocabulary from the evidence file.
const vocabulary = { format: VOCAB_FORMAT, version: "1.0.0", axes: CANONICAL } as const;

export function annotationFor(type: "entity" | "relation", id: string, revision: number, annotation?: unknown) {
  const target = checked(subjectKeyOf(type, id));
  const records = annotation === undefined ? [] : [checked(parseAnnotation(annotation, vocabulary))];
  for (const record of records) {
    if (record.revision !== revision || record.subjectKey !== target) invalid();
  }
  const axes = checked(resolveAnnotations({ target, sourceRevision: revision, records, edges: [], coverage: [] }));
  return { subjectKey: target, revision, axes, annotation: records[0] };
}

/** Formula confidence is separate from a link's optional [0,1] observation score. */
export function confidenceFor(formula: FormulaDoc, values: Readonly<Record<string, string>>, pin: FormulaPin) {
  const result = computeConfidence(formula, values, pin);
  return result.ok ? result.value : undefined;
}
