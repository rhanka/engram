import { reduceEntries } from "../annotation-trust/reduce.js";
import type { Entry } from "../annotation-trust/types.js";
import type { JsonValue } from "../json-value.js";
import { canonicalBytes, digestOfPreimage } from "../ontology-guardian/canonical.js";
import type { Claim } from "./claims.js";
import { conflictId, conflictRights, factConflict, orderValues, readConflictAt, replayFactConflicts, valueCode,
  type ConflictCell, type FactConflictEvidence, type FactIdentity } from "./conflict-decisions.js";
import { areasWithin, firstDay, matchesQualifiers, periodRuns, qualifierPoints, validDecisionScope,
  type DecisionPoint } from "./decision-scope.js";
import { readAuthorityAnswer, type Answer } from "./decisions.js";
import type { AuthorityRecord } from "./journal-format.js";
import { framesFor } from "./journal.js";
import { canonicalValue, formPositions, type Conflict, type Position } from "./positions.js";
import { BOTH_HOLD_REASONS, type AnnotationAuthorityProfile, type ClaimKind } from "./profile.js";
import { makeQuestion, type DecisionScope, type Question } from "./questions.js";
import { rankQuestion, rankSource } from "./ranks.js";
import { areaAncestors, containsDay, day, type Grant } from "./scope.js";
import { groundedOutcome, positionAttacks, referenceOutcome } from "./settlement.js";
import type { AuthorityTables } from "./tables.js";

export type FactContext = {
  profile: AnnotationAuthorityProfile; tables: AuthorityTables; claims: readonly Claim[];
  scopeRef: string; records: readonly AuthorityRecord[];
};
export type FactAt = FactIdentity & DecisionPoint;
export type FactState = "none" | "uncontested" | "settled-by-rule" | "decided" | "awaiting-decision" | "reopened";
type ConflictAnswer = Answer & { scope?: DecisionScope; earlier?: readonly Question[] };
type References = readonly [Grant[], Grant[]];

export function readQuestion(question: Question, context: Pick<FactContext, "records" | "tables">, date: string) {
  return readAuthorityAnswer(question, framesFor(question.stream, context.records), context.tables.snapshot, date);
}

function matches(fact: FactIdentity, claim: FactIdentity): boolean {
  return fact.subject === claim.subject && fact.kind === claim.kind;
}

function keptQuestions(fact: FactIdentity, context: FactContext): Question[] {
  return context.records.flatMap(record => {
    if (record.kind !== "act") return [];
    const question = record.frame.question;
    const side = factConflict(question)?.sides[0];
    return question && question.stream.scopeRef === context.scopeRef && side && matches(fact, side) ? [question] : [];
  });
}

export function factPartitions(fact: FactIdentity, context: FactContext, within?: DecisionScope) {
  const claims = context.claims.filter(claim => matches(fact, claim) && !claim.incomplete.length);
  const questions = keptQuestions(fact, context);
  const kept = questions.flatMap(question => factConflict(question)?.cells ?? []);
  const scopes = questions.flatMap(question => question.scope ? [question.scope] : []);
  const periods = [
    ...scopes.map(scope => scope.period), ...kept.map(cell => cell.period),
    ...claims.flatMap(claim => [claim.period, { from: claim.replacedFrom ?? null, to: null }]),
    ...context.tables.grants.filter(grant => grant.claimKind === fact.kind).map(grant => grant.period),
  ];
  return { periods: periodRuns(periods, within?.period),
    qualifiers: qualifierPoints([...claims, ...scopes, ...kept].map(row => row.qualifiers), within?.qualifiers) };
}

function positionFor(fact: FactIdentity, value: JsonValue, area: string, claims: Claim[] = []): Position {
  return { ...fact, value, id: digestOfPreimage(value), area, period: { from: null, to: null }, qualifiers: {}, claims };
}

function comparePair(fact: FactIdentity, values: readonly JsonValue[], area: string, live: Map<string, Position>,
  history?: FactConflictEvidence): Conflict {
  const sides = orderValues(values).map(value => {
    const fallback = history?.sides.find(side => canonicalBytes(side.value) === canonicalBytes(value));
    return live.get(digestOfPreimage(value)) ?? positionFor(fact, value, area, fallback?.claims ?? []);
  }) as [Position, Position];
  return { id: conflictId(fact, values), sides, area, types: ["value"] };
}

