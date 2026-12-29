import type { StreamRef } from "../annotation-trust/types.js";
import { canonicalBytes, digestOfPreimage } from "../ontology-guardian/canonical.js";
import type { OntologyCitation } from "../types.js";
import { QUESTION_SLOTS } from "./profile.js";
import type { QuestionScope } from "./rights.js";

export type Question = QuestionScope & {
  stream: StreamRef;
  subjectVersion: string;
  answers: readonly string[];
  evidence: unknown;
  citations: readonly OntologyCitation[];
};

export function makeQuestion(input: QuestionScope & {
  scopeRef: string; key: unknown; inputs: unknown; answers: readonly string[];
  evidence?: unknown; citations?: readonly OntologyCitation[];
}): Question {
  const { kind, about, area } = input;
  const answers = [...new Set(input.answers)].sort();
  const stream = {
    scopeRef: input.scopeRef, slot: QUESTION_SLOTS[kind], subjectRef: digestOfPreimage(input.key),
  };
  return { kind, about, area, stream, answers,
    subjectVersion: digestOfPreimage({ kind, about, area, inputs: input.inputs, answers }),
    evidence: input.evidence ?? null, citations: input.citations ?? [] };
}

export const questionDigest = (question: Question): string => digestOfPreimage(question);
export const streamKey = (stream: StreamRef): string => canonicalBytes(stream);
