/**
 * Node-only cross-source proposals. Reconciliation and grounding import Node modules.
 * Pair IDs use Buffer for canonical UTF-8 ordering and Node SHA-256. The browser
 * canonical entry only serves precomputed constants, so runtime IDs need a host.
 * Each side has one ID namespace per kind, shared by native and owner keys.
 * Duplicate spellings within a kind are refused so endpoint lookup is unambiguous.
 *
 * Reconciliation's buildLexicalBlockingIndex caps fuzzy variants within one
 * inventory and leaves exact terms uncapped. Here two independent inventories
 * map local classes to common keys. We cap both whole terms and individual tokens
 * by combined distinct row count, reporting only blocks shared across sides.
 *
 * Pair expansion costs O(sum |xs|·|ys|) over the two buckets for each key.
 * Charge whole products before filtering or deduplication. Native entities and
 * links go first, followed by terms, tokens, neighbours and outgoing links per
 * matched source. A block exceeding a cap or the remaining pairBudget is
 * skipped in full. Its size counts towards skipped.pairs even if other blocks
 * cover the same pairs. Downstream blocks use only the surviving proposals.
 */
import { DEFAULT_FUZZY_BUCKET_MAX, DEFAULT_STRUCTURAL_TIER_CONFIG } from "../ontology-reconciliation.js";
import { entities, links, native, PairBudget, type Blocks } from "./blocks.js";
import { pairId, validateAndOrder } from "./identity.js";
import type { BlockingResult, Candidate, Inventory, Policy } from "./types.js";

export type { BlockingResult, Candidate, Entity, Inventory, Link, Policy, Reason } from "./types.js";
export { MatchRefusal, type MatchRefusalReason } from "./identity.js";

/** Native continuity survives a changed label, type or endpoint. */
export function blockCandidates(left: Inventory, right: Inventory, policy: Policy): BlockingResult {
  const limits = {
    termMax: policy?.termMax ?? 100,
    tokenMax: policy?.tokenMax ?? DEFAULT_FUZZY_BUCKET_MAX,
    hubMax: policy?.hubMax ?? DEFAULT_STRUCTURAL_TIER_CONFIG.hubDegreeMax,
    pairBudget: policy?.pairBudget ?? 100_000,
  };
  const [a, b] = validateAndOrder(left, right, policy, Object.values(limits));
  const result: BlockingResult = {
    pairs: [], limits,
    skipped: { missing_type: 0, missing_predicate: 0, term_limit: 0, token_limit: 0, hub_limit: 0,
      budget_limit: 0, pairs: 0 },
  };
  const budget = new PairBudget(result);
  const entityPairs: Blocks = new Map(), linkPairs: Blocks = new Map();
  if (a.domain === b.domain && a.namespace === b.namespace) {
    native(a.entities, b.entities, entityPairs, budget);
    native(a.links, b.links, linkPairs, budget);
  }
  entities(a, b, entityPairs, budget, policy.neighbours === true);
  links(a, b, entityPairs, linkPairs, budget);

  function collect(kind: Candidate["kind"], blocks: Blocks) {
    const field = kind === "entity" ? "entities" : "links";
    const xs = new Map(a[field].map(row => [row.id, row] as const));
    const ys = new Map(b[field].map(row => [row.id, row] as const));
    for (const [x, targets] of blocks) for (const [y, reasons] of targets) {
      result.pairs.push({ kind, left: a === left ? x : y, right: a === left ? y : x, reasons: [...reasons].sort(),
        pairId: pairId(policy.scope, kind, a, b, xs.get(x)!, ys.get(y)!) });
    }
  }
  collect("entity", entityPairs);
  collect("link", linkPairs);
  result.pairs.sort((x, y) => x.pairId < y.pairId ? -1 : x.pairId > y.pairId ? 1 : 0);
  return result;
}
