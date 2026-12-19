import { expect, it, vi } from "vitest";
import {
  applyChangeSet, archiveEvolution, buildEvolutionGraph, diffReviewedStates, replayEvolutionGraph,
  type EvolutionChange,
} from "../../src/studio-match/evolution.js";
import { baseOntology, evoRefused, pin, state } from "./e5-fixtures.js";

it("refuses hostile proxies, accessors, symbols, circular refs and malformed states or graphs", () => {
  const s1 = state("v1", baseOntology("v1", 1, "B1"));
  const s2 = state("v2", baseOntology("v1", 2, "B1"), "v1");
  const touch = () => { throw new Error("host code ran"); };
  evoRefused(() => diffReviewedStates(new Proxy(s1, { ownKeys: touch }), s2), "invalid_input", "invalid_state");
  evoRefused(() => diffReviewedStates({ ...s1, get id() { return touch(); } }, s2), "invalid_input", "invalid_state");
  evoRefused(() => diffReviewedStates({ ...s1, [Symbol("k")]: 1 } as never, s2), "invalid_input", "invalid_state");
  const cyc: Record<string, unknown> = { ...s1 }; cyc.self = cyc;
  evoRefused(() => diffReviewedStates(cyc as never, s2), "invalid_input", "invalid_state");
  evoRefused(() => diffReviewedStates(null as never, s2), "invalid_input", "invalid_state");
  evoRefused(() => diffReviewedStates({ ...s1, id: "" }, s2), "invalid_input", "invalid_state");
  evoRefused(() => diffReviewedStates({ ...s1, decisionDigest: "bad" }, s2), "invalid_input", "invalid_state");
  evoRefused(() => diffReviewedStates({ ...s1, inventories: "bad" as never }, s2), "invalid_input", "invalid_state");
  evoRefused(() => diffReviewedStates({ ...s1, ontology: { ...s1.ontology, profile: "" } }, s2), "invalid_input", "invalid_state");

  const valid = buildEvolutionGraph({ root: "v1", head: "v1", states: [s1], transitions: [] });
  evoRefused(() => replayEvolutionGraph({ ...valid, [Symbol("hidden")]: true } as never), "invalid_input", "invalid_graph");
  evoRefused(() => buildEvolutionGraph({ root: "v1", head: "v1", states: [s1], transitions: [], extra: 1 } as never),
    "invalid_input", "invalid_graph");
  evoRefused(() => buildEvolutionGraph({ root: "", head: "v1", states: [s1], transitions: [] }), "invalid_input", "invalid_graph");
  evoRefused(() => buildEvolutionGraph({ root: "v1", head: "", states: [s1], transitions: [] }), "invalid_input", "invalid_graph");
  evoRefused(() => buildEvolutionGraph({ root: "v1", head: "v1", states: [], transitions: [] }), "invalid_input", "invalid_graph");
  evoRefused(() => buildEvolutionGraph({ root: "v1", head: "v1", states: [s1, s1], transitions: [] }), "invalid_input", "invalid_graph");
  evoRefused(() => buildEvolutionGraph({ root: "v1", head: "v1", states: [s1], transitions: "bad" as never }), "invalid_input", "invalid_graph");
  evoRefused(() => buildEvolutionGraph({ root: "v1", head: "v1", states: [s1], transitions: [], checkpoints: "bad" as never }), "invalid_input", "invalid_graph");
  evoRefused(() => buildEvolutionGraph({ root: "v1", head: "v1", states: [s1], transitions: [], checkpoints: [""] }), "invalid_input", "invalid_graph");
  evoRefused(() => buildEvolutionGraph({ root: "v1", head: "v1", states: [s1], transitions: [], checkpoints: ["v1", "v1"] }), "invalid_input", "invalid_graph");
  evoRefused(() => buildEvolutionGraph({ root: "v1", head: "v2", states: [s1, s2], transitions: [{ parent: "v1", child: "v2", extra: 1 } as never] }), "invalid_input", "invalid_graph");
  evoRefused(() => buildEvolutionGraph({ root: "v1", head: "v2", states: [s1, s2], transitions: [{ parent: "", child: "v2" }] }), "invalid_input", "invalid_graph");
  evoRefused(() => buildEvolutionGraph({ root: "v1", head: "v2", states: [s1, s2], transitions: [{ parent: "v1", child: "v2" }, { parent: "v1", child: "v2" }] }), "invalid_input", "invalid_graph");
  evoRefused(() => archiveEvolution("see:/etc/passwd", valid), "invalid_input", "invalid_graph");
});

