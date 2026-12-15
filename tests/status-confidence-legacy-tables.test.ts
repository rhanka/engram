// Lot SC7: closed legacy tables — OntologyStatus hints, Confidence fidelity, lifecycle reality queue (§SC7).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  LEGACY_CONFIDENCE_FIDELITY,
  LEGACY_LIFECYCLE_VALUES,
  LEGACY_ONTOLOGY_STATUSES,
  LEGACY_STATUS_HINTS,
  candidateAboveCeiling,
  fidelityForLegacyConfidence,
  hintForLegacyStatus,
  realityEntryForLegacyLifecycle,
} from "../src/status-confidence/legacy-tables.js";
const fixture = (): Record<string, unknown> =>
  JSON.parse(readFileSync(new URL("./fixtures/status-confidence/F-legacy.json", import.meta.url), "utf8")) as Record<string, unknown>;
const expectHint = (status: string): void => {
  expect(hintForLegacyStatus(status)).toEqual({ status, hint: `hint:${status}`, review: true });
};
describe("legacy status hints", () => {
  it("legacy-status-inferred-hint-review", () => expectHint("inferred"));
  it("legacy-status-proposed-hint-review", () => expectHint("proposed"));
  it("legacy-status-guessed-hint-review", () => expectHint("guessed"));
  it("legacy-status-candidate-hint-review", () => expectHint("candidate"));
  it("legacy-status-validated-hint-review", () => expectHint("validated"));
  it("legacy-status-reference-hint-review", () => expectHint("reference"));
  it("legacy-status-attached-hint-review", () => expectHint("attached"));
  it("legacy-status-needs_review-hint-review", () => expectHint("needs_review"));
  it("legacy-status-rejected-hint-review", () => expectHint("rejected"));
  it("legacy-status-superseded-hint-review", () => expectHint("superseded"));
});
describe("legacy confidence fidelity", () => {
  it("legacy-confidence-extracted-ceiling-read", () => {
    expect(fidelityForLegacyConfidence("EXTRACTED")).toEqual({ ceiling: "read", candidate: "unknown" });
  });
  it("legacy-confidence-inferred-ceiling-inferred", () => {
    expect(fidelityForLegacyConfidence("INFERRED")).toEqual({ ceiling: "inferred", candidate: "unknown" });
  });
  it("legacy-confidence-ambiguous-ceiling-unknown", () => {
    expect(fidelityForLegacyConfidence("AMBIGUOUS")).toEqual({ ceiling: "unknown", candidate: "unknown" });
  });
  it("legacy-candidate-above-ceiling-refused-by-table", () => {
    expect(candidateAboveCeiling("inferred", "read")).toBe(true);
    expect(candidateAboveCeiling("proposed", "inferred")).toBe(true);
    expect(candidateAboveCeiling("read", "unknown")).toBe(true);
    expect(candidateAboveCeiling("read", "read")).toBe(false);
    expect(candidateAboveCeiling("reconstructed", "inferred")).toBe(false);
    expect(candidateAboveCeiling("unknown", "unknown")).toBe(false);
  });
});
describe("legacy lifecycle reality queue", () => {
  const expectQueued = (value: string): void => {
    expect(realityEntryForLegacyLifecycle("lifecycle", value)).toEqual({
      field: "lifecycle", rawValue: value, queued: "reality-evidence",
      reality: { value: "unknown", basis: "unknown" },
    });
  };
  it("legacy-lifecycle-draft-queued-unknown", () => expectQueued("draft"));
  it("legacy-lifecycle-published-queued-unknown", () => expectQueued("published"));
  it("legacy-lifecycle-deprecated-queued-unknown", () => expectQueued("deprecated"));
  it("legacy-lifecycle-superseded-queued-unknown", () => expectQueued("superseded"));
  it("legacy-lifecycle-current-queued-unknown", () => expectQueued("current"));
  it("legacy-lifecycle-proposed-queued-unknown", () => expectQueued("proposed"));
  it("legacy-lifecycle-retired-queued-unknown", () => expectQueued("retired"));
});
describe("legacy tables closed", () => {
  it("legacy-tables-match-fixture-enumerations", () => {
    const f = fixture();
    expect(LEGACY_ONTOLOGY_STATUSES).toEqual(f.statuses);
    expect(Object.keys(LEGACY_STATUS_HINTS).sort()).toEqual([...(f.statuses as string[])].sort());
    expect(Object.keys(LEGACY_CONFIDENCE_FIDELITY).sort()).toEqual([...(f.confidences as string[])].sort());
    expect(LEGACY_LIFECYCLE_VALUES).toEqual(f.lifecycles);
    expect(new Set(LEGACY_LIFECYCLE_VALUES).size).toBe(7);
  });
  it("legacy-tables-have-no-default-branch", () => {
    for (const bad of ["telepathic", "", "EXTRACTED", null, undefined, 42, [], {}]) {
      expect(hintForLegacyStatus(bad)).toBeUndefined();
      expect(realityEntryForLegacyLifecycle("lifecycle", bad)).toBeUndefined();
    }
    for (const bad of ["extracted", "inferred", "", null, undefined, 42, [], {}]) {
      expect(fidelityForLegacyConfidence(bad)).toBeUndefined();
    }
    expect(realityEntryForLegacyLifecycle("lifecycle", "draft")?.field).toBe("lifecycle");
  });
});
