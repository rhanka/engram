import { DEFAULT_FUZZY_BUCKET_MAX, DEFAULT_STRUCTURAL_TIER_CONFIG } from "../ontology-reconciliation.js";
import { entities, links, native, type Blocks } from "./blocks.js";
import { pairId, validate } from "./identity.js";
import type { BlockingResult, Candidate, Inventory, Policy } from "./types.js";

export type { BlockingResult, Candidate, Entity, Inventory, Link, Policy, Reason } from "./types.js";
export { MatchRefusal, type MatchRefusalReason } from "./identity.js";

/** Cross-source proposals only. Native continuity survives a changed label, type or endpoint. */
export function blockCandidates(a: Inventory, b: Inventory, policy: Policy): BlockingResult {
  const limits = {
    tokenMax: policy.tokenMax ?? DEFAULT_FUZZY_BUCKET_MAX,
    hubMax: policy.hubMax ?? DEFAULT_STRUCTURAL_TIER_CONFIG.hubDegreeMax,
  };
  validate(a, b, policy, Object.values(limits));
  const result: BlockingResult = {
    pairs: [], limits,
    skipped: { missing_type: 0, missing_predicate: 0, token_limit: 0, hub_limit: 0 },
  };
  const entityPairs: Blocks = new Map(), linkPairs: Blocks = new Map();
  if (a.domain === b.domain && a.namespace === b.namespace) {
    native(a.entities, b.entities, entityPairs);
    native(a.links, b.links, linkPairs);
  }
  entities(a, b, entityPairs, result, policy.neighbours === true);
  links(a, b, entityPairs, linkPairs, result);

  function collect(kind: Candidate["kind"], blocks: Blocks) {
    const field = kind === "entity" ? "entities" : "links";
    const xs = new Map(a[field].map(row => [row.id, row] as const));
    const ys = new Map(b[field].map(row => [row.id, row] as const));
    for (const [left, targets] of blocks) for (const [right, reasons] of targets) {
      result.pairs.push({ kind, left, right, reasons: [...reasons].sort(),
        pairId: pairId(policy.scope, kind, a, b, xs.get(left)!, ys.get(right)!) });
    }
  }
  collect("entity", entityPairs);
  collect("link", linkPairs);
  result.pairs.sort((x, y) => x.pairId < y.pairId ? -1 : x.pairId > y.pairId ? 1 : 0);
  return result;
}
