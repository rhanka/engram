import { PROFILE_PIN, TEMPLATE_REF } from "../annotation-trust/profile.js";
import { parseEntry } from "../annotation-trust/parse.js";
import { reduceEntries } from "../annotation-trust/reduce.js";
import type { RejectReason, RequestId, StreamRef } from "../annotation-trust/types.js";
import { canonicalBytes, digestOfPreimage } from "../ontology-guardian/canonical.js";
import { conflictArea, conflictRights, factConflict, readConflictAt, replayConflict } from "./conflict-decisions.js";
import { lastCoveredRight, readAuthorityAnswer, type Answer } from "./decisions.js";
import { comparableQuestion } from "./earlier-decisions.js";
import { framesFor, StaleAnnotationRevision, type AnnotationJournal, type JournalState } from "./journal.js";
import type { AuthorityRecord } from "./journal-format.js";
import { answerVocabulary } from "./profile.js";
import { questionProposal } from "./proposals.js";
import { questionDigest, streamKey, type DecisionScope, type Question } from "./questions.js";
import { coveringRight, listDeciders } from "./rights.js";
import { containsDay, type RightsSnapshot } from "./scope.js";

const questionKey = (question: Question) => question.scope
  ? digestOfPreimage([question.stream, question.scope]) : streamKey(question.stream);

export function latestQuestions(records: readonly AuthorityRecord[]): Map<string, Question> {
  const result = new Map<string, Question>();
  for (const record of records) {
    if (record.kind === "claim-review" || record.kind === "note") continue;
    if (record.kind === "work-list") {
      for (const [key, question] of result) if (factConflict(question)) result.delete(key);
      for (const question of record.questions) result.set(questionKey(question), question);
      continue;
    }
    if (record.kind === "act" && factConflict(record.frame.question)) continue;
    const question = record.kind === "question" ? record.question : record.frame.question;
    if (question) result.set(questionKey(question), question);
  }
  return result;
}

export function listJournalQuestions(journal: AnnotationJournal, snapshot: RightsSnapshot, date: string) {
  return journalQuestions(journal.read(), snapshot, date);
}

export function journalQuestions(state: JournalState, snapshot: RightsSnapshot, date: string,
  read: (question: Question) => Answer = (question: Question) => question.kind === "conflict"
    ? displayedConflict(question, state.records, snapshot, date)
    : readAuthorityAnswer(question, framesFor(question.stream, state.records), snapshot, date)) {
  const firstSeen = new Map<string, number>();
  for (const [index, record] of state.records.entries()) {
    if (record.kind === "claim-review" || record.kind === "note" || record.kind === "work-list") continue;
    const stream = record.kind === "question" ? record.question.stream : record.frame.entry.stream;
    const key = streamKey(stream);
    if (!firstSeen.has(key)) firstSeen.set(key, index);
  }
  const questions = [...latestQuestions(state.records).entries()].sort(([a], [b]) => a < b ? -1 : 1)
    .map(([key, question]) => ({ key, comparable: comparableQuestion(question), question,
      answer: read(question) }));
  const decided = new Map<string, Array<(typeof questions)[number]>>();
  for (const item of questions) {
    if (!item.comparable || item.answer.state !== "decided") continue;
    decided.set(item.comparable, [...(decided.get(item.comparable) ?? []), item]);
  }
  return questions.map(item => {
    const earlier = item.comparable ? (decided.get(item.comparable) ?? []).filter(other =>
      firstSeen.get(other.key)! < firstSeen.get(item.key)!) : [];
    return { question: item.question, answer: item.answer,
      ...(earlier.length ? { earlierDecisions: earlier.map(({ question, answer }) => ({ stream: question.stream, answer })) } : {}) };
  });
}

export function publishQuestions(journal: AnnotationJournal, questions: readonly Question[],
  snapshot: RightsSnapshot, date: string, workList?: (state: JournalState) => readonly Question[]): number {
  const command = { questions, snapshot: snapshot.digest, date };
  const unchanged = new Error("No new annotation authority questions");
  for (let attempts = 0; ; attempts++) {
    const { revision } = journal.read();
    const request = `publish/${digestOfPreimage({ revision, command })}`;
    try {
      return journal.transact(revision, request, command, state => {
        const records = questionRecords(state, questions, snapshot, date);
        if (workList) {
          const next = workList(state);
          const previous = [...state.records].reverse().find(record => record.kind === "work-list");
          if (digestOfPreimage(previous?.questions ?? []) !== digestOfPreimage(next)) {
            records.push({ kind: "work-list", questions: next });
          }
        }
        if (!records.length) throw unchanged;
        return records;
      }).revision;
    } catch (error) {
      if (error === unchanged) return revision;
      if (!(error instanceof StaleAnnotationRevision) || attempts === 4) throw error;
    }
  }
}

