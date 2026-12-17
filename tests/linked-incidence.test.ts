import { describe, expect, it } from "vitest";
import { buildAssertionIndex } from "../src/retrieval/linked/assertions.js";
import { resolveClosure } from "../src/retrieval/linked/closure.js";
import { parseKey, type PinDefinition } from "../src/retrieval/linked/index.js";
import fixture from "./fixtures/linked/three-graphs.json";

const members = fixture.entries.map(({ graph, binding }) => ({
  key: graph.key,
  definition: { ...binding, actualDigest: binding.pin.contentDigest } as PinDefinition,
  cross: graph.assertions.map(({ source, target }) => ({ source, target, block: "growth" })),
}));
const all = new Set(members.map(m => m.key));
const select = (roots: string[], visible = all) => resolveClosure({
  roots, members, mode: "exact-list", allowedExport: all, audience: all, visible,
});
const assertion = fixture.entries[2]!.graph.assertions[0]!;
const { source, target, owner, status, evidence, predicate } = assertion;
const cross = { owner, source_ref: source, target_ref: target, relation_type: predicate,
  id: parseKey(assertion.key).localId, status, evidence };

describe("linked-incidence", () => {
  it("matches both fixture views, preserving the arrow only when its third owner is selected", async () => {
    for (const { selection, neighbors } of fixture.cases) {
      const index = await buildAssertionIndex(select(selection), [cross, cross]);
      expect(index.assertions).toEqual(selection.includes(owner) ? [assertion] : []);
      for (const { ref, direction, results } of neighbors) {
        expect(index.neighbors(ref, direction === "in" ? "in" : "out")).toEqual(results);
        expect(index.neighbors(ref, direction === "in" ? "out" : "in")).toEqual([]);
      }
      expect(index.neighbors(owner)).toEqual([]);
    }
  });

  it("retains authorized stubs and drops rows touching a hidden endpoint", async () => {
    const external = await buildAssertionIndex(select([owner]), [cross]);
    expect(external.neighbors(target)).toEqual([{ assertion, reached: source, traversed: "in" }]);
    const hidden = await buildAssertionIndex(select([...all], new Set([owner, members[0]!.key])), [cross]);
    expect(hidden.assertions).toEqual([]);
    expect(hidden.neighbors(source)).toEqual([]);
    const hiddenSource = await buildAssertionIndex(select([...all], new Set([owner, members[1]!.key])), [cross]);
    expect(hiddenSource.assertions).toEqual([]);
    expect(hiddenSource.neighbors(target)).toEqual([]);
  });

  it("never reads the payload of an unselected declaring entry", async () => {
    const denied = { ...cross, get source_ref(): never { throw new Error("read hidden assertion"); } };
    const index = await buildAssertionIndex(select([members[0]!.key]), [denied]);
    expect(index.assertions).toEqual([]);
  });

  it("indexes local self-loops at both ends without duplicating the assertion", async () => {
    const local = { owner: members[0]!.key, source: "seed", target: "seed" };
    const index = await buildAssertionIndex(select([...all]), [local]);
    const loop = {
      key: "engram:example-catalog/ALPHA/assertion/sha256%3A936b521fe784c9708e10096dd7cc878ba4996814d9a62eb717ae80d765814751",
      owner: members[0]!.key, source, predicate: "related_to", target: source,
    };
    expect(index.assertions).toStrictEqual([loop]);
    expect(index.neighbors(source)).toStrictEqual([
      { assertion: loop, traversed: "out", reached: source },
      { assertion: loop, traversed: "in", reached: source },
    ]);
  });
});
