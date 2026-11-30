import { describe, expect, it } from "vitest";
import {
  deriveSessionFrontIdempotencyKey,
  validateSessionExtractionProposalBatch,
  type ExtractedCandidateItem,
  type SessionContextAmendmentV1,
  type SessionExtractionProposalBatch,
} from "../src/session-front-contracts.js";
import { EXTRACTION_SEMANTICS_VERSION } from "../src/extraction-batch.js";
import { deriveSessionContextSelectorId } from "../src/session-context/gate.js";

const TENANT_ID = "tenant-sj10";
const WORKSPACE_ID = "workspace-sj10";
const WORKTREE_ID = `wt:${"a".repeat(64)}`;
const SESSION_ID = "sess_pseudo:0123456789abcdef0123456789abcdef";
const DEADLINE_AT = "2026-06-02T00:00:00.000Z";
const SHADOW_MODEL = "anthropic:claude-haiku-4";
const CONTENT_DIGEST = `sha256:${"1".repeat(64)}` as const;

const captureFailure = (code: string, message: string, retryable = false) => ({
  ok: false,
  error: { code, operation: "capture", message, retryable },
});

function makeBatch(
  sourceEventRecordIds: readonly string[],
  sourceId: string,
  contextAmendments?: readonly SessionContextAmendmentV1[],
  candidates: readonly ExtractedCandidateItem[] = [],
): SessionExtractionProposalBatch {
  return {
    schemaVersion: "engram.session-extraction/v1",
    idempotencyKey: deriveSessionFrontIdempotencyKey({ sourceKind: "extraction", sourceId }),
    tenantId: TENANT_ID,
    workspaceId: WORKSPACE_ID,
    derivedWorktreeId: WORKTREE_ID,
    sessionPseudoId: SESSION_ID,
    sourceEventRecordIds,
    extractor: {
      kind: "light-permanent-llm",
      modelOrAdapterId: SHADOW_MODEL,
      extractionSemanticsVersion: EXTRACTION_SEMANTICS_VERSION,
      llmMeshAttemptRef: "attempt-sj10",
    },
    purposeRef: "memory.capture.session/v1",
    retention: { derivative_rule: "retain" },
    candidates,
    authorization: { credential: "grant-sj10" },
    deadlineAt: DEADLINE_AT,
    ...(contextAmendments === undefined ? {} : { contextAmendments }),
  };
}

