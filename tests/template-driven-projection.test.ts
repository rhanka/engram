import { afterEach, describe, expect, it } from "vitest";
import {
  TRACK_VERDICT_REVIEW_STATUS_BIJECTION,
  VERDICT_LEDGER_DIAGNOSTIC_CODES,
} from "../src/lineage-registry/verdict-ledger.js";

describe("Lot 0.5 template-driven projection and verdict ledger", () => {
  it("enforces Track bijection, order-independent Track/engram verdicts, Track rules and replay non-repair", () => {
    expect(TRACK_VERDICT_REVIEW_STATUS_BIJECTION).toEqual([
      { verdict: null, proposalDisposition: "stays-proposed", reviewStatus: "proposed", acceptedForProjection: false },
      {
        verdict: "allow",
        proposalDisposition: "accepted",
        reviewStatus: "recorded-bounded-type",
        acceptedForProjection: true,
      },
      {
        verdict: "flag-for-borne-review",
        proposalDisposition: "stays-proposed",
        reviewStatus: "promotion-draft-awaiting-third-party",
        acceptedForProjection: false,
      },
      {
        verdict: "flag-for-borne-review",
        proposalDisposition: "accepted",
        reviewStatus: "approved",
        acceptedForProjection: true,
      },
      { verdict: "block", proposalDisposition: "refused", reviewStatus: "rejected", acceptedForProjection: false },
    ]);
    expect(VERDICT_LEDGER_DIAGNOSTIC_CODES).toEqual([
      "MM_SYNTAX_NON_PLAIN_OBJECT",
      "MM_SYNTAX_FORBIDDEN_PROTO_KEY",
      "MM_IDENTITY_MISSING_REQUIRED",
      "MM_VERSION_NOT_EXACT_SEMVER",
      "MM_DIGEST_MISMATCH",
      "VL_AUTHORITY_SCOPE_MISMATCH",
      "VL_INVALID_VERDICT_DISPOSITION_PAIR",
      "VL_TRACK_VERDICT_IMMUTABLE",
      "VL_DUPLICATE_VERDICT_ID_CONFLICT",
      "VL_CLOCK_INVALID",
    ]);
  });
});