function questionFor(pair: Conflict, rule: ClaimKind, scopeRef: string, scope: DecisionScope, cells: readonly ConflictCell[],
  additionalCitations: Question["citations"] = []) {
  const [a, b] = pair.sides;
  const citations = [...new Map([...pair.sides.flatMap(side => side.claims.flatMap(claim => claim.citations)),
    ...additionalCitations].map(citation => [canonicalBytes(citation), citation])).values()];
  return makeQuestion({
    kind: "conflict", about: a.kind, area: scope.area, scopeRef, scope,
    key: [a.subject, a.kind, ...pair.sides.map(side => side.value)], inputs: { rule, cells, citations },
    answers: [valueCode(a.value), valueCode(b.value), "none-holds",
      ...(a.id === b.id ? [] : BOTH_HOLD_REASONS.map(reason => `both-hold/${reason}`))],
    evidence: { ...pair, rule: structuredClone(rule), cells }, citations,
  });
}

function liveFact(at: FactAt, context: FactContext, rule: ClaimKind) {
  const { claims, tables, scopeRef, records } = context;
  const ancestors = areaAncestors(tables.snapshot.areas, at.area);
  const matching = claims.filter(claim => matches(at, claim));
  const matchingIds = new Set(matching.map(claim => claim.id));
  const claimReviews = new Map<string, Entry[]>();
  for (const record of records) {
    if (record.kind !== "claim-review" || record.entry.stream.scopeRef !== scopeRef) continue;
    const id = record.entry.stream.subjectRef;
    if (!matchingIds.has(id)) continue;
    const history = claimReviews.get(id) ?? [];
    history.push(record.entry);
    claimReviews.set(id, history);
  }
  const rejected = new Set([...claimReviews].flatMap(([id, entries]) => {
    const review = reduceEntries(entries, { stream: entries[0]!.stream, subjectVersion: id, vocabulary: null });
    return review.human?.kind === "veto" && review.human.judged.subjectVersion === id ? [id] : [];
  }));
  const { positions: all, incomplete } = formPositions(matching, rule.compare);
  const ranks = Object.fromEntries([...new Set(matching.map(claim => claim.source))].sort().map(source =>
    [source, rankSource({ source, date: at.date, area: at.area, kind: at.kind, tables }, grant => {
      const answer = readQuestion(rankQuestion(grant, scopeRef), context, at.date);
      return answer.state === "decided" ? answer.code : null;
    })]));
  const omitted: Array<{ claim: Claim; cause: string }> = [];
  const live = new Map<string, Position>();
  for (const position of all) {
    if (!ancestors.includes(position.area) || !containsDay(position.period, at.date)
      || !matchesQualifiers(position.qualifiers, at.qualifiers)) continue;
    for (const claim of position.claims) {
      const cause = claim.replacedFrom && at.date >= claim.replacedFrom ? "replaced-edition"
        : ranks[claim.source]?.rank === "excluded" ? "excluded-source"
        : rejected.has(claim.id) ? "base-rejected" : null;
      if (cause) {
        omitted.push({ claim, cause });
        continue;
      }
      const id = digestOfPreimage(position.value);
      const combined = live.get(id) ?? { ...position, id, claims: [] };
      if (!combined.claims.some(other => other.id === claim.id)) combined.claims.push(claim);
      live.set(id, combined);
    }
  }
  const positions = [...live.values()].sort((a, b) => a.id.localeCompare(b.id));
  const references = (position: Position) => [...new Map(position.claims.flatMap(claim =>
    ranks[claim.source]?.rank === "reference" ? ranks[claim.source]!.grants.map(grant => [grant.id, grant] as const) : [],
  )).values()].sort((a, b) => a.id.localeCompare(b.id));
  const inputs = positions.flatMap(position => position.claims.map(
    ({ source, file, edition, value, area, period, qualifiers, unit, citations }) =>
      ({ source, file, edition, value, area, period, qualifiers, unit, citations }),
  ));
  const claimsByContent = new Map(inputs.map(claim => [canonicalBytes(claim), claim]));
  const grants = new Map(positions.flatMap(references).map(grant => [grant.id, grant]));
  const inputsAtPoint = { claims: [...claimsByContent.keys()].sort().map(key => claimsByContent.get(key)!),
    grants: [...grants.keys()].sort().map(id => grants.get(id)!) };
  const basis = digestOfPreimage({ rule, ...inputsAtPoint });
  return { positions, live, ranks, incomplete, omitted, references, basis, inputsAtPoint };
}