it("refuses malformed lineage, split and merge hints with structured detail", () => {
  const s1 = state("v1", baseOntology("v1", 1, "B1"));
  const s2 = state("v2", baseOntology("v1", 2, "B1"), "v1");
  const badLin = (hints: unknown, detail?: { missing?: string[]; conflicts?: string[] }) =>
    evoRefused(() => diffReviewedStates(s1, s2, hints as never), "invalid_input", "invalid_lineage", detail);

  badLin({ extra: 1 });
  badLin({ parentLineage: { extra: 1 } });
  badLin({ parentLineage: { entities: [] } });
  badLin({ parentLineage: { entities: { missing: "lin" } } }, { missing: ["missing"] });
  badLin({ childLineage: { entities: { missing: "lin" } } }, { missing: ["missing"] });
  badLin({ parentLineage: { entities: { B1: "/etc/passwd" } } });
  badLin({ splits: {} });
  badLin({ splits: [{ target: "entity", from: "B1", to: ["B1", "D1"], extra: 1 }] });
  badLin({ splits: [{ target: "class", from: "R2", to: ["R3", "R8"] }] });
  badLin({ splits: [{ target: "entity", from: "missing", to: ["B1", "D1"] }] }, { missing: ["missing"] });
  badLin({ splits: [{ target: "entity", from: "", to: ["B1", "D1"] }] }, { missing: [] });
  badLin({ splits: [{ target: "entity", from: "B1", to: ["B1"] }] });
  badLin({ splits: [{ target: "entity", from: "B1", to: ["B1", "missing"] }] }, { missing: ["missing"] });
  badLin({ splits: [{ target: "entity", from: "B1", to: ["B1", ""] }] }, { missing: [] });
  badLin({ splits: [{ target: "entity", from: "B1", to: ["B1", "B1"] }] }, { conflicts: ["B1"] });
  badLin({ splits: [{ target: "entity", from: "B1", to: ["B1", "D1"] }, { target: "entity", from: "B1", to: ["D1", "S1"] }] }, { conflicts: ["B1"] });
  badLin({ splits: [{ target: "entity", from: "B1", to: ["B1", "D1"] }, { target: "entity", from: "D1", to: ["D1", "S1"] }] }, { conflicts: ["D1"] });
  badLin({ merges: {} });
  badLin({ merges: [{ target: "entity", from: ["B1", "D1"], to: "B1", extra: 1 }] });
  badLin({ merges: [{ target: "class", from: ["R2", "R3"], to: "R8" }] });
  badLin({ merges: [{ target: "entity", from: ["B1"], to: "B1" }] });
  badLin({ merges: [{ target: "entity", from: ["B1", "D1"], to: "missing" }] }, { missing: ["missing"] });
  badLin({ merges: [{ target: "entity", from: ["B1", "D1"], to: "" }] }, { missing: [] });
  badLin({ merges: [{ target: "entity", from: ["B1", "D1"], to: "B1" }, { target: "entity", from: ["D1", "S1"], to: "S1" }] }, { conflicts: ["D1"] });
  badLin({ merges: [{ target: "entity", from: ["B1", "D1"], to: "B1" }, { target: "entity", from: ["S1", "D1"], to: "B1" }] }, { conflicts: ["D1"] });
  badLin({ parentLineage: { entities: { B1: "x", D1: "x" } }, childLineage: { entities: { B1: "x", D1: "x" } } }, { conflicts: ["x"] });
  badLin({ parentLineage: { links: { R2: "x", R3: "x" } }, childLineage: { links: { R2: "x", R3: "x" } } }, { conflicts: ["x"] });

  const s3 = state("v3", baseOntology("v3", 1, "B1"));
  const edge = diffReviewedStates(s1, s3);
  expect(applyChangeSet(s1.ontology, edge.changes, s3.inventories, s1.inventories).links[0]!.evidence[0]!.revision).toBe("v3");
});

it("maps unexpected runtime errors in state canonicalization to closed internal_error", () => {
  const s1 = state("v1", baseOntology("v1", 1, "B1"));
  const orig = globalThis.structuredClone;
  for (const failAt of [1, 2]) {
    let calls = 0;
    const spy = vi.spyOn(globalThis, "structuredClone").mockImplementation(((v: unknown, o?: Parameters<typeof structuredClone>[1]) => {
      if (++calls === failAt) throw new RangeError("secret");
      return orig(v, o);
    }) as typeof structuredClone);
    try {
      evoRefused(() => applyChangeSet(s1.ontology, [] as EvolutionChange[], [pin("X", "v1", "a")]),
        "unavailable_data", "internal_error");
    } finally {
      spy.mockRestore();
    }
  }
});
