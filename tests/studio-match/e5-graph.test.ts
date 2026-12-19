import { expect, it } from "vitest";
import {
  buildEvolutionGraph, EVOLUTION_SCHEMA, nodeDigest, replayEvolutionGraph, type EvolutionGraph,
} from "../../src/studio-match/evolution.js";
import { baseOntology, canonicalJson, evoRefused, hashJson, state } from "./e5-fixtures.js";

function chainGraph() {
  const s1 = state("v1", baseOntology("v1", 1, "B0"));
  const s2 = state("v2", baseOntology("v2", 2, "B1"));
  const s3Base = baseOntology("v3", 2, "B1");
  const s3Ont = { ...s3Base, entities: [{ ...s3Base.entities[0]!, fields: { tier: 3 } }, ...s3Base.entities.slice(1)] };
  const s3 = state("v3", s3Ont);
  const graph = buildEvolutionGraph({
    root: "v1", head: "v3", states: [s3, s1, s2], checkpoints: ["v3", "v1"],
    transitions: [
      { parent: "v2", child: "v3" },
      { parent: "v1", child: "v2", hints: { parentLineage: { entities: { B0: "lin-B" } }, childLineage: { entities: { B1: "lin-B" } } } },
    ],
  });
  return { s1, s2, s3, graph };
}

it("builds a deterministic graph and replays from root to head byte-identically", () => {
  const { s1, s2, s3, graph } = chainGraph();
  expect(graph.schema).toBe(EVOLUTION_SCHEMA);
  expect(graph.nodes.map(n => [n.id, n.hash])).toEqual([
    ["v1", hashJson(s1.ontology)], ["v2", hashJson(s2.ontology)], ["v3", hashJson(s3.ontology)],
  ]);
  expect(graph.checkpoints).toEqual(["v1", "v3"]);
  expect(graph.edges.map(e => [e.parent, e.child])).toEqual([["v1", "v2"], ["v2", "v3"]]);
  const replayed = replayEvolutionGraph(graph);
  expect(replayed.headHash).toBe(hashJson(s3.ontology));
  expect(canonicalJson(replayed.head)).toBe(canonicalJson(s3.ontology));
  expect(canonicalJson(replayed.states.v2)).toBe(canonicalJson(s2.ontology));
});

it("supports single-node graphs and diamond DAGs with identical canonical bytes", () => {
  const s1 = state("v1", baseOntology("v1", 1, "B1"));
  const single = buildEvolutionGraph({ root: "v1", head: "v1", states: [s1], transitions: [] });
  expect(single.edges).toEqual([]);
  expect(canonicalJson(replayEvolutionGraph(single).head)).toBe(canonicalJson(s1.ontology));

  const s2a = state("v2a", baseOntology("v1", 2, "B1"), "v1");
  const s2bOnt = baseOntology("v1", 1, "B1"); s2bOnt.entities[0]!.label = "Alt";
  const s2b = state("v2b", s2bOnt, "v1");
  const s3Ont = baseOntology("v1", 2, "B1"); s3Ont.entities[0]!.label = "Alt";
  const s3 = state("v3", s3Ont, "v1");
  const dag = buildEvolutionGraph({
    root: "v1", head: "v3", states: [s1, s2a, s2b, s3],
    transitions: [
      { parent: "v1", child: "v2a" }, { parent: "v1", child: "v2b" },
      { parent: "v2a", child: "v3" }, { parent: "v2b", child: "v3" },
    ],
  });
  expect(canonicalJson(replayEvolutionGraph(dag).head)).toBe(canonicalJson(s3.ontology));
});

