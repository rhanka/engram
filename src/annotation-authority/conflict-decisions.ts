import type { Entry } from "../annotation-trust/types.js";
import { parseEntry } from "../annotation-trust/parse.js";
import { reduceEntries } from "../annotation-trust/reduce.js";
import type { JsonValue } from "../json-value.js";
import { canonicalBytes, digestOfPreimage } from "../ontology-guardian/canonical.js";
import { answerCode, checkedRight, movesHead, selectedValue, type AuthorityFrame, type CoverageCause } from "./decisions.js";
import { areasWithin, firstDay, hasArea, mapArea, matchesQualifiers, periodRuns, qualifierPoints, validDecisionScope,
  type DecisionPoint, type Qualifiers } from "./decision-scope.js";
import type { AuthorityRecord } from "./journal-format.js";
import { canonicalValue, type Conflict } from "./positions.js";
import { answerVocabulary, type ClaimKind } from "./profile.js";
import { streamKey, type Question } from "./questions.js";
import { coveringRights, wideEnough } from "./rights.js";
import { validRightsSnapshot } from "./tables.js";
import { areaAncestors, containsDay, type Area, type Period, type Right, type RightsSnapshot } from "./scope.js";

export type FactIdentity = { subject: string; kind: string };
export type ConflictCell = {
  area: string; period: Period; qualifiers: Qualifiers; basis: string;
  inputs: { claims: readonly unknown[]; grants: readonly unknown[] };
  state: string; values: readonly JsonValue[]; answers: readonly string[];
};
export type FactConflictEvidence = Conflict & { cells?: readonly ConflictCell[]; rule?: ClaimKind };

export function factConflict(question: Question | undefined): FactConflictEvidence | undefined {
  if (question?.kind !== "conflict") return undefined;
  const evidence = question.evidence as FactConflictEvidence | null;
  return evidence?.sides?.length === 2 ? evidence : undefined;
}

export function orderValues(values: readonly JsonValue[]): JsonValue[] {
  return [...values].sort((a, b) => {
    const left = canonicalBytes(a), right = canonicalBytes(b);
    return left < right ? -1 : left > right ? 1 : 0;
  });
}

export function valueCode(value: JsonValue): string {
  return `prevails/${digestOfPreimage(value)}`;
}

export function conflictId(fact: FactIdentity, values: readonly JsonValue[]): string {
  return digestOfPreimage([fact.subject, fact.kind, ...orderValues(values)]);
}

export type Act = {
  frame: AuthorityFrame; question: Question | undefined; code: string | null;
  refusal: boolean; right?: Right; cause?: CoverageCause; area?: string;
};
type Counting = { answer?: Act; refusal?: Act; veto?: Act; failure?: Act };
type Lane = "recorded" | "current";

export function conflictArea(area: string, snapshot: RightsSnapshot, acts: readonly Act[]): string {
  if (hasArea(snapshot.areas, area)) return area;
  const recorded = [...acts].reverse().find(act => act.frame.snapshot && hasArea(act.frame.snapshot.areas, area))?.frame.snapshot;
  return mapArea(area, recorded?.areas ?? [], snapshot.areas);
}

function areaAt(act: Act, point: DecisionPoint, snapshot: RightsSnapshot, lane: Lane): string | undefined {
  const scope = act.question?.scope;
  const recorded = act.frame.snapshot?.areas;
  if (!scope || !recorded || !containsDay(scope.period, point.date) || !matchesQualifiers(scope.qualifiers, point.qualifiers)) return;
  const scopeArea = act.area ?? scope.area;
  const oldPoint = mapArea(point.area, snapshot.areas, recorded);
  if (lane === "recorded") {
    if (areaAncestors(recorded, oldPoint).includes(scopeArea)) return scopeArea;
    return;
  }
  const mapped = mapArea(scopeArea, recorded, snapshot.areas);
  if (!areaAncestors(snapshot.areas, point.area).includes(mapped)) return;
  // A new area inherits through its closest recorded ancestor. A removed scope
  // applies at its surviving ancestor and where it covered that recorded point.
  if (mapped !== scopeArea && point.area !== mapped && oldPoint !== mapped
    && !areaAncestors(recorded, oldPoint).includes(scopeArea)) return;
  return mapped;
}

