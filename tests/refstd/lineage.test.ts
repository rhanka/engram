import { describe, expect, it } from "vitest";
import { RECALL_FORMAT, acceptCoreElement, type AcceptanceInput, type RecallDisposition } from "../../src/refstd/lineage.js";

const LOT = "b".repeat(64);
const OTHER = "e".repeat(64);
const D1 = "1".repeat(64);
const COUNSEL = "c".repeat(64);
const EVIDENCE = "d".repeat(64);
const LINEAGES = [
  { family: "fam-alpha", independence: "independent" },
  { family: "fam-beta", independence: "independent" },
] as const;
const provenance = {
  element: "Capability",
  kind: "core-element",
  authoredFrom: "session-1",
  citations: [
    { ledgerId: "ledger-alpha", locator: "locator:alpha", family: "fam-alpha" },
    { ledgerId: "ledger-beta", locator: "locator:beta", family: "fam-beta" },
  ],
  trainingIndependence: "unverifiable",
} as const;
const session = { session: "session-1", memory: "off", inputs: [{ digest: D1 }] };
const review = {
  reviewer: "reviewer-a",
  readOnlyCitedPassages: true,
  confirmations: [
    { ledgerId: "ledger-alpha", follows: true },
    { ledgerId: "ledger-beta", follows: true },
  ],
};
const disposition = (over: Record<string, unknown> = {}): RecallDisposition => ({
  format: RECALL_FORMAT,
  lotDigest: LOT,
  models: [{ model: "model-a", version: "1.0" }],
  trainingIndependence: "unverifiable",
  counselDigest: COUNSEL,
  decision: "accept",
  ...over,
} as RecallDisposition);
const input = (over: Record<string, unknown> = {}): AcceptanceInput => ({
  lotDigest: LOT,
  provenance,
  lineages: LINEAGES,
  session,
  review,
  similarity: [],
  ratification: { lotDigest: LOT, owner: "owner-a" },
  disposition: disposition(),
  ...over,
} as AcceptanceInput);
const run = (over: Record<string, unknown> = {}) => acceptCoreElement(input(over));

describe("N2 lineage: acceptCoreElement", () => {
  it("promotes only with the six conditions", () => {
    expect(run()).toEqual({ status: "ok", element: "Capability", conditions: [1, 2, 3, 4, 5, 6] });
  });

  it("refuses five conditions met and no disposition", () => {
    expect(run({ disposition: undefined }))
      .toMatchObject({ status: "refused", code: "refstd-acceptance-disposition-missing", condition: 6 });
  });

  it("refuses a disposition of another digest", () => {
    expect(run({ disposition: disposition({ lotDigest: OTHER }) }))
      .toMatchObject({ status: "refused", code: "refstd-acceptance-disposition-stale", condition: 6 });
  });

  it("refuses a refuse decision", () => {
    expect(run({ disposition: disposition({ decision: "refuse" }) }))
      .toMatchObject({ status: "refused", code: "refstd-acceptance-disposition-refused", condition: 6 });
  });

  it("refuses an unmet condition and accepts a backed one", () => {
    const withConditions = (conditions: unknown[]) => disposition({ decision: "accept-with-conditions", conditions });
    expect(run({ disposition: withConditions([{ condition: "cond-1", evidenceDigest: "unknown" }]) }))
      .toMatchObject({ status: "refused", code: "refstd-acceptance-disposition-condition-unmet", condition: 6 });
    expect(run({ disposition: withConditions([]) }))
      .toMatchObject({ status: "refused", code: "refstd-acceptance-disposition-invalid", condition: 6 });
    expect(run({ disposition: withConditions([{ condition: "cond-1", evidenceDigest: EVIDENCE }]) })).toMatchObject({ status: "ok" });
  });

  it("refuses no review or ratification, and a stale ratification", () => {
    expect(run({ review: undefined }))
      .toMatchObject({ status: "refused", code: "refstd-acceptance-review-missing", condition: 3 });
    expect(run({ review: { ...review, confirmations: [review.confirmations[0]] } }))
      .toMatchObject({ status: "refused", code: "refstd-acceptance-review-incomplete", condition: 3 });
    expect(run({ review: { ...review, readOnlyCitedPassages: false } }))
      .toMatchObject({ status: "refused", code: "refstd-acceptance-review-incomplete", condition: 3 });
    expect(run({ ratification: undefined }))
      .toMatchObject({ status: "refused", code: "refstd-acceptance-ratification-missing", condition: 5 });
    expect(run({ ratification: { lotDigest: OTHER, owner: "owner-a" } }))
      .toMatchObject({ status: "refused", code: "refstd-acceptance-ratification-stale", condition: 5 });
  });

  it("refuses a writing session that is not isolated", () => {
    for (const bad of [undefined, { ...session, memory: "on" }, { ...session, inputs: [] }]) {
      expect(run({ session: bad })).toMatchObject({ status: "refused", code: "refstd-acceptance-isolation", condition: 1 });
    }
  });

  it("refuses provenance that fails condition 2", () => {
    const one = { ...provenance, citations: [provenance.citations[0]] };
    expect(run({ provenance: one }))
      .toMatchObject({ status: "refused", code: "refstd-provenance-lineages-insufficient", condition: 2 });
    expect(run({ lineages: [] }))
      .toMatchObject({ status: "refused", code: "refstd-provenance-lineage-missing", condition: 2 });
  });

  it("refuses an unexplained L3 match", () => {
    expect(run({ similarity: [{ explained: false }] }))
      .toMatchObject({ status: "refused", code: "refstd-acceptance-similarity-unexplained", condition: 4 });
    expect(run({ similarity: [{ explained: true }] })).toMatchObject({ status: "ok" });
  });

  it("carries not-applicable only for a lot no model touched, backed by its manifests", () => {
    const noModel = { decision: "not-applicable", models: [], sessionManifests: ["session-1"] };
    expect(run({ disposition: disposition(noModel) })).toMatchObject({ status: "ok" });
    expect(run({ disposition: disposition({ ...noModel, sessionManifests: [] }) }))
      .toMatchObject({ status: "refused", code: "refstd-acceptance-disposition-invalid", condition: 6 });
    expect(run({ disposition: disposition({ ...noModel, models: [{ model: "model-a", version: "1.0" }] }) }))
      .toMatchObject({ status: "refused", code: "refstd-acceptance-disposition-invalid", condition: 6 });
    expect(run({ disposition: disposition({ models: [] }) }))
      .toMatchObject({ status: "refused", code: "refstd-acceptance-disposition-invalid", condition: 6 });
  });

  it("closes malformed input without throwing", () => {
    for (const bad of [null, undefined, 42, "str", {}, { lotDigest: "x" }, { lotDigest: LOT }, { ...input(), provenance: null }]) {
      expect(acceptCoreElement(bad as never)).toMatchObject({ status: "refused" });
    }
    expect(acceptCoreElement(input({ disposition: disposition({ trainingIndependence: "verified" }) })))
      .toMatchObject({ status: "refused", code: "refstd-acceptance-disposition-invalid" });
    expect(acceptCoreElement(input({ disposition: disposition({ counselDigest: "" }) })))
      .toMatchObject({ status: "refused", code: "refstd-acceptance-disposition-invalid" });
  });
});
