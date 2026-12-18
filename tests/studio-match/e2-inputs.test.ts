import { expect, it } from "vitest";
import { compareCandidates } from "../../src/studio-match/comparison.js";
import { calibrateScores } from "../../src/studio-match/calibration.js";
import { capFinding, sampleAudit } from "../../src/studio-match/evaluation.js";
import { scoreComparison } from "../../src/studio-match/scoring.js";
import type { Entity } from "../../src/studio-match/index.js";
import { calibrationPolicy, features, model, refusal, reviewed } from "./e2-fixtures.js";
import { parallel, policy } from "./fixtures.js";

it("refuses special prototypes, accessors and overridden array methods", () => {
  const { a, b } = parallel();
  refusal(() => compareCandidates(undefined as never, b, policy), "invalid_comparison_input");
  const functionRecord = Object.assign(Object.setPrototypeOf(() => {}, Object.prototype), a);
  refusal(() => compareCandidates(functionRecord, b, policy), "invalid_comparison_input");
  refusal(() => compareCandidates(Object.create(a), b, policy), "invalid_comparison_input");
  refusal(() => compareCandidates(new Proxy(a, { getPrototypeOf() { throw new Error("trap"); } }), b, policy),
    "invalid_comparison_input");
  refusal(() => compareCandidates({ ...a, entities: new Proxy(a.entities, {}) }, b, policy), "invalid_comparison_input");
  class Rows extends Array<Entity> {}
  const rows = new Rows();
  rows.push(...a.entities);
  refusal(() => compareCandidates({ ...a, entities: rows }, b, policy), "invalid_comparison_input");
  refusal(() => sampleAudit(Object.assign(["x"], { [Symbol.iterator]: Array.prototype.values }), 1, 1), "invalid_sample");
  refusal(() => sampleAudit(Object.assign(["x"], { unexpected: true }), 1, 1), "invalid_sample");
  const getter = Object.defineProperty([], "0", { get: () => "x" });
  refusal(() => sampleAudit(getter, 1, 1), "invalid_sample");
  const withGetter = { ...policy, get neighbours() { return true; } };
  refusal(() => compareCandidates(a, b, withGetter), "invalid_comparison_input");
});

it("refuses malformed maps, alias containers and option types", () => {
  const { a, b } = parallel();
  class Classes extends Map<string, string> {}
  const custom = new Classes();
  for (const [key, value] of a.classes) custom.set(key, value);
  for (const classes of [Object.create(Map.prototype), custom, Object.assign(new Map(a.classes), { extra: 1 })]) {
    refusal(() => compareCandidates({ ...a, classes }, b, policy), "invalid_comparison_input");
  }
  refusal(() => compareCandidates(a, { ...b, predicates: null as never }, policy), "invalid_comparison_input");
  const rows = [{ ...a.entities[0]!, aliases: "Lookup" as never }];
  refusal(() => compareCandidates({ ...a, entities: rows }, b, policy), "invalid_comparison_input");
  refusal(() => compareCandidates(a, b, { ...policy, neighbours: 0 as never }), "invalid_comparison_input");
  refusal(() => compareCandidates(a, b, { ...policy, hubMax: null as never }), "invalid_comparison_input");
  expect(compareCandidates(a, b, { ...policy, termMax: 10 }).blocking.limits.termMax).toBe(10);
});

it("refuses numeric lookalikes and invalid boundary values independently", () => {
  const candidate = { kind: "entity", left: "a", right: "b", pairId: "pair", reasons: ["native"] } as const;
  const score = (value: unknown) => scoreComparison({ ...candidate, reasons: ["native"] }, features, value as never);
  refusal(() => score({ ...model, prior: 0 }), "invalid_model");
  refusal(() => score({ ...model, prior: 1 }), "invalid_model");
  refusal(() => score({ ...model, weights: Object.create(model.weights) }), "invalid_model");
  refusal(() => scoreComparison({ ...candidate, reasons: ["native"] }, { ...features, label: "0.5" as never }, model), "invalid_vector");
  refusal(() => capFinding(null as never, []), "invalid_assessment");
  refusal(() => capFinding(["Verified"], [undefined] as never), "invalid_assessment");
  refusal(() => sampleAudit(["x"], 1.1, 12), "invalid_sample");
  refusal(() => calibrateScores(reviewed, { ...calibrationPolicy, floor: -1 }), "invalid_calibration_policy");
  refusal(() => calibrateScores(reviewed, { ...calibrationPolicy, support: "0.8" as never }), "invalid_calibration_policy");
});
