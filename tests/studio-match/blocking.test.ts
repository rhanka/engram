import { expect, it } from "vitest";
import { blockCandidates } from "../../src/studio-match/index.js";
import { entity, link, parallel, policy, rows, side } from "./fixtures.js";

it("keeps homonyms as alternatives within mapped classes and unions overlapping blocks", () => {
  const a = side("A", [entity("001", "  Récord   Store ", "module", ["Store", "store"]), entity("D1")]);
  const b = side("B", [entity("001", "record store"), entity("1", "Store"), entity("C1", "Store", "service"),
    entity("D1"), entity("I1", "Store", "unknown"), { id: "S1", label: "Store" }]);
  const out = blockCandidates(a, b, policy);
  expect(rows(out.pairs)).toEqual(["001 001 native term token", "001 1 term token", "D1 D1 native"]);
  expect(out.skipped).toEqual({ missing_type: 2, missing_predicate: 0, token_limit: 0, hub_limit: 0,
    term_limit: 0, budget_limit: 0, pairs: 0 });
});

it("blocks whole terms even above token limits, counts a repeated alias once per record", () => {
  const a = side("A", [entity("B1", "Active cache", "component", ["Cold prism", "Prism", "prism"])]);
  const b = side("B", [entity("B2", "Cache pool"), entity("B3", "Active cache"), entity("B4", "Prism unit")]);
  const out = blockCandidates(a, b, { ...policy, tokenMax: 2 });
  expect(rows(out.pairs)).toEqual(["B1 B3 term token", "B1 B4 token"]);
  expect(out.skipped.token_limit).toBe(1);
  expect(out.limits).toEqual({ tokenMax: 2, hubMax: 50, termMax: 100, pairBudget: 100_000 });
});

it("blocks by ordered mapped endpoints and preserves every parallel assertion", () => {
  const { a, b } = parallel();
  expect(rows(blockCandidates(a, b, policy).pairs)).toEqual([
    "B1 B2 term token", "R3 G7 endpoints", "R3 G9 endpoints",
    "R8 G7 endpoints", "R8 G9 endpoints", "S1 S2 term token",
  ]);
});

it("retains a continuous link across retargets and discloses unmapped predicates", () => {
  const entities = [entity("B1"), entity("S1"), entity("C1")];
  const a = side("A", entities, [link("R2", "B1", "S1"), link("R3", "S1", "C1"), link("R4", "B1", "S1", "x")]);
  const b = side("B", entities, [link("R2", "B1", "C1"), link("R3", "S1", "C1"), link("G1", "B1", "S1", "x")]);
  const out = blockCandidates(a, b, policy);
  expect(rows(out.pairs.filter(p => p.kind === "link"))).toEqual(["R2 R2 native", "R3 R3 endpoints native"]);
  expect(out.skipped.missing_predicate).toBe(2);
});

it("adds compatible neighbours in a single pass and skips hubs wholesale", () => {
  const a = side("A", [entity("B1", "Old"), entity("S1", "Index"), entity("D1"), entity("C1", "", "service")],
    [link("R1", "B1", "S1"), link("R2", "D1", "B1"), link("R3", "C1", "S1")]);
  const b = side("B", [entity("B2", "New"), entity("S2", "Index"), entity("D2")],
    [link("G1", "B2", "S2"), link("G2", "D2", "B2")]);
  const on = { ...policy, neighbours: true, hubMax: 2 };
  expect(rows(blockCandidates(a, b, policy).pairs)).toEqual(["S1 S2 term token"]);
  expect(rows(blockCandidates(a, b, on).pairs)).toEqual([
    "B1 B2 neighbour", "R1 G1 endpoints", "S1 S2 term token",
  ]);
  for (const [x, y] of [[a, b], [b, a]] as const) {
    const out = blockCandidates(x, y, { ...on, hubMax: 1 });
    expect(rows(out.pairs)).toEqual([x === a ? "S1 S2 term token" : "S2 S1 term token"]);
    expect(out.skipped.hub_limit).toBe(1);
  }
});

it("requires a native or whole-term neighbour seed and mapped classes on both neighbours", () => {
  const a = side("A", [entity("S1", "North index"), entity("B1", "Old"), { id: "D1" }],
    [link("R1", "B1", "S1"), link("R2", "S1", "D1")]);
  const b = side("B", [entity("S2", "South index"), entity("B2", "New"), { id: "D2" }],
    [link("G1", "B2", "S2"), link("G2", "S2", "D2")]);
  const on = { ...policy, neighbours: true };
  expect(rows(blockCandidates(a, b, on).pairs)).toEqual(["S1 S2 token"]);
  const native = { ...b, entities: [entity("S1"), entity("B2", "New"), { id: "D2" }],
    links: [link("G1", "B2", "S1"), link("G2", "S1", "D2")] };
  expect(rows(blockCandidates(a, native, on).pairs)).toEqual(["B1 B2 neighbour", "R1 G1 endpoints", "S1 S1 native"]);
});

it("skips blank labels, local types and mapping targets", () => {
  const a = side("A", [entity("B1", "  "), entity("B2", "Asset", " "), entity("B3", "Asset", "empty")]);
  const b = side("B", [entity("C1", ""), entity("C2", "Asset"), entity("C3", "Asset", "empty")]);
  const classes = new Map([...a.classes, [" ", "component"], ["empty", " "]]);
  const out = blockCandidates({ ...a, classes }, { ...b, classes }, policy);
  expect(out.pairs).toEqual([]);
  expect(out.skipped.missing_type).toBe(3);
});

it("applies tokenMax only to tokens, even when a whole term alone exceeds it", () => {
  const a = side("A", [entity("B1", "Index")]);
  const b = side("B", [entity("B2", "Index"), entity("B3", "Index")]);
  const out = blockCandidates(a, b, { ...policy, tokenMax: 2 });
  expect(rows(out.pairs)).toEqual(["B1 B2 term", "B1 B3 term"]);
  expect(out.skipped.token_limit).toBe(1);
});
