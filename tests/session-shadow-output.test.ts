import { createHash, createPrivateKey, createPublicKey, sign } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  createEngramSessionIngestFront,
  deriveSessionFrontIdempotencyKey,
  validateSessionExtractionProposalBatch,
  type ExtractedCandidateItem,
  type RawSessionEventEnvelope,
  type SessionContextAmendmentV1,
  type SessionExtractionProposalBatch,
  type SessionExtractionReceipt,
  type SessionFrontCommitV1,
  type SessionFrontStoreV1,
} from "../src/session-front-contracts.js";
import {
  EXTRACTION_SEMANTICS_VERSION,
  runSessionExtraction,
  type SessionExtractionPorts,
  type SessionExtractionSliceInput,
} from "../src/extraction-batch.js";
import {
  admitAuthoredViewEntry,
  admitShadowSelector,
  createSessionContextEngineV1,
  SESSION_SHADOW_MODES,
  type SessionContextEngineKeyV1,
  type SessionShadowModeV1,
} from "../src/session-context/engine.js";
import { deriveSessionContextSelectorId } from "../src/session-context/gate.js";
import {
  isValidModelRef,
  SESSION_SHADOW_MODES as ADAPTER_SHADOW_MODES,
} from "../src/session-extraction-adapter.js";
import { createLineageRegistryStore } from "../src/lineage-registry/store.js";
import { bundleProfile } from "../src/profile-bundle.js";
import { canonicalBytes } from "../src/ontology-guardian/canonical.js";
import { fromInternalDigest } from "../src/ontology-guardian/digests.js";
import type { MetamodelTemplateDocument } from "../src/metamodel/types.js";

const TENANT_ID = "tenant-sj10";
const WORKSPACE_ID = "workspace-sj10";
const OTHER_TENANT = "tenant-foreign";
const WORKTREE_ID = `wt:${"a".repeat(64)}`;
const OTHER_WORKTREE = `wt:${"b".repeat(64)}`;
const ROLE_REF = "AGENTS";
const OTHER_ROLE = "PRINCIPAL";
const SESSION_ID = "sess_pseudo:0123456789abcdef0123456789abcdef";
const OTHER_SESSION = "sess_pseudo:fedcba9876543210fedcba9876543210";
const PEER_SESSION = "sess_pseudo:22223333444455556666777788889999";
const UNASSIGNED_SESSION = "sess_pseudo:3333444455556666777788889999aaaa";
const FOREIGN_ROLE_SESSION = "sess_pseudo:444455556666777788889999aaaabbbb";
const FOREIGN_WT_SESSION = "sess_pseudo:55556666777788889999aaaabbbbcccc";
const ACTOR_ID = "actor_pseudo:11112222333344445555666677778888";
const CLONE_ID = "clone:sj10-local";
const FIXED_NOW = "2026-06-01T00:00:00.000Z";
const DEADLINE_AT = "2026-06-02T00:00:00.000Z";
const SHADOW_MODEL = "anthropic:claude-haiku-4";
const MAIN_MODEL = "anthropic:claude-sonnet-4";
const CONTENT_DIGEST = `sha256:${"1".repeat(64)}` as const;
const ABSENT = Symbol("absent");
const FOUR_FORMS = [ABSENT, null, undefined, "unknown"] as const;

const sha256Text = (text: string) =>
  `sha256:${createHash("sha256").update(text, "utf8").digest("hex")}` as const;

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

function change<T>(fixture: T, path: string, value: unknown): T {
  const [head, ...rest] = path.split(".");
  const copy = Array.isArray(fixture) ? [...fixture] : { ...(fixture as Record<string, unknown>) };
  if (rest.length > 0) {
    (copy as Record<string, unknown>)[head!] = change(
      (copy as Record<string, unknown>)[head!],
      rest.join("."),
      value,
    );
  } else if (value === ABSENT) {
    delete (copy as Record<string, unknown>)[head!];
  } else {
    (copy as Record<string, unknown>)[head!] = value;
  }
  return copy as T;
}

function makeSingleReadProxy<T extends object>(value: T): {
  readonly proxy: T;
  readonly reads: PropertyKey[];
  readonly ownKeysCalls: () => number;
} {
  const reads: PropertyKey[] = [];
  let ownKeysCount = 0;
  const proxy = new Proxy(value, {
    ownKeys(target) {
      ownKeysCount += 1;
      return Reflect.ownKeys(target);
    },
    getOwnPropertyDescriptor(target, key) {
      reads.push(key);
      return Reflect.getOwnPropertyDescriptor(target, key);
    },
  });
  return { proxy, reads, ownKeysCalls: () => ownKeysCount };
}

function makeRevokedProxy(): unknown {
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  return proxy;
}

function makeStore(): {
  readonly store: SessionFrontStoreV1;
  readonly commits: SessionFrontCommitV1[];
  seedForeignEvent(
    id: string,
    tenantId: string,
    workspaceId: string,
    sessionRef?: string,
    contextRecord?: Extract<SessionFrontCommitV1, { kind: "event" }>["contextRecord"],
  ): void;
} {
  const commits: SessionFrontCommitV1[] = [];
  const events = new Map<
    string,
    {
      readonly scope: { readonly tenantId: string; readonly workspaceId: string };
      disposition: "pending_extraction" | "proposed" | "empty_verified" | "withheld_d7";
      readonly ordinal?: number;
      readonly sessionRef?: string;
      readonly contextRecord?: Extract<SessionFrontCommitV1, { kind: "event" }>["contextRecord"];
    }
  >();
  return {
    commits,
    seedForeignEvent(id, tenantId, workspaceId, sessionRef, contextRecord) {
      events.set(id, {
        scope: { tenantId, workspaceId },
        disposition: "pending_extraction",
        ...(sessionRef === undefined ? {} : { sessionRef }),
        ...(contextRecord === undefined ? {} : { contextRecord }),
      });
    },
    store: {
      async transact(_scope, apply) {
        const staged: SessionFrontCommitV1[] = [];
        const res = await apply({
          cursor: String(commits.length + 1),
          async readReplay(kind, key) {
            const hit = commits.find((c) => c.kind === kind && c.idempotencyKey === key);
            return hit
              ? ({ kind: hit.kind, inputDigest: hit.inputDigest, receipt: hit.receipt } as never)
              : undefined;
          },
          async readEvent(id) {
            const rec = events.get(id);
            return rec ? { ...rec } : undefined;
          },
          async write(commit) {
            staged.push(commit);
          },
        });
        if (res.ok) {
          for (const c of staged) {
            commits.push(c);
            if (c.kind === "event") {
              events.set(c.receipt.eventRecordId, {
                scope: c.scope,
                disposition: c.receipt.extractionDisposition,
                ...(c.ordinal === undefined ? {} : { ordinal: c.ordinal.throughOrdinal }),
                sessionRef: c.event.sessionRef,
                ...(c.contextRecord === undefined ? {} : { contextRecord: c.contextRecord }),
              });
            } else {
              for (const [id, disp] of Object.entries(c.receipt.sourceDispositions)) {
                const prev = events.get(id);
                if (prev) prev.disposition = disp;
              }
            }
          }
        }
        return res;
      },
    },
  };
}

function makeKey(overrides: Partial<SessionContextEngineKeyV1> = {}): SessionContextEngineKeyV1 {
  return {
    tenantId: TENANT_ID,
    workspaceId: WORKSPACE_ID,
    derivedWorktreeId: WORKTREE_ID,
    roleRef: ROLE_REF,
    sessionId: SESSION_ID,
    ...overrides,
  };
}

function makeHarness(options?: { readonly shadowMode?: SessionShadowModeV1 }) {
  const backed = makeStore();
  const engine = createSessionContextEngineV1({
    store: backed.store,
    actorRef: ACTOR_ID,
    cloneId: CLONE_ID,
    now: () => FIXED_NOW,
    ...(options?.shadowMode === undefined ? {} : { shadowMode: options.shadowMode }),
  });
  const front = createEngramSessionIngestFront({
    store: backed.store,
    authorize: () => ({ ok: true, value: { hasMemoryIdentity: true } }),
    getReadySlices: () => ({ readySlices: [] }),
    screenCandidate: () => ({ ok: true, value: "allow" }),
    clock: { now: () => Date.parse(FIXED_NOW) },
    journalPolicy: { journalEnabled: true },
    contextEngine: engine,
  });
  return { ...backed, engine, front };
}

function speechEnvelope(
  ordinal: number,
  text: string,
  contextRequest?: RawSessionEventEnvelope["contextRequest"],
  sessionId = SESSION_ID,
  withMandate = true,
  options?: {
    readonly worktreeId?: string;
    readonly role?: "AGENTS" | "PRINCIPAL";
  },
): RawSessionEventEnvelope {
  const worktreeId = options?.worktreeId ?? WORKTREE_ID;
  const role = options?.role ?? "AGENTS";
  return {
    schemaVersion: "engram.session-event/v1",
    idempotencyKey: deriveSessionFrontIdempotencyKey({
      sourceKind: "speech_turn",
      sourceId: `sj10-${worktreeId}-${role}-${sessionId}-step-${ordinal}`,
    }),
    tenantId: TENANT_ID,
    workspaceId: WORKSPACE_ID,
    derivedWorktreeId: worktreeId,
    cloneId: CLONE_ID,
    sessionPseudoId: sessionId,
    actorPseudoId: ACTOR_ID,
    mandateRef: withMandate
      ? {
          mandateId: `mandate-${role.toLowerCase()}`,
          instance: "inst-sj10",
          role,
          scope: `${TENANT_ID}/${WORKSPACE_ID}`,
          rights: ["memory:context:assemble"],
          envelopeDigest: CONTENT_DIGEST,
          signatures: [{ by: "key-1", alg: "ed25519", value: "sig-1" }],
        }
      : null,
    purposeRef: "memory.capture.session/v1",
    retention: { derivative_rule: "retain" },
    occurredAt: FIXED_NOW,
    payload: {
      kind: "speech_turn",
      speakerRole: "owner",
      hostId: "claude",
      deliveryPath: "push-hook",
      sessionCitation: {
        sessionId,
        entryId: `entry-${ordinal}`,
        ordinal,
        contentDigest: CONTENT_DIGEST,
      },
      boundedTurnText: text,
      triggerTurnSweep: true,
    },
    ...(contextRequest === undefined ? {} : { contextRequest }),
    authorization: { credential: "grant-sj10" },
    deadlineAt: DEADLINE_AT,
  };
}

