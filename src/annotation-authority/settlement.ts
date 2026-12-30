import type { Answer } from "./decisions.js";
import { compareIds, type Conflict } from "./positions.js";
import { BOTH_HOLD_REASONS, type ClaimKind } from "./profile.js";
import { makeQuestion } from "./questions.js";
import { areaAncestors, type Area, type Grant } from "./scope.js";

type References = readonly [readonly Grant[], readonly Grant[]];
type Attack = readonly [string, string];

function delegates(parent: Grant, child: Grant, grants: readonly Grant[]): boolean {
  const seen = new Set([child.id]);
  let current: Grant | undefined = child;
  while (current?.via && !seen.has(current.via)) {
    if (current.via === parent.id) return true;
    seen.add(current.via);
    current = grants.find(grant => grant.id === current?.via);
  }
  return false;
}

export function referenceOutcome(references: References, rule: ClaimKind["between_references"],
  areas: readonly Area[], grants: readonly Grant[]): 0 | 1 | null {
  const [left, right] = references;
  if (!left.length || !right.length) return left.length ? 0 : right.length ? 1 : null;
  if (rule === "none") return null;
  const ranks = new Set<number>();
  for (const a of left) {
    for (const b of right) {
      const pair = new Set<number>();
      if (rule === "delegator") {
        if (delegates(a, b, grants)) pair.add(0);
        if (delegates(b, a, grants)) pair.add(1);
      } else if (a.area !== b.area) {
        if (areaAncestors(areas, a.area).includes(b.area)) pair.add(rule === "narrowest" ? 0 : 1);
        if (areaAncestors(areas, b.area).includes(a.area)) pair.add(rule === "narrowest" ? 1 : 0);
      }
      if (pair.size !== 1) return null;
      for (const winner of pair) ranks.add(winner);
    }
  }
  return ranks.size === 1 ? [...ranks][0] as 0 | 1 : null;
}

export function conflictQuestion(conflict: Conflict, rule: ClaimKind, scopeRef: string,
  references: References, live: readonly [boolean, boolean] = [true, true], area = conflict.area) {
  const positions = conflict.sides.map(side => side.id);
  return makeQuestion({
    kind: "conflict", scopeRef, key: area === conflict.area ? positions : [...positions, area],
    about: conflict.sides[0].kind, area,
    inputs: { rule, referenceGrants: references.map(side => [...side].sort(compareIds)), live },
    answers: [...positions.map(id => `prevails/${id}`), ...BOTH_HOLD_REASONS.map(reason => `both-hold/${reason}`), "none-holds"],
    evidence: conflict, citations: conflict.sides.flatMap(side => side.claims.flatMap(claim => claim.citations)),
  });
}

export function pairOutcome(conflict: Conflict, answer: Answer, ruleWinner: 0 | 1 | null) {
  const computed = ruleWinner === null ? null : `prevails/${conflict.sides[ruleWinner].id}`;
  if (answer.state === "decided") return { code: answer.code, computed: false };
  if (answer.state === "awaiting-decision" && answer.because === "refused"
    || answer.state === "reopened" && answer.previous !== computed) return { code: null, computed: false };
  return { code: computed, computed: computed !== null };
}

export function positionAttacks(conflict: Conflict, code: string | null): Attack[] {
  const [a, b] = conflict.sides.map(side => side.id) as [string, string];
  if (code === `prevails/${a}`) return [[a, b]];
  if (code === `prevails/${b}`) return [[b, a]];
  if (code === "none-holds") return [[a, a], [b, b]];
  if (code?.startsWith("both-hold/")) return [];
  return [[a, b], [b, a]];
}

export function groundedOutcome(positions: readonly string[], attacks: readonly Attack[],
  excluded: readonly string[] = []) {
  const attackers = new Map(positions.map(id => [id, new Set<string>()]));
  for (const [a, b] of attacks) attackers.get(b)?.add(a);
  const accepted = new Set<string>();
  const defeated = new Set(excluded);
  for (;;) {
    const next = positions.filter(id => !accepted.has(id) && !defeated.has(id)
      && [...(attackers.get(id) ?? [])].every(attacker => defeated.has(attacker)));
    if (!next.length) return { accepted: [...accepted].sort(), defeated };
    const standing = new Set(next);
    for (const id of next) accepted.add(id);
    for (const [a, b] of attacks) if (standing.has(a)) defeated.add(b);
  }
}

export function groundedPositions(positions: readonly string[], attacks: readonly Attack[]): string[] {
  return groundedOutcome(positions, attacks).accepted;
}
