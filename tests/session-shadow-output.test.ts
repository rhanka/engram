import { describe, expect, it } from "vitest";
import {
  deriveSessionFrontIdempotencyKey,
  validateSessionExtractionProposalBatch,
  type ExtractedCandidateItem,
  type SessionContextAmendmentV1,
  type SessionExtractionProposalBatch,
} from "../src/session-front-contracts.js";
import { EXTRACTION_SEMANTICS_VERSION } from "../src/extraction-batch.js";
import {
  admitAuthoredViewEntry,
  admitShadowSelector,
} from "../src/session-context/engine.js";
import { deriveSessionContextSelectorId } from "../src/session-context/gate.js";

const TENANT_ID = "tenant-sj10";
const WORKSPACE_ID = "workspace-sj10";
const WORKTREE_ID = `wt:${"a".repeat(64)}`;
const SESSION_ID = "sess_pseudo:0123456789abcdef0123456789abcdef";
const DEADLINE_AT = "2026-06-02T00:00:00.000Z";
const SHADOW_MODEL = "anthropic:claude-haiku-4";
const MAIN_MODEL = "anthropic:claude-sonnet-4";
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

function makeSingleReadProxy<T extends object>(value: T): {
  readonly proxy: T;
  readonly reads: PropertyKey[];
} {
  const reads: PropertyKey[] = [];
  const proxy = new Proxy(value, {
    getOwnPropertyDescriptor(target, key) {
      reads.push(key);
      return Reflect.getOwnPropertyDescriptor(target, key);
    },
  });
  return { proxy, reads };
}

