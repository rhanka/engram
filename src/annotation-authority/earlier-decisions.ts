import { canonicalBytes } from "../ontology-guardian/canonical.js";
import type { Question } from "./questions.js";

/** An edition can bring along the same passage or competing values under a new stream. */
export function comparableQuestion(question: Question): string | null {
  const evidence = question.evidence as {
    paragraph?: string; quote?: string; sides?: Array<{ subject: string; value: unknown }>;
  } | null;
  if (question.kind === "mention" && evidence?.paragraph && evidence.quote) {
    return canonicalBytes([question.stream.scopeRef, question.kind, question.about, evidence.quote, evidence.paragraph]);
  }
  if (question.kind === "conflict" && evidence?.sides?.length === 2) {
    return canonicalBytes([question.stream.scopeRef, question.kind, question.about, question.area, evidence.sides[0]!.subject,
      evidence.sides.map(side => canonicalBytes(side.value)).sort()]);
  }
  return null;
}