describe("SJ-10: the shadow's output in the journal", () => {
  it("accepts optional contextAmendments on SessionExtractionProposalBatch", () => {
    const base = makeBatch(["ev-1"], "s1f-base");
    expect(validateSessionExtractionProposalBatch(base)).toStrictEqual({ ok: true, value: base });
    const withEmpty = makeBatch(["ev-1"], "s1f-empty", []);
    expect(validateSessionExtractionProposalBatch(withEmpty)).toStrictEqual({
      ok: true,
      value: withEmpty,
    });
  });

  it("validates batch contextAmendments closed schema, bounds, four-forms, and rejects agent spoofing", () => {
    const validKeep: SessionContextAmendmentV1 = {
      op: "keep",
      by: "shadow",
      authorModelRef: SHADOW_MODEL,
      sourceEventRecordIds: ["ev-1"],
      basedOnVersion: 0,
      match: { kind: "text", text: "x" },
    };
    const validDrop: SessionContextAmendmentV1 = {
      op: "drop",
      by: "shadow",
      authorModelRef: SHADOW_MODEL,
      sourceEventRecordIds: ["ev-1"],
      basedOnVersion: 1,
      selectorId: deriveSessionContextSelectorId({ kind: "text", text: "x" }),
    };
    const minRefKeep: SessionContextAmendmentV1 = {
      op: "keep",
      by: "shadow",
      authorModelRef: SHADOW_MODEL,
      sourceEventRecordIds: ["e"],
      basedOnVersion: 0,
      match: { kind: "ref", ref: "r" },
    };
    const validRefKeep: SessionContextAmendmentV1 = {
      op: "keep",
      by: "shadow",
      authorModelRef: "",
      sourceEventRecordIds: [],
      basedOnVersion: 0,
      match: { kind: "ref", ref: "a".repeat(4_096) },
    };
    const maxTextKeep: SessionContextAmendmentV1 = {
      op: "keep",
      by: "shadow",
      authorModelRef: "m".repeat(512),
      sourceEventRecordIds: Array.from({ length: 256 }, (_, i) => `ev-${i}`),
      basedOnVersion: 0,
      match: { kind: "text", text: "t".repeat(8_192) },
    };
    const base = makeBatch(["ev-1"], "schema-ok");
    expect(
      validateSessionExtractionProposalBatch({
        ...base,
        contextAmendments: [validKeep, validDrop, minRefKeep, validRefKeep, maxTextKeep],
      }).ok,
    ).toBe(true);
    expect(
      validateSessionExtractionProposalBatch({
        ...base,
        contextAmendments: Array.from({ length: 256 }, () => validKeep),
      }).ok,
    ).toBe(true);
    expect(
      validateSessionExtractionProposalBatch({
        ...base,
        contextAmendments: Array.from({ length: 257 }, () => validKeep),
      }),
    ).toStrictEqual(captureFailure("INVALID_SCHEMA", "contextAmendments is invalid"));

    const invalidBatches: readonly [string, unknown][] = [
      ["contextAmendments null", { ...base, contextAmendments: null }],
      ["contextAmendments undefined", { ...base, contextAmendments: undefined }],
      ["contextAmendments unknown", { ...base, contextAmendments: "unknown" }],
      ["contextAmendments object", { ...base, contextAmendments: {} }],
      ["amendment null", { ...base, contextAmendments: [null] }],
      ["amendment array", { ...base, contextAmendments: [[]] }],
      ["amendment op unknown", { ...base, contextAmendments: [{ ...validKeep, op: "unknown" }] }],
      ["amendment by agent", { ...base, contextAmendments: [{ ...validKeep, by: "agent" }] }],
      ["amendment by unknown", { ...base, contextAmendments: [{ ...validKeep, by: "unknown" }] }],
      ["amendment extra key", { ...base, contextAmendments: [{ ...validKeep, extra: 1 }] }],
      ["keep match null", { ...base, contextAmendments: [{ ...validKeep, match: null }] }],
      [
        "keep match ref extra",
        { ...base, contextAmendments: [{ ...validKeep, match: { kind: "ref", ref: "r", x: 1 } }] },
      ],
      ["keep text empty", { ...base, contextAmendments: [{ ...validKeep, match: { kind: "text", text: "" } }] }],
      [
        "keep text 8193 bytes",
        { ...base, contextAmendments: [{ ...validKeep, match: { kind: "text", text: "t".repeat(8_193) } }] },
      ],
      ["keep ref empty", { ...base, contextAmendments: [{ ...validKeep, match: { kind: "ref", ref: "" } }] }],
      [
        "keep ref 4097 bytes",
        { ...base, contextAmendments: [{ ...validKeep, match: { kind: "ref", ref: "r".repeat(4_097) } }] },
      ],
      [
        "keep match withheld",
        { ...base, contextAmendments: [{ ...validKeep, match: { kind: "withheld", textDigest: CONTENT_DIGEST } }] },
      ],
      [
        "keep match extra",
        { ...base, contextAmendments: [{ ...validKeep, match: { kind: "text", text: "a", x: 1 } }] },
      ],
      ["drop with match", { ...base, contextAmendments: [{ ...validDrop, match: { kind: "text", text: "a" } }] }],
      [
        "drop uppercase hex selectorId",
        { ...base, contextAmendments: [{ ...validDrop, selectorId: `scs_${"A".repeat(64)}` }] },
      ],
      ["drop bad selectorId", { ...base, contextAmendments: [{ ...validDrop, selectorId: "scs_123" }] }],
      [
        "sources > 256",
        {
          ...base,
          contextAmendments: [{ ...validKeep, sourceEventRecordIds: Array.from({ length: 257 }, (_, i) => `e${i}`) }],
        },
      ],
      ["basedOnVersion -1", { ...base, contextAmendments: [{ ...validKeep, basedOnVersion: -1 }] }],
      ["basedOnVersion -0", { ...base, contextAmendments: [{ ...validKeep, basedOnVersion: -0 }] }],
      ["authorModelRef null", { ...base, contextAmendments: [{ ...validKeep, authorModelRef: null }] }],
      ["authorModelRef undefined", { ...base, contextAmendments: [{ ...validKeep, authorModelRef: undefined }] }],
      ["authorModelRef 513 bytes", { ...base, contextAmendments: [{ ...validKeep, authorModelRef: "m".repeat(513) }] }],
    ];
    for (const [label, candidate] of invalidBatches) {
      const res = validateSessionExtractionProposalBatch(candidate);
      expect(res.ok, label).toBe(false);
      if (!res.ok) expect(res.error.code, label).toBe("INVALID_SCHEMA");
    }
  });
});