function questionRecords(state: JournalState, questions: readonly Question[],
  snapshot: RightsSnapshot, date: string): AuthorityRecord[] {
  const latest = latestQuestions(state.records);
  const assigned = new Map(state.records.flatMap(record => record.kind === "question"
    ? [[questionKey(record.question), record.deciders] as const] : []));
  const fresh: AuthorityRecord[] = [];
  for (const question of questions) {
    const key = questionKey(question);
    const prior = latest.get(key);
    const history = framesFor(question.stream, [...state.records, ...fresh]);
    const deciders = question.kind === "conflict"
      ? [...new Set(conflictRights(question, [...state.records, ...fresh], snapshot, date).map(right => right.function))]
      : listDeciders(question, snapshot, date, lastCoveredRight(history));
    const row = { kind: "question", question, deciders, date } as const;
    if (!prior || questionDigest(prior) !== questionDigest(question)
      || digestOfPreimage(assigned.get(key) ?? []) !== digestOfPreimage(deciders)) fresh.push(row);
    const proposal = questionProposal(question, history);
    if (proposal) fresh.push({ kind: "act", frame: proposal });
    latest.set(key, question);
    assigned.set(key, deciders);
  }
  return fresh;
}

export type FileDecision = {
  stream: StreamRef; version: string; code: string; actor: string; functions: readonly string[];
  revision: number; requestId: string;
  verdict?: { kind: "confirm" | "correct"; judged: number } | { kind: "reject"; judged: number; reason: RejectReason };
};

function decisionRecord(state: JournalState, snapshot: RightsSnapshot, command: FileDecision): AuthorityRecord {
  const question = questionByVersion(state, command);
  if (!question.answers.includes(command.code)) throw new Error("unknown-answer");
  const history = framesFor(question.stream, state.records);
  const previous = question.kind === "conflict" ? undefined : lastCoveredRight(history);
  const now = new Date().toISOString();
  const date = now.slice(0, 10);
  if (!coveringRight(question, snapshot, date, command.functions)) throw new Error("without-right");
  const right = question.kind === "conflict"
    ? conflictRights(question, state.records, snapshot, date).find(candidate => command.functions.includes(candidate.function))
    : coveringRight(question, snapshot, date, command.functions, previous);
  if (!right) throw new Error("narrower-right");
  const vocabulary = answerVocabulary(question.kind);
  const base = reduceEntries(history.map(frame => frame.entry), { stream: question.stream,
    subjectVersion: question.subjectVersion, vocabulary });
  const verdict = command.verdict;
  const target = verdict ? history[verdict.judged - 1]?.entry.action : undefined;
  if (verdict && verdict.kind !== "correct" && (!(target?.kind === "assert" || target?.kind === "correct")
    || target.value.kind !== "class" || target.value.code !== command.code)) throw new Error("The judged answer changed");
  const value = { kind: "class", vocabulary, code: command.code };
  const action = verdict?.kind === "correct" ? { ...verdict, value } : verdict ?? { kind: "assert", value };
  const shownRevision = verdict?.judged ?? (base.ai?.subjectVersion === question.subjectVersion ? base.ai.revision : undefined);
  const exposure = shownRevision === undefined ? { proposal: "not-shown" } : { proposal: "shown", shown: [shownRevision] };
  const canVeto = verdict?.kind === "reject" && (base.human?.kind === "value" && base.human.selected.revision === verdict.judged
    || base.ai?.revision === verdict.judged && (base.human === null
      || base.human.kind === "value" && base.human.selected.subjectVersion !== question.subjectVersion));
  const replacesHuman = verdict?.kind !== "reject" || canVeto ? base.human?.decision ?? null : null;
  const receipt = `self-declared/${digestOfPreimage({ actor: command.actor, functions: command.functions, now })}`;
  const shown = questionDigest(question);
  const body = {
    stream: question.stream, subjectVersion: question.subjectVersion, revision: base.revision + 1,
    expectedRevision: base.revision, replacesHuman, recordedAt: now,
    template: TEMPLATE_REF, profile: PROFILE_PIN, pinsDigest: digestOfPreimage({ profile: PROFILE_PIN, vocabulary }),
    resultDigest: digestOfPreimage(action), commandDigest: digestOfPreimage(command),
    requestId: command.requestId as RequestId, recorderRef: "engram:file-journal",
    authorityReceiptRef: receipt, policyRef: `${right.id}@${snapshot.digest}`,
    evidence: { citations: [...question.citations], evidenceRefs: [], sourceRows: [{ sourceRef: `question/${shown}`, sourceDigest: shown }] },
    actor: { kind: "human", actorRef: command.actor, channel: "ui-select", receiptRef: receipt },
    exposure, action,
  };
  const entry = parseEntry({ ...body, contentDigest: digestOfPreimage(body) });
  return { kind: "act", frame: { entry, question, snapshot, functions: command.functions,
    ...(question.kind === "identity" && verdict?.kind === "confirm" ? { confirmedCode: command.code } : {}) } };
}

