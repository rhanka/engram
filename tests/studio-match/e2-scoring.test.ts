import { describe, expect, it } from "vitest";
import { scoreComparison } from "../../src/studio-match/scoring.js";
import type { Candidate } from "../../src/studio-match/index.js";
import { features, hostile, model, refusal } from "./e2-fixtures.js";

const entity: Candidate = { kind: "entity", left: "a", right: "b", pairId: "e", reasons: ["term"] };

describe("E2 scoring", () => {
  it("adds hand-computed natural log likelihoods and leaves unavailable contributions missing", () => {
    const result = scoreComparison(entity, features, model);
    expect(result.fallbackRank).toBeNull();
    expect(result.rawScore).toBeCloseTo(0, 14);
    expect(result.contributions?.label).toBeCloseTo(1.3862943611198906, 14);
    expect(result.contributions?.aliases).toBeCloseTo(-1.3862943611198906, 14);
    expect(result.contributions?.type).toBeCloseTo(1.3862943611198906, 14);
    expect(result.contributions?.nativeId).toBeNull();
    expect(result.contributions?.neighbours).toBeNull();
    expect(scoreComparison(entity, { ...features, label: .5 }, model).rawScore).toBeCloseTo(0, 14);
    expect(scoreComparison(entity, { ...features, label: .49 }, model).rawScore).toBeCloseTo(-2.772588722239781, 14);
    const extreme = { ...model, weights: { ...model.weights, label: { m: .8, u: Number.MIN_VALUE } } };
    expect(scoreComparison(entity, features, extreme).rawScore).toBeCloseTo(742.8306340089471, 10);
  });

  it("uses deterministic kind-specific ranks for absent or wholly missing comparisons", () => {
    expect(scoreComparison(entity, null, model)).toEqual({ rawScore: null, contributions: null, fallbackRank: 3 });
    expect(scoreComparison(entity, { label: null, aliases: null, type: null, nativeId: null, neighbours: null }, model))
      .toEqual({ rawScore: null, contributions: null, fallbackRank: 3 });
    expect(scoreComparison({ ...entity, reasons: ["token", "native", "term"] }, null, model).fallbackRank).toBe(4);
    expect(scoreComparison({ ...entity, reasons: ["term", "token", "native"] }, null, model).fallbackRank).toBe(4);
    expect(scoreComparison({ ...entity, reasons: ["token"] }, null, model).fallbackRank).toBe(2);
    expect(scoreComparison({ ...entity, reasons: ["neighbour"] }, null, model).fallbackRank).toBe(1);
    const relation = { ...entity, kind: "link", reasons: ["endpoints"] } satisfies Candidate;
    const linkModel = { ...model, kind: "link" as const };
    expect(scoreComparison(relation, null, linkModel).fallbackRank).toBe(2);
    expect(scoreComparison({ ...relation, reasons: ["native"] }, null, linkModel).fallbackRank).toBe(4);
    expect(scoreComparison({ ...relation, reasons: ["native", "endpoints"] }, null, linkModel).fallbackRank).toBe(6);
  });

  it("refuses hostile candidates, vectors and model declarations", () => {
    for (const bad of [null, [], { ...entity, kind: "schema", reasons: ["native"] }, { ...entity, pairId: "" },
      { ...entity, left: false }, { ...entity, right: null }, { ...entity, reasons: "term" }, { ...entity, left: " " },
      { ...entity, reasons: Object.assign(new Set(["term"]), { length: 1 }) },
      { ...entity, reasons: [] }, { ...entity, reasons: ["constructor"] }, { ...entity, reasons: ["endpoints"] },
      { ...entity, kind: "link", reasons: ["term"] }, { ...entity, ...hostile("__proto__") }]) {
      refusal(() => scoreComparison(bad as never, null, model), "invalid_candidate");
    }
    for (const bad of [undefined, [], { ...features, label: NaN }, { ...features, aliases: Infinity },
      { ...features, type: -1 }, { ...features, nativeId: 1.01 }, { ...features, neighbours: "1" },
      { ...features, type: undefined }, { ...features, ...hostile("prototype") }]) {
      refusal(() => scoreComparison(entity, bad as never, model), "invalid_vector");
    }
    for (const bad of [null, [], { ...model, kind: "link" }, { ...model, prior: "0.2" },
      { ...model, weights: null }, { ...model, weights: {} }, { ...model, ...hostile("constructor") }]) {
      refusal(() => scoreComparison(entity, null, bad as never), "invalid_model");
    }
    for (const value of [NaN, Infinity, -Infinity, 0, 1, -.01, 1.01, "0.4"]) {
      for (const field of ["m", "u"] as const) {
        const bad = { ...model, weights: { ...model.weights, nativeId: { ...model.weights.nativeId, [field]: value } } };
        refusal(() => scoreComparison(entity, null, bad as never), "invalid_model");
      }
    }
  });
});
