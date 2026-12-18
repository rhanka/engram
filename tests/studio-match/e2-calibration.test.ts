import { expect, it } from "vitest";
import { calibrateScores } from "../../src/studio-match/calibration.js";
import { capFinding, sampleAudit } from "../../src/studio-match/evaluation.js";
import { calibrationPolicy as policy, hostile, proof, refusal, reviewed } from "./e2-fixtures.js";

it("fits only on earlier disjoint groups and measures held-out reliability", () => {
  const expected = {
    count: 4, brier: .125, curve: [
      { band: "Unknown", count: 1, meanProbability: 0, matchRate: 0 },
      { band: "Tentative", count: 2, meanProbability: .5, matchRate: .5 },
      { band: "Supported", count: 1, meanProbability: 1, matchRate: 1 },
    ],
  };
  for (const rows of [reviewed, [...reviewed].reverse()]) {
    const calibrated = calibrateScores(rows, policy);
    expect(calibrated.reliability).toEqual(expected);
    expect(calibrated.withheld).toBeNull();
    expect(calibrated.assess(1, proof)).toMatchObject({ band: "Tentative", probability: .5 });
  }
  const changed = reviewed.map(row => row.group === "h" ? { ...row, matched: false } : row);
  const rejected = calibrateScores(changed, policy);
  expect(rejected.reliability?.brier).toBe(.375);
  expect(rejected.reliability?.curve[2]).toMatchObject({ meanProbability: 1, matchRate: 0 });
  expect(rejected.withheld).toBe("reliability");
});

it("pools descending training rates and reports diagnostics for unrepresented bands", () => {
  const rows = reviewed.map(r => r.group === "a" ? { ...r, matched: true } : r);
  const result = calibrateScores(rows, policy);
  expect(result.withheld).toBe("insufficient_data");
  expect(result.reliability?.curve).toEqual([
    { band: "Unknown", count: 0, meanProbability: null, matchRate: null },
    { band: "Tentative", count: 3, meanProbability: 2 / 3, matchRate: 1 / 3 },
    { band: "Supported", count: 1, meanProbability: 1, matchRate: 1 },
  ]);
});

it("withholds model bands for sparse, unrepresentative or drifting data", () => {
  for (const [rows, params, reason] of [
    [reviewed.filter(row => row.group !== "a"), policy, "insufficient_data"],
    [reviewed.slice(0, 7), policy, "insufficient_data"],
    [reviewed.map(r => r.time >= 10 ? r : { ...r, matched: true }), policy, "insufficient_data"],
    [reviewed.map(r => r.time < 10 ? r : { ...r, matched: false }), policy, "insufficient_data"],
    [reviewed, { ...policy, maxBrier: .1 }, "reliability"],
    [reviewed.map(r => r.group === "f" ? { ...r, matched: false } : r), { ...policy, maxBandError: .25 }, "reliability"],
    [reviewed, { ...policy, drift: true }, "drift"],
  ] as const) {
    const result = calibrateScores(rows, params);
    expect(result.withheld).toBe(reason);
    if (reason === "insufficient_data") expect(result.reliability).toBeNull();
    expect(result.assess(2, proof)).toEqual({ band: null, probability: null, reason });
    expect(result.assess(2, { ...proof, proof: "verified" }).band).toBe("Verified");
  }
});

it("requires proof, corroboration, compatible roles and a sufficient lead for support", () => {
  const result = calibrateScores(reviewed, policy);
  expect(result.assess(2, proof)).toEqual({ band: "Supported", probability: 1, reason: "model" });
  expect(result.assess(0, proof)).toMatchObject({ band: "Unknown", probability: 0 });
  expect(result.assess(2, { ...proof, competitors: [20] })).toMatchObject({ band: "Tentative", reason: "competitor" });
  expect(result.assess(2, { ...proof, competitors: [2] })).toMatchObject({ band: "Tentative", reason: "competitor" });
  expect(result.assess(2, { ...proof, competitors: [null] })).toMatchObject({ band: "Tentative", reason: "competitor" });
  expect(calibrateScores(reviewed, { ...policy, margin: 0 }).assess(2, { ...proof, competitors: [2] }).band).toBe("Tentative");
  expect(result.assess(2, { ...proof, competitors: [1] }).band).toBe("Supported");
  expect(calibrateScores(reviewed, { ...policy, margin: .6 }).assess(2, { ...proof, competitors: [1] }).band).toBe("Tentative");
  expect(result.assess(2, { ...proof, corroborated: false }).band).toBe("Tentative");
  expect(result.assess(2, { ...proof, compatible: false }).band).toBe("Unknown");
  expect(result.assess(2, { ...proof, proof: "missing" }).band).toBe("Unknown");
  expect(result.assess(null, proof)).toEqual({ band: null, probability: null, reason: "missing_score" });
  expect(result.assess(null, { ...proof, proof: "rule" }).band).toBe("Supported");
  expect(result.assess(null, { ...proof, proof: "inference" }).band).toBe("Tentative");
  expect(capFinding(["Verified", "Supported"], ["Tentative", "Verified"]))
    .toEqual({ sourceGrades: ["Verified", "Supported"], band: "Tentative" });
  expect(capFinding(["Verified"], ["Tentative", null])).toEqual({ sourceGrades: ["Verified"], band: "Unknown" });
});

