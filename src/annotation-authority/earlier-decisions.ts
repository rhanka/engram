import { canonicalBytes } from "../ontology-guardian/canonical.js";
import type { Question } from "./questions.js";

/** An edition can bring along the same passage or competing values under a new stream. */
export function comparableQuestion(question: Question): string | null {
  const evidence = question.evidence as {
    paragraph?: string; quote?: string;
  } | null;
  if (question.kind === "mention" && evidence?.paragraph && evidence.quote) {
    return canonicalBytes([question.stream.scopeRef, question.kind, question.about, evidence.quote, evidence.paragraph]);
  }
  return null;
}