function makeRevokedProxy(): unknown {
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  return proxy;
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

  it("refuses unattributed and hostile shadow selectors with single-read closed-schema checks", () => {
    const match = { kind: "text" as const, text: "proxy check" };
    const selectorId = deriveSessionContextSelectorId(match);
    const evId = "raw_ev_1";
    const validSelector = {
      selectorId,
      match,
      by: "shadow" as const,
      authorModelRef: SHADOW_MODEL,
      sourceEventRecordIds: [evId],
    };
    const { proxy: selProxy, reads: selReads } = makeSingleReadProxy(validSelector);
    const admitted = admitShadowSelector(selProxy, { existingEventRecordIds: [evId] });
    expect(admitted).toStrictEqual({ ok: true, value: validSelector });
    expect(selReads).toStrictEqual(["selectorId", "match", "by", "authorModelRef", "sourceEventRecordIds"]);
    if (!admitted.ok) return;
    expect(Object.isFrozen(admitted)).toBe(true);
    expect(Object.getPrototypeOf(admitted.value)).toBe(Object.prototype);
    expect(Object.isFrozen(admitted.value)).toBe(true);

    const cyclic: Record<string, unknown> = { ...validSelector };
    cyclic.self = cyclic;
    const nonEnum = Object.defineProperty({ ...validSelector }, "by", {
      value: "shadow",
      enumerable: false,
    });
    const reordered = new Proxy([evId], { ownKeys: () => ["0", "length"] });
    const badOrder = new Proxy(["a", "b"], { ownKeys: () => ["1", "0", "length"] });
    const sparseLen = new Proxy(["a"], {
      ownKeys: () => ["1", "length"],
      getOwnPropertyDescriptor(target, key) {
        return key === "1"
          ? Reflect.getOwnPropertyDescriptor(target, "0")
          : Reflect.getOwnPropertyDescriptor(target, key);
      },
    });
    const nonEnumArr = Object.defineProperty([evId], "0", { value: evId, enumerable: false });
    const subArr = Object.setPrototypeOf([evId], Object.prototype);
    const nonPlainSel = Object.assign(new (class SelectorBox {})(), validSelector);
    expect(admitShadowSelector({ ...validSelector, sourceEventRecordIds: reordered }).ok).toBe(true);
    for (const hostile of [
      makeRevokedProxy(),
      new Date(),
      nonPlainSel,
      cyclic,
      nonEnum,
      { ...validSelector, get by() { throw new Error("boom"); } },
      { ...validSelector, sourceEventRecordIds: badOrder },
      { ...validSelector, sourceEventRecordIds: sparseLen },
      { ...validSelector, sourceEventRecordIds: nonEnumArr },
      { ...validSelector, sourceEventRecordIds: subArr },
      { ...validSelector, selectorId: deriveSessionContextSelectorId({ kind: "text", text: "other" }) },
      { ...validSelector, by: "agent", authorModelRef: "bad-model" },
      { ...validSelector, authorModelRef: `${SHADOW_MODEL} ` },
      { ...validSelector, authorModelRef: ` ${SHADOW_MODEL}` },
      { ...validSelector, authorModelRef: `p:${"a".repeat(255)}` },
      { ...validSelector, authorModelRef: `p:${"\u00e9".repeat(128)}` },
      { ...validSelector, authorModelRef: ":model" },
      { ...validSelector, authorModelRef: "provider:" },
      { ...validSelector, sourceEventRecordIds: ["bad\x01id"] },
      { ...validSelector, sourceEventRecordIds: [" raw_ev_1"] },
      { ...validSelector, sourceEventRecordIds: ["raw_ev_1 "] },
      { ...validSelector, sourceEventRecordIds: ["x".repeat(513)] },
      { ...validSelector, sourceEventRecordIds: Array.from({ length: 257 }, (_, i) => `e${i}`) },
    ]) {
      expect(admitShadowSelector(hostile).ok).toBe(false);
    }
    expect(
      admitShadowSelector({ ...validSelector, sourceEventRecordIds: ["e"] }, { existingEventRecordIds: ["e"] }),
    ).toStrictEqual({ ok: true, value: { ...validSelector, sourceEventRecordIds: ["e"] } });
    expect(
      admitShadowSelector({
        ...validSelector,
        sourceEventRecordIds: Array.from({ length: 256 }, (_, i) => `e${i}`),
      }).ok,
    ).toBe(true);
    expect(
      admitShadowSelector({ ...validSelector, authorModelRef: `p:${"a".repeat(254)}` }).ok,
    ).toBe(true);
    expect(
      admitShadowSelector({ ...validSelector, authorModelRef: `p:${"\u00e9".repeat(127)}` }).ok,
    ).toBe(true);
    expect(
      admitShadowSelector({ selectorId, match, by: "agent", sourceEventRecordIds: [] }).ok,
    ).toBe(true);
    expect(
      admitShadowSelector({
        selectorId,
        match,
        by: "agent",
        authorModelRef: MAIN_MODEL,
        sourceEventRecordIds: [],
      }),
    ).toStrictEqual({
      ok: true,
      value: {
        selectorId,
        match,
        by: "agent",
        authorModelRef: MAIN_MODEL,
        sourceEventRecordIds: [],
      },
    });
    const exact1024 = [evId, ...Array.from({ length: 1023 }, (_, i) => `e${i}`)];
    expect(admitShadowSelector(validSelector, { existingEventRecordIds: exact1024 }).ok).toBe(true);
    expect(admitShadowSelector(validSelector, {}).ok).toBe(true);
    for (const badOpts of [
      { existingEventRecordIds: Array.from({ length: 1025 }, (_, i) => `e${i}`) },
      { existingEventRecordIds: [evId], extra: 1 },
      { extra: 1 },
      { existingEventRecordIds: null },
      { existingEventRecordIds: undefined },
      { existingEventRecordIds: "unknown" },
      { existingEventRecordIds: [" spaced"] },
      null,
      "unknown",
      makeRevokedProxy(),
    ]) {
      expect(admitShadowSelector(validSelector, badOpts as never)).toStrictEqual(
        captureFailure("INVALID_SCHEMA", "Invalid session context selector."),
      );
    }
    expect(
      admitShadowSelector(validSelector, { existingEventRecordIds: [evId, "x".repeat(512)] }).ok,
    ).toBe(true);
  });

  it("refuses unattributed, code-with-model, dreaming-uncited, and malformed authored view items", () => {
    const evId = "raw_ev_1";
    const codeItem = {
      ref: "code:1",
      text: "x".repeat(65_536),
      slice: "track" as const,
      disclosure: "text" as const,
      authoredBy: "code" as const,
      sourceEventRecordIds: [],
      subject: "s".repeat(256),
    };
    const admittedCode = admitAuthoredViewEntry(codeItem);
    expect(admittedCode).toStrictEqual({ ok: true, value: codeItem });
    expect(Object.isFrozen(admittedCode)).toBe(true);
    if (admittedCode.ok) expect(Object.isFrozen(admittedCode.value)).toBe(true);

    const minItem = {
      ref: "r",
      text: "a",
      digest: CONTENT_DIGEST,
      slice: "git" as const,
      disclosure: "reference" as const,
      authoredBy: "code" as const,
      sourceEventRecordIds: [],
      subject: "s",
    };
    expect(admitAuthoredViewEntry(minItem)).toStrictEqual({ ok: true, value: minItem });
    expect(admitAuthoredViewEntry({ ...minItem, ref: "p".repeat(600) }).ok).toBe(true);
    expect(admitAuthoredViewEntry({ ...minItem, ref: "p".repeat(4_096) }).ok).toBe(true);
    expect(admitAuthoredViewEntry({ ...minItem, ref: "p".repeat(4_097) })).toStrictEqual(
      captureFailure("INVALID_SCHEMA", "Invalid authored view item."),
    );

    expect(
      admitAuthoredViewEntry({ ...codeItem, authorModelRef: SHADOW_MODEL }),
    ).toStrictEqual(captureFailure("INVALID_SCHEMA", "Code-authored item must not set authorModelRef."));
    expect(
      admitAuthoredViewEntry({
        ref: "dream:1",
        text: "recalled",
        authoredBy: "dreaming",
        sourceEventRecordIds: [],
      }),
    ).toStrictEqual(captureFailure("INVALID_SCHEMA", "Dreaming item requires at least one cited event."));
    expect(
      admitAuthoredViewEntry({
        ref: "dream:1",
        text: "recalled",
        authoredBy: "dreaming",
        sourceEventRecordIds: [evId],
      }).ok,
    ).toBe(true);
    expect(
      admitAuthoredViewEntry({
        ref: "dream:2",
        text: "recalled with model",
        authoredBy: "dreaming",
        authorModelRef: SHADOW_MODEL,
        sourceEventRecordIds: [evId],
      }),
    ).toStrictEqual({
      ok: true,
      value: {
        ref: "dream:2",
        text: "recalled with model",
        authoredBy: "dreaming",
        authorModelRef: SHADOW_MODEL,
        sourceEventRecordIds: [evId],
      },
    });
    for (const badDreamModel of ["", "unknown", null, undefined, "bad-model", `${SHADOW_MODEL} `]) {
      expect(
        admitAuthoredViewEntry({
          ref: "dream:bad",
          text: "recalled",
          authoredBy: "dreaming",
          authorModelRef: badDreamModel,
          sourceEventRecordIds: [evId],
        }),
      ).toStrictEqual(captureFailure("INVALID_SCHEMA", "Invalid authored view item."));
    }
    for (const badEntry of [
      makeRevokedProxy(),
      { ...codeItem, ref: "" },
      { ...codeItem, ref: " padded" },
      { ...codeItem, ref: "bad\x01ref" },
      { ...codeItem, text: "" },
      { ...codeItem, text: "x".repeat(65_537) },
      { ...codeItem, subject: "" },
      { ...codeItem, subject: " padded" },
      { ...codeItem, subject: "s".repeat(257) },
      { ...codeItem, slice: ["memory"] },
      { ...codeItem, slice: "unknown" },
      { ...codeItem, authoredBy: ["code"] },
      { ...codeItem, disclosure: "unknown" },
      { ...codeItem, digest: "bad" },
    ]) {
      expect(admitAuthoredViewEntry(badEntry)).toStrictEqual(
        captureFailure("INVALID_SCHEMA", "Invalid authored view item."),
      );
    }
  });
});
