import { parseEntry } from "../annotation-trust/parse.js";
import { reduceEntries } from "../annotation-trust/reduce.js";
import type { Entry, Value } from "../annotation-trust/types.js";
import { answerVocabulary, type QuestionKind } from "./profile.js";
import { questionDigest, streamKey, type Question } from "./questions.js";
import { coveringRights, listDeciders } from "./rights.js";
import type { Right, RightsSnapshot } from "./scope.js";
import { validRightsSnapshot } from "./tables.js";

export type AuthorityFrame = {
  entry: Entry; question?: Question; snapshot?: RightsSnapshot; functions: readonly string[]; confirmedCode?: string;
};
export type CoverageCause = "unknown-answer" | "without-right" | "narrower-right";
export type Answer =
  | { state: "decided"; code: string; decision: number; right: string }
  | { state: "reopened"; previous: string; decision: number; because: "inputs-changed" | "refused" | CoverageCause;
      act: number | null; proposal: string | null; deciders: string[] }
  | { state: "awaiting-decision"; because: "refused" | CoverageCause | null;
      act: number | null; proposal: string | null; deciders: string[] };

export function answerCode(value: Value | null | undefined, kind?: QuestionKind): string | null {
  if (value?.kind !== "class") return null;
  const pin = answerVocabulary(kind);
  const actual = value.vocabulary;
  return pin.id === actual.id && pin.version === actual.version && pin.contentDigest === actual.contentDigest ? value.code : null;
}

export function movesHead(entry: Entry): boolean {
  return entry.actor.kind === "human" && ["assert", "confirm", "correct", "reject"].includes(entry.action.kind);
}

export function selectedValue(entry: Entry, history: readonly Entry[]): Value | null {
  const action = entry.action;
  if (action.kind === "assert" || action.kind === "correct") return action.value;
  if (action.kind !== "confirm" && action.kind !== "reject") return null;
  const target = history[action.judged - 1]?.action;
  return target?.kind === "assert" || target?.kind === "correct" ? target.value : null;
}

export function checkedRight(frame: AuthorityFrame, history: readonly Entry[], previous?: Right): Right | CoverageCause | null {
  const { entry, question, snapshot, functions } = frame;
  const changes = movesHead(entry);
  if (!changes && !(entry.actor.kind === "ai" && entry.action.kind === "assert")) return null;
  if (!question || streamKey(question.stream) !== streamKey(entry.stream) || question.subjectVersion !== entry.subjectVersion) {
    return "without-right";
  }
  const code = answerCode(selectedValue(entry, history), question.kind);
  if (code === null || !question.answers.includes(code)) return "unknown-answer";
  if (frame.confirmedCode !== undefined && (entry.action.kind !== "confirm" || frame.confirmedCode !== code)) {
    return "unknown-answer";
  }
  if (!changes) return null;
  if (!snapshot || !validRightsSnapshot(snapshot)
    || !entry.evidence.sourceRows?.some(row => row.sourceDigest === questionDigest(question))) return "without-right";
  const date = new Date(entry.recordedAt).toISOString().slice(0, 10);
  if (!coveringRights(question, snapshot, date).some(right => functions.includes(right.function))) return "without-right";
  const rights = coveringRights(question, snapshot, date, previous).filter(right => functions.includes(right.function));
  if (!rights.length) return "narrower-right";
  return rights.find(right => entry.policyRef === `${right.id}@${snapshot.digest}`) ?? "without-right";
}

function lastCoverage(frames: readonly AuthorityFrame[], entries: readonly Entry[]) {
  let last: { right: Right; entry: Entry; code: string | null } | undefined;
  let failure: CoverageCause | null = null;
  for (const frame of frames) {
    if (!movesHead(frame.entry)) continue;
    const entry = frame.entry;
    if (entry.action.kind === "reject" && reduceEntries(entries.slice(0, entry.revision), {
      stream: entry.stream, subjectVersion: entry.subjectVersion ?? "", vocabulary: answerVocabulary(),
    }).human?.decision !== entry.revision) continue;
    const checked = checkedRight(frame, entries, last?.right);
    if (typeof checked === "string") failure = checked;
    else if (checked) {
      const code = frame.entry.action.kind === "reject" ? null : answerCode(selectedValue(frame.entry, entries));
      last = { right: checked, entry: frame.entry, code };
      failure = null;
    }
  }
  return { last, failure };
}

export function lastCoveredRight(frames: readonly AuthorityFrame[]): Right | undefined {
  const entries = frames.map(frame => parseEntry(frame.entry, { live: false }));
  return lastCoverage(frames, entries).last?.right;
}

export function checkAuthorityAct(frame: AuthorityFrame, history: readonly AuthorityFrame[], scoped = false): CoverageCause | null {
  const entries = history.map(item => parseEntry(item.entry, { live: false }));
  if (frame.question) {
    reduceEntries([...entries, parseEntry(frame.entry)], {
      stream: frame.question.stream, subjectVersion: frame.question.subjectVersion, vocabulary: answerVocabulary(frame.question.kind),
    });
  }
  const checked = checkedRight(frame, entries, scoped ? undefined : lastCoverage(history, entries).last?.right);
  return typeof checked === "string" ? checked : null;
}

export function readAuthorityAnswer(question: Question, frames: readonly AuthorityFrame[],
  snapshot: RightsSnapshot, date: string): Answer {
  const entries = frames.map(frame => parseEntry(frame.entry, { live: false }));
  const base = reduceEntries(entries, { stream: question.stream, subjectVersion: question.subjectVersion,
    vocabulary: answerVocabulary(question.kind) });
  const { last, failure } = lastCoverage(frames, entries);
  const suggested = answerCode(base.ai?.value, question.kind);
  const proposal = suggested && question.answers.includes(suggested) ? suggested : null;
  const deciders = listDeciders(question, snapshot, date, last?.right);
  if (last?.entry.action.kind === "reject") {
    return { state: "awaiting-decision", because: "refused", act: base.human?.decision ?? null, proposal, deciders };
  }
  if (last?.code) {
    if (!failure && base.trust === "trusted" && base.human?.decision === last.entry.revision
      && question.answers.includes(last.code)) {
      return { state: "decided", code: last.code, decision: last.entry.revision, right: last.right.id };
    }
    return { state: "reopened", previous: last.code, decision: last.entry.revision,
      because: failure ?? "inputs-changed", act: failure ? base.human?.decision ?? null : null, proposal, deciders };
  }
  return { state: "awaiting-decision", because: failure, act: base.human?.decision ?? null, proposal, deciders };
}
