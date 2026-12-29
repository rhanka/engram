import { randomUUID } from "node:crypto";
import { PROFILE_PIN, TEMPLATE_REF } from "../annotation-trust/profile.js";
import { reduceEntries } from "../annotation-trust/reduce.js";
import type { Entry, RequestId, StreamRef } from "../annotation-trust/types.js";
import { digestOfPreimage } from "../ontology-guardian/canonical.js";
import { lastCoveredRight, readAuthorityAnswer } from "./decisions.js";
import { framesFor, type AnnotationJournal } from "./journal.js";
import type { AuthorityRecord } from "./journal-format.js";
import { answerVocabulary } from "./profile.js";
import { questionDigest, streamKey, type Question } from "./questions.js";
import { coveringRight, listDeciders } from "./rights.js";
import type { RightsSnapshot } from "./scope.js";

function latestQuestions(records: readonly AuthorityRecord[]): Map<string, Question> {
  const result = new Map<string, Question>();
  for (const record of records) {
    const question = record.kind === "question" ? record.question : record.frame.question;
    if (question) result.set(streamKey(question.stream), question);
  }
  return result;
}

export function listJournalQuestions(journal: AnnotationJournal, snapshot: RightsSnapshot, date: string) {
  const state = journal.read();
  return [...latestQuestions(state.records).entries()].sort(([a], [b]) => a < b ? -1 : 1).map(([, question]) => ({
    question,
    answer: readAuthorityAnswer(question, framesFor(question.stream, state.records), snapshot, date),
  }));
}

export function publishQuestions(journal: AnnotationJournal, questions: readonly Question[],
  snapshot: RightsSnapshot, date: string): number {
  const state = journal.read();
  const latest = latestQuestions(state.records);
  const assigned = new Map(state.records.flatMap(record => record.kind === "question"
    ? [[streamKey(record.question.stream), record.deciders] as const] : []));
  const fresh: AuthorityRecord[] = [];
  for (const question of questions) {
    const key = streamKey(question.stream);
    const prior = latest.get(key);
    const deciders = listDeciders(question, snapshot, date, lastCoveredRight(framesFor(question.stream, state.records)));
    const row = { kind: "question", question, deciders, date } as const;
    if (prior && questionDigest(prior) === questionDigest(question)
      && digestOfPreimage(assigned.get(key) ?? []) === digestOfPreimage(deciders)) continue;
    fresh.push(row);
    latest.set(key, question);
    assigned.set(key, deciders);
  }
  if (!fresh.length) return state.revision;
  return journal.transact(state.revision, randomUUID(), fresh, () => fresh).revision;
}

export type FileDecision = {
  stream: StreamRef; version: string; code: string; actor: string; functions: readonly string[];
  revision: number; requestId: string;
};

export function decideInJournal(journal: AnnotationJournal, snapshot: RightsSnapshot, command: FileDecision) {
  return journal.transact(command.revision, command.requestId, command, state => {
    const question = latestQuestions(state.records).get(streamKey(command.stream));
    if (!question || question.subjectVersion !== command.version) throw new Error("Question version changed");
    if (!question.answers.includes(command.code)) throw new Error("unknown-answer");
    const history = framesFor(question.stream, state.records);
    const previous = lastCoveredRight(history);
    const now = new Date().toISOString();
    const date = now.slice(0, 10);
    if (!coveringRight(question, snapshot, date, command.functions)) throw new Error("without-right");
    const right = coveringRight(question, snapshot, date, command.functions, previous);
    if (!right) throw new Error("narrower-right");
    const vocabulary = answerVocabulary();
    const base = reduceEntries(history.map(frame => frame.entry), { stream: question.stream,
      subjectVersion: question.subjectVersion, vocabulary });
    const receipt = `self-declared/${digestOfPreimage({ actor: command.actor, functions: command.functions, now })}`;
    const shown = questionDigest(question);
    const body = {
      stream: question.stream, subjectVersion: question.subjectVersion, revision: base.revision + 1,
      expectedRevision: base.revision, replacesHuman: base.human?.decision ?? null, recordedAt: now,
      template: TEMPLATE_REF, profile: PROFILE_PIN, pinsDigest: digestOfPreimage({ profile: PROFILE_PIN, vocabulary }),
      resultDigest: digestOfPreimage(command.code), commandDigest: digestOfPreimage(command),
      requestId: command.requestId as RequestId, recorderRef: "engram:file-journal",
      authorityReceiptRef: receipt, policyRef: `${right.id}@${snapshot.digest}`,
      evidence: { citations: [...question.citations], evidenceRefs: [], sourceRows: [{ sourceRef: `question/${shown}`, sourceDigest: shown }] },
      actor: { kind: "human" as const, actorRef: command.actor, channel: "ui-select" as const, receiptRef: receipt },
      exposure: { proposal: "not-shown" as const },
      action: { kind: "assert" as const, value: { kind: "class" as const, vocabulary, code: command.code } },
    };
    const entry: Entry = { ...body, contentDigest: digestOfPreimage(body) };
    return [{ kind: "act", frame: { entry, question, snapshot, functions: command.functions } }];
  });
}
