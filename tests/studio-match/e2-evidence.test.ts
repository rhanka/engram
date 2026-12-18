import { expect, it } from "vitest";
import { calibrateScores } from "../../src/studio-match/calibration.js";
import { calibrationPolicy as policy, proof, reviewed } from "./e2-fixtures.js";

it.each([
  { rival: 2, label: "tied" },
  { rival: null, label: "unscored" },
  { rival: 1, label: "within the required margin" },
])("keeps a rule proof tentative when a rival is $label", ({ rival }) => {
  const result = calibrateScores(reviewed, { ...policy, margin: .6 });
  expect(result.assess(2, { ...proof, proof: "rule", competitors: [rival] }))
    .toEqual({ band: "Tentative", probability: 1, reason: "competitor" });
});

it("requires a rule proof to resolve rivals even without comparable probabilities", () => {
  const qualified = calibrateScores(reviewed, policy);
  const withheld = calibrateScores(reviewed, { ...policy, drift: true });
  const rule = { ...proof, proof: "rule" as const, competitors: [1] };
  expect(qualified.assess(2, rule)).toEqual({ band: "Supported", probability: 1, reason: "independent_proof" });
  expect(qualified.assess(null, rule)).toEqual({ band: "Tentative", probability: null, reason: "competitor" });
  expect(withheld.assess(2, rule)).toEqual({ band: "Tentative", probability: null, reason: "competitor" });
});

it("accepts direct verified proof with tied and unscored rivals", () => {
  const result = calibrateScores(reviewed, policy);
  expect(result.assess(2, { ...proof, proof: "verified", competitors: [2, null] }))
    .toEqual({ band: "Verified", probability: 1, reason: "independent_proof" });
});