it("reports identical reliability, Brier and withholding for shuffled input", () => {
  const rows = [
    ...reviewed,
    { group: "i", time: 1, score: 1, matched: true },
    { group: "j", time: 10, score: 2, matched: false },
    { group: "k", time: 10, score: 2, matched: false },
  ];
  const shuffled = [10, 4, 3, 6, 8, 0, 7, 9, 5, 2, 1].map(index => rows[index]!);
  const original = calibrateScores(rows, policy);
  const permuted = calibrateScores(shuffled, policy);
  expect(original.reliability?.brier).toBeCloseTo(23 / 54, 14);
  expect(original.withheld).toBe("reliability");
  expect(permuted.reliability).toEqual(original.reliability);
  expect(permuted.withheld).toBe(original.withheld);
});

it("refuses identity groups with distinct reviews on both sides of the holdout cutoff", () => {
  const group = "connected";
  const rows = [...reviewed, { group, time: 9, score: 1, matched: true },
    { group, time: 10, score: 0, matched: false }];
  refusal(() => calibrateScores(rows, policy), "split_overlap");
});

it("draws an order-independent audit sample", () => {
  for (const ids of [["a", "b", "c", "d"], ["d", "b", "a", "c"]]) {
    expect(sampleAudit(ids, 2, 12)).toEqual(["c", "a"]);
    expect(sampleAudit(ids, 2, 13)).toEqual(["a", "d"]);
  }
  expect(sampleAudit(["a"], 0, 0)).toEqual([]);
  expect(sampleAudit(["a"], 5, 0)).toEqual(["a"]);
});

it("refuses malformed calibration data, policies, claims and sampling requests", () => {
  for (const rows of [null, {}, [null], [{ ...reviewed[0], group: "" }],
    [{ ...reviewed[0], time: Infinity }], [{ ...reviewed[0], score: NaN }],
    [{ ...reviewed[0], matched: "true" }], [{ ...reviewed[0], ...hostile("constructor") }]]) {
    refusal(() => calibrateScores(rows as never, policy), "invalid_review");
  }
  refusal(() => calibrateScores([...reviewed, { ...reviewed[0]!, time: 10 }], policy), "split_overlap");
  for (const bad of [null, { ...policy, floor: NaN }, { ...policy, support: 2 },
    { ...policy, floor: .75 }, { ...policy, margin: -1 }, { ...policy, minFit: 0 },
    { ...policy, minHoldout: 1.2 }, { ...policy, minBandCount: Infinity }, { ...policy, maxBrier: NaN },
    { ...policy, maxBandError: -1 }, { ...policy, holdoutFrom: Infinity }, { ...policy, drift: 0 }]) {
    refusal(() => calibrateScores(reviewed, bad as never), "invalid_calibration_policy");
  }
  const result = calibrateScores(reviewed, policy);
  refusal(() => result.assess(NaN, proof), "invalid_assessment");
  for (const bad of [null, { ...proof, proof: "constructor" }, { ...proof, competitors: "" },
    { ...proof, competitors: [Infinity] }, { ...proof, compatible: 0 }, { ...proof, corroborated: "yes" }]) {
    refusal(() => result.assess(2, bad as never), "invalid_assessment");
  }
  refusal(() => sampleAudit(null as never, 1, 12), "invalid_sample");
  refusal(() => sampleAudit(["a", "a"], 1, 12), "invalid_sample");
  refusal(() => sampleAudit([""], 1, 12), "invalid_sample");
  refusal(() => sampleAudit(["a"], -1, 12), "invalid_sample");
  refusal(() => sampleAudit(["a"], 1, Infinity), "invalid_sample");
  refusal(() => capFinding([], []), "invalid_assessment");
  refusal(() => capFinding(["Verified"], null as never), "invalid_assessment");
  refusal(() => capFinding([null] as never, []), "invalid_assessment");
  refusal(() => capFinding(["Verified"], ["constructor"] as never), "invalid_assessment");
});
