import { expect, it } from "vitest";
import { compareCandidates } from "../../src/studio-match/comparison.js";
import { calibrateScores } from "../../src/studio-match/calibration.js";
import { scoreComparison } from "../../src/studio-match/scoring.js";
import { capFinding } from "../../src/studio-match/evaluation.js";
import { calibrationPolicy, hostile, model, proof, refusal, reviewed } from "./e2-fixtures.js";
import { entity, link, parallel, policy, side } from "./fixtures.js";

it("distinguishes rename, schema compatibility, homonyms and unblocked misses in an entity gold set", () => {
  const left = side("A", [
    entity("a", "Lookup", "service"), entity("pa", "Orange"),
    entity("old", "Amber", "component", ["Crane"]), entity("blind", "Clock"), entity("split", "Fork"),
    entity("m1", "Join"), entity("m2", "Join"),
  ], [link("from-a", "a", "pa")]);
  const right = side("B", [
    entity("b", "Lookup", "service"), entity("c", "Lookup", "service"), entity("unreviewed", "Lookup", "service"), entity("pb", "Orange"),
    entity("new", "Violet", "module", ["Crane"]), entity("miss", "Bell"),
    entity("s1", "Fork"), entity("s2", "Fork"), entity("merged", "Join"),
  ], [link("from-b", "b", "pb"), link("from-c", "pb", "c")]);
  const gold = new Set(["a:b", "pa:pb", "old:new", "blind:miss", "split:s1", "split:s2", "m1:merged", "m2:merged"]);
  const result = compareCandidates(left, right, policy, [{ left: "pa", right: "pb" }]);
  const key = (row: typeof result.comparisons[number]) => `${row.candidate.left}:${row.candidate.right}`;
  const rows = result.comparisons.filter(row => row.candidate.kind === "entity");
  expect(rows.filter(row => gold.has(key(row))).map(key).sort())
    .toEqual(["a:b", "m1:merged", "m2:merged", "old:new", "pa:pb", "split:s1", "split:s2"]);
  const judged = rows.filter(row => row.candidate.right !== "unreviewed");
  expect(judged.filter(row => !gold.has(key(row))).map(key)).toEqual(["a:c"]);
  expect(rows.filter(row => row.candidate.right === "unreviewed").map(key)).toEqual(["a:unreviewed"]);
  expect(rows.filter(row => gold.has(key(row))).length / gold.size).toBe(.875);
  const vector = (id: string) => rows.find(row => key(row) === id)?.vector;
  expect(vector("old:new")).toEqual({ label: .22777777777777777, aliases: 1, type: 1, nativeId: 0, neighbours: null });
  expect(vector("a:b")).toEqual({ label: 1, aliases: null, type: 1, nativeId: 0, neighbours: 1 });
  expect(vector("a:c")).toEqual({ label: 1, aliases: null, type: 1, nativeId: 0, neighbours: 0 });
  expect(scoreComparison(rows.find(row => key(row) === "a:b")!.candidate, vector("a:b")!, model).rawScore)
    .toBeCloseTo(1.3862943611198906, 14);
  expect(scoreComparison(rows.find(row => key(row) === "a:c")!.candidate, vector("a:c")!, model).rawScore)
    .toBeCloseTo(-1.3862943611198906, 14);
  const fitted = calibrateScores(reviewed, calibrationPolicy);
  for (const id of ["split:s1", "split:s2"]) {
    const row = rows.find(row => key(row) === id)!;
    const endpointScore = scoreComparison(row.candidate, row.vector, { ...model, prior: .8 });
    expect(endpointScore.rawScore).toBeCloseTo(2.772588722239781, 14);
    const endpoint = fitted.assess(endpointScore.rawScore, { ...proof, competitors: [2.772588722239781] });
    expect(capFinding(["Verified", "Supported"], [endpoint.band]))
      .toEqual({ sourceGrades: ["Verified", "Supported"], band: "Tentative" });
  }
});

it("retains parallel alternatives and excludes reversed roles and different predicates from the parallel gold block", () => {
  const { a, b } = parallel();
  const anchors = [{ left: "B1", right: "B2" }, { left: "S1", right: "S2" }];
  const fitted = calibrateScores(reviewed, calibrationPolicy);
  for (const right of [b, { ...b, links: [...b.links].reverse() }]) {
    const { comparisons } = compareCandidates(a, right, policy, anchors);
    const links = comparisons.filter(row => row.candidate.kind === "link");
    expect(links.map(row => `${row.candidate.left}:${row.candidate.right}`))
      .toEqual(["R8:G9", "R3:G9", "R3:G7", "R8:G7"]);
    for (const { candidate, vector } of links) {
      expect(vector).toEqual({ label: null, aliases: null, type: 1, nativeId: 0, neighbours: 1 });
      const rank = scoreComparison(candidate, vector, { ...model, kind: "link", prior: .8 });
      expect(rank.rawScore).toBeCloseTo(2.772588722239781, 14);
      expect(fitted.assess(rank.rawScore, { ...proof, competitors: [2.772588722239781] }).band).toBe("Tentative");
    }
  }
});