export function decideInJournal(journal: AnnotationJournal, snapshot: RightsSnapshot, command: FileDecision) {
  return journal.transact(command.revision, command.requestId, command, state => {
    const decision = decisionRecord(state, snapshot, command);
    if (command.verdict?.kind === "reject") return [decision];
    const workList = [...state.records].reverse().find(record => record.kind === "work-list");
    if (!workList?.questions.some(question => question.subjectVersion === command.version
      && streamKey(question.stream) === streamKey(command.stream))) return [decision];
    return [decision, { kind: "work-list", questions: workList.questions.filter(question =>
      question.subjectVersion !== command.version || streamKey(question.stream) !== streamKey(command.stream)) }];
  });
}

function questionByVersion(state: JournalState, command: Pick<FileDecision, "stream" | "version">): Question {
  const key = streamKey(command.stream);
  const question = [...latestQuestions(state.records).values()].find(item =>
    streamKey(item.stream) === key && item.subjectVersion === command.version);
  if (!question) throw new Error("Question version changed");
  return question;
}

export type FileNote = Pick<FileDecision, "stream" | "version" | "actor" | "revision" | "requestId"> & { text: string };

export function noteInJournal(journal: AnnotationJournal, command: FileNote) {
  return journal.transact(command.revision, command.requestId, command, state => {
    const question = questionByVersion(state, command);
    const recordedAt = new Date().toISOString();
    const receipt = `self-declared/${digestOfPreimage({ actor: command.actor, recordedAt })}`;
    const action = { kind: "assert", value: { kind: "note", text: command.text } };
    const shown = questionDigest(question);
    const body = {
      stream: { ...question.stream, slot: `note/${command.requestId}` },
      subjectVersion: question.subjectVersion, revision: 1, expectedRevision: 0, replacesHuman: null, recordedAt,
      template: TEMPLATE_REF, profile: PROFILE_PIN, pinsDigest: digestOfPreimage({ profile: PROFILE_PIN }),
      resultDigest: digestOfPreimage(action), commandDigest: digestOfPreimage(command),
      requestId: command.requestId, recorderRef: "engram:file-journal",
      authorityReceiptRef: receipt, policyRef: "engram:file-journal/note",
      evidence: { citations: [...question.citations], evidenceRefs: [],
        sourceRows: [{ sourceRef: `question/${shown}`, sourceDigest: shown }] },
      actor: { kind: "human", actorRef: command.actor, channel: "ui-select", receiptRef: receipt },
      exposure: { proposal: "not-shown" }, action,
    };
    const entry = parseEntry({ ...body, contentDigest: digestOfPreimage(body) });
    return [{ kind: "note", target: question.stream, entry }];
  });
}

export type DistinctGroup = Omit<FileDecision, "stream" | "version" | "code" | "verdict"> & {
  questions: ReadonlyArray<Pick<FileDecision, "stream" | "version">>;
};

export function decideDistinctGroup(journal: AnnotationJournal, snapshot: RightsSnapshot, command: DistinctGroup) {
  return journal.transact(command.revision, command.requestId, command, state => {
    const seen = new Set<string>();
    return command.questions.map(question => {
      const key = streamKey(question.stream);
      if (question.stream.slot !== "identity" || seen.has(key)) throw new Error("Supply distinct identity questions");
      seen.add(key);
      return decisionRecord(state, snapshot, { ...command, ...question, code: "distinct" });
    });
  });
}

export function displayedConflict(question: Question, records: readonly AuthorityRecord[], snapshot: RightsSnapshot, date: string):
  Answer & { scope?: DecisionScope; earlier: readonly Question[] } {
  const scope = question.scope!;
  const acts = replayConflict(question, records);
  const at = { area: conflictArea(scope.area, snapshot, acts), date: scope.period.from ?? scope.period.to ?? date,
    qualifiers: scope.qualifiers };
  const rule = factConflict(question)?.rule;
  const basis = factConflict(question)?.cells?.find(cell => cell.area === at.area && containsDay(cell.period, at.date)
    && canonicalBytes(cell.qualifiers) === canonicalBytes(at.qualifiers))?.basis ?? "";
  const result = readConflictAt(acts, at, snapshot, basis, rule);
  const deciders = [...new Set(conflictRights(question, records, snapshot, date).map(right => right.function))];
  const { answer, code, refusal, failure, priorQuestions, reason } = result;
  if (answer && code) {
    if (!reason) return { state: "decided", code, decision: answer.frame.entry.revision, right: answer.right!.id,
      scope: answer.question?.scope, earlier: priorQuestions };
    return { state: "reopened", previous: code, decision: answer.frame.entry.revision,
      because: reason, act: failure?.frame.entry.revision ?? refusal?.frame.entry.revision ?? null,
      proposal: null, deciders, scope: answer.question?.scope, earlier: priorQuestions };
  }
  return { state: "awaiting-decision", because: refusal ? "refused" : failure?.cause ?? null,
    act: refusal?.frame.entry.revision ?? failure?.frame.entry.revision ?? null, proposal: null, deciders, earlier: priorQuestions };
}