function readFact(at: FactAt, context: FactContext, rule: ClaimKind, pointScope: DecisionScope, showDeciders: boolean) {
  const { scopeRef, tables, records } = context;
  const { snapshot } = tables;
  const { live, references, basis, ...data } = liveFact(at, context, rule);
  const old = keptQuestions(at, context);
  const probe = old[0] ?? questionFor(comparePair(at, [null, null], at.area, live), rule, scopeRef, pointScope, []);
  const acts = replayFactConflicts(probe, records, rule);
  const pairs = new Map<string, Conflict>();
  for (const [index, a] of data.positions.entries()) for (const b of data.positions.slice(index + 1)) {
    const pair = comparePair(at, [a.value, b.value], at.area, live);
    pairs.set(pair.id, pair);
  }
  for (const [id, group] of acts) {
    const last = [...group].reverse().find(act => factConflict(act.question));
    const evidence = factConflict(last?.question);
    if (!evidence || pairs.has(id)) continue;
    const values = evidence.sides.map(side => canonicalValue(side.value, rule.compare) ?? side.value);
    const pair = comparePair(at, values, at.area, live, evidence);
    pairs.set(id, { ...pair, sides: pair.sides.map(side => {
      const historical = evidence.sides.find(other =>
        canonicalBytes(canonicalValue(other.value, rule.compare) ?? other.value) === canonicalBytes(side.value));
      return !live.has(side.id) && historical ? { ...side, claims: historical.claims } : side;
    }) as [Position, Position] });
  }

  const candidates = [...pairs.values()].flatMap(conflict => {
    const result = readConflictAt(acts.get(conflict.id) ?? [], at, snapshot, basis, rule);
    const isLive = conflict.sides.every(side => live.has(side.id)) && conflict.sides[0].id !== conflict.sides[1].id;
    if (!isLive && !result.frame) return [];
    const backing: References = [0, 1].map(index => {
      const side = live.get(conflict.sides[index]!.id);
      return side ? references(side) : [];
    }) as [Grant[], Grant[]];
    if (backing.every(side => side.length)) conflict.types.push("authority");
    return [{ conflict, result, isLive, backing }];
  });
  // Give a withdrawn winner the same weight as a live one. Any newly competing
  // value still needs a decision against it, even when the other old value has fallen.
  for (const { conflict, result } of [...candidates]) {
    const winner = result.answer && !result.reason && conflict.sides.find(side =>
      result.code === valueCode(side.value) && !live.has(side.id));
    if (!winner) continue;
    for (const other of live.values()) {
      const pair = comparePair(at, [winner.value, other.value], at.area, live, conflict);
      if (candidates.some(item => item.conflict.id === pair.id)) continue;
      candidates.push({ conflict: pair, result: readConflictAt([], at, snapshot, basis, rule),
        isLive: false, backing: [[], references(other)] });
    }
  }
  const human = candidates.some(pair => pair.result.frame);
  const resolved = candidates.map(({ conflict, result, isLive, backing }) => {
    const { answer: act, failure, refusal, frame, code, reason, priorQuestions } = result;
    const waiting = Boolean(act ? reason : refusal);
    const question = questionFor(conflict, rule, scopeRef, pointScope,
      [{ area: at.area, period: pointScope.period, qualifiers: pointScope.qualifiers, basis, inputs: data.inputsAtPoint, state: "awaiting-decision",
        values: [], answers: [] }], priorQuestions.flatMap(prior => prior.citations));
    const currentCitations = new Set(data.positions.flatMap(position => position.claims
      .flatMap(claim => claim.citations.map(canonicalBytes))));
    const gone = priorQuestions.flatMap(prior => prior.citations)
      .filter(citation => !currentCitations.has(canonicalBytes(citation)));
    const deciders = showDeciders && (!act || waiting)
      ? [...new Set(conflictRights(question, records, snapshot, at.date).map(right => right.function))] : [];
    const actions = frame ? { scope: frame.question?.scope, earlier: priorQuestions } : {};
    const answer: ConflictAnswer = act && code && !waiting
      ? { state: "decided", code, decision: act.frame.entry.revision, right: act.right!.id, ...actions }
      : act && code
      ? { state: "reopened", previous: code, decision: act.frame.entry.revision, because: reason ?? "inputs-changed",
        act: failure?.frame.entry.revision ?? (reason === "refused" ? refusal?.frame.entry.revision ?? null : null),
        proposal: null, deciders, ...actions }
      : { state: "awaiting-decision", because: refusal ? "refused" : failure?.cause ?? null,
        act: refusal?.frame.entry.revision ?? failure?.frame.entry.revision ?? null, proposal: null, deciders, ...actions };
    const winner = human ? null : referenceOutcome(backing, rule.between_references, snapshot.areas, tables.grants);
    const selected = answer.state === "decided" ? answer.code : winner === null ? null : `prevails/${conflict.sides[winner].id}`;
    return { conflict, question, answer, isLive, references: backing, code: selected, computed: winner !== null,
      waiting, gone: [...new Map(gone.map(citation => [canonicalBytes(citation), citation])).values()],
      protectedBy: act?.question?.scope?.area };
  });

  const excluded = resolved.flatMap(pair => pair.code === "none-holds" ? pair.conflict.sides.map(side => side.id) : []);
  const attacks = resolved.flatMap(pair => pair.code === "none-holds" || pair.conflict.sides[0].id === pair.conflict.sides[1].id
    ? [] : positionAttacks(pair.conflict, pair.code));
  const candidatesForGrounding = new Set(live.keys());
  for (const pair of resolved) for (const side of pair.conflict.sides) {
    if (pair.code === valueCode(side.value)) candidatesForGrounding.add(side.id);
  }
  const standing = groundedOutcome([...candidatesForGrounding], attacks, excluded);
  const pending = resolved.filter(pair => pair.waiting || pair.code === null
    && pair.conflict.sides.every(side => !standing.defeated.has(side.id)));
  const blockedByMissing = [...live.keys()].some(id => !standing.defeated.has(id) && !standing.accepted.includes(id))
    && candidatesForGrounding.size > live.size;
  const state: FactState = !live.size ? "none"
    : resolved.some(pair => pair.answer.state === "reopened") ? "reopened"
    : pending.length || blockedByMissing ? "awaiting-decision"
    : human ? "decided" : resolved.length ? "settled-by-rule" : "uncontested";
  const values = ["none", "reopened", "awaiting-decision"].includes(state) ? []
    : data.positions.filter(position => standing.accepted.includes(position.id)).map(position => position.value);
  return { ...at, ...data, state, values, basis,
    conflicts: resolved.filter(pair => pair.isLive).map(pair => ({ ...pair, pending: pending.includes(pair) })),
    withdrawn: resolved.filter(pair => !pair.isLive).map(pair => ({ ...pair, pending: pending.includes(pair) })) };
}