it("refuses wrong parent hash, wrong child hash and replay mismatches with closed codes", () => {
  const { graph } = chainGraph();
  const bad = "0".repeat(64);
  const wrongEdgeParent: EvolutionGraph = {
    ...graph, edges: [{ ...graph.edges[0]!, parentHash: bad }, graph.edges[1]!],
  };
  evoRefused(() => replayEvolutionGraph(wrongEdgeParent), "integrity_failure", "wrong_parent_hash", {
    edge: ["v1", "v2"], expected: graph.nodes[0]!.hash, actual: bad,
  });

  const wrongRootNode: EvolutionGraph = {
    ...graph, nodes: [{ ...graph.nodes[0]!, hash: bad }, graph.nodes[1]!, graph.nodes[2]!],
    edges: [{ ...graph.edges[0]!, parentHash: bad }, graph.edges[1]!],
  };
  evoRefused(() => replayEvolutionGraph(wrongRootNode), "integrity_failure", "wrong_parent_hash", {
    node: "v1", expected: bad, actual: graph.nodes[0]!.hash,
  });

  const wrongEdgeChild: EvolutionGraph = {
    ...graph, edges: [{ ...graph.edges[0]!, childHash: bad }, graph.edges[1]!],
  };
  evoRefused(() => replayEvolutionGraph(wrongEdgeChild), "integrity_failure", "wrong_child_hash", {
    edge: ["v1", "v2"], expected: graph.nodes[1]!.hash, actual: bad,
  });

  const wrongNodeChild: EvolutionGraph = {
    ...graph, nodes: [graph.nodes[0]!, { ...graph.nodes[1]!, hash: bad }, graph.nodes[2]!],
  };
  evoRefused(() => replayEvolutionGraph(wrongNodeChild), "integrity_failure", "wrong_child_hash", {
    edge: ["v1", "v2"], expected: bad, actual: graph.nodes[1]!.hash,
  });

  const s2SameRev = state("v2", baseOntology("v1", 2, "B1"), "v1");
  const s3SameRev = state("v3", baseOntology("v1", 3, "B1"), "v1");
  const sameRevGraph = buildEvolutionGraph({
    root: "v1", head: "v3",
    states: [state("v1", baseOntology("v1", 1, "B1"), "v1"), s2SameRev, s3SameRev],
    transitions: [{ parent: "v1", child: "v2" }, { parent: "v2", child: "v3" }],
  });
  const droppedChanges: EvolutionGraph = {
    ...sameRevGraph, edges: [sameRevGraph.edges[0]!, { ...sameRevGraph.edges[1]!, changes: [] }],
  };
  evoRefused(() => replayEvolutionGraph(droppedChanges), "integrity_failure", "replay_mismatch", {
    edge: ["v2", "v3"], expected: sameRevGraph.nodes[2]!.hash, actual: sameRevGraph.nodes[1]!.hash,
  });

  const droppedAcrossRev: EvolutionGraph = {
    ...graph, edges: [graph.edges[0]!, { ...graph.edges[1]!, changes: [] }],
  };
  evoRefused(() => replayEvolutionGraph(droppedAcrossRev), "integrity_failure", "replay_mismatch", { edge: ["v2", "v3"] });

  const badBefore: EvolutionGraph = {
    ...graph,
    edges: [graph.edges[0]!, {
      ...graph.edges[1]!,
      changes: [{ kind: "field_edit", target: "entity", id: "B1", before: { fields: { tier: 99 } }, after: { fields: { tier: 3 } } }],
    }],
  };
  evoRefused(() => replayEvolutionGraph(badBefore), "integrity_failure", "replay_mismatch", { edge: ["v2", "v3"] });
});

it("refuses cycles, disconnected nodes, unknown nodes and unsupported schemas", () => {
  const { s1, s2, graph } = chainGraph();
  evoRefused(() => buildEvolutionGraph({
    root: "v1", head: "v1", states: [s1], transitions: [{ parent: "v1", child: "v1" }],
  }), "integrity_failure", "cycle_detected", { cycle: ["v1"] });

  evoRefused(() => buildEvolutionGraph({
    root: "v1", head: "v2", states: [s1, s2],
    transitions: [{ parent: "v1", child: "v2" }, { parent: "v2", child: "v1" }],
  }), "integrity_failure", "cycle_detected", { cycle: ["v1", "v2"] });

  const cyclicReplay: EvolutionGraph = {
    ...graph, edges: [...graph.edges, {
      parent: "v3", child: "v2", parentHash: graph.nodes[2]!.hash, childHash: graph.nodes[1]!.hash,
      parentDigest: nodeDigest(graph.nodes[2]!), childDigest: nodeDigest(graph.nodes[1]!), changes: [],
    }],
  };
  evoRefused(() => replayEvolutionGraph(cyclicReplay), "integrity_failure", "cycle_detected", { cycle: ["v2", "v3"] });

  const orphan: EvolutionGraph = {
    ...graph, nodes: [...graph.nodes, { ...graph.nodes[0]!, id: "v9" }],
  };
  evoRefused(() => replayEvolutionGraph(orphan), "integrity_failure", "disconnected_graph", { missing: ["v9"] });

  evoRefused(() => replayEvolutionGraph({ ...graph, head: "missing" }),
    "integrity_failure", "unknown_node", { missing: ["missing"] });
  evoRefused(() => replayEvolutionGraph({ ...graph, checkpoints: ["missing"] }),
    "integrity_failure", "unknown_node", { missing: ["missing"] });
  evoRefused(() => replayEvolutionGraph({ ...graph, schema: "studio.evolution-graph/2" as never }),
    "unsupported_version", "unsupported_schema");
});
