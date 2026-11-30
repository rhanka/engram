import { describe, expect, it } from "vitest";
import {
  deriveSessionFrontIdempotencyKey,
  validateSessionExtractionProposalBatch,
  type ExtractedCandidateItem,
  type SessionContextAmendmentV1,
  type SessionExtractionProposalBatch,
} from "../src/session-front-contracts.js";
import { EXTRACTION_SEMANTICS_VERSION } from "../src/extraction-batch.js";

const TENANT_ID = "tenant-sj10";
const WORKSPACE_ID = "workspace-sj10";
const WORKTREE_ID = `wt:${"a".repeat(64)}`;
const SESSION_ID = "sess_pseudo:0123456789abcdef0123456789abcdef";
const DEADLINE_AT = "2026-06-02T00:00:00.000Z";
const SHADOW_MODEL = "anthropic:claude-haiku-4";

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
});