function claimRule(fact: FactIdentity, context: FactContext): ClaimKind {
  const rule = Object.hasOwn(context.profile.claim_kinds, fact.kind) ? context.profile.claim_kinds[fact.kind] : undefined;
  if (!rule) throw new Error("Supply a declared claim kind");
  return rule;
}

export function readAnnotationFact(at: FactAt, context: FactContext, showDeciders = true) {
  if (!day(at.date)) throw new Error("Supply an ISO day");
  const rule = claimRule(at, context);
  const period = factPartitions(at, context).periods.find(run => containsDay(run, at.date))!;
  const scope = { area: at.area, period, qualifiers: at.qualifiers ?? {} };
  return readFact(at, context, rule, scope, showDeciders);
}

export function buildFactQuestion(fact: FactIdentity, values: readonly [JsonValue, JsonValue], scope: DecisionScope, context: FactContext) {
  const rule = claimRule(fact, context);
  const { snapshot } = context.tables;
  if (!validDecisionScope(scope, scope.area)) throw new Error("Supply a valid decision scope");
  areaAncestors(snapshot.areas, scope.area);
  const normalized = values.map(value => canonicalValue(value, rule.compare) ?? value);
  const id = conflictId(fact, normalized);
  const cells: ConflictCell[] = [];
  const observedClaims = new Map<string, Claim>();
  const earlier: Question[] = [];
  const { periods, qualifiers } = factPartitions(fact, context, scope);
  for (const { id: area } of areasWithin(snapshot.areas, scope.area)) for (const period of periods) for (const point of qualifiers) {
    const result = readFact({ ...fact, area, date: period.from ?? firstDay, qualifiers: point }, context, rule,
      { area, period, qualifiers: point }, false);
    for (const claim of result.positions.flatMap(position => position.claims)) observedClaims.set(claim.id, claim);
    const relevant = [...result.conflicts, ...result.withdrawn].find(pair => pair.conflict.id === id);
    if (relevant?.answer.earlier) earlier.push(...relevant.answer.earlier);
    cells.push({ area, period, qualifiers: point, basis: result.basis, inputs: result.inputsAtPoint, state: result.state, values: result.values,
      answers: [...result.conflicts, ...result.withdrawn].flatMap(pair => pair.code ? [pair.code] : []) });
  }
  const history = keptQuestions(fact, context).map(factConflict).find(pair => pair && conflictId(fact,
    pair.sides.map(side => canonicalValue(side.value, rule.compare) ?? side.value)) === id);
  const live = new Map<string, Position>();
  for (const value of normalized) {
    const position = positionFor(fact, value, scope.area, [...observedClaims.values()]
      .filter(claim => canonicalBytes(canonicalValue(claim.value, rule.compare)) === canonicalBytes(value)));
    if (position.claims.length) live.set(position.id, position);
  }
  const pair = comparePair(fact, normalized, scope.area, live, history);
  const citations = [...observedClaims.values()].flatMap(claim => claim.citations).concat(earlier.flatMap(question => question.citations));
  return questionFor(pair, rule, context.scopeRef, scope, cells, citations);
}