it("distinguishes native continuity from cross-namespace collisions and captures retargets", () => {
  const a = side("A", [entity("a", "Lookup"), entity("b"), entity("k", "Anchor")],
    [link("loop", "a", "a"), link("r", "a", "b"), link("rev", "k", "b")]);
  const b = side("B", [entity("a", "Lookup"), entity("b"), entity("k", "Anchor")],
    [link("loop", "a", "a"), link("r", "a", "k", "owns"), link("rev", "b", "k")]);
  const keys = [{ left: "a", right: "a" }, { left: "b", right: "b" }];
  const result = compareCandidates(a, b, policy, keys);
  const lookup = (id: string) => result.comparisons.find(row => row.candidate.left === id)?.vector;
  expect(lookup("r")).toEqual({ label: null, aliases: null, type: 0, nativeId: 1, neighbours: .5 });
  expect(lookup("rev")).toEqual({ label: null, aliases: null, type: 1, nativeId: 1, neighbours: 0 });
  expect(lookup("loop")).toEqual({ label: null, aliases: null, type: 1, nativeId: 1, neighbours: 1 });
  expect(lookup("a")?.neighbours).toBeNull();
  const foreign = compareCandidates(a, { ...b, namespace: "other" }, policy);
  expect(foreign.comparisons.find(row => row.candidate.left === "a")?.vector.nativeId).toBeNull();
  const left = side("L", [{ id: "o", label: "Amber", type: "component", aliases: ["Crane"], ownerKey: true }]);
  const right = side("R", [{ id: "o", label: "Amber Crane", type: "module", aliases: ["Crane", "Tower"] }]);
  const v = compareCandidates(left, right, policy).comparisons[0]?.vector;
  expect(v?.label).toBeCloseTo(.70, 2);
  expect(v?.aliases).toBe(.5);
  expect(v?.nativeId).toBeNull();
});

it("checks unknown schema mappings and one-sided anchor evidence", () => {
  const a = side("A", [entity("a"), entity("b")], [link("r", "a", "b", "custom")]);
  const b = side("B", [entity("a"), entity("b")], [link("r", "a", "b", "custom")]);
  const vector = (anchors: { left: string; right: string }[]) => compareCandidates(a, b, policy, anchors)
    .comparisons.find(row => row.candidate.left === "r")?.vector;
  expect(vector([])).toEqual({ label: null, aliases: null, type: null, nativeId: 1, neighbours: null });
  expect(vector([{ left: "a", right: "a" }])?.neighbours).toBe(1);
  expect(vector([{ left: "a", right: "b" }])?.neighbours).toBe(0);
});

it("treats one-sided anchored entity neighbours as missing", () => {
  const a = side("A", [entity("a", "Lookup"), entity("pa", "Provider")], [link("r", "a", "pa")]);
  const b = side("B", [entity("b", "Lookup"), entity("pb", "Provider")]);
  const leftFirst = compareCandidates(a, b, policy, [{ left: "pa", right: "pb" }]);
  const rightFirst = compareCandidates(b, a, policy, [{ left: "pb", right: "pa" }]);
  expect(leftFirst.comparisons.find(row => row.candidate.left === "a")?.vector.neighbours).toBeNull();
  expect(rightFirst.comparisons.find(row => row.candidate.left === "b")?.vector.neighbours).toBeNull();
});

it("refuses hostile inventories, policies and reviewed anchors", () => {
  const { a, b } = parallel();
  for (const bad of [null, { ...a, ...hostile("__proto__") }, { ...a, entities: 0 },
    { ...a, links: null }, { ...a, links: [null] }, { ...a, entities: [{ ...a.entities[0], ...hostile("constructor") }] }]) {
    refusal(() => compareCandidates(bad as never, b, policy), "invalid_comparison_input");
  }
  refusal(() => compareCandidates(a, b, null as never), "invalid_comparison_input");
  for (const bad of [null, [null], [{ left: "B1", right: "ghost" }], [{ left: "ghost", right: "S2" }],
    [{ left: 1, right: "S2" }], [{ left: "S1", right: false }],
    [{ left: "B1", right: "B2" }, { left: "B1", right: "S2" }],
    [{ left: "B1", right: "B2" }, { left: "S1", right: "B2" }]]) {
    refusal(() => compareCandidates(a, b, policy, bad as never), "invalid_anchor");
  }
});