function blocked(prior: Counting, incoming: Act, point: DecisionPoint, today: RightsSnapshot, lane: Lane): boolean {
  const answer = prior.answer;
  const tree = incoming.frame.snapshot;
  if (!answer || !tree) return false;
  const incomingArea = areaAt(incoming, point, today, lane);
  const previousArea = areaAt(answer, point, today, lane);
  if (!incomingArea || !previousArea) return false;
  const priorScope = answer.area ?? answer.question?.scope?.area;
  const pathUnchanged = hasArea(tree.areas, point.area)
    && canonicalBytes(areaAncestors(tree.areas, point.area)) === canonicalBytes(areaAncestors(today.areas, point.area));
  const priorRecorded = areaAt(answer, point, today, "recorded");
  const priorCurrent = areaAt(answer, point, today, "current");
  if (lane === "recorded" && pathUnchanged && (priorScope && !hasArea(tree.areas, priorScope)
    || priorRecorded !== priorCurrent && hasArea(answer.frame.snapshot!.areas, point.area)
      && canonicalBytes(areaAncestors(answer.frame.snapshot!.areas, point.area)) !== canonicalBytes(areaAncestors(tree.areas, point.area)))) {
    return false;
  }
  if (previousArea === incomingArea) {
    const incomingScope = incoming.area ?? incoming.question?.scope?.area;
    return !!priorScope && !!incomingScope && priorScope !== incomingScope && hasArea(tree.areas, priorScope)
      && areaAncestors(tree.areas, priorScope).includes(incomingScope);
  }
  const ordering = lane === "recorded" ? tree.areas : today.areas;
  const readArea = mapArea(point.area, today.areas, ordering);
  const ancestors = areaAncestors(ordering, readArea);
  return ancestors.includes(previousArea) && ancestors.indexOf(previousArea) < ancestors.indexOf(incomingArea);
}

function fold(acts: readonly Act[], point: DecisionPoint, today: RightsSnapshot, lane: Lane): Counting {
  let result: Counting = {};
  for (const act of acts) {
    if (act.cause && (!act.question?.scope || !act.frame.snapshot)) {
      const counted = result.answer ?? result.refusal;
      if (!counted || streamKey(counted.frame.entry.stream) === streamKey(act.frame.entry.stream)) {
        result = { ...result, failure: act };
      }
      continue;
    }
    if (!areaAt(act, point, today, lane) || blocked(result, act, point, today, lane)) continue;
    const changes = !act.refusal || !result.answer || act.code === result.answer.code;
    if (act.cause) {
      if (changes) result = { ...result, failure: act };
    } else if (act.refusal) {
      result = { ...result, refusal: act, ...(changes ? { veto: act, failure: undefined } : {}) };
    } else {
      result = { answer: act };
    }
  }
  return result;
}

function details(question: Question): FactIdentity | undefined {
  const side = factConflict(question)?.sides[0];
  return side ? { subject: side.subject, kind: side.kind } : undefined;
}

function sameFact(a: Question, b: Question): boolean {
  if (a.stream.scopeRef !== b.stream.scopeRef) return false;
  const left = details(a), right = details(b);
  return left && right ? left.subject === right.subject && left.kind === right.kind
    : streamKey(a.stream) === streamKey(b.stream);
}

function valuesOf(question: Question, rule?: ClaimKind): JsonValue[] | undefined {
  return factConflict(question)?.sides.map(side =>
    rule ? canonicalValue(side.value, rule.compare) ?? side.value : side.value);
}

function groupOf(question: Question, rule?: ClaimKind): string {
  const fact = details(question), values = valuesOf(question, rule);
  return fact && values ? conflictId(fact, values) : streamKey(question.stream);
}

function translate(code: string | null, question: Question, rule?: ClaimKind): string | null {
  if (!code?.startsWith("prevails/") || !rule) return code;
  const sides = factConflict(question)?.sides;
  const index = sides?.findIndex(side => valueCode(side.value) === code) ?? -1;
  return index < 0 ? code : valueCode(valuesOf(question, rule)![index]!);
}

function byConflict(acts: readonly Act[], rule?: ClaimKind): Map<string, Act[]> {
  const grouped = new Map<string, Act[]>();
  for (const act of acts) {
    if (!act.question) continue;
    const id = groupOf(act.question, rule);
    const group = grouped.get(id) ?? [];
    const code = translate(act.code, act.question, rule);
    group.push(code === act.code ? act : { ...act, code });
    grouped.set(id, group);
  }
  return grouped;
}

function scopePoints(scope: NonNullable<Question["scope"]>, relevant: readonly Question[], snapshot: RightsSnapshot): DecisionPoint[] {
  const scopes = relevant.flatMap(item => item.scope ? [item.scope] : []);
  const periods = periodRuns(scopes.map(item => item.period), scope.period);
  const qualifiers = qualifierPoints(scopes.map(item => item.qualifiers), scope.qualifiers);
  return areasWithin(snapshot.areas, scope.area)
    .flatMap(area => periods.flatMap(period => qualifiers.map(values =>
      ({ area: area.id, date: period.from ?? firstDay, qualifiers: values }))));
}

function requiredRights(question: Question, acts: readonly Act[], snapshot: RightsSnapshot, rule?: ClaimKind): Right[] {
  const groups = byConflict(acts, rule);
  const own = groups.get(groupOf(question, rule)) ?? [];
  const area = conflictArea(question.scope!.area, snapshot, acts);
  const incoming: Act = { frame: { snapshot } as AuthorityFrame, question, area, code: null, refusal: false };
  const rights = new Map<string, Right>();
  for (const point of scopePoints({ ...question.scope!, area }, acts.flatMap(act => act.question ? [act.question] : []), snapshot)) {
    for (const lane of ["recorded", "current"] as const) {
      if (blocked(fold(own, point, snapshot, lane), incoming, point, snapshot, lane)) continue;
      for (const group of groups.values()) {
        const { answer, refusal, veto } = fold(group, point, snapshot, lane);
        for (const right of [answer?.right, refusal?.right, veto?.right]) if (right) rights.set(canonicalBytes(right), right);
      }
    }
  }
  return [...rights.values()];
}

