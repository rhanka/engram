import { expect } from "vitest";
import { LinkedRefusal } from "../../src/retrieval/linked/index.js";
export const signal = new AbortController().signal;
export const meta = { id: "catalogue", modelId: "roster", label: "Roster", revision: "001", display: {} };
export const proof = { graphHash: "G", profileHash: "P", graphSignature: "S", groundingSignature: "T" };
export const citation = { source_file: "private.txt", quote: "Ada" };
const nodes = [{ id: "a", label: "Ada", node_type: "Person", community: 0, description: "inline",
  citations: [citation], citation_count: 2 }, { id: "b", label: "Bea" }];
const edge = { id: "r", source: "a", target: "b", relation_type: "reports", confidence: "EXTRACTED" };
const row = { id: "pair", candidate_id: "a", canonical_id: "b", status: "candidate", score: 0.7, tier: "exact",
  reasons: ["alias"], evidence_refs: ["e"], shared_terms: ["name"], proposed_patch_operation: "accept_match",
  score_breakdown: { shared_neighbours: 2 }, structural_basis: { shared_relation_types: ["out:reports"] } };
export const bundle = {
  scene: { nodes: [{ id: "a", label: "Ada", type: "Person", shape: "circle", group: "X", weight: 1,
    x: 2, y: 3, fx: 2, fy: 3, t: 1, t_end: 5 }, { id: "b", label: "Bea", shape: "circle", weight: 1 }],
    edges: [{ ...edge }], multigraph: true, layout_id: "grid", layout_dims: 2, snapshot_id: "seed", communityColors: {} },
  graph: { nodes, links: [edge] },
  entities: { a: { id: "a", description: { status: "generated", description: "sidecar", provisional: true },
    citations: { count: 2, citations: [citation, { ...citation, quote: "Second" }] } } },
  reconciliation: { schema: "engram_ontology_reconciliation_candidates_response_v1", graph_hash: "G",
    profile_hash: "P", generated_at: "now", stale: false, total: 1, offset: 0, limit: 50, items: [row] },
};
const top = { nodeId: "a", label: "Ada", score: 2, rank: 1, quote: "Ada", specificity: 2, ppr: 0.1, community: 0 };
export const answer = { question: "Who?", top, entities: [top], mode: "offline", answer: null, refused: false,
  seeds: [{ label: "Ada" }], communities: [{ label: "Group" }], graphSignature: "S", groundingSignature: "T" };
export async function rejects(call, code = "invalid_input") {
  const e = await Promise.resolve().then(call).catch(x => x);
  expect(e).toBeInstanceOf(LinkedRefusal);
  expect(e.code).toBe(code);
}
