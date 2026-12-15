// Lot SC7: closed legacy tables — OntologyStatus hints, Confidence fidelity, lifecycle reality queue (§SC7).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Result } from "../src/status-confidence/diagnostics.js";
import {
  LEGACY_CONFIDENCE_FIDELITY,
  LEGACY_LIFECYCLE_VALUES,
  LEGACY_ONTOLOGY_STATUSES,
  LEGACY_STATUS_HINTS,
  fidelityCandidateFor,
  fidelityForLegacyConfidence,
  fidelityWithinCeiling,
  hintForLegacyStatus,
  realityEntryForLegacyLifecycle,
} from "../src/status-confidence/legacy-tables.js";
const fixture = (): Record<string, unknown> =>
  JSON.parse(readFileSync(new URL("./fixtures/status-confidence/F-legacy.json", import.meta.url), "utf8")) as Record<string, unknown>;
const codes = (r: Result<unknown>): readonly string[] => (r.ok ? [] : r.diagnostics.map((d) => d.code));
const unwrap = <T>(r: Result<T>): T => {
  if (!r.ok) throw new Error(`refused: ${r.diagnostics.map((d) => d.code).join(",")}`);
  return r.value;
};
const expectHint = (status: string): void => {
  expect(unwrap(hintForLegacyStatus(status))).toEqual({ status, hint: `hint:${status}`, review: true });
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
    expect(unwrap(fidelityForLegacyConfidence("EXTRACTED"))).toEqual({ ceiling: "read", candidate: "unknown" });
  });
  it("legacy-confidence-inferred-ceiling-inferred", () => {
    expect(unwrap(fidelityForLegacyConfidence("INFERRED"))).toEqual({ ceiling: "inferred", candidate: "unknown" });
  });
  it("legacy-confidence-ambiguous-ceiling-unknown", () => {
    expect(unwrap(fidelityForLegacyConfidence("AMBIGUOUS"))).toEqual({ ceiling: "unknown", candidate: "unknown" });
  });
  it("legacy-candidate-above-ceiling-refused-by-table", () => {
    for (const [candidate, ceiling] of [["inferred", "read"], ["proposed", "inferred"], ["read", "unknown"]] as const) {
      expect(codes(fidelityWithinCeiling(candidate, ceiling))).toEqual(["SC_LEGACY_MALFORMED"]);
    }
    for (const [candidate, ceiling] of [["read", "read"], ["reconstructed", "inferred"], ["unknown", "unknown"]] as const) {
      expect(unwrap(fidelityWithinCeiling(candidate, ceiling))).toBe(candidate);
    }
  });
});
describe("legacy lifecycle reality queue", () => {
  const expectQueued = (rawValue: string): void => {
    expect(unwrap(realityEntryForLegacyLifecycle("lifecycle", rawValue))).toEqual({
      field: "lifecycle", rawValue, queued: "reality-evidence",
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
    for (const bad of [null, undefined, 42, [], {}]) {
      expect(codes(hintForLegacyStatus(bad))).toEqual(["SC_LEGACY_MALFORMED"]);
      expect(codes(fidelityForLegacyConfidence(bad))).toEqual(["SC_LEGACY_MALFORMED"]);
      expect(codes(fidelityCandidateFor(bad))).toEqual(["SC_LEGACY_MALFORMED"]);
      expect(codes(realityEntryForLegacyLifecycle("lifecycle", bad))).toEqual(["SC_LEGACY_MALFORMED"]);
    }
    for (const unmapped of ["telepathic", "", "EXTRACTED"]) {
      expect(codes(hintForLegacyStatus(unmapped))).toEqual(["SC_LEGACY_UNMAPPED"]);
      expect(codes(realityEntryForLegacyLifecycle("lifecycle", unmapped))).toEqual(["SC_LEGACY_UNMAPPED"]);
    }
    for (const unmapped of ["extracted", "inferred", ""]) expect(codes(fidelityForLegacyConfidence(unmapped))).toEqual(["SC_LEGACY_UNMAPPED"]);
    expect(codes(fidelityCandidateFor("checked"))).toEqual(["SC_LEGACY_UNMAPPED"]);
    expect(unwrap(realityEntryForLegacyLifecycle("lifecycle", "draft")).field).toBe("lifecycle");
  });
});
describe("review r1", () => {
  it("r1-lookups-refuse-never-undefined", () => {
    for (const bad of [null, undefined, 42, [], {}]) {
      expect(codes(hintForLegacyStatus(bad))).toEqual(["SC_LEGACY_MALFORMED"]);
      expect(codes(fidelityForLegacyConfidence(bad))).toEqual(["SC_LEGACY_MALFORMED"]);
      expect(codes(fidelityCandidateFor(bad))).toEqual(["SC_LEGACY_MALFORMED"]);
      expect(codes(realityEntryForLegacyLifecycle("lifecycle", bad))).toEqual(["SC_LEGACY_MALFORMED"]);
    }
  });
  it("r1-lookup-paths-name-the-field", () => {
    expect(hintForLegacyStatus(42)).toMatchObject({ ok: false, diagnostics: [{ code: "SC_LEGACY_MALFORMED", path: "status" }] });
    expect(fidelityForLegacyConfidence(42)).toMatchObject({ ok: false, diagnostics: [{ path: "confidence" }] });
    expect(fidelityCandidateFor(42)).toMatchObject({ ok: false, diagnostics: [{ path: "fidelity" }] });
    expect(fidelityWithinCeiling("inferred", "read")).toMatchObject({ ok: false, diagnostics: [{ path: "fidelity" }] });
  });
});
describe("review r3", () => {
  it("r3_all_table_helpers_validate_all_args_before_indexing", () => {
    const nullProto = Object.create(null);
    const bads: readonly unknown[] = [null, undefined, nullProto, 42, true, Symbol("x"), [], {}];
    for (const bad of bads) {
      const checks: readonly (() => Result<unknown>)[] = [
        () => hintForLegacyStatus(bad),
        () => fidelityForLegacyConfidence(bad),
        () => fidelityCandidateFor(bad),
        () => fidelityWithinCeiling(bad as never, "read"),
        () => fidelityWithinCeiling("read", bad as never),
        () => fidelityWithinCeiling(bad as never, bad as never),
        () => realityEntryForLegacyLifecycle("lifecycle", bad),
        () => realityEntryForLegacyLifecycle(bad as never, "draft"),
      ];
      for (const call of checks) {
        let res: Result<unknown> | undefined;
        expect(() => { res = call(); }).not.toThrow();
        expect(res?.ok).toBe(false);
        expect(codes(res!)).toEqual(["SC_LEGACY_MALFORMED"]);
      }
    }
    expect(codes(fidelityWithinCeiling("bogus" as never, "read"))).toEqual(["SC_LEGACY_UNMAPPED"]);
    expect(codes(fidelityWithinCeiling("toString" as never, "read"))).toEqual(["SC_LEGACY_UNMAPPED"]);
    expect(codes(fidelityWithinCeiling("read", "bogus" as never))).toEqual(["SC_LEGACY_UNMAPPED"]);
    expect(codes(fidelityWithinCeiling("read", "proposed" as never))).toEqual(["SC_LEGACY_UNMAPPED"]);
    expect(codes(fidelityWithinCeiling("read", "toString" as never))).toEqual(["SC_LEGACY_UNMAPPED"]);
    expect(codes(realityEntryForLegacyLifecycle("", "draft"))).toEqual(["SC_LEGACY_MALFORMED"]);
  });
});