function collectActs(question: Question, records: readonly AuthorityRecord[]): Act[] {
  const questions = new Map<string, Question>();
  for (const record of records) {
    if (record.kind === "work-list") {
      for (const known of record.questions) if (sameFact(question, known)) questions.set(streamKey(known.stream), known);
      continue;
    }
    const known = record.kind === "question" ? record.question : record.kind === "act" ? record.frame.question : undefined;
    if (known && sameFact(question, known)) questions.set(streamKey(known.stream), known);
  }
  const histories = new Map<string, Entry[]>();
  const acts: Act[] = [];
  for (const record of records) {
    if (record.kind !== "act") continue;
    const { frame } = record;
    const key = streamKey(frame.entry.stream);
    const known = questions.get(key);
    if (!known) continue;
    const history = histories.get(key) ?? [];
    const entry = parseEntry(frame.entry, { live: false });
    history.push(entry);
    histories.set(key, history);
    reduceEntries(history, { stream: entry.stream, subjectVersion: entry.subjectVersion ?? "", vocabulary: answerVocabulary("conflict") });
    if (!movesHead(entry)) continue;
    const shown = frame.question;
    const scoped = shown && validDecisionScope(shown.scope, shown.area);
    const snapshot = frame.snapshot && validRightsSnapshot(frame.snapshot) ? frame.snapshot : undefined;
    const act: Act = { frame: snapshot ? frame : { ...frame, snapshot: undefined }, question: scoped ? shown : undefined,
      area: scoped && snapshot ? conflictArea(shown.scope!.area, snapshot, acts) : undefined,
      code: answerCode(selectedValue(entry, history), "conflict"), refusal: entry.action.kind === "reject" };
    const right = scoped ? checkedRight(frame, history) : "without-right";
    if (!right || typeof right === "string") act.cause = right ?? "without-right";
    else {
      const snapshot = frame.snapshot!;
      const rule = factConflict(shown)?.rule;
      const needed = requiredRights(shown!, acts, snapshot, rule);
      if (!needed.every(previous => wideEnough(right, previous, snapshot))) act.cause = "narrower-right";
      else act.right = right;
    }
    // Keep the stream's identity for failures with unknown scope. They apply to
    // every answer on that stream, independent of the last displayed question.
    acts.push({ ...act, question: act.question ?? { ...known, scope: undefined } });
  }
  return acts;
}

export function conflictRights(question: Question, records: readonly AuthorityRecord[], snapshot: RightsSnapshot, date: string) {
  const rule = factConflict(question)?.rule;
  const needed = requiredRights(question, collectActs(question, records), snapshot, rule);
  return coveringRights(question, snapshot, date).filter(right => needed.every(prior => wideEnough(right, prior, snapshot)));
}

export function replayFactConflicts(probe: Question, records: readonly AuthorityRecord[], rule: ClaimKind) {
  return byConflict(collectActs(probe, records), rule);
}

export function replayConflict(question: Question, records: readonly AuthorityRecord[]) {
  const rule = factConflict(question)?.rule;
  return byConflict(collectActs(question, records), rule).get(groupOf(question, rule)) ?? [];
}

export function readConflictAt(acts: readonly Act[], point: DecisionPoint, snapshot: RightsSnapshot, basis: string, rule?: ClaimKind) {
  const recorded = fold(acts, point, snapshot, "recorded");
  const current = fold(acts, point, snapshot, "current");
  const answer = current.answer ?? recorded.answer;
  const refusal = current.veto ?? recorded.veto ?? current.refusal ?? recorded.refusal;
  const failure = current.failure ?? recorded.failure;
  const refused = Boolean(recorded.veto || current.veto);
  const frame = answer ?? refusal;
  const code = answer?.question ? translate(answer.code, answer.question, rule) : null;
  const lostArea = answer?.question && !hasArea(snapshot.areas, answer.area ?? answer.question.area);
  const changedArea = recorded.answer !== current.answer || lostArea;
  const oldPoint = answer?.frame.snapshot ? mapArea(point.area, snapshot.areas, answer.frame.snapshot.areas) : point.area;
  const oldBasis = answer?.question && factConflict(answer.question)?.cells
    ?.filter(cell => cell.area === oldPoint && containsDay(cell.period, point.date)
      && matchesQualifiers(cell.qualifiers, point.qualifiers))
    .sort((a, b) => Object.keys(b.qualifiers).length - Object.keys(a.qualifiers).length)[0]?.basis;
  const reason = failure?.cause ?? (refused ? "refused" : changedArea || rule && oldBasis !== basis ? "inputs-changed" : null);
  return {
    code, frame, answer, refusal, failure, reason,
    priorQuestions: [...new Set([recorded.answer, current.answer, recorded.refusal, current.refusal])]
      .flatMap(act => act?.question ? [act.question] : []),
  } as const;
}
