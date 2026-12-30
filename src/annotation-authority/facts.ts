import type { Claim } from "./claims.js";
import { reduceEntries } from "../annotation-trust/reduce.js";
import type { Entry } from "../annotation-trust/types.js";
import { readAuthorityAnswer } from "./decisions.js";
import type { AuthorityRecord } from "./journal-format.js";
import { framesFor } from "./journal.js";
import { comparePositions, formPositions, type Conflict, type Position } from "./positions.js";
import type { AnnotationAuthorityProfile } from "./profile.js";
import { streamKey, type Question } from "./questions.js";
import { rankQuestion, rankSource } from "./ranks.js";
import { areaAncestors, containsDay, day } from "./scope.js";
import { conflictQuestion, groundedOutcome, pairOutcome, positionAttacks, referenceOutcome } from "./settlement.js";
import type { AuthorityTables } from "./tables.js";

export type FactContext = {
  profile: AnnotationAuthorityProfile; tables: AuthorityTables; claims: readonly Claim[];
  scopeRef: string; records: readonly AuthorityRecord[];
};
export type FactAt = { subject: string; kind: string; area: string; date: string };
export type FactState = "none" | "uncontested" | "settled-by-rule" | "decided" | "awaiting-decision" | "reopened";

export function readQuestion(question: Question, context: Pick<FactContext, "records" | "tables">, date: string) {
  return readAuthorityAnswer(question, framesFor(question.stream, context.records), context.tables.snapshot, date);
}

export function historicalConflicts(records: readonly AuthorityRecord[], scopeRef: string): Conflict[] {
  const pairs = new Map<string, Conflict>();
  for (const record of records) {
    if (record.kind !== "act" || record.frame.question?.kind !== "conflict"
      || record.frame.question.stream.scopeRef !== scopeRef) continue;
    const evidence = record.frame.question.evidence as Conflict | null;
    if (evidence?.sides?.[0]) pairs.set(evidence.id, evidence);
  }
  return [...pairs.values()];
}

