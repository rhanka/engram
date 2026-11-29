import { createHash, createPrivateKey, createPublicKey, sign } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import {
  createVerdictLedger,
  MAX_DEPTH,
  MAX_SIZE,
  MAX_TEXT,
  TRACK_VERDICT_REVIEW_STATUS_BIJECTION,
  VERDICT_LEDGER_DIAGNOSTIC_CODES,
  type TrackTemplateRef,
  type VerdictLedger,
} from "../src/lineage-registry/verdict-ledger.js";
import type { Sha256Digest } from "../src/metamodel-contracts.js";

const NOW = "2026-05-01T10:00:00.000Z";

function jcs(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(jcs).join(",")}]`;
  const entries = Object.entries(value).filter(([, v]) => v !== undefined);
  entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${jcs(v)}`).join(",")}}`;
}

const sha256HexRaw = (text: string): string => createHash("sha256").update(text, "utf8").digest("hex");
const sha256 = (bytes: string): Sha256Digest => `sha256:${sha256HexRaw(bytes)}`;
const diagSites = (
  res: { readonly diagnostics?: ReadonlyArray<{ readonly code: string; readonly path: string }> },
): string[] => (res.diagnostics ?? []).map((d) => `${d.code}@${d.path}`);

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

    const ledger = createVerdictLedger({ clock: { now: () => NOW } });
    const ref: TrackTemplateRef = {
      lineage: "track",
      templateId: "synth.track-domain",
      templateVersion: "1.0.0",
      templateDigestSha256: `sha256:${"b".repeat(64)}`,
    };
    const trackBase = {
      verdictId: "vt-1",
      targetRecordId: "r-1",
      gateScope: "project-domain" as const,
      verdictAuthority: "track" as const,
      origin: "track-analyst" as const,
      engineKind: "rules-decision-engine" as const,
      verdict: "allow" as const,
      proposalDisposition: "accepted" as const,
      appliedRuleIds: ["r1"],
      rationale: "ok",
      templateRef: ref,
    };
    const engBase = {
      verdictId: "ve-1",
      targetRecordId: "r-eng",
      gateScope: "metamodel-and-privacy" as const,
      verdictAuthority: "engram" as const,
      origin: "engram-front" as const,
      engineKind: "rules-decision-engine" as const,
      verdict: "allow" as const,
      proposalDisposition: "stays-proposed" as const,
      appliedRuleIds: ["d7"],
      rationale: "clean",
      metamodelVersion: "engram.metamodel/v1" as const,
    };

    // Unverified write stays proposed.
    expect(ledger.getEffectiveTrackStatus("r-unseen")).toEqual({
      ok: true,
      targetRecordId: "r-unseen",
      reviewStatus: "proposed",
      engramBlocked: false,
      acceptedForProjection: false,
      authoritativeTrackVerdict: null,
      engramVerdict: null,
      history: [],
    });

    // Symmetric authority/scope/field/bijection guards and closed schema (M6: no D1-only extra fields).
    const invalidVerdicts: ReadonlyArray<readonly [Record<string, unknown>, string]> = [
      [{ ...trackBase, verdictAuthority: "engram" }, "VL_AUTHORITY_SCOPE_MISMATCH@verdict.verdictAuthority"],
      [{ ...engBase, verdictAuthority: "track" }, "VL_AUTHORITY_SCOPE_MISMATCH@verdict.verdictAuthority"],
      [{ ...trackBase, templateRef: undefined }, "VL_AUTHORITY_SCOPE_MISMATCH@verdict.templateRef"],
      [
        { ...trackBase, metamodelVersion: "engram.metamodel/v1" },
        "VL_AUTHORITY_SCOPE_MISMATCH@verdict.metamodelVersion",
      ],
      [{ ...engBase, metamodelVersion: undefined }, "VL_AUTHORITY_SCOPE_MISMATCH@verdict.metamodelVersion"],
      [{ ...engBase, templateRef: ref }, "VL_AUTHORITY_SCOPE_MISMATCH@verdict.templateRef"],
      [{ ...engBase, proposalDisposition: "accepted" }, "VL_INVALID_VERDICT_DISPOSITION_PAIR@verdict"],
      [{ ...trackBase, proposalDisposition: "stays-proposed" }, "VL_INVALID_VERDICT_DISPOSITION_PAIR@verdict"],
      [{ ...trackBase, authorId: "alice" }, "MM_SYNTAX_NON_PLAIN_OBJECT@verdict.authorId"],
      [{ ...trackBase, thirdPartyReviewerId: "bob" }, "MM_SYNTAX_NON_PLAIN_OBJECT@verdict.thirdPartyReviewerId"],
      [{ ...trackBase, supersedesVerdictId: "v-0" }, "MM_SYNTAX_NON_PLAIN_OBJECT@verdict.supersedesVerdictId"],
    ];
    for (const [payload, expectedSite] of invalidVerdicts) {
      const r = ledger.recordVerdict(payload);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(diagSites(r)).toEqual([expectedSite]);
    }
  });
});
