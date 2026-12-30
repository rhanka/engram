import { randomUUID } from "node:crypto";
import { PROFILE_PIN, TEMPLATE_REF } from "../annotation-trust/profile.js";
import type { Entry, RequestId } from "../annotation-trust/types.js";
import { digestOfPreimage } from "../ontology-guardian/canonical.js";
import type { AuthorityFrame } from "./decisions.js";
import { answerVocabulary } from "./profile.js";
import { questionDigest, type Question } from "./questions.js";

export function questionProposal(question: Question, history: readonly AuthorityFrame[]): AuthorityFrame | null {
  const proposed = (question.evidence as { proposal?: { model: string; code: string } } | null)?.proposal;
  if (!proposed || typeof proposed.model !== "string" || !question.answers.includes(proposed.code)) return null;
  if (history.some(({ entry }) => entry.actor.kind === "ai" && entry.action.kind === "assert"
    && entry.subjectVersion === question.subjectVersion && entry.action.value.kind === "class"
    && entry.action.value.code === proposed.code)) return null;
  const vocabulary = answerVocabulary(question.kind);
  const shown = questionDigest(question);
  const revision = history.length;
  const actorRef = question.kind === "mention" ? "engram:mention-detector" : "engram:annotation-authority";
  const body = {
    stream: question.stream, subjectVersion: question.subjectVersion, expectedRevision: revision,
    revision: revision + 1, replacesHuman: null, recordedAt: new Date().toISOString(),
    template: TEMPLATE_REF, profile: PROFILE_PIN, pinsDigest: digestOfPreimage({ profile: PROFILE_PIN, vocabulary }),
    resultDigest: digestOfPreimage(proposed.code), commandDigest: digestOfPreimage(proposed),
    requestId: randomUUID() as RequestId, recorderRef: "engram:file-journal",
    policyRef: "proposal", authorityReceiptRef: actorRef,
    evidence: { citations: [...question.citations], evidenceRefs: [], sourceRows: [{ sourceRef: `question/${shown}`, sourceDigest: shown }] },
    actor: { kind: "ai" as const, channel: "mcp" as const, actorRef,
      model: proposed.model, clientRef: question.kind === "mention" ? "engram:link" : actorRef },
    action: { kind: "assert" as const, value: { kind: "class" as const, vocabulary, code: proposed.code },
      ambiguous: true },
  };
  const entry: Entry = { ...body, contentDigest: digestOfPreimage(body) };
  return { entry, question, functions: [] };
}
