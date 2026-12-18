import { blockCandidates, type BlockingResult, type Candidate, type Inventory, type Policy } from "./index.js";
import { anchorIndexes, endpointAgreement, neighbourAgreement, neighbourhoods, type ReviewedAnchor } from "./comparison-anchors.js";
import { aliasOverlap, labelSimilarity } from "./comparison-similarity.js";
import { list, nativeMap, record, requireInput } from "./e2-validation.js";
import type { ComparisonVector } from "./scoring.js";
import type { RecordKey } from "./types.js";

export type { ReviewedAnchor } from "./comparison-anchors.js";

export interface PairComparison { candidate: Candidate; vector: ComparisonVector }

function checkInventory(inventory: Inventory) {
  requireInput(record(inventory), "invalid_comparison_input");
  requireInput(list(inventory.entities) && list(inventory.links), "invalid_comparison_input");
  requireInput(nativeMap(inventory.classes) && nativeMap(inventory.predicates), "invalid_comparison_input");
  for (const row of inventory.entities) {
    requireInput(record(row), "invalid_comparison_input");
    requireInput(row.aliases === undefined || list(row.aliases), "invalid_comparison_input");
  }
  for (const row of inventory.links) requireInput(record(row), "invalid_comparison_input");
}

function mappedType(a: ReadonlyMap<string, string>, b: ReadonlyMap<string, string>, x?: string, y?: string) {
  const left = x === undefined ? undefined : a.get(x);
  const right = y === undefined ? undefined : b.get(y);
  return left === undefined || right === undefined ? null : Number(left === right);
}

export function compareCandidates(
  left: Inventory, right: Inventory, policy: Policy, reviewedAnchors: readonly ReviewedAnchor[] = [],
): { blocking: BlockingResult; comparisons: PairComparison[] } {
  checkInventory(left);
  checkInventory(right);
  requireInput(record(policy), "invalid_comparison_input");
  requireInput(policy.neighbours === undefined || typeof policy.neighbours === "boolean", "invalid_comparison_input");
  for (const limit of [policy.termMax, policy.tokenMax, policy.hubMax, policy.pairBudget]) {
    requireInput(limit === undefined || typeof limit === "number", "invalid_comparison_input");
  }
  const blocking = blockCandidates(left, right, policy);
  const anchors = anchorIndexes(left, right, reviewedAnchors);
  const leftContext = neighbourhoods(left, anchors.left), rightContext = neighbourhoods(right, anchors.right);
  const leftEntities = new Map(left.entities.map(row => [row.id, row]));
  const rightEntities = new Map(right.entities.map(row => [row.id, row]));
  const leftLinks = new Map(left.links.map(row => [row.id, row]));
  const rightLinks = new Map(right.links.map(row => [row.id, row]));
  const sameNamespace = left.domain === right.domain && left.namespace === right.namespace;

  function native(x: RecordKey, y: RecordKey): number | null {
    return sameNamespace && !x.ownerKey && !y.ownerKey ? Number(x.id === y.id) : null;
  }

  const comparisons = blocking.pairs.map((candidate): PairComparison => {
    if (candidate.kind === "link") {
      const x = leftLinks.get(candidate.left)!, y = rightLinks.get(candidate.right)!;
      return { candidate, vector: {
        label: null, aliases: null, type: mappedType(left.predicates, right.predicates, x.type, y.type),
        nativeId: native(x, y), neighbours: endpointAgreement(x, y, anchors),
      } };
    }
    const x = leftEntities.get(candidate.left)!, y = rightEntities.get(candidate.right)!;
    return { candidate, vector: {
      label: labelSimilarity(x.label, y.label), aliases: aliasOverlap(x.aliases, y.aliases),
      type: mappedType(left.classes, right.classes, x.type, y.type),
      nativeId: native(x, y), neighbours: neighbourAgreement(leftContext.get(x.id), rightContext.get(y.id)),
    } };
  });
  return { blocking, comparisons };
}