export function readAnnotationFact(at: FactAt, context: FactContext) {
  const { claims, profile, tables, scopeRef, records } = context;
  const rule = Object.hasOwn(profile.claim_kinds, at.kind) ? profile.claim_kinds[at.kind] : undefined;
  if (!rule || !day(at.date)) throw new Error("Supply a declared claim kind and an ISO day");
  const areas = tables.snapshot.areas;
  const ancestors = areaAncestors(areas, at.area);
  const matching = claims.filter(claim => claim.subject === at.subject && claim.kind === at.kind);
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
  const rankAt = (source: string, area: string) =>
    rankSource({ source, date: at.date, area, kind: at.kind, tables }, grant => {
      const answer = readQuestion(rankQuestion(grant, scopeRef), context, at.date);
      return answer.state === "decided" ? answer.code : null;
    });
  const ranks = Object.fromEntries([...new Set(matching.map(claim => claim.source))].sort()
    .map(source => [source, rankAt(source, at.area)]));
  const omitted: Array<{ claim: Claim; cause: string }> = [];
  const positions = all.flatMap(position => {
    const live = position.claims.filter(claim => {
      if (!ancestors.includes(position.area) || !containsDay(position.period, at.date)) return false;
      const cause = claim.replacedFrom && at.date >= claim.replacedFrom ? "replaced-edition"
        : ranks[claim.source]?.rank === "excluded" ? "excluded-source"
        : rejected.has(claim.id) ? "base-rejected" : null;
      if (cause) omitted.push({ claim, cause });
      return cause === null;
    });
    return live.length ? [{ ...position, claims: live }] : [];
  });

  const references = (position: Position) => [...new Map(position.claims.flatMap(claim =>
    ranks[claim.source]?.rank === "reference" ? ranks[claim.source]!.grants.map(grant => [grant.id, grant] as const) : [],
  )).values()];
  const questionsByConflict = new Map<string, Set<string>>();
  for (const record of records) {
    const question = record.kind === "question" ? record.question : record.kind === "act" ? record.frame.question : undefined;
    if (question?.kind !== "conflict" || question.stream.scopeRef !== scopeRef) continue;
    const id = (question.evidence as Conflict | null)?.id;
    if (!id) continue;
    const areas = questionsByConflict.get(id) ?? new Set<string>();
    areas.add(question.area);
    questionsByConflict.set(id, areas);
  }
  const questionArea = (conflict: Conflict) => {
    const narrower = ancestors.slice(0, ancestors.indexOf(conflict.area));
    if (!narrower.length) return conflict.area;
    const known = questionsByConflict.get(conflict.id);
    const local = new Set(conflict.sides.flatMap(side => side.claims.flatMap(claim => {
      const selected = ranks[claim.source];
      const grantArea = selected?.grants[0]?.area;
      if (!grantArea || !narrower.includes(grantArea)) return [];
      const inherited = rankAt(claim.source, conflict.area);
      return selected.rank === "reference" || selected.rank === "excluded"
        || inherited.rank === "reference" || inherited.rank === "excluded" ? [grantArea] : [];
    })));
    return narrower.find(area => local.has(area) || known?.has(area)) ?? conflict.area;
  };
  const questionFor = (conflict: Conflict, backing: Parameters<typeof conflictQuestion>[3],
    live?: readonly [boolean, boolean]) => {
    const area = questionArea(conflict);
    const scoped = conflictQuestion(conflict, rule, scopeRef, backing, live, area);
    if (area === conflict.area || framesFor(scoped.stream, records).length) return scoped;
    // Early journals used the pair alone even when the grants came from a child area.
    const legacy = conflictQuestion(conflict, rule, scopeRef, backing, live);
    return framesFor(legacy.stream, records).some(frame => frame.entry.actor.kind === "human"
      && frame.entry.subjectVersion === legacy.subjectVersion) ? legacy : scoped;
  };
  const conflicts = positions.flatMap((a, index) => positions.slice(index + 1).flatMap(b => {
    const pair = comparePositions(a, b, areas);
    return pair ? [pair] : [];
  }));
  const resolved = conflicts.map(pair => {
    const backing = pair.sides.map(references) as [ReturnType<typeof references>, ReturnType<typeof references>];
    const conflict = backing.every(side => side.length) ? { ...pair, types: [...pair.types, "authority" as const] } : pair;
    const question = questionFor(conflict, backing);
    const answer = readQuestion(question, context, at.date);
    return { conflict, question, answer, references: backing, ...pairOutcome(conflict, answer,
      referenceOutcome(backing, rule.between_references, areas, tables.grants)) };
  });

  const currentStreams = new Set(resolved.map(pair => streamKey(pair.question.stream)));
  const byId = new Map(positions.map(position => [position.id, position]));
  const withdrawn = historicalConflicts(records, scopeRef).flatMap(pair => {
    if (pair.sides[0].subject !== at.subject || pair.sides[0].kind !== at.kind) return [];
    const [a, b] = pair.sides.map(side => byId.get(side.id));
    if (Boolean(a) === Boolean(b) || !ancestors.includes(pair.area)
      || !pair.sides.every(side => containsDay(side.period, at.date))) return [];
    const backing = [a ? references(a) : [], b ? references(b) : []] as const;
    const question = questionFor(pair, backing, [!!a, !!b]);
    if (currentStreams.has(streamKey(question.stream))) return [];
    const answer = readQuestion(question, context, at.date);
    const remaining = (a ?? b)!;
    if (answer.state === "awaiting-decision" && answer.because !== "refused") return [];
    if (answer.state === "reopened" && (answer.previous.startsWith("both-hold/")
      || answer.previous === `prevails/${remaining.id}`)) return [];
    return [{ question, answer, remaining: remaining.id }];
  });
  const excluded = [
    ...resolved.flatMap(pair => pair.code === "none-holds" ? pair.conflict.sides.map(side => side.id) : []),
    ...withdrawn.flatMap(({ answer, remaining }) => answer.state === "decided"
      && (answer.code === "none-holds" || answer.code.startsWith("prevails/") && answer.code !== `prevails/${remaining}`)
      ? [remaining] : []),
  ];
  const attacks = resolved.flatMap(pair => pair.code === "none-holds" ? [] : positionAttacks(pair.conflict, pair.code));
  for (const pair of withdrawn) {
    if (pair.answer.state !== "decided") attacks.push([pair.remaining, pair.remaining]);
  }
  const grounded = groundedOutcome(positions.map(position => position.id), attacks, excluded);
  const standing = new Set(grounded.accepted);
  const open = resolved.filter(pair => pair.code === null && pair.conflict.sides.every(side => !grounded.defeated.has(side.id)));
  const reopened = withdrawn.some(pair => pair.answer.state === "reopened") || open.some(pair => pair.answer.state === "reopened");
  const withdrawnDecided = withdrawn.some(pair => pair.answer.state === "decided");
  const decided = withdrawnDecided || resolved.some(pair => !pair.computed && pair.code !== null);
  const state: FactState = !positions.length ? "none"
    : reopened ? "reopened"
    : open.length || withdrawn.some(pair => pair.answer.state === "awaiting-decision" && !grounded.defeated.has(pair.remaining))
      || !standing.size && !withdrawnDecided && !resolved.some(pair => pair.code === "none-holds") ? "awaiting-decision"
    : decided ? "decided"
    : resolved.length ? "settled-by-rule" : "uncontested";
  const values = state === "awaiting-decision" || state === "reopened" ? []
    : positions.filter(position => standing.has(position.id)).map(position => position.value);
  return { ...at, state, values, positions, ranks, incomplete, omitted,
    conflicts: resolved.map(pair => ({ ...pair, pending: open.includes(pair) })), withdrawn };
}