function makeSlice(eventIds: readonly string[]): SessionExtractionSliceInput {
  return {
    tenantId: TENANT_ID,
    workspaceId: WORKSPACE_ID,
    derivedWorktreeId: WORKTREE_ID,
    sessionPseudoId: SESSION_ID,
    rawEvents: eventIds.map((eventRecordId, index) => ({
      eventRecordId,
      citation: {
        citation_id: `cite-${index + 1}`,
        source_ref: "session-db",
        locator: { scheme: "session", value: `entry-${index + 1}` },
        content_digest: CONTENT_DIGEST,
      },
    })),
    activeTemplateBundles: [],
    d6ContentAuthorized: false,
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
    const { proxy: selProxy, reads: selReads, ownKeysCalls: selOwnKeys } = makeSingleReadProxy(
      validSelector,
    );
    const admitted = admitShadowSelector(selProxy, { existingEventRecordIds: [evId] });
    expect(admitted).toStrictEqual({ ok: true, value: validSelector });
    expect(selOwnKeys()).toBe(1);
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

  it(
    "t1: a shadow item or selector with no authorModelRef or no cited event is refused, " +
      "and for an amendment the verdict is refused unattributed",
    async () => {
      const h = makeHarness();
      const ev = await h.front.recordSessionEvent(speechEnvelope(1, "pin retry cap"));
      expect(ev.ok).toBe(true);
      if (!ev.ok) return;
      const evId = ev.value.eventRecordId;
      const match = { kind: "text" as const, text: "keep retry cap" };
      const selectorId = deriveSessionContextSelectorId(match);
      const validSelector = {
        selectorId,
        match,
        by: "shadow" as const,
        authorModelRef: SHADOW_MODEL,
        sourceEventRecordIds: [evId],
      };

      const shadowSelectorErr = captureFailure(
        "INVALID_SCHEMA",
        "Shadow selector requires authorModelRef and at least one cited event.",
      );
      expect(admitShadowSelector(change(validSelector, "authorModelRef", ABSENT))).toStrictEqual(
        shadowSelectorErr,
      );
      expect(admitShadowSelector(change(validSelector, "authorModelRef", ""))).toStrictEqual(
        shadowSelectorErr,
      );
      expect(admitShadowSelector(change(validSelector, "authorModelRef", "unknown"))).toStrictEqual(
        shadowSelectorErr,
      );
      expect(admitShadowSelector(change(validSelector, "authorModelRef", null))).toStrictEqual(
        shadowSelectorErr,
      );
      expect(admitShadowSelector(change(validSelector, "authorModelRef", undefined))).toStrictEqual(
        captureFailure("INVALID_SCHEMA", "Invalid session context selector."),
      );
      expect(admitShadowSelector(change(validSelector, "sourceEventRecordIds", []))).toStrictEqual(
        shadowSelectorErr,
      );
      expect(
        admitShadowSelector(validSelector, { existingEventRecordIds: ["raw_other"] }),
      ).toStrictEqual(captureFailure("NOT_FOUND", "Selector cites an unknown event."));

      const validShadowItem = {
        ref: "shadow:fact:1",
        text: "retry cap is 3",
        slice: "memory" as const,
        authoredBy: "shadow" as const,
        authorModelRef: SHADOW_MODEL,
        sourceEventRecordIds: [evId],
      };
      expect(
        admitAuthoredViewEntry(validShadowItem, { existingEventRecordIds: [evId] }),
      ).toStrictEqual({ ok: true, value: validShadowItem });

      const modelItemErr = captureFailure(
        "INVALID_SCHEMA",
        "Model-authored item requires authorModelRef and at least one cited event.",
      );
      for (const author of ["shadow", "main_model"] as const) {
        const base = { ...validShadowItem, authoredBy: author };
        expect(admitAuthoredViewEntry(change(base, "authorModelRef", ABSENT))).toStrictEqual(
          modelItemErr,
        );
        expect(admitAuthoredViewEntry(change(base, "authorModelRef", ""))).toStrictEqual(
          modelItemErr,
        );
        expect(admitAuthoredViewEntry(change(base, "authorModelRef", "unknown"))).toStrictEqual(
          modelItemErr,
        );
        expect(admitAuthoredViewEntry(change(base, "authorModelRef", null))).toStrictEqual(
          modelItemErr,
        );
        expect(admitAuthoredViewEntry(change(base, "authorModelRef", undefined))).toStrictEqual(
          captureFailure("INVALID_SCHEMA", "Invalid authored view item."),
        );
        expect(admitAuthoredViewEntry(change(base, "sourceEventRecordIds", []))).toStrictEqual(
          modelItemErr,
        );
        expect(
          admitAuthoredViewEntry(base, { existingEventRecordIds: ["raw_other"] }),
        ).toStrictEqual(captureFailure("NOT_FOUND", "Item cites an unknown event."));
        await expect(
          h.engine.noteViewItem(makeKey(), 5, {
            ref: `direct:${author}`,
            text: "unattributed",
            authoredBy: author,
            sourceEventRecordIds: [evId],
          }),
        ).rejects.toThrow("Model-authored item requires authorModelRef and at least one cited event.");
      }

      const applied = await h.engine.applyContextAmendments({
        key: makeKey(),
        amendments: [
          { op: "keep", by: "shadow", sourceEventRecordIds: [evId], basedOnVersion: 1, match },
          { op: "keep", by: "shadow", authorModelRef: "", sourceEventRecordIds: [evId], basedOnVersion: 1, match },
          {
            op: "keep",
            by: "shadow",
            authorModelRef: "unknown",
            sourceEventRecordIds: [evId],
            basedOnVersion: 1,
            match,
          },
          {
            op: "keep",
            by: "shadow",
            authorModelRef: SHADOW_MODEL,
            sourceEventRecordIds: [],
            basedOnVersion: 1,
            match,
          },
          {
            op: "keep",
            by: "shadow",
            authorModelRef: SHADOW_MODEL,
            sourceEventRecordIds: ["raw_missing"],
            basedOnVersion: 1,
            match,
          },
          { op: "drop", by: "shadow", sourceEventRecordIds: [evId], basedOnVersion: 1, selectorId },
        ],
      });
      expect(applied.ok).toBe(true);
      if (!applied.ok) return;
      expect(applied.value.verdicts).toStrictEqual([
        { selectorId, verdict: "refused", reason: "unattributed" },
        { selectorId, verdict: "refused", reason: "unattributed" },
        { selectorId, verdict: "refused", reason: "unattributed" },
        { selectorId, verdict: "refused", reason: "unattributed" },
        { selectorId, verdict: "refused", reason: "unattributed" },
        { selectorId, verdict: "refused", reason: "unattributed" },
      ]);
      expect(applied.value.query.version).toBe(1);
      expect(applied.value.query.selectors).toStrictEqual([]);
    },
  );

  it(
    "t2: a shadow amendment in the batch goes through the gate of row 9, " +
      "and the extraction receipt lists its verdict",
    async () => {
      const h = makeHarness();
      const ev = await h.front.recordSessionEvent(speechEnvelope(1, "pin retry budget"));
      expect(ev.ok).toBe(true);
      if (!ev.ok) return;
      const evId = ev.value.eventRecordId;
      h.seedForeignEvent("raw_foreign_1", OTHER_TENANT, WORKSPACE_ID, OTHER_SESSION);

      const agentMatch = { kind: "text" as const, text: "agent pinned selector" };
      const agentSelectorId = deriveSessionContextSelectorId(agentMatch);
      const agentSeed = await h.engine.applyContextAmendments({
        key: makeKey(),
        amendments: [
          { op: "keep", by: "agent", sourceEventRecordIds: [], basedOnVersion: 1, match: agentMatch },
        ],
      });
      expect(agentSeed.ok).toBe(true);
      if (!agentSeed.ok) return;
      expect(agentSeed.value.query.version).toBe(2);

      const keepMatch = { kind: "text" as const, text: "retry budget limit" };
      const keepId = deriveSessionContextSelectorId(keepMatch);
      const refMatch = { kind: "ref" as const, ref: "src/retry.ts" };
      const refId = deriveSessionContextSelectorId(refMatch);
      const unattributedMatch = { kind: "text" as const, text: "unattributed shadow" };
      const foreignMatch = { kind: "text" as const, text: "foreign cited event" };
      const shadowV2 = {
        by: "shadow" as const,
        authorModelRef: SHADOW_MODEL,
        sourceEventRecordIds: [evId],
        basedOnVersion: 2,
      };
      const amendments: readonly SessionContextAmendmentV1[] = [
        { op: "keep", ...shadowV2, match: keepMatch },
        { op: "keep", ...shadowV2, match: keepMatch },
        { op: "keep", ...shadowV2, match: refMatch },
        { op: "keep", by: "shadow", sourceEventRecordIds: [evId], basedOnVersion: 2, match: unattributedMatch },
        { op: "keep", ...shadowV2, sourceEventRecordIds: ["raw_foreign_1"], match: foreignMatch },
        { op: "drop", ...shadowV2, selectorId: agentSelectorId },
        { op: "drop", ...shadowV2, selectorId: keepId },
      ];
      const batch = makeBatch([evId], "t2-full-gate", amendments);
      expect(validateSessionExtractionProposalBatch(batch)).toStrictEqual({ ok: true, value: batch });

      const dispatches: unknown[] = [];
      const result = await runSessionExtraction(makeSlice([evId]), {
        strategy: {
          backendKind: "light-permanent-llm",
          adapterId: SHADOW_MODEL,
          extractSlice: async () => ({ ok: true, value: batch }),
        },
        attemptRef: "attempt-sj10",
        resolveTemplateVersion: async () => ({ ok: false, status: "not-found", diagnostics: [] }),
        recordExtraction: h.front.recordExtraction,
        shadowMode: "llm",
        applyContextAmendments: async (dispatch) => {
          dispatches.push(dispatch);
          const applied = await h.engine.applyContextAmendments({
            key: makeKey(),
            amendments: dispatch.amendments,
            refScopes: {
              "src/retry.ts": {
                tenantId: TENANT_ID,
                workspaceId: WORKSPACE_ID,
                derivedWorktreeId: WORKTREE_ID,
                roleRef: ROLE_REF,
              },
            },
          });
          return applied.ok ? { ok: true, value: applied.value.verdicts } : applied;
        },
      });
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.contextAmendmentVerdicts).toStrictEqual([
        { selectorId: keepId, verdict: "accepted" },
        { selectorId: keepId, verdict: "no_change" },
        { selectorId: refId, verdict: "accepted" },
        { selectorId: deriveSessionContextSelectorId(unattributedMatch), verdict: "refused", reason: "unattributed" },
        { selectorId: deriveSessionContextSelectorId(foreignMatch), verdict: "refused", reason: "outside_rights" },
        { selectorId: agentSelectorId, verdict: "refused", reason: "outside_rights" },
        { selectorId: keepId, verdict: "accepted" },
      ]);
      expect(Object.isFrozen(result)).toBe(true);
      expect(Object.isFrozen(result.value)).toBe(true);
      expect(Object.isFrozen(result.value.contextAmendmentVerdicts)).toBe(true);
      expect(Object.isFrozen(result.value.contextAmendmentVerdicts![0])).toBe(true);
      expect(Object.getPrototypeOf(result.value)).toBe(Object.prototype);
      expect(dispatches).toStrictEqual([
        {
          tenantId: TENANT_ID,
          workspaceId: WORKSPACE_ID,
          derivedWorktreeId: WORKTREE_ID,
          sessionPseudoId: SESSION_ID,
          amendments,
          sourceEventRecordIds: [evId],
        },
      ]);

      const queryId = agentSeed.value.query.queryId;
      expect(h.engine.getQuery(queryId, 5)?.selectors).toStrictEqual([
        { selectorId: agentSelectorId, match: agentMatch, by: "agent", sourceEventRecordIds: [] },
        {
          selectorId: refId,
          match: refMatch,
          by: "shadow",
          authorModelRef: SHADOW_MODEL,
          sourceEventRecordIds: [evId],
        },
      ]);
      const queryCommits = h.commits.filter(
        (c) => c.kind === "event" && c.event.payload.kind === "session_context_query",
      );
      expect(queryCommits.map((c) => (c.kind === "event" ? c.idempotencyKey : ""))).toStrictEqual([
        `sj1a:${queryId}:v1`,
        `sj1a:${queryId}:v2`,
        `sj1a:${queryId}:v3`,
        `sj1a:${queryId}:v4`,
        `sj1a:${queryId}:v5`,
      ]);
    },
  );

  it("t3: a shadow late by k steps shows in annotatedThroughOrdinal", async () => {
    const h = makeHarness();
    const pinnedText = "Owner requirement: preserve deterministic retries";
    await h.engine.notePinnedRequest(makeKey(), pinnedText);
    const ev1 = await h.front.recordSessionEvent(speechEnvelope(1, "step-1", { reset: "restart" }));
    const ev2 = await h.front.recordSessionEvent(speechEnvelope(2, "step-2"));
    const ev3 = await h.front.recordSessionEvent(speechEnvelope(3, "step-3"));
    const ev4 = await h.front.recordSessionEvent(speechEnvelope(4, "step-4"));
    expect(ev1.ok && ev2.ok && ev3.ok && ev4.ok).toBe(true);
    if (!ev1.ok || !ev2.ok || !ev3.ok || !ev4.ok) return;
    expect(Object.hasOwn(ev1.value.contextDelivery!, "annotatedThroughOrdinal")).toBe(false);

    const extLateBy3 = await h.front.recordExtraction(
      makeBatch([ev1.value.eventRecordId, ev2.value.eventRecordId], "t3-through-2"),
    );
    expect(extLateBy3.ok).toBe(true);

    const decisionText = "Code decision at step 5: enforce max 3 retries";
    await h.engine.noteDecision(makeKey(), decisionText, OTHER_SESSION);
    const ev5 = await h.front.recordSessionEvent(
      speechEnvelope(5, "step-5", { held: ev1.value.contextDelivery!.watermark }),
    );
    expect(ev5.ok).toBe(true);
    if (!ev5.ok) return;
    expect(ev5.value.contextDelivery?.annotatedThroughOrdinal).toBe(2);
    expect(ev5.value.contextDelivery?.items.map((item) => item.digest)).toStrictEqual([
      sha256Text(decisionText),
    ]);

    const directLate = await h.engine.requestContext(makeKey(), { reset: "clear" });
    expect(directLate.ok).toBe(true);
    if (!directLate.ok) return;
    expect(directLate.value.annotatedThroughOrdinal).toBe(2);
    expect(directLate.value.items.map((item) => item.digest)).toStrictEqual([
      sha256Text(pinnedText),
      sha256Text(decisionText),
    ]);

    const extLateBy1 = await h.front.recordExtraction(
      makeBatch([ev4.value.eventRecordId], "t3-through-4"),
    );
    expect(extLateBy1.ok).toBe(true);
    const ev6 = await h.front.recordSessionEvent(
      speechEnvelope(6, "step-6", { held: ev5.value.contextDelivery!.watermark }),
    );
    expect(ev6.ok).toBe(true);
    if (!ev6.ok) return;
    expect(ev6.value.contextDelivery?.annotatedThroughOrdinal).toBe(4);

    const recomputedStep5 = await h.engine.recomputeDelivery({
      scope: { tenantId: TENANT_ID, workspaceId: WORKSPACE_ID },
      eventRecordId: ev5.value.eventRecordId,
    });
    expect(recomputedStep5.ok).toBe(true);
    if (!recomputedStep5.ok) return;
    expect(recomputedStep5.value.contextDelivery.annotatedThroughOrdinal).toBe(2);
  });

  it("t4: mode off makes no model call between two steps, and annotatedThroughOrdinal is absent", async () => {
    const h = makeHarness({ shadowMode: "off" });
    const pinnedText = "Build view cleanly with shadow off";
    await h.engine.notePinnedRequest(makeKey(), pinnedText);
    const ev1 = await h.front.recordSessionEvent(speechEnvelope(1, "step-1", { reset: "restart" }));
    expect(ev1.ok).toBe(true);
    if (!ev1.ok) return;
    expect(Object.hasOwn(ev1.value.contextDelivery!, "annotatedThroughOrdinal")).toBe(false);

    let resolveCalls = 0;
    let modelCalls = 0;
    let recordCalls = 0;
    let amendCalls = 0;
    const offResult = await runSessionExtraction(makeSlice([ev1.value.eventRecordId]), {
      strategy: {
        backendKind: "light-permanent-llm",
        adapterId: SHADOW_MODEL,
        extractSlice: async () => {
          modelCalls += 1;
          return { ok: true, value: makeBatch([ev1.value.eventRecordId], "t4-off") };
        },
      },
      attemptRef: "attempt-sj10",
      resolveTemplateVersion: async () => {
        resolveCalls += 1;
        return { ok: false, status: "not-found", diagnostics: [] };
      },
      recordExtraction: async (batch) => {
        recordCalls += 1;
        return h.front.recordExtraction(batch);
      },
      shadowMode: "off",
      applyContextAmendments: async () => {
        amendCalls += 1;
        return { ok: true, value: [] };
      },
    });
    expect(offResult).toStrictEqual(
      captureFailure("CAPABILITY_UNAVAILABLE", "Shadow annotation mode is off."),
    );
    expect([resolveCalls, modelCalls, recordCalls, amendCalls]).toStrictEqual([0, 0, 0, 0]);
    expect(Object.isFrozen(offResult)).toBe(true);

    h.engine.noteShadowAnnotated(
      {
        tenantId: TENANT_ID,
        workspaceId: WORKSPACE_ID,
        derivedWorktreeId: WORKTREE_ID,
        sessionId: SESSION_ID,
      },
      1,
      ev1.value.cursor,
    );
    const ev2 = await h.front.recordSessionEvent(
      speechEnvelope(2, "step-2", { held: ev1.value.contextDelivery!.watermark }),
    );
    expect(ev2.ok).toBe(true);
    if (!ev2.ok) return;
    expect(Object.hasOwn(ev2.value.contextDelivery!, "annotatedThroughOrdinal")).toBe(false);
    const direct = await h.engine.requestContext(makeKey(), { reset: "clear" });
    expect(direct.ok).toBe(true);
    if (!direct.ok) return;
    expect(Object.hasOwn(direct.value, "annotatedThroughOrdinal")).toBe(false);
    expect(direct.value.items.map((item) => item.digest)).toStrictEqual([sha256Text(pinnedText)]);
  });

  it("t5: when the shadow and the main model disagree both items stay, flagged, each with its authoredBy", async () => {
    const h = makeHarness();
    const ev1 = await h.front.recordSessionEvent(speechEnvelope(1, "verify auth", { reset: "restart" }));
    expect(ev1.ok).toBe(true);
    if (!ev1.ok) return;
    const evId = ev1.value.eventRecordId;

    const mainText = "auth migration succeeded";
    const shadowText = "auth migration failed on token check";
    const mainRes = await h.engine.recordAuthoredViewItem({
      key: makeKey(),
      tier: 5,
      entry: {
        ref: "claim:auth:main",
        text: mainText,
        slice: "memory",
        authoredBy: "main_model",
        authorModelRef: MAIN_MODEL,
        sourceEventRecordIds: [evId],
        subject: "subgoal:auth",
      },
    });
    expect(mainRes.ok).toBe(true);
    if (!mainRes.ok) return;
    expect(mainRes.value).toStrictEqual({ cursor: mainRes.value.cursor, ref: "claim:auth:main" });
    expect(Object.hasOwn(mainRes.value, "disagreement")).toBe(false);

    const stepBefore = await h.front.recordSessionEvent(
      speechEnvelope(2, "after main claim", { held: ev1.value.contextDelivery!.watermark }),
    );
    expect(stepBefore.ok).toBe(true);
    if (!stepBefore.ok) return;
    const unflaggedMain = {
      ref: "claim:auth:main",
      digest: sha256Text(mainText),
      slice: "memory",
      change: "added",
      disclosure: "text",
      authoredBy: "main_model",
      authorModelRef: MAIN_MODEL,
      sourceEventRecordIds: [evId],
    };
    expect(stepBefore.value.contextDelivery?.items).toStrictEqual([unflaggedMain]);

    const shadowRes = await h.engine.recordAuthoredViewItem({
      key: makeKey(),
      tier: 5,
      entry: {
        ref: "claim:auth:shadow",
        text: shadowText,
        slice: "memory",
        authoredBy: "shadow",
        authorModelRef: SHADOW_MODEL,
        sourceEventRecordIds: [evId],
        subject: "subgoal:auth",
      },
    });
    expect(shadowRes.ok).toBe(true);
    if (!shadowRes.ok) return;
    expect(shadowRes.value).toStrictEqual({
      cursor: shadowRes.value.cursor,
      ref: "claim:auth:shadow",
      disagreement: true,
    });

    const expectedDisagreedItems = [
      { ...unflaggedMain, disagreement: true },
      {
        ref: "claim:auth:shadow",
        digest: sha256Text(shadowText),
        slice: "memory",
        change: "added",
        disclosure: "text",
        authoredBy: "shadow",
        authorModelRef: SHADOW_MODEL,
        sourceEventRecordIds: [evId],
        disagreement: true,
      },
    ];
    const expectedPayload =
      `claim:auth:main: [disagreement] ${mainText}\n` +
      `claim:auth:shadow: [disagreement] ${shadowText}`;

    const fullView = h.engine.evaluateView(makeKey());
    expect(fullView?.items).toStrictEqual(expectedDisagreedItems);
    expect(fullView?.readySlicePayloads).toStrictEqual({ memory: expectedPayload });

    const stepAfter = await h.front.recordSessionEvent(
      speechEnvelope(3, "after shadow disagreement", {
        held: stepBefore.value.contextDelivery!.watermark,
      }),
    );
    expect(stepAfter.ok).toBe(true);
    if (!stepAfter.ok) return;
    expect(stepAfter.value.contextDelivery?.mode).toBe("diff");
    expect(stepAfter.value.contextDelivery?.items).toStrictEqual(expectedDisagreedItems);
    expect(stepAfter.value.readySlicePayloads).toStrictEqual({ memory: expectedPayload });

    const recBefore = await h.engine.recomputeDelivery({
      scope: { tenantId: TENANT_ID, workspaceId: WORKSPACE_ID },
      eventRecordId: stepBefore.value.eventRecordId,
    });
    expect(recBefore.ok).toBe(true);
    if (!recBefore.ok) return;
    expect(recBefore.value.contextDelivery.items).toStrictEqual([unflaggedMain]);

    const stepQuiet = await h.front.recordSessionEvent(
      speechEnvelope(4, "quiet step", { held: stepAfter.value.contextDelivery!.watermark }),
    );
    expect(stepQuiet.ok).toBe(true);
    if (!stepQuiet.ok) return;
    expect(stepQuiet.value.contextDelivery?.items).toStrictEqual([]);
    expect(stepQuiet.value.contextDelivery?.byteLength).toBe(0);
  });

  it(
    "handles symmetric disagreement order, agreement, same-author claims, " +
      "and requestContext diff re-delivery",
    async () => {
      const h = makeHarness();
      const ev = await h.front.recordSessionEvent(speechEnvelope(1, "check symmetry"));
      expect(ev.ok).toBe(true);
      if (!ev.ok) return;
      const evId = ev.value.eventRecordId;

      const sFirst = await h.engine.recordAuthoredViewItem({
        key: makeKey(),
        tier: 5,
        entry: {
          ref: "sym:shadow",
          text: "tests failed",
          slice: "memory",
          authoredBy: "shadow",
          authorModelRef: SHADOW_MODEL,
          sourceEventRecordIds: [evId],
          subject: "subgoal:sym",
        },
      });
      expect(sFirst.ok).toBe(true);
      const reqBefore = await h.engine.requestContext(makeKey(), { reset: "restart" });
      expect(reqBefore.ok).toBe(true);
      if (!reqBefore.ok) return;
      expect(
        reqBefore.value.items.map((i) => ({ ref: i.ref, disagreed: i.disagreement === true })),
      ).toStrictEqual([{ ref: "sym:shadow", disagreed: false }]);

      const mSecond = await h.engine.recordAuthoredViewItem({
        key: makeKey(),
        tier: 5,
        entry: {
          ref: "sym:main",
          text: "tests passed",
          slice: "memory",
          authoredBy: "main_model",
          authorModelRef: MAIN_MODEL,
          sourceEventRecordIds: [evId],
          subject: "subgoal:sym",
        },
      });
      expect(mSecond.ok).toBe(true);
      if (!mSecond.ok) return;
      expect(mSecond.value.disagreement).toBe(true);

      const reqDiff = await h.engine.requestContext(makeKey(), { held: reqBefore.value.watermark });
      expect(reqDiff.ok).toBe(true);
      if (!reqDiff.ok) return;
      expect(reqDiff.value.mode).toBe("diff");
      expect(
        reqDiff.value.items.map((i) => ({ ref: i.ref, authoredBy: i.authoredBy, d: i.disagreement })),
      ).toStrictEqual([
        { ref: "sym:shadow", authoredBy: "shadow", d: true },
        { ref: "sym:main", authoredBy: "main_model", d: true },
      ]);

      const agreeMain = await h.engine.recordAuthoredViewItem({
        key: makeKey(),
        tier: 5,
        entry: {
          ref: "agree:main",
          text: "lint clean",
          authoredBy: "main_model",
          authorModelRef: MAIN_MODEL,
          sourceEventRecordIds: [evId],
          subject: "subgoal:agree",
        },
      });
      const agreeShadow = await h.engine.recordAuthoredViewItem({
        key: makeKey(),
        tier: 5,
        entry: {
          ref: "agree:shadow",
          text: "lint clean",
          authoredBy: "shadow",
          authorModelRef: SHADOW_MODEL,
          sourceEventRecordIds: [evId],
          subject: "subgoal:agree",
        },
      });
      const same1 = await h.engine.recordAuthoredViewItem({
        key: makeKey(),
        tier: 5,
        entry: {
          ref: "same:1",
          text: "draft v1",
          authoredBy: "shadow",
          authorModelRef: SHADOW_MODEL,
          sourceEventRecordIds: [evId],
          subject: "subgoal:same",
        },
      });
      const same2 = await h.engine.recordAuthoredViewItem({
        key: makeKey(),
        tier: 5,
        entry: {
          ref: "same:2",
          text: "draft v2",
          authoredBy: "shadow",
          authorModelRef: SHADOW_MODEL,
          sourceEventRecordIds: [evId],
          subject: "subgoal:same",
        },
      });
      expect(agreeMain.ok && agreeShadow.ok && same1.ok && same2.ok).toBe(true);
      if (!agreeMain.ok || !agreeShadow.ok || !same1.ok || !same2.ok) return;
      expect([
        Object.hasOwn(agreeMain.value, "disagreement"),
        Object.hasOwn(agreeShadow.value, "disagreement"),
        Object.hasOwn(same1.value, "disagreement"),
        Object.hasOwn(same2.value, "disagreement"),
      ]).toStrictEqual([false, false, false, false]);
    },
  );

  it("enforces extraction adapter shadowMode, embedded receipts, and optional gate port dispatch", async () => {
    expect(SESSION_SHADOW_MODES).toStrictEqual(["llm", "heuristic", "finetuned", "rl", "off"]);
    expect(SESSION_SHADOW_MODES).toBe(ADAPTER_SHADOW_MODES);

    const h = makeHarness();
    const ev = await h.front.recordSessionEvent(speechEnvelope(1, "adapter checks"));
    expect(ev.ok).toBe(true);
    if (!ev.ok) return;
    const evId = ev.value.eventRecordId;
    const match = { kind: "text" as const, text: "keep adapter rule" };
    const keepId = deriveSessionContextSelectorId(match);
    const dropId = deriveSessionContextSelectorId({ kind: "text", text: "drop adapter rule" });
    const slice = makeSlice([evId]);
    const noAmendBatch = makeBatch([evId], "adapter-no-amend");

    let gateCalled = 0;
    const basePorts: SessionExtractionPorts = {
      strategy: {
        backendKind: "light-permanent-llm",
        adapterId: SHADOW_MODEL,
        extractSlice: async () => ({ ok: true, value: noAmendBatch }),
      },
      attemptRef: "attempt-sj10",
      resolveTemplateVersion: async () => ({ ok: false, status: "not-found", diagnostics: [] }),
      recordExtraction: h.front.recordExtraction,
      applyContextAmendments: async () => {
        gateCalled += 1;
        return { ok: true, value: [] };
      },
    };
    for (const mode of ["llm", "heuristic", "finetuned", "rl"] as const) {
      gateCalled = 0;
      const batch = makeBatch([evId], `mode-${mode}`);
      const res = await runSessionExtraction(slice, {
        ...basePorts,
        shadowMode: mode,
        strategy: { ...basePorts.strategy, extractSlice: async () => ({ ok: true, value: batch }) },
      });
      expect(res.ok, mode).toBe(true);
      expect(gateCalled, mode).toBe(0);
    }
    for (const value of [null, undefined, "unknown", "", 42]) {
      expect(
        await runSessionExtraction(slice, { ...basePorts, shadowMode: value as never }),
      ).toStrictEqual(captureFailure("INVALID_SCHEMA", "Invalid session extraction input."));
      expect(
        await runSessionExtraction(slice, { ...basePorts, applyContextAmendments: value as never }),
      ).toStrictEqual(captureFailure("INVALID_SCHEMA", "Invalid session extraction input."));
    }

    const { applyContextAmendments: _omit, ...portsWithoutGate } = basePorts;
    const unexpectedNoGate = await runSessionExtraction(slice, {
      ...portsWithoutGate,
      recordExtraction: async (batch) => {
        const res = await h.front.recordExtraction(batch);
        if (!res.ok) return res;
        return { ok: true, value: { ...res.value, contextAmendmentVerdicts: [] } };
      },
    });
    expect(unexpectedNoGate).toStrictEqual(
      captureFailure("INVALID_SCHEMA", "Invalid session extraction receipt."),
    );

    const validShadowAmend: SessionContextAmendmentV1 = {
      op: "keep",
      by: "shadow",
      authorModelRef: SHADOW_MODEL,
      sourceEventRecordIds: [evId],
      basedOnVersion: 1,
      match,
    };
    const validDropAmend: SessionContextAmendmentV1 = {
      op: "drop",
      by: "shadow",
      authorModelRef: SHADOW_MODEL,
      sourceEventRecordIds: [evId],
      basedOnVersion: 1,
      selectorId: dropId,
    };
    const missingEmbedded = await runSessionExtraction(slice, {
      ...portsWithoutGate,
      strategy: {
        ...basePorts.strategy,
        extractSlice: async () => ({
          ok: true,
          value: makeBatch([evId], "adapter-embedded-missing", [validShadowAmend]),
        }),
      },
    });
    expect(missingEmbedded).toStrictEqual(
      captureFailure("INVALID_SCHEMA", "Invalid session extraction receipt."),
    );
    const badEmbedded = await runSessionExtraction(slice, {
      ...portsWithoutGate,
      strategy: {
        ...basePorts.strategy,
        extractSlice: async () => ({
          ok: true,
          value: makeBatch([evId], "adapter-embedded-bad", [validShadowAmend]),
        }),
      },
      recordExtraction: async (batch) => {
        const res = await h.front.recordExtraction(batch);
        if (!res.ok) return res;
        return {
          ok: true,
          value: { ...res.value, contextAmendmentVerdicts: [{ selectorId: dropId, verdict: "accepted" }] },
        };
      },
    });
    expect(badEmbedded).toStrictEqual(
      captureFailure("INVALID_SCHEMA", "Invalid session extraction receipt."),
    );
    const goodEmbedded = await runSessionExtraction(slice, {
      ...portsWithoutGate,
      strategy: {
        ...basePorts.strategy,
        extractSlice: async () => ({
          ok: true,
          value: makeBatch([evId], "adapter-embedded-ok", [validShadowAmend, validDropAmend]),
        }),
      },
      recordExtraction: async (batch) => {
        const res = await h.front.recordExtraction(batch);
        if (!res.ok) return res;
        return {
          ok: true,
          value: {
            ...res.value,
            contextAmendmentVerdicts: [
              { selectorId: keepId, verdict: "accepted" },
              { selectorId: dropId, verdict: "no_change" },
            ],
          },
        };
      },
    });
    expect(goodEmbedded.ok).toBe(true);
    if (!goodEmbedded.ok) return;
    expect(goodEmbedded.value.contextAmendmentVerdicts).toStrictEqual([
      { selectorId: keepId, verdict: "accepted" },
      { selectorId: dropId, verdict: "no_change" },
    ]);
  });

  it("refuses malformed, array-like, or lying amendment verdicts", async () => {
    const h = makeHarness();
    const ev = await h.front.recordSessionEvent(speechEnvelope(1, "verdict guards"));
    expect(ev.ok).toBe(true);
    if (!ev.ok) return;
    const evId = ev.value.eventRecordId;
    const match = { kind: "text" as const, text: "keep verdict guard" };
    const keepId = deriveSessionContextSelectorId(match);
    const dropId = deriveSessionContextSelectorId({ kind: "text", text: "drop verdict guard" });
    const slice = makeSlice([evId]);
    const validShadowAmend: SessionContextAmendmentV1 = {
      op: "keep",
      by: "shadow",
      authorModelRef: SHADOW_MODEL,
      sourceEventRecordIds: [evId],
      basedOnVersion: 1,
      match,
    };
    const validDropAmend: SessionContextAmendmentV1 = {
      op: "drop",
      by: "shadow",
      authorModelRef: SHADOW_MODEL,
      sourceEventRecordIds: [evId],
      basedOnVersion: 1,
      selectorId: dropId,
    };
    const basePorts: SessionExtractionPorts = {
      strategy: {
        backendKind: "light-permanent-llm",
        adapterId: SHADOW_MODEL,
        extractSlice: async () => ({ ok: true, value: makeBatch([evId], "noop") }),
      },
      attemptRef: "attempt-sj10",
      resolveTemplateVersion: async () => ({ ok: false, status: "not-found", diagnostics: [] }),
      recordExtraction: h.front.recordExtraction,
    };
    const badCases: readonly [string, SessionContextAmendmentV1[], unknown][] = [
      [
        "array-like non-array verdicts",
        [validShadowAmend],
        { length: 1, "0": { selectorId: keepId, verdict: "accepted" } },
      ],
      [
        "extra verdict",
        [validShadowAmend],
        [
          { selectorId: keepId, verdict: "accepted" },
          { selectorId: dropId, verdict: "no_change" },
        ],
      ],
      ["wrong selectorId", [validShadowAmend], [{ selectorId: dropId, verdict: "accepted" }]],
      ["wrong drop selectorId", [validDropAmend], [{ selectorId: keepId, verdict: "no_change" }]],
      ["extra key on verdict", [validShadowAmend], [{ selectorId: keepId, verdict: "accepted", extra: 1 }]],
      ["unknown verdict string", [validShadowAmend], [{ selectorId: keepId, verdict: "unknown" }]],
      ["refused without reason", [validShadowAmend], [{ selectorId: keepId, verdict: "refused" }]],
      [
        "refused trimmed reason",
        [validShadowAmend],
        [{ selectorId: keepId, verdict: "refused", reason: " unattributed " }],
      ],
      ["accepted with reason", [validShadowAmend], [{ selectorId: keepId, verdict: "accepted", reason: "extra" }]],
      ["no_change with reason", [validShadowAmend], [{ selectorId: keepId, verdict: "no_change", reason: "extra" }]],
      [
        "lying accepted missing modelRef",
        [{ op: "keep", by: "shadow", sourceEventRecordIds: [evId], basedOnVersion: 1, match }],
        [{ selectorId: keepId, verdict: "accepted" }],
      ],
      [
        "lying no_change missing modelRef",
        [{ op: "keep", by: "shadow", sourceEventRecordIds: [evId], basedOnVersion: 1, match }],
        [{ selectorId: keepId, verdict: "no_change" }],
      ],
      [
        "lying accepted trailing whitespace modelRef",
        [{ ...validShadowAmend, authorModelRef: `${SHADOW_MODEL} ` }],
        [{ selectorId: keepId, verdict: "accepted" }],
      ],
      [
        "lying accepted 257-byte modelRef",
        [{ ...validShadowAmend, authorModelRef: `p:${"m".repeat(255)}` }],
        [{ selectorId: keepId, verdict: "accepted" }],
      ],
      [
        "lying accepted empty sources",
        [{ ...validShadowAmend, sourceEventRecordIds: [] }],
        [{ selectorId: keepId, verdict: "accepted" }],
      ],
      [
        "lying selector_ceiling on unattributed",
        [{ op: "keep", by: "shadow", sourceEventRecordIds: [evId], basedOnVersion: 1, match }],
        [{ selectorId: keepId, verdict: "refused", reason: "selector_ceiling" }],
      ],
      [
        "lying unknown reason on unattributed",
        [{ op: "keep", by: "shadow", sourceEventRecordIds: [evId], basedOnVersion: 1, match }],
        [{ selectorId: keepId, verdict: "refused", reason: "unknown" }],
      ],
    ];
    for (const [label, amends, returnedVerdicts] of badCases) {
      const batch = makeBatch([evId], `bad-v-${label}`, amends);
      const res = await runSessionExtraction(slice, {
        ...basePorts,
        strategy: { ...basePorts.strategy, extractSlice: async () => ({ ok: true, value: batch }) },
        applyContextAmendments: async () => ({ ok: true, value: returnedVerdicts as never }),
      });
      expect(res, label).toStrictEqual(
        captureFailure("INVALID_SCHEMA", "Invalid session extraction receipt."),
      );
    }
  });

  it("accepts Row 9 refusal reasons on unattributed amendments and propagates gate failures", async () => {
    const h = makeHarness();
    const ev = await h.front.recordSessionEvent(speechEnvelope(1, "verdict accept"));
    expect(ev.ok).toBe(true);
    if (!ev.ok) return;
    const evId = ev.value.eventRecordId;
    const match = { kind: "text" as const, text: "keep verdict accept" };
    const keepId = deriveSessionContextSelectorId(match);
    const slice = makeSlice([evId]);
    const validShadowAmend: SessionContextAmendmentV1 = {
      op: "keep",
      by: "shadow",
      authorModelRef: SHADOW_MODEL,
      sourceEventRecordIds: [evId],
      basedOnVersion: 1,
      match,
    };
    const basePorts: SessionExtractionPorts = {
      strategy: {
        backendKind: "light-permanent-llm",
        adapterId: SHADOW_MODEL,
        extractSlice: async () => ({ ok: true, value: makeBatch([evId], "noop-ok") }),
      },
      attemptRef: "attempt-sj10",
      resolveTemplateVersion: async () => ({ ok: false, status: "not-found", diagnostics: [] }),
      recordExtraction: h.front.recordExtraction,
    };
    const unattributedAmend: SessionContextAmendmentV1 = {
      op: "keep",
      by: "shadow",
      sourceEventRecordIds: [evId],
      basedOnVersion: 1,
      match,
    };
    for (const allowedReason of [
      "unattributed",
      "outside_rights",
      "journal_off",
      "invalid_amendment",
    ] as const) {
      const res = await runSessionExtraction(slice, {
        ...basePorts,
        strategy: {
          ...basePorts.strategy,
          extractSlice: async () => ({
            ok: true,
            value: makeBatch([evId], `unattr-${allowedReason}`, [unattributedAmend]),
          }),
        },
        applyContextAmendments: async () => ({
          ok: true,
          value: [{ selectorId: keepId, verdict: "refused", reason: allowedReason }],
        }),
      });
      expect(res.ok, allowedReason).toBe(true);
      if (res.ok) {
        expect(Object.isFrozen(res), allowedReason).toBe(true);
        expect(res.value.contextAmendmentVerdicts, allowedReason).toStrictEqual([
          { selectorId: keepId, verdict: "refused", reason: allowedReason },
        ]);
      }
    }

    const embeddedNotArray = await runSessionExtraction(slice, {
      ...basePorts,
      strategy: {
        ...basePorts.strategy,
        extractSlice: async () => ({
          ok: true,
          value: makeBatch([evId], "embedded-array-like", [validShadowAmend]),
        }),
      },
      recordExtraction: async (batch) => {
        const res = await h.front.recordExtraction(batch);
        if (!res.ok) return res;
        return {
          ok: true,
          value: {
            ...res.value,
            contextAmendmentVerdicts: {
              length: 1,
              "0": { selectorId: keepId, verdict: "accepted" },
            } as never,
          },
        };
      },
    });
    expect(embeddedNotArray).toStrictEqual(
      captureFailure("INVALID_SCHEMA", "Invalid session extraction receipt."),
    );

    const model256 = `p:${"m".repeat(254)}`;
    const ok256 = await runSessionExtraction(slice, {
      ...basePorts,
      strategy: {
        ...basePorts.strategy,
        extractSlice: async () => ({
          ok: true,
          value: makeBatch([evId], "model-256", [{ ...validShadowAmend, authorModelRef: model256 }]),
        }),
      },
      applyContextAmendments: async () => ({
        ok: true,
        value: [{ selectorId: keepId, verdict: "accepted" }],
      }),
    });
    expect(ok256.ok).toBe(true);
    expect(Object.isFrozen(ok256)).toBe(true);

    const gateFailure = captureFailure("STORE_UNAVAILABLE", "Gate busy.", true);
    const propagated = await runSessionExtraction(slice, {
      ...basePorts,
      strategy: {
        ...basePorts.strategy,
        extractSlice: async () => ({
          ok: true,
          value: makeBatch([evId], "gate-fail", [validShadowAmend]),
        }),
      },
      applyContextAmendments: async () => gateFailure as never,
    });
    expect(propagated).toStrictEqual(gateFailure);

    const thrownGate = await runSessionExtraction(slice, {
      ...basePorts,
      strategy: {
        ...basePorts.strategy,
        extractSlice: async () => ({
          ok: true,
          value: makeBatch([evId], "gate-throw", [validShadowAmend]),
        }),
      },
      applyContextAmendments: async () => {
        throw new Error("gate crashed");
      },
    });
    expect(thrownGate).toStrictEqual(
      captureFailure("STORE_UNAVAILABLE", "Session extraction could not complete.", true),
    );
  });

  it("enforces recordAuthoredViewItem shadowMode, nested key, tier, and sourceSessionId schema guards", async () => {
    for (const badMode of ["unknown", null, "", 42]) {
      expect(() =>
        createSessionContextEngineV1({
          store: makeStore().store,
          actorRef: ACTOR_ID,
          cloneId: CLONE_ID,
          now: () => FIXED_NOW,
          shadowMode: badMode as never,
        }),
      ).toThrow("shadowMode must be llm, heuristic, finetuned, rl, or off.");
    }

    const h = makeHarness();
    const codeItem = {
      ref: "code:tier",
      text: "ok",
      authoredBy: "code" as const,
      sourceEventRecordIds: [],
    };
    const badItemErr = captureFailure("INVALID_SCHEMA", "Invalid authored view item.");
    for (const badTier of [2, 4, 6, null, undefined, "unknown", ABSENT]) {
      const payload = change({ key: makeKey(), tier: 5, entry: codeItem }, "tier", badTier);
      expect(await h.engine.recordAuthoredViewItem(payload as never)).toStrictEqual(badItemErr);
    }
    for (const badSource of ["", " s", "s\x01", "s".repeat(513), null, undefined, 42]) {
      expect(
        await h.engine.recordAuthoredViewItem({
          key: makeKey(),
          tier: 5,
          entry: codeItem,
          sourceSessionId: badSource as never,
        }),
      ).toStrictEqual(badItemErr);
    }
    for (const badKey of [
      change(makeKey(), "tenantId", ""),
      change(makeKey(), "tenantId", " t"),
      change(makeKey(), "tenantId", null),
      change(makeKey(), "tenantId", ABSENT),
      change(makeKey(), "workspaceId", ""),
      change(makeKey(), "workspaceId", " w"),
      change(makeKey(), "workspaceId", ABSENT),
      change(makeKey(), "derivedWorktreeId", "wt:short"),
      change(makeKey(), "derivedWorktreeId", `wt:${"A".repeat(64)}`),
      change(makeKey(), "derivedWorktreeId", ABSENT),
      change(makeKey(), "sessionId", ""),
      change(makeKey(), "sessionId", " s"),
      change(makeKey(), "sessionId", ABSENT),
      change(makeKey(), "roleRef", ""),
      change(makeKey(), "roleRef", " r"),
      change(makeKey(), "roleRef", null),
      change(makeKey(), "roleRef", undefined),
      { ...makeKey(), extra: 1 },
      makeRevokedProxy(),
    ]) {
      expect(
        await h.engine.recordAuthoredViewItem({ key: badKey as never, tier: 5, entry: codeItem }),
      ).toStrictEqual(badItemErr);
    }
    const invalidItemRes = await h.engine.recordAuthoredViewItem(makeRevokedProxy() as never);
    expect(invalidItemRes).toStrictEqual(badItemErr);
    expect(Object.isFrozen(invalidItemRes)).toBe(true);
    if (!invalidItemRes.ok) expect(Object.isFrozen(invalidItemRes.error)).toBe(true);
    const minKeyRes = await h.engine.recordAuthoredViewItem({
      key: { tenantId: "t", workspaceId: "w", derivedWorktreeId: WORKTREE_ID, roleRef: "r", sessionId: "s" },
      tier: 5,
      entry: { ref: "k", text: "v", authoredBy: "code", sourceEventRecordIds: [] },
    });
    expect(minKeyRes.ok).toBe(true);
    expect(Object.isFrozen(minKeyRes)).toBe(true);
  });

  it("enforces recordAuthoredViewItem tier 3, D6 sourceSessionId disclosure, and conflict guards", async () => {
    const h = makeHarness();
    const ev = await h.front.recordSessionEvent(speechEnvelope(1, "item tier and d6"));
    expect(ev.ok).toBe(true);
    if (!ev.ok) return;
    const evId = ev.value.eventRecordId;
    h.seedForeignEvent("raw_foreign_tenant", OTHER_TENANT, WORKSPACE_ID, OTHER_SESSION);
    h.seedForeignEvent("raw_foreign_ws", TENANT_ID, "workspace-foreign", OTHER_SESSION);

    const tier3Res = await h.engine.recordAuthoredViewItem({
      key: makeKey(),
      tier: 3,
      entry: {
        ref: "track:shadow:1",
        text: "tier three track claim",
        authoredBy: "shadow",
        authorModelRef: SHADOW_MODEL,
        sourceEventRecordIds: [evId],
      },
    });
    expect(tier3Res.ok).toBe(true);
    expect(Object.isFrozen(tier3Res)).toBe(true);
    if (!tier3Res.ok) return;
    expect(Object.isFrozen(tier3Res.value)).toBe(true);
    const tier3View = h.engine.evaluateView(makeKey());
    expect(tier3View?.tierByRef?.get("track:shadow:1")).toBe(3);
    expect(tier3View?.items.find((i) => i.ref === "track:shadow:1")?.slice).toBe("track");

    const ownSourceRes = await h.engine.recordAuthoredViewItem({
      key: makeKey(),
      tier: 5,
      entry: {
        ref: "disc:own",
        text: "own session text",
        authoredBy: "shadow",
        authorModelRef: SHADOW_MODEL,
        sourceEventRecordIds: [evId],
      },
    });
    const peerSourceRes = await h.engine.recordAuthoredViewItem({
      key: makeKey(),
      tier: 5,
      entry: {
        ref: "disc:peer",
        text: "peer session text",
        authoredBy: "shadow",
        authorModelRef: SHADOW_MODEL,
        sourceEventRecordIds: [evId],
      },
      sourceSessionId: OTHER_SESSION,
    });
    const unknownSourceRes = await h.engine.recordAuthoredViewItem({
      key: makeKey(),
      tier: 5,
      entry: {
        ref: "disc:unknown",
        text: "unknown label session text",
        authoredBy: "shadow",
        authorModelRef: SHADOW_MODEL,
        sourceEventRecordIds: [evId],
      },
      sourceSessionId: "unknown",
    });
    expect(ownSourceRes.ok && peerSourceRes.ok && unknownSourceRes.ok).toBe(true);
    const peerCommit = h.commits.find(
      (c) => c.kind === "event" && c.idempotencyKey.includes(":disc:peer:"),
    );
    expect(peerCommit?.kind === "event" ? peerCommit.event.sessionRef : "").toBe(OTHER_SESSION);
    const evDisc = await h.front.recordSessionEvent(speechEnvelope(2, "check d6", { reset: "restart" }));
    expect(evDisc.ok).toBe(true);
    if (!evDisc.ok) return;
    const discByRef = Object.fromEntries(
      (evDisc.value.contextDelivery?.items ?? []).map((i) => [i.ref, i.disclosure]),
    );
    expect(discByRef).toStrictEqual({
      "track:shadow:1": "text",
      "disc:own": "text",
      "disc:peer": "reference",
      "disc:unknown": "reference",
    });

    const missingRes = await h.engine.recordAuthoredViewItem({
      key: makeKey(),
      tier: 5,
      entry: {
        ref: "shadow:missing",
        text: "missing cite",
        authoredBy: "shadow",
        authorModelRef: SHADOW_MODEL,
        sourceEventRecordIds: ["raw_absent"],
      },
    });
    expect(missingRes).toStrictEqual(captureFailure("NOT_FOUND", "Cited session event not found."));
    expect(Object.isFrozen(missingRes)).toBe(true);
    if (!missingRes.ok) expect(Object.isFrozen(missingRes.error)).toBe(true);
    for (const [ref, foreignId] of [
      ["shadow:foreign-tenant", "raw_foreign_tenant"],
      ["shadow:foreign-ws", "raw_foreign_ws"],
    ] as const) {
      const foreignRes = await h.engine.recordAuthoredViewItem({
        key: makeKey(),
        tier: 5,
        entry: {
          ref,
          text: "foreign cite",
          authoredBy: "shadow",
          authorModelRef: SHADOW_MODEL,
          sourceEventRecordIds: [foreignId],
        },
      });
      expect(foreignRes).toStrictEqual(
        captureFailure("UNAUTHORIZED", "Cited session event is outside the authorized scope."),
      );
      expect(Object.isFrozen(foreignRes)).toBe(true);
      if (!foreignRes.ok) expect(Object.isFrozen(foreignRes.error)).toBe(true);
    }

    const dupEntry = {
      ref: "shadow:dup",
      text: "first claim",
      authoredBy: "shadow" as const,
      authorModelRef: SHADOW_MODEL,
      sourceEventRecordIds: [evId],
    };
    expect((await h.engine.recordAuthoredViewItem({ key: makeKey(), tier: 5, entry: dupEntry })).ok).toBe(true);
    const dupRes = await h.engine.recordAuthoredViewItem({ key: makeKey(), tier: 5, entry: dupEntry });
    expect(dupRes).toStrictEqual(captureFailure("DIGEST_CONFLICT", "View item ref already exists."));
    expect(Object.isFrozen(dupRes)).toBe(true);
    if (!dupRes.ok) expect(Object.isFrozen(dupRes.error)).toBe(true);

    await h.engine.noteViewItem(makeKey(), 5, {
      ref: "replaced:ref",
      text: "old",
      replacedAtCursor: "1",
    });
    const reused = await h.engine.recordAuthoredViewItem({
      key: makeKey(),
      tier: 5,
      entry: { ref: "replaced:ref", text: "new", authoredBy: "code", sourceEventRecordIds: [] },
    });
    expect(reused.ok).toBe(true);
  });

  it("enforces applyContextAmendments nested key, refScopes, and four-form schema guards", async () => {
    const h = makeHarness();
    const ev = await h.front.recordSessionEvent(speechEnvelope(1, "amend schema guards"));
    expect(ev.ok).toBe(true);
    if (!ev.ok) return;
    const evId = ev.value.eventRecordId;

    const match = { kind: "text" as const, text: "schema check" };
    const shadowKeepV1: SessionContextAmendmentV1 = {
      op: "keep",
      by: "shadow",
      authorModelRef: SHADOW_MODEL,
      sourceEventRecordIds: [evId],
      basedOnVersion: 1,
      match,
    };
    const badAmendErr = captureFailure("INVALID_SCHEMA", "Invalid context amendments input.");
    const validRefScope = {
      tenantId: TENANT_ID,
      workspaceId: WORKSPACE_ID,
      derivedWorktreeId: WORKTREE_ID,
      roleRef: ROLE_REF,
      sessionPseudoId: SESSION_ID,
      mandateDigest: CONTENT_DIGEST,
    };
    for (const badInput of [
      makeRevokedProxy(),
      { key: makeKey(), amendments: [{ ...shadowKeepV1, authorModelRef: null }] },
      { key: makeKey(), amendments: Array.from({ length: 257 }, () => shadowKeepV1) },
      { key: makeKey(), amendments: [[]] },
      { key: makeKey(), amendments: ["unknown"] },
      { key: makeKey(), amendments: [42] },
      { key: makeKey(), amendments: "unknown" },
      { key: makeKey(), maxSelectors: -1, amendments: [] },
      { key: change(makeKey(), "tenantId", ""), amendments: [] },
      { key: change(makeKey(), "workspaceId", " w"), amendments: [] },
      { key: change(makeKey(), "derivedWorktreeId", "wt:bad"), amendments: [] },
      { key: change(makeKey(), "sessionId", ""), amendments: [] },
      { key: change(makeKey(), "roleRef", ""), amendments: [] },
      { key: { ...makeKey(), extra: 1 }, amendments: [] },
      { key: makeKey(), amendments: [], refScopes: [] },
      { key: makeKey(), amendments: [], refScopes: { "": validRefScope } },
      { key: makeKey(), amendments: [], refScopes: { " pad": validRefScope } },
      { key: makeKey(), amendments: [], refScopes: { ["p".repeat(4_097)]: validRefScope } },
      { key: makeKey(), amendments: [], refScopes: { "src/a.ts": "bad" } },
      { key: makeKey(), amendments: [], refScopes: { "src/a.ts": change(validRefScope, "tenantId", "") } },
      { key: makeKey(), amendments: [], refScopes: { "src/a.ts": change(validRefScope, "workspaceId", "") } },
      {
        key: makeKey(),
        amendments: [],
        refScopes: { "src/a.ts": change(validRefScope, "derivedWorktreeId", "wt:bad") },
      },
      { key: makeKey(), amendments: [], refScopes: { "src/a.ts": change(validRefScope, "roleRef", "") } },
      { key: makeKey(), amendments: [], refScopes: { "src/a.ts": change(validRefScope, "roleRef", " r") } },
      { key: makeKey(), amendments: [], refScopes: { "src/a.ts": change(validRefScope, "sessionPseudoId", "") } },
      {
        key: makeKey(),
        amendments: [],
        refScopes: { "src/a.ts": change(validRefScope, "mandateDigest", "bad") },
      },
      {
        key: makeKey(),
        amendments: [],
        refScopes: { "src/a.ts": change(validRefScope, "mandateDigest", "unknown") },
      },
      { key: makeKey(), amendments: [], refScopes: { "src/a.ts": { ...validRefScope, extra: 1 } } },
    ]) {
      const badRes = await h.engine.applyContextAmendments(badInput as never);
      expect(badRes).toStrictEqual(badAmendErr);
      expect(Object.isFrozen(badRes)).toBe(true);
      if (!badRes.ok) expect(Object.isFrozen(badRes.error)).toBe(true);
    }

    for (const form of FOUR_FORMS) {
      if (form === ABSENT) continue;
      for (const field of ["journalEnabled", "maxSelectors", "refScopes"] as const) {
        expect(
          await h.engine.applyContextAmendments({ key: makeKey(), amendments: [], [field]: form } as never),
        ).toStrictEqual(badAmendErr);
      }
    }
  });

  it("enforces applyContextAmendments 4096-byte refScopes, 256-amendment bound, and chaining", async () => {
    const h = makeHarness();
    const ev = await h.front.recordSessionEvent(speechEnvelope(1, "amend bounds"));
    expect(ev.ok).toBe(true);
    if (!ev.ok) return;
    const evId = ev.value.eventRecordId;
    h.seedForeignEvent("raw_foreign_ws", TENANT_ID, "workspace-foreign", OTHER_SESSION);

    const match = { kind: "text" as const, text: "chain check" };
    const selectorId = deriveSessionContextSelectorId(match);
    const shadowKeepV1: SessionContextAmendmentV1 = {
      op: "keep",
      by: "shadow",
      authorModelRef: SHADOW_MODEL,
      sourceEventRecordIds: [evId],
      basedOnVersion: 1,
      match,
    };
    const validRefScope = {
      tenantId: TENANT_ID,
      workspaceId: WORKSPACE_ID,
      derivedWorktreeId: WORKTREE_ID,
      roleRef: ROLE_REF,
      sessionPseudoId: SESSION_ID,
      mandateDigest: CONTENT_DIGEST,
    };
    const longRef600 = `dir/${"a".repeat(596)}`;
    const longRef4096 = `${"b".repeat(4_096)}`;
    const longRefApplied = await h.engine.applyContextAmendments({
      key: makeKey(),
      amendments: [{ ...shadowKeepV1, match: { kind: "ref", ref: longRef600 } }],
      refScopes: {
        r: { tenantId: TENANT_ID, workspaceId: WORKSPACE_ID, derivedWorktreeId: WORKTREE_ID },
        [longRef600]: {
          tenantId: TENANT_ID,
          workspaceId: WORKSPACE_ID,
          derivedWorktreeId: WORKTREE_ID,
          roleRef: ROLE_REF,
        },
        [longRef4096]: validRefScope,
      },
    });
    expect(longRefApplied.ok).toBe(true);
    if (!longRefApplied.ok) return;
    expect(longRefApplied.value.verdicts).toStrictEqual([
      { selectorId: deriveSessionContextSelectorId({ kind: "ref", ref: longRef600 }), verdict: "accepted" },
    ]);

    const mandateMismatch = await h.engine.applyContextAmendments({
      key: makeKey(),
      amendments: [{ ...shadowKeepV1, basedOnVersion: 2, match: { kind: "ref", ref: "src/mandated.ts" } }],
      refScopes: { "src/mandated.ts": validRefScope },
    });
    expect(mandateMismatch.ok).toBe(true);
    if (!mandateMismatch.ok) return;
    expect(mandateMismatch.value.verdicts).toStrictEqual([
      {
        selectorId: deriveSessionContextSelectorId({ kind: "ref", ref: "src/mandated.ts" }),
        verdict: "refused",
        reason: "outside_rights",
      },
    ]);

    const ceilingZero = await h.engine.applyContextAmendments({
      key: makeKey(),
      maxSelectors: 0,
      amendments: [shadowKeepV1],
    });
    expect(ceilingZero.ok).toBe(true);
    if (ceilingZero.ok) {
      expect(ceilingZero.value.verdicts).toStrictEqual([
        { selectorId, verdict: "refused", reason: "selector_ceiling" },
      ]);
    }
    const journalOff = await h.engine.applyContextAmendments({
      key: makeKey(),
      journalEnabled: false,
      amendments: [shadowKeepV1],
    });
    expect(journalOff.ok).toBe(true);
    if (journalOff.ok) {
      expect(journalOff.value.verdicts).toStrictEqual([
        { selectorId, verdict: "refused", reason: "journal_off" },
      ]);
    }
    const foreignWs = await h.engine.applyContextAmendments({
      key: makeKey(),
      amendments: [{ ...shadowKeepV1, sourceEventRecordIds: ["raw_foreign_ws"] }],
    });
    expect(foreignWs.ok).toBe(true);
    if (foreignWs.ok) {
      expect(foreignWs.value.verdicts).toStrictEqual([
        { selectorId, verdict: "refused", reason: "outside_rights" },
      ]);
    }

    const batch256 = await h.engine.applyContextAmendments({
      key: makeKey(),
      amendments: Array.from({ length: 256 }, () => shadowKeepV1),
    });
    expect(batch256.ok).toBe(true);
    expect(Object.isFrozen(batch256)).toBe(true);
    if (!batch256.ok) return;
    expect(Object.isFrozen(batch256.value)).toBe(true);
    expect(Object.isFrozen(batch256.value.verdicts)).toBe(true);
    expect(batch256.value.verdicts.length).toBe(256);
    expect(batch256.value.verdicts[0]).toStrictEqual({ selectorId, verdict: "accepted" });
    expect(batch256.value.verdicts[255]).toStrictEqual({ selectorId, verdict: "no_change" });

    const secondMatch = { kind: "text" as const, text: "second depends on v3" };
    const thirdMatch = { kind: "text" as const, text: "third depends on v4" };
    const seq = await h.engine.applyContextAmendments({
      key: makeKey(),
      amendments: [
        { ...shadowKeepV1, basedOnVersion: 3, match: secondMatch },
        { ...shadowKeepV1, basedOnVersion: 4, match: thirdMatch },
      ],
    });
    expect(seq.ok).toBe(true);
    if (!seq.ok) return;
    expect(seq.value.verdicts).toStrictEqual([
      { selectorId: deriveSessionContextSelectorId(secondMatch), verdict: "accepted" },
      { selectorId: deriveSessionContextSelectorId(thirdMatch), verdict: "accepted" },
    ]);
    expect(seq.value.query.version).toBe(5);
  });

  const buildIsolationFixture = async () => {
    const h = makeHarness();
    const evOwnRole = await h.front.recordSessionEvent(
      speechEnvelope(1, "own role", { reset: "restart" }, SESSION_ID, true),
    );
    const evPeerRole = await h.front.recordSessionEvent(
      speechEnvelope(1, "peer same role", undefined, PEER_SESSION, true),
    );
    const evUnassigned = await h.front.recordSessionEvent(
      speechEnvelope(1, "unassigned priv", undefined, UNASSIGNED_SESSION, false),
    );
    const evOtherUnassigned = await h.front.recordSessionEvent(
      speechEnvelope(1, "other unassigned", undefined, OTHER_SESSION, false),
    );
    const evForeignRole = await h.front.recordSessionEvent(
      speechEnvelope(1, "foreign role", undefined, FOREIGN_ROLE_SESSION, true, { role: OTHER_ROLE }),
    );
    const evForeignWt = await h.front.recordSessionEvent(
      speechEnvelope(1, "foreign wt", undefined, FOREIGN_WT_SESSION, true, { worktreeId: OTHER_WORKTREE }),
    );
    const evForeignWtCtx = await h.front.recordSessionEvent(
      speechEnvelope(2, "foreign wt ctx", { reset: "restart" }, FOREIGN_WT_SESSION, true, {
        worktreeId: OTHER_WORKTREE,
      }),
    );
    if (
      !evOwnRole.ok ||
      !evPeerRole.ok ||
      !evUnassigned.ok ||
      !evOtherUnassigned.ok ||
      !evForeignRole.ok ||
      !evForeignWt.ok ||
      !evForeignWtCtx.ok
    ) {
      throw new Error("Isolation fixture setup failed");
    }
    h.seedForeignEvent("raw_unknown_sess", TENANT_ID, WORKSPACE_ID, "sess_pseudo:9999");
    h.seedForeignEvent("raw_ws_level", TENANT_ID, WORKSPACE_ID);
    h.seedForeignEvent("raw_cross_tenant_same_sess", OTHER_TENANT, WORKSPACE_ID, SESSION_ID);
    h.seedForeignEvent("raw_own_untracked", TENANT_ID, WORKSPACE_ID, "sess_pseudo:aaaa");
    h.seedForeignEvent("raw_own_untracked_amend", TENANT_ID, WORKSPACE_ID, "sess_pseudo:bbbb");
    await h.engine.noteSessionEvent({
      tenantId: OTHER_TENANT,
      workspaceId: WORKSPACE_ID,
      derivedWorktreeId: WORKTREE_ID,
      roleRef: ROLE_REF,
      sessionId: "sess_pseudo:cccc",
    });
    await h.engine.noteSessionEvent({
      tenantId: TENANT_ID,
      workspaceId: "workspace-foreign",
      derivedWorktreeId: WORKTREE_ID,
      roleRef: ROLE_REF,
      sessionId: "sess_pseudo:dddd",
    });
    h.seedForeignEvent("raw_t1_with_t2_sess", TENANT_ID, WORKSPACE_ID, "sess_pseudo:cccc");
    h.seedForeignEvent("raw_w1_with_w2_sess", TENANT_ID, WORKSPACE_ID, "sess_pseudo:dddd");

    const unauthorized = captureFailure(
      "UNAUTHORIZED",
      "Cited session event is outside the authorized scope.",
    );
    const checkIsolation = async (
      label: string,
      key: SessionContextEngineKeyV1,
      eventId: string,
      allowed: boolean,
    ) => {
      const itemRes = await h.engine.recordAuthoredViewItem({
        key,
        tier: 5,
        entry: {
          ref: `iso:${label}`,
          text: `claim ${label}`,
          authoredBy: "shadow",
          authorModelRef: SHADOW_MODEL,
          sourceEventRecordIds: [eventId],
        },
      });
      if (allowed) {
        expect(itemRes.ok, `item:${label}`).toBe(true);
      } else {
        expect(itemRes, `item:${label}`).toStrictEqual(unauthorized);
        expect(Object.isFrozen(itemRes), `item-frozen:${label}`).toBe(true);
        if (!itemRes.ok) expect(Object.isFrozen(itemRes.error), `item-err-frozen:${label}`).toBe(true);
      }
      const match = { kind: "text" as const, text: `amend ${label}` };
      const selectorId = deriveSessionContextSelectorId(match);
      const amendRes = await h.engine.applyContextAmendments({
        key,
        amendments: [
          {
            op: "keep",
            by: "shadow",
            authorModelRef: SHADOW_MODEL,
            sourceEventRecordIds: [eventId],
            basedOnVersion: 1,
            match,
          },
        ],
      });
      expect(amendRes.ok, `amend:${label}`).toBe(true);
      if (!amendRes.ok) return;
      expect(amendRes.value.verdicts, `amend:${label}`).toStrictEqual([
        allowed ? { selectorId, verdict: "accepted" } : { selectorId, verdict: "refused", reason: "outside_rights" },
      ]);
    };
    return {
      h,
      checkIsolation,
      evOwnRole: evOwnRole.value.eventRecordId,
      evPeerRole: evPeerRole.value.eventRecordId,
      evUnassigned: evUnassigned.value.eventRecordId,
      evOtherUnassigned: evOtherUnassigned.value.eventRecordId,
      evForeignRole: evForeignRole.value.eventRecordId,
      evForeignWt: evForeignWt.value.eventRecordId,
      evForeignWtCtx: evForeignWtCtx.value.eventRecordId,
    };
  };

  it("enforces role-scoped isolation against unassigned, foreign-role, and foreign-worktree events", async () => {
    const f = await buildIsolationFixture();
    const roleKey = makeKey();
    await f.checkIsolation("role-own", roleKey, f.evOwnRole, true);
    await f.checkIsolation("role-peer-same-wt", roleKey, f.evPeerRole, true);
    await f.checkIsolation("role-ws-level", roleKey, "raw_ws_level", true);
    await f.checkIsolation("role-vs-unassigned", roleKey, f.evUnassigned, false);
    await f.checkIsolation("role-vs-foreign-role", roleKey, f.evForeignRole, false);
    await f.checkIsolation("role-vs-foreign-wt", roleKey, f.evForeignWt, false);
    await f.checkIsolation("role-vs-foreign-wt-ctx", roleKey, f.evForeignWtCtx, false);
    await f.checkIsolation("role-vs-unknown-sess", roleKey, "raw_unknown_sess", false);
    await f.checkIsolation("role-vs-cross-tenant-sess", roleKey, "raw_cross_tenant_same_sess", false);
    await f.checkIsolation("role-vs-cross-tenant-key", roleKey, "raw_t1_with_t2_sess", false);
    await f.checkIsolation("role-vs-cross-ws-key", roleKey, "raw_w1_with_w2_sess", false);
  });

  it("enforces unassigned-session isolation, escalation refusal, and moved-session contextRecord checks", async () => {
    const f = await buildIsolationFixture();
    const roleKey = makeKey();
    const unassignedKey: SessionContextEngineKeyV1 = {
      tenantId: TENANT_ID,
      workspaceId: WORKSPACE_ID,
      derivedWorktreeId: WORKTREE_ID,
      sessionId: UNASSIGNED_SESSION,
    };
    await f.checkIsolation("unassigned-own", unassignedKey, f.evUnassigned, true);
    await f.checkIsolation("unassigned-ws-level", unassignedKey, "raw_ws_level", true);
    await f.checkIsolation("unassigned-vs-other", unassignedKey, f.evOtherUnassigned, false);
    await f.checkIsolation("unassigned-vs-role", unassignedKey, f.evOwnRole, false);
    await f.checkIsolation("unassigned-vs-foreign-wt", unassignedKey, f.evForeignWt, false);
    await f.checkIsolation("unassigned-vs-unknown", unassignedKey, "raw_unknown_sess", false);
    await f.checkIsolation(
      "same-session-role-escalation",
      makeKey({ sessionId: UNASSIGNED_SESSION }),
      f.evUnassigned,
      false,
    );
    await f.checkIsolation(
      "unassigned-same-session-vs-role",
      {
        tenantId: TENANT_ID,
        workspaceId: WORKSPACE_ID,
        derivedWorktreeId: WORKTREE_ID,
        sessionId: SESSION_ID,
      },
      f.evOwnRole,
      false,
    );
    const evMovedRole = await f.h.front.recordSessionEvent(
      speechEnvelope(3, "session moved to wt A", undefined, FOREIGN_WT_SESSION, true, {
        worktreeId: WORKTREE_ID,
      }),
    );
    expect(evMovedRole.ok).toBe(true);
    await f.checkIsolation("role-vs-foreign-wt-ctx-after-move", roleKey, f.evForeignWtCtx, false);
    await f.checkIsolation(
      "untracked-own-session",
      makeKey({ sessionId: "sess_pseudo:aaaa" }),
      "raw_own_untracked",
      true,
    );
    const untrackedAmendMatch = { kind: "text" as const, text: "untracked own amend" };
    const untrackedAmend = await f.h.engine.applyContextAmendments({
      key: makeKey({ sessionId: "sess_pseudo:bbbb" }),
      amendments: [
        {
          op: "keep",
          by: "shadow",
          authorModelRef: SHADOW_MODEL,
          sourceEventRecordIds: ["raw_own_untracked_amend"],
          basedOnVersion: 1,
          match: untrackedAmendMatch,
        },
      ],
    });
    expect(untrackedAmend.ok).toBe(true);
    if (untrackedAmend.ok) {
      expect(untrackedAmend.value.verdicts).toStrictEqual([
        { selectorId: deriveSessionContextSelectorId(untrackedAmendMatch), verdict: "accepted" },
      ]);
    }
  });

  it(
    "preserves isolation across repeated refused escalation, downgrade, conflict, and accepted transition",
    async () => {
    const f = await buildIsolationFixture();
    const roleKey = makeKey();
    const unassignedKey: SessionContextEngineKeyV1 = {
      tenantId: TENANT_ID,
      workspaceId: WORKSPACE_ID,
      derivedWorktreeId: WORKTREE_ID,
      sessionId: UNASSIGNED_SESSION,
    };
    const escalatedKey = makeKey({ sessionId: UNASSIGNED_SESSION });
    await f.checkIsolation("escalate-first", escalatedKey, f.evUnassigned, false);
    await f.checkIsolation("escalate-repeat", escalatedKey, f.evUnassigned, false);
    await f.checkIsolation("escalate-peer", roleKey, f.evUnassigned, false);
    await f.checkIsolation("escalate-owner-kept", unassignedKey, f.evUnassigned, true);

    const conflictSeed = await f.h.engine.recordAuthoredViewItem({
      key: roleKey,
      tier: 5,
      entry: { ref: "conflict:seed", text: "existing", authoredBy: "code", sourceEventRecordIds: [] },
    });
    expect(conflictSeed.ok).toBe(true);
    const conflictEscalation = await f.h.engine.recordAuthoredViewItem({
      key: escalatedKey,
      tier: 5,
      entry: { ref: "conflict:seed", text: "dup", authoredBy: "code", sourceEventRecordIds: [] },
    });
    expect(conflictEscalation).toStrictEqual(
      captureFailure("DIGEST_CONFLICT", "View item ref already exists."),
    );
    expect(Object.isFrozen(conflictEscalation)).toBe(true);
    if (!conflictEscalation.ok) expect(Object.isFrozen(conflictEscalation.error)).toBe(true);
    await f.checkIsolation("after-conflict-owner-kept", unassignedKey, f.evUnassigned, true);
    await f.checkIsolation("after-conflict-peer-denied", roleKey, f.evUnassigned, false);

    const unassignedPeerKey: SessionContextEngineKeyV1 = {
      tenantId: TENANT_ID,
      workspaceId: WORKSPACE_ID,
      derivedWorktreeId: WORKTREE_ID,
      sessionId: PEER_SESSION,
    };
    await f.checkIsolation("downgrade-first", unassignedPeerKey, f.evPeerRole, false);
    await f.checkIsolation("downgrade-repeat", unassignedPeerKey, f.evPeerRole, false);
    await f.checkIsolation("downgrade-peer-kept", roleKey, f.evPeerRole, true);

    const acceptedEscalation = await f.h.engine.applyContextAmendments({
      key: escalatedKey,
      amendments: [
        {
          op: "keep",
          by: "agent",
          sourceEventRecordIds: [],
          basedOnVersion: 1,
          match: { kind: "text", text: "agent seed on escalated key" },
        },
      ],
    });
    expect(acceptedEscalation.ok).toBe(true);
    if (acceptedEscalation.ok) {
      expect(acceptedEscalation.value.verdicts[0]?.verdict).toBe("accepted");
    }
    await f.checkIsolation("after-accepted-escalation-self", escalatedKey, f.evUnassigned, false);
    await f.checkIsolation("after-accepted-escalation-peer", roleKey, f.evUnassigned, false);
  });

  it("enforces fail-closed isolation after worktree move, role switch, and unassigned contextRecord", async () => {
    const f = await buildIsolationFixture();
    const roleKey = makeKey();
    const evMovedWt = await f.h.front.recordSessionEvent(
      speechEnvelope(3, "wt move", undefined, FOREIGN_WT_SESSION, true, { worktreeId: WORKTREE_ID }),
    );
    expect(evMovedWt.ok).toBe(true);
    if (!evMovedWt.ok) return;
    await f.checkIsolation("wt-move-no-ctx-peer", roleKey, f.evForeignWt, false);
    await f.checkIsolation(
      "wt-move-no-ctx-self",
      makeKey({ sessionId: FOREIGN_WT_SESSION }),
      f.evForeignWt,
      false,
    );
    await f.checkIsolation(
      "wt-move-new-no-ctx-old-wt",
      makeKey({ derivedWorktreeId: OTHER_WORKTREE }),
      evMovedWt.value.eventRecordId,
      false,
    );
    await f.checkIsolation("wt-move-ctx-peer", roleKey, f.evForeignWtCtx, false);
    await f.checkIsolation(
      "wt-move-ctx-origin-wt",
      makeKey({ derivedWorktreeId: OTHER_WORKTREE, sessionId: "sess_pseudo:7777" }),
      f.evForeignWtCtx,
      true,
    );

    const evUnassignedCtx = await f.h.front.recordSessionEvent(
      speechEnvelope(2, "unassigned with ctx", { reset: "restart" }, UNASSIGNED_SESSION, false),
    );
    expect(evUnassignedCtx.ok).toBe(true);
    if (!evUnassignedCtx.ok) return;
    await f.checkIsolation("role-vs-unassigned-ctx", roleKey, evUnassignedCtx.value.eventRecordId, false);
    await f.checkIsolation(
      "other-unassigned-vs-unassigned-ctx",
      {
        tenantId: TENANT_ID,
        workspaceId: WORKSPACE_ID,
        derivedWorktreeId: WORKTREE_ID,
        sessionId: OTHER_SESSION,
      },
      evUnassignedCtx.value.eventRecordId,
      false,
    );
    await f.checkIsolation(
      "own-unassigned-ctx",
      {
        tenantId: TENANT_ID,
        workspaceId: WORKSPACE_ID,
        derivedWorktreeId: WORKTREE_ID,
        sessionId: UNASSIGNED_SESSION,
      },
      evUnassignedCtx.value.eventRecordId,
      true,
    );

    const evSwitchedRole = await f.h.front.recordSessionEvent(
      speechEnvelope(2, "role switch", undefined, FOREIGN_ROLE_SESSION, true, { role: "AGENTS" }),
    );
    expect(evSwitchedRole.ok).toBe(true);
    if (!evSwitchedRole.ok) return;
    await f.checkIsolation("role-switch-no-ctx-peer", roleKey, f.evForeignRole, false);
    await f.checkIsolation(
      "role-switch-no-ctx-self",
      makeKey({ sessionId: FOREIGN_ROLE_SESSION }),
      f.evForeignRole,
      false,
    );
    await f.checkIsolation(
      "role-switch-new-no-ctx-old-role",
      makeKey({ roleRef: OTHER_ROLE }),
      evSwitchedRole.value.eventRecordId,
      false,
    );
  });

  it("preserves peer isolation under cross-space collision, bad contextRecord, and fresh binding", async () => {
    const f = await buildIsolationFixture();
    const roleKey = makeKey();
    const otherTenantQ = await f.h.engine.noteSessionEvent({
      tenantId: OTHER_TENANT,
      workspaceId: WORKSPACE_ID,
      derivedWorktreeId: WORKTREE_ID,
      roleRef: ROLE_REF,
      sessionId: PEER_SESSION,
    });
    const otherWsQ = await f.h.engine.noteSessionEvent({
      tenantId: TENANT_ID,
      workspaceId: "workspace-foreign",
      derivedWorktreeId: WORKTREE_ID,
      roleRef: ROLE_REF,
      sessionId: PEER_SESSION,
    });
    await f.checkIsolation("peer-after-cross-space-collision", roleKey, f.evPeerRole, true);

    f.h.seedForeignEvent("raw_cross_ws_same_sess", TENANT_ID, "workspace-foreign", SESSION_ID);
    await f.checkIsolation("role-vs-cross-ws-same-sess", roleKey, "raw_cross_ws_same_sess", false);

    const makeCtx = (queryId: string) => ({
      request: { reset: "restart" },
      answeredWatermark: { queryId, queryVersion: 1, cursor: "1" },
    });
    f.h.seedForeignEvent("raw_ctx_unknown", TENANT_ID, WORKSPACE_ID, SESSION_ID, makeCtx("query_missing"));
    f.h.seedForeignEvent(
      "raw_ctx_other_tenant",
      TENANT_ID,
      WORKSPACE_ID,
      SESSION_ID,
      makeCtx(otherTenantQ.queryId),
    );
    f.h.seedForeignEvent(
      "raw_ctx_other_ws",
      TENANT_ID,
      WORKSPACE_ID,
      SESSION_ID,
      makeCtx(otherWsQ.queryId),
    );
    await f.checkIsolation("ctx-unknown-query", roleKey, "raw_ctx_unknown", false);
    await f.checkIsolation("ctx-other-tenant-query", roleKey, "raw_ctx_other_tenant", false);
    await f.checkIsolation("ctx-other-ws-query", roleKey, "raw_ctx_other_ws", false);

    f.h.seedForeignEvent("raw_fresh_amend", TENANT_ID, WORKSPACE_ID, "sess_pseudo:eeee");
    const freshAmend = await f.h.engine.applyContextAmendments({
      key: makeKey({ sessionId: "sess_pseudo:eeee" }),
      amendments: [
        {
          op: "keep",
          by: "agent",
          sourceEventRecordIds: [],
          basedOnVersion: 1,
          match: { kind: "text", text: "bind fresh amend session" },
        },
      ],
    });
    expect(freshAmend.ok).toBe(true);
    await f.checkIsolation("peer-cites-fresh-amend-session", roleKey, "raw_fresh_amend", true);

    f.h.seedForeignEvent("raw_fresh_item", TENANT_ID, WORKSPACE_ID, "sess_pseudo:ffff");
    const freshItem = await f.h.engine.recordAuthoredViewItem({
      key: makeKey({ sessionId: "sess_pseudo:ffff" }),
      tier: 5,
      entry: { ref: "fresh:item:bind", text: "bind fresh item session", authoredBy: "code", sourceEventRecordIds: [] },
    });
    expect(freshItem.ok).toBe(true);
    await f.checkIsolation("peer-cites-fresh-item-session", roleKey, "raw_fresh_item", true);
  });

  it("rejects unpaired UTF-16 surrogates in isValidModelRef and noteViewItem while keeping valid pairs", async () => {
    for (const badModel of [
      "anthropic:\uD800",
      "anthropic:\uDC00",
      "\uD800:model",
      "anthropic:\uDC00\uD800",
    ]) {
      expect(isValidModelRef(badModel), badModel).toBe(false);
    }
    const validPairModel = "anthropic:m-\uD83D\uDE00";
    expect(isValidModelRef(validPairModel)).toBe(true);

    const h = makeHarness();
    const ev = await h.front.recordSessionEvent(speechEnvelope(1, "surrogate guard"));
    expect(ev.ok).toBe(true);
    if (!ev.ok) return;
    const evId = ev.value.eventRecordId;
    for (const badModel of ["anthropic:\uD800", "anthropic:\uDC00", "anthropic:\uDC00\uD800"]) {
      await expect(
        h.engine.noteViewItem(makeKey(), 5, {
          ref: "sur:bad-model",
          text: "bad model",
          authoredBy: "shadow",
          authorModelRef: badModel,
          sourceEventRecordIds: [evId],
        }),
      ).rejects.toThrow("Model-authored item requires authorModelRef and at least one cited event.");
    }
    for (const badEventId of ["ev:\uD800", "ev:\uDC00", "ev:\uDC00\uD800"]) {
      await expect(
        h.engine.noteViewItem(makeKey(), 5, {
          ref: "sur:bad-ev",
          text: "bad event id",
          authoredBy: "shadow",
          authorModelRef: SHADOW_MODEL,
          sourceEventRecordIds: [badEventId],
        }),
      ).rejects.toThrow("Model-authored item requires authorModelRef and at least one cited event.");
    }
    const okPair = await h.engine.noteViewItem(makeKey(), 5, {
      ref: "sur:ok-pair",
      text: "valid surrogate pair",
      authoredBy: "shadow",
      authorModelRef: validPairModel,
      sourceEventRecordIds: ["ev:\uD83D\uDE00"],
    });
    expect(okPair.cursor).toBe("3");
  });

  it("freezes store-returned refusal envelopes in recordAuthoredViewItem and applyContextAmendments", async () => {
    const busyError = captureFailure("STORE_UNAVAILABLE", "Store busy.", true);
    const busyEngine = createSessionContextEngineV1({
      store: {
        async transact() {
          return {
            ok: false,
            error: { operation: "capture", code: "STORE_UNAVAILABLE", message: "Store busy.", retryable: true },
          };
        },
      },
      actorRef: ACTOR_ID,
      cloneId: CLONE_ID,
      now: () => FIXED_NOW,
    });
    const busyItem = await busyEngine.recordAuthoredViewItem({
      key: makeKey(),
      tier: 5,
      entry: {
        ref: "busy:item",
        text: "store busy",
        authoredBy: "shadow",
        authorModelRef: SHADOW_MODEL,
        sourceEventRecordIds: ["raw_busy_1"],
      },
    });
    expect(busyItem).toStrictEqual(busyError);
    expect(Object.isFrozen(busyItem)).toBe(true);
    if (!busyItem.ok) expect(Object.isFrozen(busyItem.error)).toBe(true);

    const busyAmend = await busyEngine.applyContextAmendments({
      key: makeKey(),
      amendments: [
        {
          op: "keep",
          by: "shadow",
          authorModelRef: SHADOW_MODEL,
          sourceEventRecordIds: ["raw_busy_1"],
          basedOnVersion: 1,
          match: { kind: "text", text: "busy amend" },
        },
      ],
    });
    expect(busyAmend).toStrictEqual(busyError);
    expect(Object.isFrozen(busyAmend)).toBe(true);
    if (!busyAmend.ok) expect(Object.isFrozen(busyAmend.error)).toBe(true);
  });

  it("enforces shadowMode active modes and noteShadowAnnotated Lot 0.3 entry boundaries", async () => {
    const scope = {
      tenantId: TENANT_ID,
      workspaceId: WORKSPACE_ID,
      derivedWorktreeId: WORKTREE_ID,
      sessionId: SESSION_ID,
    };
    for (const mode of [undefined, "llm", "heuristic", "finetuned", "rl"] as const) {
      const h = makeHarness(mode === undefined ? undefined : { shadowMode: mode });
      h.engine.noteShadowAnnotated(scope, 3, "5");
      const req = await h.engine.requestContext(makeKey(), { reset: "restart" });
      expect(req.ok, String(mode)).toBe(true);
      if (!req.ok) return;
      expect(req.value.annotatedThroughOrdinal, String(mode)).toBe(3);
      expect(req.value.watermark.cursor, String(mode)).toBe("5");
    }

    const hZero = makeHarness({ shadowMode: "llm" });
    hZero.engine.noteShadowAnnotated(scope, 0, "1");
    const zeroReq = await hZero.engine.requestContext(makeKey(), { reset: "restart" });
    expect(zeroReq.ok).toBe(true);
    if (!zeroReq.ok) return;
    expect(zeroReq.value.annotatedThroughOrdinal).toBe(0);
    expect(Object.is(zeroReq.value.annotatedThroughOrdinal, 0)).toBe(true);

    const hBad = makeHarness({ shadowMode: "llm" });
    const getterScope = {
      ...scope,
      get tenantId() {
        throw new Error("hostile getter");
      },
    };
    for (const [badScope, ord, cur] of [
      [scope, -0, "99"],
      [scope, -1, "99"],
      [scope, 1.5, "99"],
      [scope, Number.NaN, "99"],
      [scope, Number.MAX_SAFE_INTEGER + 1, "99"],
      [scope, "1", "99"],
      [scope, 2, "01"],
      [scope, 2, "-1"],
      [scope, 2, "bad"],
      [scope, 2, ""],
      [makeRevokedProxy(), 2, "99"],
      [getterScope, 2, "99"],
      [null, 2, "99"],
      [undefined, 2, "99"],
      ["unknown", 2, "99"],
      [{ ...scope, extra: 1 }, 2, "99"],
      [change(scope, "tenantId", ABSENT), 2, "99"],
      [change(scope, "tenantId", ""), 2, "99"],
      [change(scope, "workspaceId", " w"), 2, "99"],
      [change(scope, "derivedWorktreeId", "wt:bad"), 2, "99"],
      [change(scope, "sessionId", ""), 2, "99"],
    ] as const) {
      expect(() =>
        hBad.engine.noteShadowAnnotated(badScope as never, ord as never, cur as never),
      ).not.toThrow();
    }
    const cleanReq = await hBad.engine.requestContext(makeKey(), { reset: "restart" });
    expect(cleanReq.ok).toBe(true);
    if (!cleanReq.ok) return;
    expect(Object.hasOwn(cleanReq.value, "annotatedThroughOrdinal")).toBe(false);
    expect(cleanReq.value.watermark.cursor).toBe("1");

    const { proxy: scopeProxy, reads, ownKeysCalls } = makeSingleReadProxy(scope);
    hBad.engine.noteShadowAnnotated(scopeProxy, 7, "12");
    expect(ownKeysCalls()).toBe(1);
    expect(reads).toStrictEqual(["tenantId", "workspaceId", "derivedWorktreeId", "sessionId"]);
    const afterProxy = await hBad.engine.requestContext(makeKey(), { reset: "clear" });
    expect(afterProxy.ok).toBe(true);
    if (!afterProxy.ok) return;
    expect(afterProxy.value.annotatedThroughOrdinal).toBe(7);
    expect(afterProxy.value.watermark.cursor).toBe("12");
  });

  it("folds Row 37 Carbon MINOR 1 adapter snapshot and shallowRecord vectors", async () => {
    const h = makeHarness();
    const ev = await h.front.recordSessionEvent(speechEnvelope(1, "r37 minor 1"));
    expect(ev.ok).toBe(true);
    if (!ev.ok) return;
    const evId = ev.value.eventRecordId;
    const baseSlice = makeSlice([evId]);
    const basePorts: SessionExtractionPorts = {
      strategy: {
        backendKind: "light-permanent-llm",
        adapterId: SHADOW_MODEL,
        extractSlice: async () => ({ ok: true, value: makeBatch([evId], "minor1-noop") }),
      },
      attemptRef: "attempt-sj10",
      resolveTemplateVersion: async () => ({ ok: false, status: "not-found", diagnostics: [] }),
      recordExtraction: h.front.recordExtraction,
    };

    const sparseEndLen = new Proxy([baseSlice.rawEvents[0]], {
      ownKeys: () => ["1", "length"],
      getOwnPropertyDescriptor(target, key) {
        return key === "1"
          ? Reflect.getOwnPropertyDescriptor(target, "0")
          : Reflect.getOwnPropertyDescriptor(target, key);
      },
    });
    const swappedEndLen = new Proxy([baseSlice.rawEvents[0], baseSlice.rawEvents[0]], {
      ownKeys: () => ["1", "0", "length"],
    });
    const nonEnumElem = Object.defineProperty([...baseSlice.rawEvents], "0", {
      value: baseSlice.rawEvents[0],
      enumerable: false,
    });
    const subArray = Object.setPrototypeOf([...baseSlice.rawEvents], Object.prototype);
    const nonPlainSlice = Object.assign(new (class SliceBox {})(), baseSlice);
    const nonEnumObj = Object.defineProperty({ ...baseSlice }, "tenantId", {
      value: TENANT_ID,
      enumerable: false,
    });
    const badInput = captureFailure("INVALID_SCHEMA", "Invalid session extraction input.");
    for (const hostileSlice of [
      change(baseSlice, "rawEvents", sparseEndLen),
      change(baseSlice, "rawEvents", swappedEndLen),
      change(baseSlice, "rawEvents", nonEnumElem),
      change(baseSlice, "rawEvents", subArray),
      new Date() as unknown as SessionExtractionSliceInput,
      nonPlainSlice,
      nonEnumObj,
    ]) {
      expect(await runSessionExtraction(hostileSlice, basePorts)).toStrictEqual(badInput);
    }
  });

  const buildHarnessFixture = async () => {
    const template: MetamodelTemplateDocument = {
      id: "work",
      version: "1.0.0",
      lineage: "h2a",
      metamodel_version: "engram.metamodel/v1",
      node_types: {
        item: {
          definition: "Tracked harness item",
          attributes: { title: { kind: "string", required: true } },
        },
      },
    };
    const bundled = bundleProfile(canonicalBytes(template), {});
    if (!bundled.ok) throw new Error("Invalid bundle");
    const pin = {
      lineage: "h2a" as const,
      templateId: "work",
      templateVersion: "1.0.0",
      templateDigestSha256: fromInternalDigest(bundled.bundle.profileHash),
    };
    const key = createPrivateKey({
      key: Buffer.from("302e020100300506032b657004220420" + "12".repeat(32), "hex"),
      format: "der",
      type: "pkcs8",
    });
    const publicKeyPem = createPublicKey(key).export({ format: "pem", type: "spki" });
    const registry = createLineageRegistryStore({
      clock: { now: () => FIXED_NOW },
      trustRoot: { resolvePublicKey: () => ({ publicKeyPem }) },
    });
    const unsigned = {
      protocol: "sentropic.h2a",
      version: "0.1",
      id: "mandate-event",
      type: "event",
      artifactKind: "MANDATE",
      createdAt: FIXED_NOW,
      actor: { instance: "issuer", role: "PRINCIPAL", scope: "workspace" },
      body: {
        kind: "MANDATE",
        id: "mandate",
        instance: "publisher",
        role: "AGENTS",
        scope: "workspace",
        rights: ["engram:register-template:h2a"],
      },
    };
    const sig = sign(null, Buffer.from(canonicalBytes(unsigned)), key).toString("base64");
    const reg = await registry.registerTemplateVersion({
      template,
      callerProvider: "sentropic.h2a",
      originTxId: "tx-1",
      provenance: { sourceRepo: "h2a", sourcePath: "work.json", sourceRevision: "rev-1" },
      wireEnvelope: {
        ...unsigned,
        signatures: [{ by: "issuer-key", alg: "ed25519", value: sig }],
      },
    });
    expect(reg.status).toBe("accepted");
    return { pin, bundleJson: canonicalBytes(bundled.bundle), registry };
  };

  it("folds Row 37 Carbon MINOR 2(a)-(b) diagnostic warning and empty importAlias vectors", async () => {
    const h = makeHarness();
    const ev = await h.front.recordSessionEvent(speechEnvelope(1, "r37 minor 2ab"));
    expect(ev.ok).toBe(true);
    if (!ev.ok) return;
    const evId = ev.value.eventRecordId;
    const { pin, bundleJson, registry } = await buildHarnessFixture();
    const sliceWithBundle: SessionExtractionSliceInput = {
      ...makeSlice([evId]),
      activeTemplateBundles: [{ domain: "harness", templateRef: pin, profileBundleJson: bundleJson }],
    };
    const basePorts: SessionExtractionPorts = {
      strategy: {
        backendKind: "light-permanent-llm",
        adapterId: SHADOW_MODEL,
        extractSlice: async () => ({ ok: true, value: makeBatch([evId], "minor2ab-noop") }),
      },
      attemptRef: "attempt-sj10",
      resolveTemplateVersion: async () => ({ ok: false, status: "not-found", diagnostics: [] }),
      recordExtraction: h.front.recordExtraction,
    };

    const warnDiagRes = await runSessionExtraction(sliceWithBundle, {
      ...basePorts,
      resolveTemplateVersion: async () => ({
        ok: false,
        status: "not-found",
        diagnostics: [
          {
            code: "MM_COMPOSE_TARGET_NOT_REGISTERED",
            severity: "warning",
            lineage: null,
            subject: "work",
            path: "/",
            message: "Template absent",
          },
        ],
      }),
    });
    expect(warnDiagRes).toStrictEqual(
      captureFailure("REGISTRY_VERSION_UNAVAILABLE", "Unknown template pin."),
    );

    const found = await registry.resolveTemplateVersion(pin);
    expect(found.ok).toBe(true);
    if (!found.ok) return;
    const emptyAliasRes = await runSessionExtraction(sliceWithBundle, {
      ...basePorts,
      resolveTemplateVersion: async () => ({
        ...found,
        record: { ...found.record, composedLineagePins: [{ ...pin, importAlias: "" }] },
      }),
    });
    expect(emptyAliasRes).toStrictEqual(
      captureFailure("INVALID_SCHEMA", "Invalid extraction port result."),
    );
  });

  it("folds Row 37 Carbon MINOR 2(c) rejected harness receipt vector", async () => {
    const h = makeHarness();
    const ev = await h.front.recordSessionEvent(speechEnvelope(1, "r37 minor 2c"));
    expect(ev.ok).toBe(true);
    if (!ev.ok) return;
    const evId = ev.value.eventRecordId;
    const baseSlice = makeSlice([evId]);
    const { pin, bundleJson, registry } = await buildHarnessFixture();
    const sliceWithBundle: SessionExtractionSliceInput = {
      ...baseSlice,
      activeTemplateBundles: [{ domain: "harness", templateRef: pin, profileBundleJson: bundleJson }],
    };
    const harnessCand: ExtractedCandidateItem = {
      localCandidateKey: "h-1",
      domain: "harness",
      templateRef: pin,
      candidateEntityTypeId: "item",
      candidateRelations: [],
      attributes: { title: "rule" },
      validTime: { t: 1 },
      sourceEventRecordIds: [evId],
      citations: [baseSlice.rawEvents[0]!.citation],
    };
    const harnessBatch = makeBatch([evId], "minor-harness-rejected", undefined, [harnessCand]);
    const rejectedHarnessRes = await runSessionExtraction(sliceWithBundle, {
      strategy: {
        backendKind: "light-permanent-llm",
        adapterId: SHADOW_MODEL,
        extractSlice: async () => ({ ok: true, value: harnessBatch }),
      },
      attemptRef: "attempt-sj10",
      resolveTemplateVersion: registry.resolveTemplateVersion,
      recordExtraction: async (batch) => {
        const res = await h.front.recordExtraction(batch);
        if (!res.ok) return res;
        return {
          ok: true,
          value: {
            ...res.value,
            outcomes: res.value.outcomes.map((o) => ({
              ...o,
              reviewStatus:
                "rejected" as unknown as SessionExtractionReceipt["outcomes"][number]["reviewStatus"],
            })),
          },
        };
      },
    });
    expect(rejectedHarnessRes).toStrictEqual(
      captureFailure("INVALID_SCHEMA", "Invalid session extraction receipt."),
    );
  });
});
