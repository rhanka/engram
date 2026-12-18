import type { Member, ReviewedResult, ReviewPair } from "./review.js";
import { blocked } from "./review-bands.js";
import { need, type ArchivedOntology, type InventoryPin } from "./archive-types.js";
import { byText, rows, safeText, unique } from "./archive-validation.js";

type Alignment = readonly [Member, Member];
const compareMember = (a: Member, b: Member): number => byText(a[0], b[0]) || byText(a[1], b[1]);

function sourceMember(member: Member, sources: ReadonlySet<string>): void {
  need(rows(member).length === 2);
  need(sources.has(member[0]));
  need(safeText(member[1]));
}

export function archiveAliases(value: unknown, pins: readonly InventoryPin[]): ArchivedOntology["aliases"] {
  const sources = new Set(pins.map(pin => pin.source));
  const groups = rows(value) as Member[][];
  const seen: string[] = [];
  for (const group of groups) {
    need(rows(group).length >= 2);
    for (const member of group) {
      sourceMember(member, sources);
      seen.push(JSON.stringify(member));
    }
    group.sort(compareMember);
  }
  unique(seen);
  return groups.sort((a, b) => compareMember(a[0]!, b[0]!));
}

export function archiveLinkAlignments(value: unknown, pins: readonly InventoryPin[]): Alignment[] {
  const sources = new Set(pins.map(pin => pin.source));
  const groups = rows(value) as [Member, Member][];
  for (const group of groups) {
    need(rows(group).length === 2);
    for (const member of group) sourceMember(member, sources);
    need(group[0][0] !== group[1][0]);
    group.sort(compareMember);
  }
  unique(groups.map(group => JSON.stringify(group)));
  return groups.sort((a, b) => compareMember(a[0], b[0]) || compareMember(a[1], b[1]));
}

/** Accepted links are direct correspondences. Shared members never imply another pair. */
export function selectLinkAlignments(
  review: ReviewedResult, pairs: readonly ReviewPair[], sources: ReadonlySet<string>,
): Alignment[] {
  const accepted = new Set(review.pairs
    .filter(row => row.kind === "link" && row.status === "accepted" && !blocked(row.evidence))
    .map(row => row.pairId));
  const selected = new Map<string, Alignment>();
  for (const { candidate, sources: [left, right] } of pairs) {
    if (!accepted.has(candidate.pairId) || !sources.has(left) || !sources.has(right)) continue;
    const members: [Member, Member] = [[left, candidate.left], [right, candidate.right]];
    members.sort(compareMember);
    selected.set(JSON.stringify(members), members);
  }
  return [...selected.values()];
}
