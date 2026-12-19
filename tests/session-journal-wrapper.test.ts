import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type {
  SessionFrontCommitV1,
  SessionFrontStoreV1,
} from "../engram-memory/session-front-engine.js";
import { receiptDigest } from "../engram-memory/digests.js";
import {
  createConfidentialityDenyListV1,
  hashConfidentialTermV1,
  type ConfidentialityDenyListV1,
} from "../engram-memory/privacy/deny-list.js";
import {
  DEFAULT_EXTERNAL_MAX_EXTRACT_BYTES,
  classifySessionReader,
  screenDisclosedTextForExternalReader,
  validateSessionContextBinding,
  type SessionExternalTextScreenInputV1,
} from "../src/session-context/disclosure.js";
import {
  createSessionContextEngineV1,
  type SessionContextEngineKeyV1,
} from "../src/session-context/engine.js";
import {
  createEngramSessionIngestFront,
  createEngramSessionJournalPort,
  decideSessionDisclosure,
  deriveSessionFrontIdempotencyKey,
  type EngramSessionIngestFrontOptionsV1,
  type EngramSessionIngestFrontPort,
  type EngramSessionJournalOptionsV1,
  type RawSessionEventEnvelope,
  type RawSessionEventPayload,
  type SessionContextBindingV1,
  type SessionContextRequestV1,
  type Sha256Digest,
} from "../src/session-front-contracts.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const PLATFORM_PACKAGE = "@sentropic/mcp-platform";
const EXPECTED_PLATFORM_VERSION = "0.4.4";
const TENANT_ID = "tenant-sj2c";
const WORKSPACE_ID = "workspace-sj2c";
const WORKTREE_ID = `wt:${"a".repeat(64)}`;
const OTHER_WORKTREE_ID = `wt:${"c".repeat(64)}`;
const SESSION_A = "sess_pseudo:aaaa000011112222";
const SESSION_B = "sess_pseudo:bbbb000033334444";
const ACTOR_A = "actor_pseudo:1111222233334444";
const CLONE_ID = "clone:sj2c-local";
const NOW = "2026-11-29T12:00:00.000Z";
const DEADLINE = "2026-11-29T12:05:00.000Z";
const PAST_DEADLINE = "2026-11-29T11:59:00.000Z";
const MANDATE_DIGEST = `sha256:${"b".repeat(64)}` as Sha256Digest;
const OTHER_DIGEST = `sha256:${"d".repeat(64)}` as Sha256Digest;
const POLICY_DIGEST = `sha256:${"e".repeat(64)}` as Sha256Digest;
const CREDENTIAL = "verified-sj2c-credential";

function sha256(text: string): Sha256Digest {
  return `sha256:${createHash("sha256").update(text, "utf8").digest("hex")}` as Sha256Digest;
}

function captureError<C extends string>(code: C, message: string, retryable = false) {
  return { ok: false as const, error: { operation: "capture" as const, code, message, retryable } };
}

function collectFiles(dir: string, exts: readonly string[]): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== "node_modules") out.push(...collectFiles(full, exts));
    } else if (entry.isFile() && exts.some((ext) => entry.name.endsWith(ext))) {
      out.push(full);
    }
  }
  return out;
}

interface ProxyStats {
  ownKeys: number;
  gets: number;
}

function makeSingleReadProxy<T>(
  value: T,
  statsMap = new Map<string, ProxyStats>(),
  path = "$",
): { readonly proxy: T; readonly stats: ReadonlyMap<string, ProxyStats> } {
  if (value === null || typeof value !== "object") return { proxy: value, stats: statsMap };
  const stats: ProxyStats = { ownKeys: 0, gets: 0 };
  statsMap.set(path, stats);
  const clone: Record<PropertyKey, unknown> | unknown[] = Array.isArray(value)
    ? value.map((item, idx) => makeSingleReadProxy(item, statsMap, `${path}[${idx}]`).proxy)
    : Object.fromEntries(
        Object.entries(value as Record<string, unknown>).map(([k, v]) => [
          k,
          makeSingleReadProxy(v, statsMap, `${path}.${k}`).proxy,
        ]),
      );
  const proxy = new Proxy(clone, {
    ownKeys(target) {
      stats.ownKeys += 1;
      if (stats.ownKeys > 1) throw new Error(`ownKeys read twice at ${path}`);
      return Reflect.ownKeys(target);
    },
    get(target, prop, receiver) {
      stats.gets += 1;
      return Reflect.get(target, prop, receiver);
    },
  });
  return { proxy: proxy as T, stats: statsMap };
}

function makeMandate(
  role: "AGENTS" | "PRINCIPAL" | null = "AGENTS",
  envelopeDigest: Sha256Digest = MANDATE_DIGEST,
) {
  return {
    mandateId: `mandate-${role ?? "none"}`,
    instance: "instance-sj2c",
    role,
    scope: "scope-sj2c",
    rights: ["memory:context:assemble"],
    envelopeDigest,
    signatures: [{ by: "issuer-sj2c", alg: "ed25519", value: "sig-sj2c" }],
  } as const;
}

function speechPayload(
  sessionId: string,
  ordinal: number,
  boundedTurnText = "default-turn-text",
): RawSessionEventPayload {
  return {
    kind: "speech_turn",
    speakerRole: "owner",
    hostId: "claude",
    deliveryPath: "push-hook",
    sessionCitation: {
      sessionId,
      entryId: `entry-${sessionId}-${ordinal}`,
      ordinal,
      contentDigest: sha256(`${sessionId}:${ordinal}`),
    },
    boundedTurnText,
    triggerTurnSweep: true,
  };
}

function makeEnvelope(overrides: {
  readonly sourceId: string;
  readonly tenantId?: string;
  readonly workspaceId?: string;
  readonly derivedWorktreeId?: string;
  readonly sessionPseudoId?: string;
  readonly mandateRef?: ReturnType<typeof makeMandate> | null;
  readonly payload?: RawSessionEventPayload;
  readonly contextRequest?: SessionContextRequestV1;
  readonly credential?: string;
  readonly deadlineAt?: string;
}): RawSessionEventEnvelope {
  const sessionPseudoId = overrides.sessionPseudoId ?? SESSION_A;
  const mandateRef =
    overrides.mandateRef === undefined ? makeMandate("AGENTS") : overrides.mandateRef;
  return {
    schemaVersion: "engram.session-event/v1",
    idempotencyKey: deriveSessionFrontIdempotencyKey({
      sourceKind: "sj2c-event",
      sourceId: overrides.sourceId,
    }),
    tenantId: overrides.tenantId ?? TENANT_ID,
    workspaceId: overrides.workspaceId ?? WORKSPACE_ID,
    derivedWorktreeId: overrides.derivedWorktreeId ?? WORKTREE_ID,
    cloneId: CLONE_ID,
    sessionPseudoId,
    actorPseudoId: ACTOR_A,
    mandateRef,
    purposeRef: "memory.capture.session/v1",
    retention: { derivative_rule: "retain" },
    occurredAt: NOW,
    payload: overrides.payload ?? speechPayload(sessionPseudoId, 1),
    authorization: { credential: overrides.credential ?? CREDENTIAL },
    deadlineAt: overrides.deadlineAt ?? DEADLINE,
    ...(overrides.contextRequest === undefined ? {} : { contextRequest: overrides.contextRequest }),
  };
}

function makeBinding(overrides: Partial<SessionContextBindingV1> = {}): SessionContextBindingV1 {
  return {
    tenant_id: TENANT_ID,
    workspace_id: WORKSPACE_ID,
    derived_worktree_id: WORKTREE_ID,
    session_pseudo_id: SESSION_A,
    role_ref: "AGENTS",
    mandate_digest: MANDATE_DIGEST,
    reader_is_local: false,
    reader_content_authorized: false,
    ...overrides,
  };
}

function mintArmorBundle(args: {
  readonly text: string;
  readonly sourceRecordDigest: Sha256Digest;
  readonly authorizationReceiptDigest: Sha256Digest;
  readonly denyList: ConfidentialityDenyListV1;
  readonly policyVersion?: string;
}) {
  const policyVersion = args.policyVersion ?? "armor-v1";
  const payloadDigest = sha256(args.text);
  const body = {
    policyVersion,
    d7BlacklistVersion: args.denyList.version,
    d7BlacklistDigest: args.denyList.digestSha256,
    sourceScopeRef: "scope:src",
    targetScopeRef: "scope:ext",
    boundary: "external-model" as const,
    authorizationReceiptDigest: args.authorizationReceiptDigest,
    sourceRecordDigest: args.sourceRecordDigest,
    portRedactionReceiptDigest: OTHER_DIGEST,
    outputPayloadDigest: payloadDigest,
    d33Pseudonymized: true as const,
  };
  const rDig = receiptDigest("pii-armor-redaction", body, "receiptDigest");
  return {
    payloadDigest,
    redactionReceipt: { ...body, receiptDigest: rDig },
    stamp: {
      policyVersion,
      redactionReceiptDigest: rDig,
      d7BlacklistVersion: args.denyList.version,
      d33Pseudonymized: true as const,
    },
    sourceScopeRef: "scope:src",
    targetScopeRef: "scope:ext",
    authorizationReceiptDigest: args.authorizationReceiptDigest,
  };
}

function createStore() {
  const commits: SessionFrontCommitV1[] = [];
  const store: SessionFrontStoreV1 = {
    async transact(scopeArg, apply) {
      const writes: SessionFrontCommitV1[] = [];
      const outcome = await apply({
        cursor: String(commits.length + 1),
        async readReplay(kind, key) {
          return commits.find(
            (c) =>
              c.kind === kind &&
              c.idempotencyKey === key &&
              c.scope.tenantId === scopeArg.tenantId &&
              c.scope.workspaceId === scopeArg.workspaceId,
          );
        },
        async readEvent(id) {
          const entry = commits.find((c) => c.kind === "event" && c.receipt.eventRecordId === id);
          if (entry?.kind !== "event") return undefined;
          return {
            scope: entry.scope,
            disposition: entry.receipt.extractionDisposition,
            ...(entry.ordinal === undefined ? {} : { ordinal: entry.ordinal.throughOrdinal }),
            sessionRef: entry.event.sessionRef,
            ...(entry.contextRecord === undefined
              ? {}
              : { contextRecord: structuredClone(entry.contextRecord) }),
          };
        },
        async write(commit) {
          writes.push(structuredClone(commit));
        },
      });
      if (outcome.ok) commits.push(...writes);
      return outcome;
    },
  };
  return { store, commits };
}

function createHarness(
  frontOverrides: Partial<EngramSessionIngestFrontOptionsV1> = {},
  journalOverrides: Omit<EngramSessionJournalOptionsV1, "ingest"> = {},
  engineOverrides: {
    readonly viewMaxTokens?: number;
    readonly maxTokensOverride?: number;
    readonly countTokens?: (text: string) => number;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    readonly rulesProvider?: (query: any, cursor: string) => readonly any[];
  } = {},
) {
  const { store, commits } = createStore();
  let sliceCalls = 0;
  const contextEngine = createSessionContextEngineV1({
    store,
    actorRef: ACTOR_A,
    cloneId: CLONE_ID,
    now: () => NOW,
    ...(engineOverrides.viewMaxTokens === undefined
      ? {}
      : { viewMaxTokens: engineOverrides.viewMaxTokens }),
    ...(engineOverrides.maxTokensOverride === undefined
      ? {}
      : { maxTokensOverride: engineOverrides.maxTokensOverride }),
    ...(engineOverrides.countTokens === undefined ? {} : { countTokens: engineOverrides.countTokens }),
    ...(engineOverrides.rulesProvider === undefined
      ? {}
      : { rulesProvider: engineOverrides.rulesProvider }),
  });
  const front = createEngramSessionIngestFront({
    store,
    clock: { now: () => Date.parse(NOW) },
    authorize: async ({ input }) => ({
      ok: true,
      value: { hasMemoryIdentity: input.authorization.credential === CREDENTIAL },
    }),
    getReadySlices: () => {
      sliceCalls += 1;
      return { readySlices: [] };
    },
    screenCandidate: () => ({ ok: true, value: "allow" }),
    journalPolicy: {
      journalEnabled: true,
      ...(engineOverrides.viewMaxTokens === undefined
        ? {}
        : { viewMaxTokens: engineOverrides.viewMaxTokens }),
    },
    contextEngine,
    ...frontOverrides,
  });
  const journal = createEngramSessionJournalPort({ ingest: front, ...journalOverrides });
  return { store, front, journal, contextEngine, commits, getSliceCalls: () => sliceCalls };
}

async function seedSharedView(h: ReturnType<typeof createHarness>) {
  const keyA: SessionContextEngineKeyV1 = {
    tenantId: TENANT_ID,
    workspaceId: WORKSPACE_ID,
    derivedWorktreeId: WORKTREE_ID,
    roleRef: "AGENTS",
    sessionId: SESSION_A,
  };
  const keyB: SessionContextEngineKeyV1 = { ...keyA, sessionId: SESSION_B };
  const q1 = await h.contextEngine.noteSessionEvent(keyA);
  const pinnedText = "Keep retry limit at 5";
  const q2 = await h.contextEngine.notePinnedRequest(keyA, pinnedText);
  const ownText = "own-session note: deterministic clock";
  await h.contextEngine.noteDecision(keyA, ownText, SESSION_A);
  const otherText = "other-session decision: backoff factor 2";
  await h.contextEngine.noteDecision(keyB, otherText, SESSION_B);
  const dreamText = "dreaming recall: verify digest always";
  await h.contextEngine.noteViewItem(
    keyA,
    5,
    {
      ref: "rec_dream_01",
      text: dreamText,
      slice: "memory",
      authoredBy: "dreaming",
      sourceEventRecordIds: ["raw_dream_src_1"],
    },
    SESSION_A,
  );
  return {
    keyA,
    keyB,
    pinnedRef: `pinned:${q1.queryId}:v${q2.version}`,
    pinnedText,
    ownRef: `decision:${q1.queryId}:${sha256(ownText).slice(7, 15)}:1`,
    ownText,
    otherRef: `decision:${q1.queryId}:${sha256(otherText).slice(7, 15)}:2`,
    otherText,
    dreamRef: "rec_dream_01",
    dreamText,
  };
}

describe("tests/session-journal-wrapper.test.ts", () => {
  it(
    "t1: noteSessionEvent records exactly what recordSessionEvent records, one event and one " +
      "commit under the same key, and recorded is the Spec 1 result untouched",
    async () => {
      const hA = createHarness();
      const hB = createHarness();
      expect(hA.front.version).toBe(1);
      expect(hA.journal.version).toBe(1);
      expect(hA.journal.ingest).toBe(hA.front);

      const env = makeEnvelope({ sourceId: "t1-ev-1", payload: speechPayload(SESSION_A, 1, "m1") });
      const direct = await hA.front.recordSessionEvent(env);
      const wrapped = await hB.journal.noteSessionEvent(env, { binding: makeBinding() });
      expect(wrapped).toEqual({ recorded: direct });
      expect(Object.hasOwn(wrapped, "readOnlyDelivery")).toBe(false);
      expect(hB.commits).toEqual(hA.commits);
      expect(hB.commits.filter((c) => c.idempotencyKey === env.idempotencyKey).length).toBe(1);
      expect(hB.commits.filter((c) => c.kind === "event").length).toBe(2);

      // Pure Spec 1 ingest port without contextEngine: 1 commit total and readySlicePayloads untouched.
      const pureA = createStore();
      const pureB = createStore();
      const makePureFront = (store: SessionFrontStoreV1) =>
        createEngramSessionIngestFront({
          store,
          clock: { now: () => Date.parse(NOW) },
          authorize: async () => ({ ok: true, value: { hasMemoryIdentity: true } }),
          getReadySlices: () => ({
            readySlices: ["track", "rules"],
            readySlicePayloads: { track: "track-payload", rules: "rules-payload" },
          }),
          screenCandidate: () => ({ ok: true, value: "allow" }),
        });
      const pureFrontA = makePureFront(pureA.store);
      const pureFrontB = makePureFront(pureB.store);
      const pureJournalB = createEngramSessionJournalPort({ ingest: pureFrontB });
      const pureEnv = makeEnvelope({ sourceId: "t1-pure-1" });
      const pureDirect = await pureFrontA.recordSessionEvent(pureEnv);
      const pureWrapped = await pureJournalB.noteSessionEvent(pureEnv, { binding: makeBinding() });
      expect(pureWrapped).toEqual({ recorded: pureDirect });
      expect(pureB.commits).toEqual(pureA.commits);
      expect(pureB.commits.length).toBe(1);
      expect(pureB.commits.filter((c) => c.idempotencyKey === pureEnv.idempotencyKey).length).toBe(1);
      expect(pureDirect.ok).toBe(true);
      if (pureDirect.ok) {
        expect(pureDirect.value.readySlices).toEqual(["track", "rules"]);
        expect(pureDirect.value.readySlicePayloads).toEqual({
          track: "track-payload",
          rules: "rules-payload",
        });
      }

      const replay = await hB.journal.noteSessionEvent(env, { binding: makeBinding() });
      expect(direct.ok).toBe(true);
      if (!direct.ok) return;
      expect(replay).toEqual({
        recorded: { ok: true, value: { ...direct.value, status: "duplicate_exact" } },
      });
      expect(hB.commits.length).toBe(hA.commits.length);

      const crossReplay = await hB.front.recordSessionEvent(env);
      expect(crossReplay).toEqual({
        ok: true,
        value: { ...direct.value, status: "duplicate_exact" },
      });
      expect(hB.commits.length).toBe(hA.commits.length);

      const conflictEnv = makeEnvelope({
        sourceId: "t1-ev-1",
        payload: speechPayload(SESSION_A, 1, "changed"),
      });
      expect(await hB.journal.noteSessionEvent(conflictEnv, { binding: makeBinding() })).toEqual({
        recorded: await hA.front.recordSessionEvent(conflictEnv),
      });
      const lateEnv = makeEnvelope({ sourceId: "t1-late", deadlineAt: PAST_DEADLINE });
      expect(await hB.journal.noteSessionEvent(lateEnv, { binding: makeBinding() })).toEqual({
        recorded: await hA.front.recordSessionEvent(lateEnv),
      });
      const unauthEnv = makeEnvelope({ sourceId: "t1-unauth", credential: "bad-cred" });
      expect(await hB.journal.noteSessionEvent(unauthEnv, { binding: makeBinding() })).toEqual({
        recorded: await hA.front.recordSessionEvent(unauthEnv),
      });
      const offA = createHarness({ journalPolicy: { journalEnabled: false } });
      const offB = createHarness({ journalPolicy: { journalEnabled: false } });
      const offEnv = makeEnvelope({ sourceId: "t1-off" });
      expect(await offB.journal.noteSessionEvent(offEnv, { binding: makeBinding() })).toEqual({
        recorded: await offA.front.recordSessionEvent(offEnv),
      });
    },
  );

  it("t2: one function decides disclosure for both transports", async () => {
    const localB = makeBinding({
      reader_model_ref: "ollama:qwen3",
      reader_is_local: true,
      reader_content_authorized: true,
    });
    const extAuthB = makeBinding({
      reader_model_ref: "anthropic:claude-sonnet-4",
      reader_is_local: false,
      reader_content_authorized: true,
      content_policy_digest: POLICY_DIGEST,
    });
    const extUnauthB = makeBinding({
      reader_model_ref: "anthropic:claude-sonnet-4",
      reader_is_local: false,
      reader_content_authorized: false,
    });

    expect(classifySessionReader(localB)).toEqual({
      ok: true,
      value: {
        readerClass: "local",
        hasReaderFact: true,
        isLocal: true,
        contentAuthorized: false,
        readerModelRef: "ollama:qwen3",
      },
    });
    expect(classifySessionReader(extAuthB)).toEqual({
      ok: true,
      value: {
        readerClass: "external_authorized",
        hasReaderFact: true,
        isLocal: false,
        contentAuthorized: true,
        readerModelRef: "anthropic:claude-sonnet-4",
      },
    });
    expect(classifySessionReader(extUnauthB)).toEqual({
      ok: true,
      value: {
        readerClass: "external_unauthorized",
        hasReaderFact: true,
        isLocal: false,
        contentAuthorized: false,
        readerModelRef: "anthropic:claude-sonnet-4",
      },
    });

    const cases = [
      {
        input: { sourceSessionPseudoId: SESSION_A, binding: extUnauthB },
        want: {
          disclosure: "text",
          readerClass: "external_unauthorized",
          isOwnSession: true,
          requiresExternalScreening: false,
        },
      },
      {
        input: {
          sourceSessionPseudoId: SESSION_A,
          authoredBy: "shadow" as const,
          binding: extUnauthB,
        },
        want: {
          disclosure: "text",
          readerClass: "external_unauthorized",
          isOwnSession: true,
          requiresExternalScreening: false,
        },
      },
      {
        input: {
          sourceSessionPseudoId: SESSION_A,
          authoredBy: "main_model" as const,
          binding: extUnauthB,
        },
        want: {
          disclosure: "text",
          readerClass: "external_unauthorized",
          isOwnSession: true,
          requiresExternalScreening: false,
        },
      },
      {
        input: { sourceSessionPseudoId: SESSION_B, binding: extUnauthB },
        want: {
          disclosure: "reference",
          readerClass: "external_unauthorized",
          isOwnSession: false,
          requiresExternalScreening: false,
        },
      },
      {
        input: {
          sourceSessionPseudoId: SESSION_A,
          authoredBy: "dreaming" as const,
          binding: extUnauthB,
        },
        want: {
          disclosure: "reference",
          readerClass: "external_unauthorized",
          isOwnSession: false,
          requiresExternalScreening: false,
        },
      },
      {
        input: {
          sourceSessionPseudoId: SESSION_A,
          readerKind: "shadow" as const,
          binding: extUnauthB,
        },
        want: {
          disclosure: "reference",
          readerClass: "external_unauthorized",
          isOwnSession: true,
          requiresExternalScreening: false,
        },
      },
      {
        input: {
          sourceSessionPseudoId: SESSION_A,
          readerKind: "dreaming" as const,
          binding: extUnauthB,
        },
        want: {
          disclosure: "reference",
          readerClass: "external_unauthorized",
          isOwnSession: true,
          requiresExternalScreening: false,
        },
      },
      {
        input: {
          sourceSessionPseudoId: SESSION_A,
          readerKind: "main_model" as const,
          binding: extAuthB,
        },
        want: {
          disclosure: "text",
          readerClass: "external_authorized",
          isOwnSession: true,
          requiresExternalScreening: false,
        },
      },
      {
        input: {
          sourceSessionPseudoId: SESSION_A,
          readerKind: "shadow" as const,
          binding: extAuthB,
        },
        want: {
          disclosure: "text",
          readerClass: "external_authorized",
          isOwnSession: true,
          requiresExternalScreening: true,
        },
      },
      {
        input: {
          sourceSessionPseudoId: SESSION_A,
          readerKind: "dreaming" as const,
          binding: extAuthB,
        },
        want: {
          disclosure: "text",
          readerClass: "external_authorized",
          isOwnSession: true,
          requiresExternalScreening: true,
        },
      },
      {
        input: {
          sourceSessionPseudoId: SESSION_A,
          authoredBy: "dreaming" as const,
          readerKind: "main_model" as const,
          binding: extAuthB,
        },
        want: {
          disclosure: "text",
          readerClass: "external_authorized",
          isOwnSession: false,
          requiresExternalScreening: true,
        },
      },
      {
        input: {
          sourceSessionPseudoId: SESSION_B,
          authoredBy: "dreaming" as const,
          binding: localB,
        },
        want: {
          disclosure: "text",
          readerClass: "local",
          isOwnSession: false,
          requiresExternalScreening: false,
        },
      },
      {
        input: {
          sourceSessionPseudoId: SESSION_B,
          authoredBy: "dreaming" as const,
          readerKind: "dreaming" as const,
          binding: extAuthB,
        },
        want: {
          disclosure: "text",
          readerClass: "external_authorized",
          isOwnSession: false,
          requiresExternalScreening: true,
        },
      },
    ];
    for (const transport of ["journal_ingest", "mcp_search"] as const) {
      for (const entry of cases) {
        expect(
          decideSessionDisclosure({
            transport,
            currentSessionPseudoId: SESSION_A,
            ...entry.input,
          }),
        ).toEqual({ ok: true, value: { transport, ...entry.want } });
      }
    }
  });

  it("t4: no binding, or a binding with no reader fact, is external and not authorized", async () => {
    const noFactClosed = makeBinding();
    const noFactClaimingTrue = makeBinding({
      reader_is_local: true,
      reader_content_authorized: true,
    });
    const noFactExplicitUndef = makeBinding({
      reader_model_ref: undefined,
      reader_is_local: true,
      reader_content_authorized: true,
    });
    const expectedClass = {
      ok: true,
      value: {
        readerClass: "external_unauthorized",
        hasReaderFact: false,
        isLocal: false,
        contentAuthorized: false,
      },
    };
    for (const b of [undefined, noFactClosed, noFactClaimingTrue, noFactExplicitUndef]) {
      expect(classifySessionReader(b)).toEqual(expectedClass);
      expect(
        decideSessionDisclosure({
          transport: "journal_ingest",
          currentSessionPseudoId: SESSION_A,
          sourceSessionPseudoId: SESSION_B,
          ...(b === undefined ? {} : { binding: b }),
        }),
      ).toEqual({
        ok: true,
        value: {
          transport: "journal_ingest",
          disclosure: "reference",
          readerClass: "external_unauthorized",
          isOwnSession: false,
          requiresExternalScreening: false,
        },
      });
    }
    const h = createHarness();
    const s = await seedSharedView(h);
    const out = await h.journal.noteSessionEvent(
      makeEnvelope({ sourceId: "t4-ev-1", contextRequest: { reset: "restart" } }),
      { binding: noFactClaimingTrue },
    );
    expect(out.recorded.ok).toBe(true);
    if (!out.recorded.ok || !out.recorded.value.contextDelivery) return;
    const expectedMemory = [
      `${s.otherRef}: [reference] (${sha256(s.otherText)})`,
      `${s.ownRef}: ${s.ownText}`,
      `${s.dreamRef}: [reference] (${sha256(s.dreamText)})`,
    ].join("\n");
    expect(out.recorded.value.readySlicePayloads).toEqual({
      track: `${s.pinnedRef}: ${s.pinnedText}`,
      memory: expectedMemory,
    });
  });

  it("t6: recordSessionEvent alone equals noteSessionEvent with no host fact", async () => {
    const hDirect = createHarness();
    const hWrapped = createHarness();
    await seedSharedView(hDirect);
    await seedSharedView(hWrapped);

    const env1 = makeEnvelope({ sourceId: "t6-ev-1", contextRequest: { reset: "restart" } });
    const rDirect1 = await hDirect.front.recordSessionEvent(env1);
    const rWrapped1 = await hWrapped.journal.noteSessionEvent(env1, {});
    expect(rWrapped1).toEqual({ recorded: rDirect1 });
    expect(hWrapped.commits).toEqual(hDirect.commits);
    if (!rDirect1.ok || !rDirect1.value.contextDelivery) return;

    const env2 = makeEnvelope({
      sourceId: "t6-ev-2",
      payload: speechPayload(SESSION_A, 2, "follow up"),
      contextRequest: { held: rDirect1.value.contextDelivery.watermark },
    });
    const rDirect2 = await hDirect.front.recordSessionEvent(env2);
    const rWrapped2 = await hWrapped.journal.noteSessionEvent(env2, { binding: undefined });
    expect(rWrapped2).toEqual({ recorded: rDirect2 });
    expect(hWrapped.commits).toEqual(hDirect.commits);
  });

  it(
    "t3: text for an authorized external reader still passes the deny-list and the PII armor, " +
      "and a hit is withheld",
    async () => {
      const termSalt = "sj2c-salt-v1";
      const hashed = hashConfidentialTermV1({ term: "orion", salt: termSalt });
      expect(hashed.ok).toBe(true);
      if (!hashed.ok) return;
      const builtList = createConfidentialityDenyListV1({
        version: "d7-sj2c-v1",
        saltedTermHashes: [hashed.value],
        deterministicPatterns: ["INTERNAL-ONLY-[0-9]+"],
        piiCategoryRules: ["secret-token"],
      });
      expect(builtList.ok).toBe(true);
      if (!builtList.ok) return;
      const denyList = builtList.value;
      const extAuthB = makeBinding({
        reader_model_ref: "anthropic:claude-sonnet-4",
        reader_is_local: false,
        reader_content_authorized: true,
        content_policy_digest: POLICY_DIGEST,
      });
      const localB = makeBinding({
        reader_model_ref: "ollama:qwen3",
        reader_is_local: true,
        reader_content_authorized: false,
      });

      const h = createHarness({}, { externalScreening: { denyList, termSalt, maxExtractBytes: 64 } });
      const s = await seedSharedView(h);
      const d7SaltText = "project ORION rollout";
      await h.contextEngine.noteDecision(s.keyB, d7SaltText, SESSION_B);
      const d7RegexText = "flag INTERNAL-ONLY-42 enabled";
      await h.contextEngine.noteDecision(s.keyB, d7RegexText, SESSION_B);
      const d8PiiText = "contact alice@example.com now";
      await h.contextEngine.noteDecision(s.keyB, d8PiiText, SESSION_B);
      const overMaxText = "x".repeat(65);
      await h.contextEngine.noteDecision(s.keyB, overMaxText, SESSION_B);
      const utf8Text = "décision café résumé";
      await h.contextEngine.noteDecision(s.keyB, utf8Text, SESSION_B);
      const qid = s.pinnedRef.split(":")[1]!;
      const refSalt = `decision:${qid}:${sha256(d7SaltText).slice(7, 15)}:3`;
      const refRegex = `decision:${qid}:${sha256(d7RegexText).slice(7, 15)}:4`;
      const refPii = `decision:${qid}:${sha256(d8PiiText).slice(7, 15)}:5`;
      const refOver = `decision:${qid}:${sha256(overMaxText).slice(7, 15)}:6`;
      const refUtf8 = `decision:${qid}:${sha256(utf8Text).slice(7, 15)}:7`;

      const outExt = await h.journal.noteSessionEvent(
        makeEnvelope({ sourceId: "t3-ext", contextRequest: { reset: "restart" } }),
        { binding: extAuthB },
      );
      expect(outExt.recorded.ok).toBe(true);
      if (!outExt.recorded.ok || !outExt.recorded.value.contextDelivery) return;
      const expectedTrack = `${s.pinnedRef}: ${s.pinnedText}`;
      const expectedMemory = [
        `${refUtf8}: ${utf8Text}`,
        `${refOver}: [reference] (${sha256(overMaxText)})`,
        `${refPii}: [reference] (${sha256(d8PiiText)})`,
        `${refRegex}: [reference] (${sha256(d7RegexText)})`,
        `${refSalt}: [reference] (${sha256(d7SaltText)})`,
        `${s.otherRef}: ${s.otherText}`,
        `${s.ownRef}: ${s.ownText}`,
        `${s.dreamRef}: ${s.dreamText}`,
      ].join("\n");
      const exactBytes =
        Buffer.byteLength(expectedTrack, "utf8") + Buffer.byteLength(expectedMemory, "utf8");
      expect(exactBytes).toBeGreaterThan(expectedTrack.length + expectedMemory.length);
      expect(outExt.recorded.value.readySlices).toEqual(["track", "memory"]);
      expect(outExt.recorded.value.readySlicePayloads).toEqual({
        track: expectedTrack,
        memory: expectedMemory,
      });
      expect(outExt.recorded.value.contextDelivery.byteLength).toBe(exactBytes);
      expect(
        outExt.recorded.value.contextDelivery.items.map((i) => ({
          ref: i.ref,
          disclosure: i.disclosure,
          change: i.change,
        })),
      ).toEqual([
        { ref: s.pinnedRef, disclosure: "text", change: "added" },
        { ref: refUtf8, disclosure: "text", change: "added" },
        { ref: refOver, disclosure: "reference", change: "added" },
        { ref: refPii, disclosure: "reference", change: "added" },
        { ref: refRegex, disclosure: "reference", change: "added" },
        { ref: refSalt, disclosure: "reference", change: "added" },
        { ref: s.otherRef, disclosure: "text", change: "added" },
        { ref: s.ownRef, disclosure: "text", change: "added" },
        { ref: s.dreamRef, disclosure: "text", change: "added" },
      ]);

      // Withdrawn item in diff passes through intact while replacement is screened.
      const replacementText = "replaced backoff factor 3";
      const replaced = await h.contextEngine.replaceDecision(
        s.keyB,
        s.otherRef,
        replacementText,
        SESSION_B,
      );
      const diffOut = await h.journal.noteSessionEvent(
        makeEnvelope({
          sourceId: "t3-ext-withdrawn",
          payload: speechPayload(SESSION_A, 2, "check diff"),
          contextRequest: { held: outExt.recorded.value.contextDelivery.watermark },
        }),
        { binding: extAuthB },
      );
      expect(diffOut.recorded.ok).toBe(true);
      if (!diffOut.recorded.ok || !diffOut.recorded.value.contextDelivery) return;
      const expectedDiffMem = [
        `${replaced.ref}: ${replacementText}`,
        `${s.otherRef}: [withdrawn] (${sha256(s.otherText)})`,
      ].join("\n");
      expect(diffOut.recorded.value.readySlices).toEqual(["memory"]);
      expect(diffOut.recorded.value.readySlicePayloads).toEqual({ memory: expectedDiffMem });
      expect(diffOut.recorded.value.contextDelivery.byteLength).toBe(
        Buffer.byteLength(expectedDiffMem, "utf8"),
      );
      expect(
        diffOut.recorded.value.contextDelivery.items.map((i) => ({
          ref: i.ref,
          change: i.change,
          disclosure: i.disclosure,
        })),
      ).toEqual([
        { ref: replaced.ref, change: "added", disclosure: "text" },
        { ref: s.otherRef, change: "withdrawn", disclosure: "text" },
      ]);

      // Withdrawn tombstone is never passed to external screening even when screening withholds added items.
      const expectedPolicy = {
        policyVersion: "armor-v1",
        d7BlacklistVersion: denyList.version,
        d7BlacklistDigest: denyList.digestSha256,
      } as const;
      const armoredRefs: string[] = [];
      const hWithdrawnArmor = createHarness(
        {},
        {
          externalScreening: {
            denyList,
            termSalt,
            expectedPolicy,
            armorText: (input) => {
              armoredRefs.push(input.ref);
              return { ok: true, value: { verdict: "withheld" } };
            },
          },
        },
      );
      const sw = await seedSharedView(hWithdrawnArmor);
      const baseW = await hWithdrawnArmor.journal.noteSessionEvent(
        makeEnvelope({ sourceId: "t3-w-base", contextRequest: { reset: "restart" } }),
        { binding: extAuthB },
      );
      expect(baseW.recorded.ok).toBe(true);
      if (!baseW.recorded.ok || !baseW.recorded.value.contextDelivery) return;
      armoredRefs.length = 0;
      const repW = await hWithdrawnArmor.contextEngine.replaceDecision(
        sw.keyB,
        sw.otherRef,
        "replacement text",
        SESSION_B,
      );
      const diffW = await hWithdrawnArmor.journal.noteSessionEvent(
        makeEnvelope({
          sourceId: "t3-w-diff",
          payload: speechPayload(SESSION_A, 2, "after replace"),
          contextRequest: { held: baseW.recorded.value.contextDelivery.watermark },
        }),
        { binding: extAuthB },
      );
      expect(diffW.recorded.ok).toBe(true);
      if (!diffW.recorded.ok || !diffW.recorded.value.contextDelivery) return;
      expect(armoredRefs).toEqual([repW.ref]);
      expect(
        diffW.recorded.value.contextDelivery.items.map((i) => ({
          ref: i.ref,
          change: i.change,
          disclosure: i.disclosure,
        })),
      ).toEqual([
        { ref: repW.ref, change: "added", disclosure: "reference" },
        { ref: sw.otherRef, change: "withdrawn", disclosure: "text" },
      ]);

      // Missing externalScreening fails closed for authorized external reader; local gets text.
      const hNoScreen = createHarness();
      const s2 = await seedSharedView(hNoScreen);
      const closedExt = await hNoScreen.journal.noteSessionEvent(
        makeEnvelope({ sourceId: "t3-noscreen-ext", contextRequest: { reset: "restart" } }),
        { binding: extAuthB },
      );
      expect(closedExt.recorded.ok).toBe(true);
      if (!closedExt.recorded.ok || !closedExt.recorded.value.contextDelivery) return;
      expect(
        closedExt.recorded.value.contextDelivery.items.map((i) => ({
          ref: i.ref,
          disclosure: i.disclosure,
        })),
      ).toEqual([
        { ref: s2.pinnedRef, disclosure: "text" },
        { ref: s2.otherRef, disclosure: "reference" },
        { ref: s2.ownRef, disclosure: "text" },
        { ref: s2.dreamRef, disclosure: "reference" },
      ]);
      const localOut = await hNoScreen.journal.noteSessionEvent(
        makeEnvelope({ sourceId: "t3-local", contextRequest: { reset: "restart" } }),
        { binding: localB },
      );
      expect(localOut.recorded.ok).toBe(true);
      if (!localOut.recorded.ok || !localOut.recorded.value.contextDelivery) return;
      expect(
        localOut.recorded.value.contextDelivery.items.map((i) => ({
          ref: i.ref,
          disclosure: i.disclosure,
        })),
      ).toEqual([
        { ref: s2.pinnedRef, disclosure: "text" },
        { ref: s2.otherRef, disclosure: "text" },
        { ref: s2.ownRef, disclosure: "text" },
        { ref: s2.dreamRef, disclosure: "text" },
      ]);
    },
  );

  it("t3b: PII armor callback stamp verification, extract bounds, and fail-closed paths", async () => {
    const hashed = hashConfidentialTermV1({ term: "secretcode", salt: "salt-3b" });
    if (!hashed.ok) return;
    const listRes = createConfidentialityDenyListV1({
      version: "d7-3b",
      saltedTermHashes: [hashed.value],
      deterministicPatterns: [],
      piiCategoryRules: ["secret-token"],
    });
    if (!listRes.ok) return;
    const denyList = listRes.value;
    const extAuthB = makeBinding({
      reader_model_ref: "anthropic:claude-sonnet-4",
      reader_is_local: false,
      reader_content_authorized: true,
      content_policy_digest: POLICY_DIGEST,
    });
    const expectedPolicy = {
      policyVersion: "armor-v1",
      d7BlacklistVersion: denyList.version,
      d7BlacklistDigest: denyList.digestSha256,
    } as const;
    const armoredText = "redacted safe summary";
    const srcText = "clean input";
    const srcDigest = sha256(srcText);
    const baseStamp = mintArmorBundle({
      text: armoredText,
      sourceRecordDigest: srcDigest,
      authorizationReceiptDigest: POLICY_DIGEST,
      denyList,
    });

    const stampedOk = await screenDisclosedTextForExternalReader({
      ref: "rec_arm_1",
      text: srcText,
      digest: srcDigest,
      slice: "memory",
      binding: extAuthB,
      screening: {
        denyList,
        termSalt: "salt-3b",
        maxExtractBytes: 64,
        expectedPolicy,
        armorText: () => ({ ok: true, value: { verdict: "allow", text: armoredText, ...baseStamp } }),
      },
    });
    expect(stampedOk).toEqual({
      ok: true,
      value: { disclosure: "text", text: armoredText, piiArmorStamp: baseStamp.stamp },
    });

    // Multi-byte UTF-8 boundary on armorText output (4 bytes allowed, 6 bytes / 3 chars withheld).
    const utf8OkText = "éé";
    const utf8OkBundle = mintArmorBundle({
      text: utf8OkText,
      sourceRecordDigest: srcDigest,
      authorizationReceiptDigest: POLICY_DIGEST,
      denyList,
    });
    const utf8OverBundle = mintArmorBundle({
      text: "ééé",
      sourceRecordDigest: srcDigest,
      authorizationReceiptDigest: POLICY_DIGEST,
      denyList,
    });
    expect(
      await screenDisclosedTextForExternalReader({
        ref: "rec_arm_utf8_ok",
        text: srcText,
        digest: srcDigest,
        slice: "memory",
        binding: extAuthB,
        screening: {
          denyList,
          termSalt: "salt-3b",
          maxExtractBytes: 4,
          expectedPolicy,
          armorText: () => ({ ok: true, value: { verdict: "allow", text: utf8OkText, ...utf8OkBundle } }),
        },
      }),
    ).toEqual({
      ok: true,
      value: { disclosure: "text", text: utf8OkText, piiArmorStamp: utf8OkBundle.stamp },
    });
    expect(
      await screenDisclosedTextForExternalReader({
        ref: "rec_arm_utf8_over",
        text: srcText,
        digest: srcDigest,
        slice: "memory",
        binding: extAuthB,
        screening: {
          denyList,
          termSalt: "salt-3b",
          maxExtractBytes: 4,
          expectedPolicy,
          armorText: () => ({ ok: true, value: { verdict: "allow", text: "ééé", ...utf8OverBundle } }),
        },
      }),
    ).toEqual({
      ok: true,
      value: {
        disclosure: "reference",
        withheldReason: "extract_over_limit",
        matchedRules: ["pii-armor:max-extract-bytes"],
      },
    });

    const badArmorCases = [
      {
        fn: () => ({ ok: true as const, value: { verdict: "allow" as const, text: armoredText } }),
        want: {
          disclosure: "reference",
          withheldReason: "withheld_pii_armor",
          matchedRules: ["pii-armor:UNAUTHORIZED"],
        },
      },
      {
        fn: () => ({
          ok: false as const,
          error: {
            operation: "capture" as const,
            code: "STORE_UNAVAILABLE" as const,
            message: "armor offline",
            retryable: true,
          },
        }),
        want: {
          disclosure: "reference",
          withheldReason: "withheld_pii_armor",
          matchedRules: ["pii-armor:refused"],
        },
      },
      {
        fn: () => ({
          ok: true as const,
          value: { verdict: "withheld" as const, reason: "pii-armor:policy-deny" },
        }),
        want: {
          disclosure: "reference",
          withheldReason: "withheld_pii_armor",
          matchedRules: ["pii-armor:policy-deny"],
        },
      },
      {
        fn: () => ({ ok: true as const, value: { verdict: "withheld" as const } }),
        want: {
          disclosure: "reference",
          withheldReason: "withheld_pii_armor",
          matchedRules: ["pii-armor:withheld"],
        },
      },
      {
        fn: () => ({ ok: true as const, value: { verdict: "withheld" as const, reason: "   " } }),
        want: {
          disclosure: "reference",
          withheldReason: "withheld_pii_armor",
          matchedRules: ["pii-armor:withheld"],
        },
      },
      {
        fn: () => ({
          ok: true as const,
          value: { verdict: "unknown" as unknown as "allow", text: armoredText },
        }),
        want: {
          disclosure: "reference",
          withheldReason: "withheld_pii_armor",
          matchedRules: ["pii-armor:invalid-verdict"],
        },
      },
      {
        fn: () => {
          throw new Error("armor down");
        },
        want: {
          disclosure: "reference",
          withheldReason: "withheld_pii_armor",
          matchedRules: ["pii-armor:callback-failed"],
        },
      },
      {
        fn: () => ({
          ok: true as const,
          value: { verdict: "allow" as const, text: "x".repeat(65), ...baseStamp },
        }),
        want: {
          disclosure: "reference",
          withheldReason: "extract_over_limit",
          matchedRules: ["pii-armor:max-extract-bytes"],
        },
      },
    ];
    for (const c of badArmorCases) {
      expect(
        await screenDisclosedTextForExternalReader({
          ref: "rec_arm_bad",
          text: srcText,
          digest: srcDigest,
          slice: "memory",
          binding: extAuthB,
          screening: {
            denyList,
            termSalt: "salt-3b",
            maxExtractBytes: 64,
            expectedPolicy,
            armorText: c.fn,
          },
        }),
      ).toEqual({ ok: true, value: c.want });
    }
  });

  it("t3c: extract byte bounds, all 7 D8 PII rules, all 5 slices, and post-armor re-screen", async () => {
    const hashed = hashConfidentialTermV1({ term: "secretcode", salt: "salt-3c" });
    if (!hashed.ok) return;
    const listRes = createConfidentialityDenyListV1({
      version: "d7-3c",
      saltedTermHashes: [hashed.value],
      deterministicPatterns: ["NEVER-MATCH-D7"],
      piiCategoryRules: [],
    });
    if (!listRes.ok) return;
    const denyList = listRes.value;
    const extAuthB = makeBinding({
      reader_model_ref: "anthropic:claude-sonnet-4",
      reader_is_local: false,
      reader_content_authorized: true,
    });
    const localB = makeBinding({
      reader_model_ref: "ollama:qwen3",
      reader_is_local: true,
      reader_content_authorized: false,
    });
    const expectedPolicy = {
      policyVersion: "armor-v1",
      d7BlacklistVersion: denyList.version,
      d7BlacklistDigest: denyList.digestSha256,
    } as const;

    expect(DEFAULT_EXTERNAL_MAX_EXTRACT_BYTES).toBe(4_096);
    const screenText = (
      ref: string,
      text: string,
      binding: SessionContextBindingV1,
      screening: SessionExternalTextScreenInputV1["screening"],
      slice: SessionExternalTextScreenInputV1["slice"] = "memory",
    ) =>
      screenDisclosedTextForExternalReader({
        ref,
        text,
        digest: sha256(text),
        slice,
        binding,
        screening,
      });

    // Lower bound maxExtractBytes = 1 (ASCII 1 B passes, 2-byte UTF-8 "é" fails).
    expect(await screenText("r0a", "a", extAuthB, { denyList, termSalt: "salt-3c", maxExtractBytes: 1 }))
      .toEqual({ ok: true, value: { disclosure: "text", text: "a" } });
    expect(await screenText("r0b", "é", extAuthB, { denyList, termSalt: "salt-3c", maxExtractBytes: 1 }))
      .toEqual({
        ok: true,
        value: {
          disclosure: "reference",
          withheldReason: "extract_over_limit",
          matchedRules: ["pii-armor:max-extract-bytes"],
        },
      });
    // Multi-byte UTF-8 ceiling on non-armor path (4 B allowed, 6 B / 3 chars withheld).
    expect(await screenText("r0c", "éé", extAuthB, { denyList, termSalt: "salt-3c", maxExtractBytes: 4 }))
      .toEqual({ ok: true, value: { disclosure: "text", text: "éé" } });
    expect(await screenText("r0d", "ééé", extAuthB, { denyList, termSalt: "salt-3c", maxExtractBytes: 4 }))
      .toEqual({
        ok: true,
        value: {
          disclosure: "reference",
          withheldReason: "extract_over_limit",
          matchedRules: ["pii-armor:max-extract-bytes"],
        },
      });

    const ok64 = "a".repeat(64);
    expect(await screenText("r1", ok64, extAuthB, { denyList, termSalt: "salt-3c", maxExtractBytes: 64 }))
      .toEqual({ ok: true, value: { disclosure: "text", text: ok64 } });
    const okDef = "a".repeat(4_096);
    expect(await screenText("r2", okDef, extAuthB, { denyList, termSalt: "salt-3c" }))
      .toEqual({ ok: true, value: { disclosure: "text", text: okDef } });
    const overDef = "a".repeat(4_097);
    expect(await screenText("r3", overDef, extAuthB, { denyList, termSalt: "salt-3c" })).toEqual({
      ok: true,
      value: {
        disclosure: "reference",
        withheldReason: "extract_over_limit",
        matchedRules: ["pii-armor:max-extract-bytes"],
      },
    });
    const okCeil = "a".repeat(65_536);
    expect(await screenText("r4", okCeil, extAuthB, { denyList, termSalt: "salt-3c", maxExtractBytes: 65_536 }))
      .toEqual({ ok: true, value: { disclosure: "text", text: okCeil } });

    // All 5 slices admitted and valid astral UTF-16 pair preserved; 600-B & 4096-B UTF-8 refs admitted.
    for (const slice of ["track", "git", "architecture", "rules", "memory"] as const) {
      expect(await screenText(`ref_${slice}`, "clean 😀", extAuthB, { denyList, termSalt: "salt-3c" }, slice))
        .toEqual({ ok: true, value: { disclosure: "text", text: "clean 😀" } });
    }
    const longPathRef = `docs/${"a".repeat(590)}.md`;
    expect(await screenText(longPathRef, "clean", extAuthB, { denyList, termSalt: "salt-3c" })).toEqual({
      ok: true,
      value: { disclosure: "text", text: "clean" },
    });
    const maxUtf8Ref = "é".repeat(2_048);
    expect(await screenText(maxUtf8Ref, "clean", extAuthB, { denyList, termSalt: "salt-3c" })).toEqual({
      ok: true,
      value: { disclosure: "text", text: "clean" },
    });

    // All 7 built-in D8 PII_CATEGORY_RULES_V1 categories withhold cleanly.
    const piiSamples: ReadonlyArray<readonly [string, string]> = [
      ["contact alice@example.com", "pii:email"],
      ["call +1 415-555-0199 now", "pii:phone"],
      ["record ssn 123-45-6789 here", "pii:national-id"],
      ["wire FR76 3000 6000 0112 3456 7890 189", "pii:iban"],
      ["aws key AKIAIOSFODNN7EXAMPLE leaked", "pii:secret-token"],
      ["-----BEGIN RSA PRIVATE KEY-----", "pii:private-key"],
      ["work on CLIENT_ACME_01 today", "pii:client-program-code"],
    ];
    for (const [sample, rule] of piiSamples) {
      expect(await screenText("r_pii", sample, extAuthB, { denyList, termSalt: "salt-3c" }), rule).toEqual({
        ok: true,
        value: {
          disclosure: "reference",
          withheldReason: "withheld_pii_armor",
          matchedRules: [rule],
        },
      });
    }

    expect(await screenText("r5", "clean", extAuthB, { denyList, termSalt: "salt-3c", expectedPolicy }))
      .toEqual({
        ok: true,
        value: {
          disclosure: "reference",
          withheldReason: "withheld_pii_armor",
          matchedRules: ["pii-armor:stamp-required"],
        },
      });
    expect(await screenText("r6", "clean", extAuthB, { denyList })).toEqual({
      ok: true,
      value: { disclosure: "reference", withheldReason: "screening_unavailable", matchedRules: [] },
    });
    expect(await screenText("r7", "clean", localB, { denyList, termSalt: "salt-3c" })).toEqual({
      ok: true,
      value: { disclosure: "reference", withheldReason: "screening_unavailable", matchedRules: [] },
    });

    // Post-armor D8 PII hit is withheld.
    const leakyText = "redacted bob@example.com";
    const leakyBundle = mintArmorBundle({
      text: leakyText,
      sourceRecordDigest: sha256("clean"),
      authorizationReceiptDigest: POLICY_DIGEST,
      denyList,
    });
    expect(
      await screenText("r8", "clean", extAuthB, {
        denyList,
        termSalt: "salt-3c",
        expectedPolicy,
        armorText: () => ({
          ok: true,
          value: { verdict: "allow", text: leakyText, ...leakyBundle },
        }),
      }),
    ).toEqual({
      ok: true,
      value: {
        disclosure: "reference",
        withheldReason: "withheld_pii_armor",
        matchedRules: ["pii:email"],
      },
    });

    // Post-armor D7 salted-term hit (no PII) is withheld_d7.
    const d7PostText = "redacted SECRETCODE summary";
    const d7PostBundle = mintArmorBundle({
      text: d7PostText,
      sourceRecordDigest: sha256("clean"),
      authorizationReceiptDigest: POLICY_DIGEST,
      denyList,
    });
    expect(
      await screenText("r9", "clean", extAuthB, {
        denyList,
        termSalt: "salt-3c",
        expectedPolicy,
        armorText: () => ({
          ok: true,
          value: { verdict: "allow", text: d7PostText, ...d7PostBundle },
        }),
      }),
    ).toEqual({
      ok: true,
      value: {
        disclosure: "reference",
        withheldReason: "withheld_d7",
        matchedRules: ["salted-term"],
      },
    });
  });

  it(
    "t3d: own-session disclosure is monotonic, Tier-1 pinned requests are never truncated, " +
      "and armorText cannot expand past viewMaxTokens",
    async () => {
      const listRes = createConfidentialityDenyListV1({
        version: "d7-t3d",
        saltedTermHashes: [],
        deterministicPatterns: ["INTERNAL-ONLY"],
        piiCategoryRules: ["secret-token"],
      });
      if (!listRes.ok) return;
      const denyList = listRes.value;
      const extUnauthB = makeBinding({
        reader_model_ref: "anthropic:claude-sonnet-4",
        reader_is_local: false,
        reader_content_authorized: false,
      });
      const extAuthB = makeBinding({
        reader_model_ref: "anthropic:claude-sonnet-4",
        reader_is_local: false,
        reader_content_authorized: true,
        content_policy_digest: POLICY_DIGEST,
      });
      const keyA: SessionContextEngineKeyV1 = {
        tenantId: TENANT_ID,
        workspaceId: WORKSPACE_ID,
        derivedWorktreeId: WORKTREE_ID,
        roleRef: "AGENTS",
        sessionId: SESSION_A,
      };
      const keyB: SessionContextEngineKeyV1 = { ...keyA, sessionId: SESSION_B };

      // (a) Monotonic own-session disclosure: own PII stays text under unauthorized and authorized.
      const hMono = createHarness({}, { externalScreening: { denyList } });
      const ownPii = "own-session contact alice@example.com";
      const otherPii = "other-session contact bob@example.com";
      const otherClean = "other-session clean note";
      await hMono.contextEngine.noteDecision(keyA, ownPii, SESSION_A);
      await hMono.contextEngine.noteDecision(keyB, otherPii, SESSION_B);
      await hMono.contextEngine.noteDecision(keyB, otherClean, SESSION_B);

      const outUnauth = await hMono.journal.noteSessionEvent(
        makeEnvelope({ sourceId: "t3d-unauth", contextRequest: { reset: "restart" } }),
        { binding: extUnauthB },
      );
      const outAuth = await hMono.journal.noteSessionEvent(
        makeEnvelope({ sourceId: "t3d-auth", contextRequest: { reset: "restart" } }),
        { binding: extAuthB },
      );
      expect(outUnauth.recorded.ok).toBe(true);
      expect(outAuth.recorded.ok).toBe(true);
      if (!outUnauth.recorded.ok || !outUnauth.recorded.value.contextDelivery) return;
      if (!outAuth.recorded.ok || !outAuth.recorded.value.contextDelivery) return;
      expect(outUnauth.recorded.value.contextDelivery.items.map((i) => i.disclosure)).toEqual([
        "reference",
        "reference",
        "text",
      ]);
      expect(outAuth.recorded.value.contextDelivery.items.map((i) => i.disclosure)).toEqual([
        "text",
        "reference",
        "text",
      ]);

      // (b) Own-session Tier-1 pinned request > 4,096 B and > viewMaxTokens stays verbatim with overflow.
      const hPin = createHarness({}, { externalScreening: { denyList } }, { viewMaxTokens: 1_000 });
      const longPin = "P".repeat(5_000);
      const qPin = await hPin.contextEngine.notePinnedRequest(keyA, longPin);
      const pinRef = `pinned:${qPin.queryId}:v${qPin.version}`;
      const pinUnauth = await hPin.journal.noteSessionEvent(
        makeEnvelope({ sourceId: "t3d-pin-unauth", contextRequest: { reset: "restart" } }),
        { binding: extUnauthB },
      );
      const pinAuth = await hPin.journal.noteSessionEvent(
        makeEnvelope({ sourceId: "t3d-pin-auth", contextRequest: { reset: "restart" } }),
        { binding: extAuthB },
      );
      expect(pinUnauth.recorded.ok).toBe(true);
      expect(pinAuth.recorded.ok).toBe(true);
      if (!pinUnauth.recorded.ok || !pinUnauth.recorded.value.contextDelivery) return;
      if (!pinAuth.recorded.ok || !pinAuth.recorded.value.contextDelivery) return;
      expect(pinAuth.recorded.value.readySlicePayloads).toEqual({ track: `${pinRef}: ${longPin}` });
      expect(pinAuth.recorded.value.contextDelivery.overflow).toBe("pinned_request_over_ceiling");
      expect(pinAuth.recorded.value.contextDelivery.byteLength).toBe(
        pinUnauth.recorded.value.contextDelivery.byteLength,
      );
      expect(pinAuth.recorded.value.contextDelivery.items[0]?.disclosure).toBe("text");

      // Other-session pinned request > maxExtractBytes withholds cleanly without dangling overflow.
      const hOtherPin = createHarness({}, { externalScreening: { denyList } }, { viewMaxTokens: 1_000 });
      const qOtherPin = await hOtherPin.contextEngine.notePinnedRequest(keyB, "Q".repeat(5_000));
      const otherPinRef = `pinned:${qOtherPin.queryId}:v${qOtherPin.version}`;
      const otherPinAuth = await hOtherPin.journal.noteSessionEvent(
        makeEnvelope({ sourceId: "t3d-other-pin", contextRequest: { reset: "restart" } }),
        { binding: extAuthB },
      );
      expect(otherPinAuth.recorded.ok).toBe(true);
      if (!otherPinAuth.recorded.ok || !otherPinAuth.recorded.value.contextDelivery) return;
      expect(otherPinAuth.recorded.value.contextDelivery.items[0]?.disclosure).toBe("reference");
      expect(otherPinAuth.recorded.value.contextDelivery.overflow).toBeUndefined();
      expect(otherPinAuth.recorded.value.readySlicePayloads).toEqual({
        track: `${otherPinRef}: [reference] (${sha256("Q".repeat(5_000))})`,
      });

      // (c) armorText expanding a short other-session extract past viewMaxTokens is downgraded.
      const expectedPolicy = {
        policyVersion: "armor-v1",
        d7BlacklistVersion: denyList.version,
        d7BlacklistDigest: denyList.digestSha256,
      } as const;
      const expandedText = "R".repeat(250);
      const hCeil = createHarness(
        {},
        {
          externalScreening: {
            denyList,
            expectedPolicy,
            armorText: (input) => {
              const bundle = mintArmorBundle({
                text: expandedText,
                sourceRecordDigest: input.digest,
                authorizationReceiptDigest: POLICY_DIGEST,
                denyList,
              });
              return { ok: true, value: { verdict: "allow", text: expandedText, ...bundle } };
            },
          },
        },
        { viewMaxTokens: 100 },
      );
      const ownSmall = "own-session short note";
      const otherTiny = "ok";
      await hCeil.contextEngine.noteDecision(keyA, ownSmall, SESSION_A);
      await hCeil.contextEngine.noteDecision(keyB, otherTiny, SESSION_B);
      const ceilOut = await hCeil.journal.noteSessionEvent(
        makeEnvelope({ sourceId: "t3d-ceil", contextRequest: { reset: "restart" } }),
        { binding: extAuthB },
      );
      expect(ceilOut.recorded.ok).toBe(true);
      if (!ceilOut.recorded.ok || !ceilOut.recorded.value.contextDelivery) return;
      expect(ceilOut.recorded.value.contextDelivery.byteLength).toBeLessThanOrEqual(300);
      expect(ceilOut.recorded.value.contextDelivery.items.map((i) => i.disclosure)).toEqual([
        "reference",
        "text",
      ]);

      // (R16) Two expanded extracts: tail (older) downgrades first, newer stays text, 294 bytes.
      const armor120 = "R".repeat(120);
      const hR16 = createHarness(
        {},
        {
          externalScreening: {
            denyList,
            expectedPolicy,
            armorText: (input) => {
              const bundle = mintArmorBundle({
                text: armor120,
                sourceRecordDigest: input.digest,
                authorizationReceiptDigest: POLICY_DIGEST,
                denyList,
              });
              return { ok: true, value: { verdict: "allow", text: armor120, ...bundle } };
            },
          },
        },
        { viewMaxTokens: 100 },
      );
      await hR16.contextEngine.noteDecision(keyB, "s1", SESSION_B);
      await hR16.contextEngine.noteDecision(keyB, "s2", SESSION_B);
      const r16Out = await hR16.journal.noteSessionEvent(
        makeEnvelope({ sourceId: "t3d-r16", contextRequest: { reset: "restart" } }),
        { binding: extAuthB },
      );
      expect(r16Out.recorded.ok).toBe(true);
      if (!r16Out.recorded.ok || !r16Out.recorded.value.contextDelivery) return;
      expect(r16Out.recorded.value.contextDelivery.items.map((i) => i.disclosure)).toEqual([
        "text",
        "reference",
      ]);
      expect(r16Out.recorded.value.contextDelivery.byteLength).toBe(294);
    },
  );

  it("t3f: withheld short extracts repack, own text survives eviction, pointers retain text", async () => {
    const orionListRes = createConfidentialityDenyListV1({
      version: "d7-t3f-orion",
      saltedTermHashes: [],
      deterministicPatterns: ["ORION"],
      piiCategoryRules: ["secret-token"],
    });
    if (!orionListRes.ok) return;
    const orionDeny = orionListRes.value;
    const cleanListRes = createConfidentialityDenyListV1({
      version: "d7-t3f-clean",
      saltedTermHashes: [],
      deterministicPatterns: [],
      piiCategoryRules: ["secret-token"],
    });
    if (!cleanListRes.ok) return;
    const cleanDeny = cleanListRes.value;
    const extAuthB = makeBinding({
      reader_model_ref: "anthropic:claude-sonnet-4",
      reader_is_local: false,
      reader_content_authorized: true,
      content_policy_digest: POLICY_DIGEST,
    });
    const keyA: SessionContextEngineKeyV1 = {
      tenantId: TENANT_ID,
      workspaceId: WORKSPACE_ID,
      derivedWorktreeId: WORKTREE_ID,
      roleRef: "AGENTS",
      sessionId: SESSION_A,
    };
    const keyB: SessionContextEngineKeyV1 = { ...keyA, sessionId: SESSION_B };
    const decisionPtrText = (n: number): string =>
      `${n} more decisions in scope: search with \`session_context: "history"\``;
    const omittedPtrText = (n: number): string =>
      `${n} more items did not fit: search with \`session_context: "history"\``;

    // (a) Withheld short extracts grow: 3 ORION decisions repack to 1 reference + pointer:2, 218 bytes.
    const hA = createHarness(
      { journalPolicy: { journalEnabled: true, viewMaxTokens: 100 } },
      { externalScreening: { denyList: orionDeny } },
      { viewMaxTokens: 100 },
    );
    await hA.contextEngine.noteDecision(keyB, "ORION1", SESSION_B);
    await hA.contextEngine.noteDecision(keyB, "ORION2", SESSION_B);
    await hA.contextEngine.noteDecision(keyB, "ORION3", SESSION_B);
    const qA = await hA.contextEngine.prepareQuery(keyA);
    const qidA = qA.queryId;
    const rA1 = `decision:${qidA}:${sha256("ORION1").slice(7, 15)}:1`;
    const rA2 = `decision:${qidA}:${sha256("ORION2").slice(7, 15)}:2`;
    const rA3 = `decision:${qidA}:${sha256("ORION3").slice(7, 15)}:3`;
    void rA1;
    void rA2;
    const ptrA = "pointer:decisions:2";
    const expectedAPayload =
      `${rA3}: [reference] (${sha256("ORION3")})\n${ptrA}: ${decisionPtrText(2)}`;
    const outA = await hA.journal.noteSessionEvent(
      makeEnvelope({ sourceId: "t3f-a1", contextRequest: { reset: "restart" } }),
      { binding: extAuthB },
    );
    expect(outA.recorded.ok).toBe(true);
    if (!outA.recorded.ok || !outA.recorded.value.contextDelivery) return;
    expect(outA.recorded.value.contextDelivery.items.map((i) => i.ref)).toEqual([rA3, ptrA]);
    expect(outA.recorded.value.contextDelivery.items.map((i) => i.disclosure)).toEqual([
      "reference",
      "text",
    ]);
    expect(outA.recorded.value.readySlicePayloads).toEqual({ memory: expectedAPayload });
    expect(outA.recorded.value.contextDelivery.byteLength).toBe(218);
    expect(outA.recorded.value.contextDelivery.byteLength).toBe(
      Buffer.byteLength(expectedAPayload, "utf8"),
    );
    expect(outA.recorded.value.contextDelivery.items[1]?.digest).toBe(
      sha256(decisionPtrText(2)),
    );
    expect(outA.recorded.value.contextDelivery.overflow).toBeUndefined();

    // (a-spy) One-call forwarding spy retains the 100-token budget.
    const origA = hA.front.recordSessionEvent;
    let spyCalls = 0;
    (hA.front as { recordSessionEvent: typeof origA }).recordSessionEvent = (env) => {
      spyCalls += 1;
      return origA(env);
    };
    const outASpy = await hA.journal.noteSessionEvent(
      makeEnvelope({ sourceId: "t3f-a-spy", contextRequest: { reset: "restart" } }),
      { binding: extAuthB },
    );
    expect(spyCalls).toBe(1);
    expect(outASpy.recorded.ok).toBe(true);
    if (!outASpy.recorded.ok || !outASpy.recorded.value.contextDelivery) return;
    expect(outASpy.recorded.value.contextDelivery.items.map((i) => i.ref)).toEqual([rA3, ptrA]);
    expect(outASpy.recorded.value.contextDelivery.byteLength).toBe(218);
    expect(outASpy.recorded.value.contextDelivery.overflow).toBeUndefined();

    // (a-mismatch) 100-token ingest policy with an 8,000-token engine still yields 218.
    const hMismatch = createHarness(
      { journalPolicy: { journalEnabled: true, viewMaxTokens: 100 } },
      { externalScreening: { denyList: orionDeny } },
      { viewMaxTokens: 8000 },
    );
    await hMismatch.contextEngine.noteDecision(keyB, "ORION1", SESSION_B);
    await hMismatch.contextEngine.noteDecision(keyB, "ORION2", SESSION_B);
    await hMismatch.contextEngine.noteDecision(keyB, "ORION3", SESSION_B);
    const qM = await hMismatch.contextEngine.prepareQuery(keyA);
    const rM3 = `decision:${qM.queryId}:${sha256("ORION3").slice(7, 15)}:3`;
    const outM = await hMismatch.journal.noteSessionEvent(
      makeEnvelope({ sourceId: "t3f-a-mismatch", contextRequest: { reset: "restart" } }),
      { binding: extAuthB },
    );
    expect(outM.recorded.ok).toBe(true);
    if (!outM.recorded.ok || !outM.recorded.value.contextDelivery) return;
    expect(outM.recorded.value.contextDelivery.items.map((i) => i.ref)).toEqual([
      rM3,
      "pointer:decisions:2",
    ]);
    expect(outM.recorded.value.contextDelivery.byteLength).toBe(218);
    expect(outM.recorded.value.contextDelivery.overflow).toBeUndefined();
    const origM = hMismatch.front.recordSessionEvent;
    (hMismatch.front as { recordSessionEvent: typeof origM }).recordSessionEvent = (env) =>
      origM(env);
    const outMSpy = await hMismatch.journal.noteSessionEvent(
      makeEnvelope({ sourceId: "t3f-a-mismatch-spy", contextRequest: { reset: "restart" } }),
      { binding: extAuthB },
    );
    expect(outMSpy.recorded.ok).toBe(true);
    if (!outMSpy.recorded.ok || !outMSpy.recorded.value.contextDelivery) return;
    expect(outMSpy.recorded.value.contextDelivery.byteLength).toBe(218);

    // (a-armor) Short clean bodies armored to 250 bytes each still evict two decisions.
    const armor250 = "R".repeat(250);
    const expectedArmorPolicy = {
      policyVersion: "armor-v1",
      d7BlacklistVersion: cleanDeny.version,
      d7BlacklistDigest: cleanDeny.digestSha256,
    } as const;
    const hArmor = createHarness(
      { journalPolicy: { journalEnabled: true, viewMaxTokens: 100 } },
      {
        externalScreening: {
          denyList: cleanDeny,
          expectedPolicy: expectedArmorPolicy,
          armorText: (input) => {
            const bundle = mintArmorBundle({
              text: armor250,
              sourceRecordDigest: input.digest,
              authorizationReceiptDigest: POLICY_DIGEST,
              denyList: cleanDeny,
            });
            return { ok: true, value: { verdict: "allow", text: armor250, ...bundle } };
          },
        },
      },
      { viewMaxTokens: 100 },
    );
    await hArmor.contextEngine.noteDecision(keyB, "c1", SESSION_B);
    await hArmor.contextEngine.noteDecision(keyB, "c2", SESSION_B);
    await hArmor.contextEngine.noteDecision(keyB, "c3", SESSION_B);
    const qArm = await hArmor.contextEngine.prepareQuery(keyA);
    const rArm3 = `decision:${qArm.queryId}:${sha256("c3").slice(7, 15)}:3`;
    const outArmor = await hArmor.journal.noteSessionEvent(
      makeEnvelope({ sourceId: "t3f-a-armor", contextRequest: { reset: "restart" } }),
      { binding: extAuthB },
    );
    expect(outArmor.recorded.ok).toBe(true);
    if (!outArmor.recorded.ok || !outArmor.recorded.value.contextDelivery) return;
    expect(outArmor.recorded.value.contextDelivery.items.map((i) => i.ref)).toEqual([
      rArm3,
      "pointer:decisions:2",
    ]);
    expect(outArmor.recorded.value.contextDelivery.byteLength).toBe(218);
    expect(outArmor.recorded.value.contextDelivery.overflow).toBeUndefined();

    // (a-run) 1,000-token policy with run limit 300 and a UTF-8-byte counter also yields 218.
    const byteCounter = (text: string): number => Buffer.byteLength(text, "utf8");
    const hRun = createHarness(
      {
        journalPolicy: { journalEnabled: true, viewMaxTokens: 1000 },
        maxTokensOverride: 300,
        countTokens: byteCounter,
      } as never,
      { externalScreening: { denyList: orionDeny } },
      { viewMaxTokens: 1000, maxTokensOverride: 300, countTokens: byteCounter },
    );
    await hRun.contextEngine.noteDecision(keyB, "ORION1", SESSION_B);
    await hRun.contextEngine.noteDecision(keyB, "ORION2", SESSION_B);
    await hRun.contextEngine.noteDecision(keyB, "ORION3", SESSION_B);
    const qRun = await hRun.contextEngine.prepareQuery(keyA);
    const rRun3 = `decision:${qRun.queryId}:${sha256("ORION3").slice(7, 15)}:3`;
    const outRun = await hRun.journal.noteSessionEvent(
      makeEnvelope({ sourceId: "t3f-a-run", contextRequest: { reset: "restart" } }),
      { binding: extAuthB },
    );
    expect(outRun.recorded.ok).toBe(true);
    if (!outRun.recorded.ok || !outRun.recorded.value.contextDelivery) return;
    expect(outRun.recorded.value.contextDelivery.items.map((i) => i.ref)).toEqual([
      rRun3,
      "pointer:decisions:2",
    ]);
    expect(outRun.recorded.value.contextDelivery.byteLength).toBe(218);
    expect(outRun.recorded.value.contextDelivery.overflow).toBeUndefined();

    // (b) Own text survives eviction from the restrictive view.
    const ownTextB = "own-session contact alice@example.com";
    const seenB: string[] = [];
    const echoPolicyB = {
      policyVersion: "armor-v1",
      d7BlacklistVersion: cleanDeny.version,
      d7BlacklistDigest: cleanDeny.digestSha256,
    } as const;
    const hB = createHarness(
      {},
      {
        externalScreening: {
          denyList: cleanDeny,
          expectedPolicy: echoPolicyB,
          armorText: (input) => {
            seenB.push(input.ref);
            const bundle = mintArmorBundle({
              text: input.text,
              sourceRecordDigest: input.digest,
              authorizationReceiptDigest: POLICY_DIGEST,
              denyList: cleanDeny,
            });
            return { ok: true, value: { verdict: "allow", text: input.text, ...bundle } };
          },
        },
      },
      { viewMaxTokens: 100 },
    );
    await hB.contextEngine.noteDecision(keyA, ownTextB, SESSION_A);
    await hB.contextEngine.noteDecision(keyB, "ok1", SESSION_B);
    await hB.contextEngine.noteDecision(keyB, "ok2", SESSION_B);
    await hB.contextEngine.noteDecision(keyB, "ok3", SESSION_B);
    const qB = await hB.contextEngine.prepareQuery(keyA);
    const qidB = qB.queryId;
    const rBOwn = `decision:${qidB}:${sha256(ownTextB).slice(7, 15)}:1`;
    const rB1 = `decision:${qidB}:${sha256("ok1").slice(7, 15)}:2`;
    const rB2 = `decision:${qidB}:${sha256("ok2").slice(7, 15)}:3`;
    const rB3 = `decision:${qidB}:${sha256("ok3").slice(7, 15)}:4`;
    const directB = await hB.front.recordSessionEvent(
      makeEnvelope({ sourceId: "t3f-b-direct", contextRequest: { reset: "restart" } }),
    );
    expect(directB.ok).toBe(true);
    if (!directB.ok || !directB.value.contextDelivery) return;
    expect(directB.value.contextDelivery.items.some((i) => i.ref === rBOwn)).toBe(false);
    seenB.length = 0;
    const outB = await hB.journal.noteSessionEvent(
      makeEnvelope({ sourceId: "t3f-b", contextRequest: { reset: "restart" } }),
      { binding: extAuthB },
    );
    expect(outB.recorded.ok).toBe(true);
    if (!outB.recorded.ok || !outB.recorded.value.contextDelivery) return;
    expect(outB.recorded.value.contextDelivery.items.map((i) => i.ref)).toEqual([
      rB3,
      rB2,
      rB1,
      rBOwn,
    ]);
    expect(outB.recorded.value.contextDelivery.items.map((i) => i.disclosure)).toEqual([
      "text",
      "text",
      "text",
      "text",
    ]);
    const expectedBPayload = [`${rB3}: ok3`, `${rB2}: ok2`, `${rB1}: ok1`, `${rBOwn}: ${ownTextB}`].join(
      "\n",
    );
    expect(outB.recorded.value.readySlicePayloads).toEqual({ memory: expectedBPayload });
    expect(outB.recorded.value.contextDelivery.byteLength).toBe(225);
    expect(outB.recorded.value.contextDelivery.byteLength).toBe(
      Buffer.byteLength(expectedBPayload, "utf8"),
    );
    expect(outB.recorded.value.contextDelivery.items[3]?.digest).toBe(sha256(ownTextB));
    expect(outB.recorded.value.contextDelivery.overflow).toBeUndefined();
    expect(seenB).toEqual([rB3, rB2, rB1]);

    // (c) Both generated pointers retain their text and count.
    const seenC: string[] = [];
    const echoPolicyC = {
      policyVersion: "armor-v1",
      d7BlacklistVersion: cleanDeny.version,
      d7BlacklistDigest: cleanDeny.digestSha256,
    } as const;
    const hC = createHarness(
      {},
      {
        externalScreening: {
          denyList: cleanDeny,
          maxExtractBytes: 64,
          expectedPolicy: echoPolicyC,
          armorText: (input) => {
            seenC.push(input.ref);
            const bundle = mintArmorBundle({
              text: input.text,
              sourceRecordDigest: input.digest,
              authorizationReceiptDigest: POLICY_DIGEST,
              denyList: cleanDeny,
            });
            return { ok: true, value: { verdict: "allow", text: input.text, ...bundle } };
          },
        },
      },
      { viewMaxTokens: 85 },
    );
    for (let i = 1; i <= 7; i += 1) {
      await hC.contextEngine.noteDecision(keyB, `ok${i}`, SESSION_B);
    }
    const qC = await hC.contextEngine.prepareQuery(keyA);
    const qidC = qC.queryId;
    const refsC = [1, 2, 3, 4, 5, 6, 7].map(
      (n) => `decision:${qidC}:${sha256(`ok${n}`).slice(7, 15)}:${n}`,
    );
    const outC = await hC.journal.noteSessionEvent(
      makeEnvelope({ sourceId: "t3f-c", contextRequest: { reset: "restart" } }),
      { binding: extAuthB },
    );
    expect(outC.recorded.ok).toBe(true);
    if (!outC.recorded.ok || !outC.recorded.value.contextDelivery) return;
    const ptrC = "pointer:decisions:4";
    expect(outC.recorded.value.contextDelivery.items.map((i) => i.ref)).toEqual([
      refsC[6],
      refsC[5],
      refsC[4],
      ptrC,
    ]);
    expect(outC.recorded.value.contextDelivery.items.map((i) => i.disclosure)).toEqual([
      "text",
      "text",
      "text",
      "text",
    ]);
    const expectedCPayload = [
      `${refsC[6]}: ok7`,
      `${refsC[5]}: ok6`,
      `${refsC[4]}: ok5`,
      `${ptrC}: ${decisionPtrText(4)}`,
    ].join("\n");
    expect(outC.recorded.value.readySlicePayloads).toEqual({ memory: expectedCPayload });
    expect(outC.recorded.value.contextDelivery.byteLength).toBe(232);
    expect(outC.recorded.value.contextDelivery.byteLength).toBe(
      Buffer.byteLength(expectedCPayload, "utf8"),
    );
    expect(outC.recorded.value.contextDelivery.items[3]?.digest).toBe(
      sha256(decisionPtrText(4)),
    );
    expect(outC.recorded.value.contextDelivery.overflow).toBeUndefined();
    expect(seenC).toEqual([refsC[6], refsC[5], refsC[4]]);

    // (c-tier5) R holds item 1 only (D2): item 1 as text and pointer:omitted:6, 133 bytes.
    const seenC5: string[] = [];
    const hC5 = createHarness(
      {},
      {
        externalScreening: {
          denyList: cleanDeny,
          maxExtractBytes: 64,
          expectedPolicy: echoPolicyC,
          armorText: (input) => {
            seenC5.push(input.ref);
            const bundle = mintArmorBundle({
              text: input.text,
              sourceRecordDigest: input.digest,
              authorizationReceiptDigest: POLICY_DIGEST,
              denyList: cleanDeny,
            });
            return { ok: true, value: { verdict: "allow", text: input.text, ...bundle } };
          },
        },
      },
      { viewMaxTokens: 85 },
    );
    const tier5Refs: string[] = [];
    for (let i = 1; i <= 7; i += 1) {
      const ref = `rec_${String(i).padStart(2, "0")}_${"x".repeat(35)}`;
      tier5Refs.push(ref);
      await hC5.contextEngine.noteViewItem(
        keyB,
        5,
        { ref, text: `ok${i}`, slice: "memory" },
        SESSION_B,
      );
    }
    const outC5 = await hC5.journal.noteSessionEvent(
      makeEnvelope({ sourceId: "t3f-c5", contextRequest: { reset: "restart" } }),
      { binding: extAuthB },
    );
    expect(outC5.recorded.ok).toBe(true);
    if (!outC5.recorded.ok || !outC5.recorded.value.contextDelivery) return;
    const ptrC5 = "pointer:omitted:6";
    expect(outC5.recorded.value.contextDelivery.items.map((i) => i.ref)).toEqual([
      tier5Refs[0],
      ptrC5,
    ]);
    expect(outC5.recorded.value.contextDelivery.items.map((i) => i.disclosure)).toEqual([
      "text",
      "text",
    ]);
    const expectedC5Payload = [`${tier5Refs[0]}: ok1`, `${ptrC5}: ${omittedPtrText(6)}`].join(
      "\n",
    );
    expect(outC5.recorded.value.readySlicePayloads).toEqual({ memory: expectedC5Payload });
    expect(outC5.recorded.value.contextDelivery.byteLength).toBe(133);
    expect(outC5.recorded.value.contextDelivery.byteLength).toBe(
      Buffer.byteLength(expectedC5Payload, "utf8"),
    );
    expect(outC5.recorded.value.contextDelivery.items[1]?.digest).toBe(
      sha256(omittedPtrText(6)),
    );
    expect(outC5.recorded.value.contextDelivery.overflow).toBeUndefined();
    expect(seenC5).toEqual([tier5Refs[0]]);

    // (c-d7) Withholding all seven decisions keeps B7 reference + pointer:decisions:6, 218 bytes.
    const hD7 = createHarness(
      {},
      {
        externalScreening: {
          denyList: createConfidentialityDenyListV1({
            version: "d7-t3f-ok",
            saltedTermHashes: [],
            deterministicPatterns: ["ok"],
            piiCategoryRules: ["secret-token"],
          }).value!,
        },
      },
      { viewMaxTokens: 85 },
    );
    for (let i = 1; i <= 7; i += 1) {
      await hD7.contextEngine.noteDecision(keyB, `ok${i}`, SESSION_B);
    }
    const qD7 = await hD7.contextEngine.prepareQuery(keyA);
    const qidD7 = qD7.queryId;
    const rD77 = `decision:${qidD7}:${sha256("ok7").slice(7, 15)}:7`;
    const outD7 = await hD7.journal.noteSessionEvent(
      makeEnvelope({ sourceId: "t3f-c-d7", contextRequest: { reset: "restart" } }),
      { binding: extAuthB },
    );
    expect(outD7.recorded.ok).toBe(true);
    if (!outD7.recorded.ok || !outD7.recorded.value.contextDelivery) return;
    const ptrD7 = "pointer:decisions:6";
    expect(outD7.recorded.value.contextDelivery.items.map((i) => i.ref)).toEqual([rD77, ptrD7]);
    expect(outD7.recorded.value.contextDelivery.items.map((i) => i.disclosure)).toEqual([
      "reference",
      "text",
    ]);
    const expectedD7Payload =
      `${rD77}: [reference] (${sha256("ok7")})\n${ptrD7}: ${decisionPtrText(6)}`;
    expect(outD7.recorded.value.readySlicePayloads).toEqual({ memory: expectedD7Payload });
    expect(outD7.recorded.value.contextDelivery.byteLength).toBe(218);
    expect(outD7.recorded.value.contextDelivery.overflow).toBeUndefined();
  });

  it("t3h: all-reference pins give way to rest with pointer, no overflow", async () => {
    const orionRes = createConfidentialityDenyListV1({
      version: "d7-t3h-orion",
      saltedTermHashes: [],
      deterministicPatterns: ["ORION"],
      piiCategoryRules: ["secret-token"],
    });
    if (!orionRes.ok) return;
    const orionDeny = orionRes.value;
    const extAuthB = makeBinding({
      reader_model_ref: "anthropic:claude-sonnet-4",
      reader_is_local: false,
      reader_content_authorized: true,
      content_policy_digest: POLICY_DIGEST,
    });
    const keyA: SessionContextEngineKeyV1 = {
      tenantId: TENANT_ID,
      workspaceId: WORKSPACE_ID,
      derivedWorktreeId: WORKTREE_ID,
      roleRef: "AGENTS",
      sessionId: SESSION_A,
    };
    const keyB: SessionContextEngineKeyV1 = { ...keyA, sessionId: SESSION_B };
    const h = createHarness(
      { journalPolicy: { journalEnabled: true, viewMaxTokens: 100 } },
      { externalScreening: { denyList: orionDeny } },
      { viewMaxTokens: 100 },
    );
    await h.contextEngine.notePinnedRequest(keyB, "ORION1");
    await h.contextEngine.notePinnedRequest(keyB, "ORION2");
    await h.contextEngine.notePinnedRequest(keyB, "ORION3");
    const q = await h.contextEngine.prepareQuery(keyA);
    const qid = q.queryId;
    const out = await h.journal.noteSessionEvent(
      makeEnvelope({ sourceId: "t3h-a", contextRequest: { reset: "restart" } }),
      { binding: extAuthB },
    );
    expect(out.recorded.ok).toBe(true);
    if (!out.recorded.ok || !out.recorded.value.contextDelivery) return;
    const pinRef = `pinned:${qid}:v2`;
    const ptr = "pointer:omitted:2";
    const omittedText = `${2} more items did not fit: search with \`session_context: "history"\``;
    const expectedTrack = `${pinRef}: [reference] (${sha256("ORION1")})`;
    const expectedMemory = `${ptr}: ${omittedText}`;
    expect(out.recorded.value.contextDelivery.items.map((i) => i.ref)).toEqual([pinRef, ptr]);
    expect(out.recorded.value.contextDelivery.items.map((i) => i.disclosure)).toEqual([
      "reference",
      "text",
    ]);
    expect(out.recorded.value.readySlicePayloads).toEqual({
      track: expectedTrack,
      memory: expectedMemory,
    });
    expect(out.recorded.value.contextDelivery.byteLength).toBe(204);
    expect(out.recorded.value.contextDelivery.byteLength).toBe(
      Buffer.byteLength(expectedTrack, "utf8") + Buffer.byteLength(expectedMemory, "utf8"),
    );
    expect(out.recorded.value.contextDelivery.items[1]?.digest).toBe(sha256(omittedText));
    expect(out.recorded.value.contextDelivery.overflow).toBeUndefined();
    void keyA;
    void keyB;
  });

  it("t10b: copying, JSON-copying and class ports carry facts by value", async () => {
    const orionRes = createConfidentialityDenyListV1({
      version: "d7-t10b-orion",
      saltedTermHashes: [],
      deterministicPatterns: ["ORION"],
      piiCategoryRules: ["secret-token"],
    });
    if (!orionRes.ok) return;
    const orionDeny = orionRes.value;
    const extAuthB = makeBinding({
      reader_model_ref: "anthropic:claude-sonnet-4",
      reader_is_local: false,
      reader_content_authorized: true,
      content_policy_digest: POLICY_DIGEST,
    });
    const keyA: SessionContextEngineKeyV1 = {
      tenantId: TENANT_ID,
      workspaceId: WORKSPACE_ID,
      derivedWorktreeId: WORKTREE_ID,
      roleRef: "AGENTS",
      sessionId: SESSION_A,
    };
    const keyB: SessionContextEngineKeyV1 = { ...keyA, sessionId: SESSION_B };
    const decisionPtr2 = (n: number): string =>
      `${n} more decisions in scope: search with \`session_context: "history"\``;
    // (a) 100-token policy, 8,000-token engine, copying and JSON-copying ports give 218 bytes.
    const mkCopyHarness = () =>
      createHarness(
        { journalPolicy: { journalEnabled: true, viewMaxTokens: 100 } },
        { externalScreening: { denyList: orionDeny } },
        { viewMaxTokens: 8000 },
      );
    for (const mode of ["copy", "json"] as const) {
      const h = mkCopyHarness();
      await h.contextEngine.noteDecision(keyB, "ORION1", SESSION_B);
      await h.contextEngine.noteDecision(keyB, "ORION2", SESSION_B);
      await h.contextEngine.noteDecision(keyB, "ORION3", SESSION_B);
      const q = await h.contextEngine.prepareQuery(keyA);
      const qid = q.queryId;
      const r3 = `decision:${qid}:${sha256("ORION3").slice(7, 15)}:3`;
      const ptr = "pointer:decisions:2";
      const expectedPayload = `${r3}: [reference] (${sha256("ORION3")})\n${ptr}: ${decisionPtr2(2)}`;
      const origRecord = h.front.recordSessionEvent.bind(h.front);
      (h.front as { recordSessionEvent: typeof origRecord }).recordSessionEvent = async (env) => {
        const r = await origRecord(env);
        if (!r.ok) return r;
        if (mode === "copy") return { ok: true as const, value: { ...r.value } };
        return { ok: true as const, value: JSON.parse(JSON.stringify(r.value)) };
      };
      const out = await h.journal.noteSessionEvent(
        makeEnvelope({ sourceId: `t10b-a-${mode}`, contextRequest: { reset: "restart" } }),
        { binding: extAuthB },
      );
      expect(out.recorded.ok).toBe(true);
      if (!out.recorded.ok || !out.recorded.value.contextDelivery) return;
      expect(out.recorded.value.contextDelivery.items.map((i) => i.ref)).toEqual([r3, ptr]);
      expect(out.recorded.value.readySlicePayloads).toEqual({ memory: expectedPayload });
      expect(out.recorded.value.contextDelivery.byteLength).toBe(218);
      expect(out.recorded.value.contextDelivery.items[1]?.digest).toBe(
        sha256(decisionPtr2(2)),
      );
      expect(out.recorded.value.contextDelivery.overflow).toBeUndefined();
    }
    // (b) Class ports, forwarding then copying, with and without explicit engine.
    for (const withEngine of [true, false] as const) {
      for (const copy of [false, true] as const) {
        const h = createHarness(
          {},
          { externalScreening: { denyList: orionDeny } },
          { viewMaxTokens: 8000 },
        );
        const ownText = "own-session contact alice@example.com";
        await h.contextEngine.noteDecision(keyA, ownText, SESSION_A);
        await h.contextEngine.noteDecision(keyB, "ok1", SESSION_B);
        const q = await h.contextEngine.prepareQuery(keyA);
        const qid = q.queryId;
        const rOwn = `decision:${qid}:${sha256(ownText).slice(7, 15)}:1`;
        const rOk1 = `decision:${qid}:${sha256("ok1").slice(7, 15)}:2`;
        class ClassWrappedIngestPort implements EngramSessionIngestFrontPort {
          readonly version = 1 as const;
          constructor(private readonly inner: EngramSessionIngestFrontPort) {}
          async recordSessionEvent(envelope: RawSessionEventEnvelope) {
            const r = await this.inner.recordSessionEvent(envelope);
            if (!r.ok) return r;
            if (!copy) return r;
            return { ok: true as const, value: JSON.parse(JSON.stringify(r.value)) };
          }
          recordExtraction(batch: Parameters<EngramSessionIngestFrontPort["recordExtraction"]>[0]) {
            return this.inner.recordExtraction(batch);
          }
        }
        const port = createEngramSessionJournalPort({
          ingest: new ClassWrappedIngestPort(h.front),
          ...(withEngine ? { contextEngine: h.contextEngine } : {}),
          externalScreening: { denyList: orionDeny },
        });
        const out = await port.noteSessionEvent(
          makeEnvelope({
            sourceId: `t10b-b-${withEngine ? "eng" : "facts"}-${copy ? "copy" : "fwd"}`,
            contextRequest: { reset: "restart" },
          }),
          { binding: extAuthB },
        );
        expect(out.recorded.ok).toBe(true);
        if (!out.recorded.ok || !out.recorded.value.contextDelivery) return;
        expect(out.recorded.value.contextDelivery.items.map((i) => i.ref)).toEqual([rOk1, rOwn]);
        expect(out.recorded.value.contextDelivery.items.map((i) => i.disclosure)).toEqual([
          "text",
          "text",
        ]);
        const expectedPayload = [`${rOk1}: ok1`, `${rOwn}: ${ownText}`].join("\n");
        expect(out.recorded.value.readySlicePayloads).toEqual({ memory: expectedPayload });
        expect(out.recorded.value.contextDelivery.byteLength).toBe(129);
      }
    }
  });

  it("t3g: producer attestation, slot-50 own text, rules verbatim, unattested counting", async () => {
    const orionRes = createConfidentialityDenyListV1({
      version: "d7-t3g-orion",
      saltedTermHashes: [],
      deterministicPatterns: ["ORION"],
      piiCategoryRules: ["secret-token"],
    });
    const cleanRes = createConfidentialityDenyListV1({
      version: "d7-t3g-clean",
      saltedTermHashes: [],
      deterministicPatterns: [],
      piiCategoryRules: ["secret-token"],
    });
    if (!orionRes.ok || !cleanRes.ok) return;
    const orionDeny = orionRes.value;
    const cleanDeny = cleanRes.value;
    const extAuthA = makeBinding({
      reader_model_ref: "anthropic:claude-sonnet-4",
      reader_is_local: false,
      reader_content_authorized: true,
      content_policy_digest: POLICY_DIGEST,
    });
    const keyA: SessionContextEngineKeyV1 = {
      tenantId: TENANT_ID,
      workspaceId: WORKSPACE_ID,
      derivedWorktreeId: WORKTREE_ID,
      roleRef: "AGENTS",
      sessionId: SESSION_A,
    };
    const keyB: SessionContextEngineKeyV1 = { ...keyA, sessionId: SESSION_B };
    const getRawEventId = async (
      h: ReturnType<typeof createHarness>,
      sourceId: string,
      sessionId: string,
    ): Promise<string> => {
      const env = makeEnvelope({
        sourceId,
        sessionPseudoId: sessionId,
        payload: speechPayload(sessionId, 900),
      });
      const r = await h.front.recordSessionEvent(env);
      if (!r.ok) throw new Error("seed event failed");
      return r.value.eventRecordId;
    };
    // (a) P2: B Tier-5 cross-cited ORION is a reference.
    {
      const h = createHarness({}, { externalScreening: { denyList: orionDeny } });
      const rawA = await getRawEventId(h, "t3g-a-raw", SESSION_A);
      const probeText = "ORION cross cited secret";
      await h.contextEngine.noteViewItem(
        keyB,
        5,
        { ref: "rec_probe_p2", text: probeText, slice: "memory", sourceEventRecordIds: [rawA] },
        SESSION_B,
      );
      const out = await h.journal.noteSessionEvent(
        makeEnvelope({ sourceId: "t3g-a", contextRequest: { reset: "restart" } }),
        { binding: extAuthA },
      );
      expect(out.recorded.ok).toBe(true);
      if (!out.recorded.ok || !out.recorded.value.contextDelivery) return;
      const item = out.recorded.value.contextDelivery.items.find((i) => i.ref === "rec_probe_p2");
      expect(item?.disclosure).toBe("reference");
      const expectedLine = `rec_probe_p2: [reference] (${sha256(probeText)})`;
      expect(out.recorded.value.readySlicePayloads).toEqual({ memory: expectedLine });
    }
    // (b) Own cross-cited stays verbatim, no armor call.
    {
      const seen: string[] = [];
      const echoPolicy = {
        policyVersion: "armor-v1",
        d7BlacklistVersion: cleanDeny.version,
        d7BlacklistDigest: cleanDeny.digestSha256,
      } as const;
      const h = createHarness(
        {},
        {
          externalScreening: {
            denyList: cleanDeny,
            expectedPolicy: echoPolicy,
            armorText: (input) => {
              seen.push(input.ref);
              const bundle = mintArmorBundle({
                text: input.text,
                sourceRecordDigest: input.digest,
                authorizationReceiptDigest: POLICY_DIGEST,
                denyList: cleanDeny,
              });
              return { ok: true, value: { verdict: "allow", text: input.text, ...bundle } };
            },
          },
        },
      );
      const rawB = await getRawEventId(h, "t3g-b-raw", SESSION_B);
      const rawA = await getRawEventId(h, "t3g-b-raw2", SESSION_A);
      const ownText = "own contact alice@example.com";
      await h.contextEngine.noteViewItem(
        keyA,
        5,
        { ref: "rec_own_b", text: ownText, slice: "memory", sourceEventRecordIds: [rawB] },
        SESSION_A,
      );
      const out1 = await h.journal.noteSessionEvent(
        makeEnvelope({ sourceId: "t3g-b1", contextRequest: { reset: "restart" } }),
        { binding: extAuthA },
      );
      expect(out1.recorded.ok).toBe(true);
      if (!out1.recorded.ok || !out1.recorded.value.contextDelivery) return;
      expect(
        out1.recorded.value.contextDelivery.items.find((i) => i.ref === "rec_own_b")?.disclosure,
      ).toBe("text");
      expect(out1.recorded.value.readySlicePayloads?.memory).toContain(`rec_own_b: ${ownText}`);
      await h.contextEngine.noteViewItem(
        keyA,
        5,
        {
          ref: "rec_own_b2",
          text: ownText,
          slice: "memory",
          sourceEventRecordIds: [rawB, rawA],
        },
        SESSION_A,
      );
      seen.length = 0;
      const out2 = await h.journal.noteSessionEvent(
        makeEnvelope({ sourceId: "t3g-b2", contextRequest: { reset: "restart" } }),
        { binding: extAuthA },
      );
      expect(out2.recorded.ok).toBe(true);
      if (!out2.recorded.ok || !out2.recorded.value.contextDelivery) return;
      expect(
        out2.recorded.value.contextDelivery.items.find((i) => i.ref === "rec_own_b2")?.disclosure,
      ).toBe("text");
      expect(seen.filter((r) => r === "rec_own_b" || r === "rec_own_b2")).toEqual([]);
    }
    // (c) P3: 49 fillers, own at slot 50 stays text.
    {
      const h = createHarness({}, { externalScreening: { denyList: orionDeny } });
      for (let i = 1; i <= 49; i += 1) {
        await h.contextEngine.noteViewItem(
          keyB,
          5,
          { ref: `rec_fill_${String(i).padStart(2, "0")}`, text: `filler ${i}`, slice: "memory" },
          SESSION_B,
        );
      }
      const ownText = "own contact alice@example.com";
      await h.contextEngine.noteViewItem(
        keyA,
        5,
        { ref: "rec_own_50", text: ownText, slice: "memory" },
        SESSION_A,
      );
      const out = await h.journal.noteSessionEvent(
        makeEnvelope({ sourceId: "t3g-c", contextRequest: { reset: "restart" } }),
        { binding: extAuthA },
      );
      expect(out.recorded.ok).toBe(true);
      if (!out.recorded.ok || !out.recorded.value.contextDelivery) return;
      expect(
        out.recorded.value.contextDelivery.items.find((i) => i.ref === "rec_own_50")?.disclosure,
      ).toBe("text");
    }
    // (d) Rules reach both readers verbatim.
    {
      const ruleLine = "rule:r1: Never print ORION keys";
      const h = createHarness(
        {},
        { externalScreening: { denyList: orionDeny } },
        {
          rulesProvider: () => [
            { ref: "rule:r1", text: "Never print ORION keys", slice: "rules" as const },
          ],
        },
      );
      const outAuth = await h.journal.noteSessionEvent(
        makeEnvelope({ sourceId: "t3g-d-auth", contextRequest: { reset: "restart" } }),
        { binding: extAuthA },
      );
      expect(outAuth.recorded.ok).toBe(true);
      if (!outAuth.recorded.ok) return;
      expect(
        outAuth.recorded.value.readySlicePayloads?.rules ?? outAuth.recorded.value.readySlicePayloads,
      ).toBeDefined();
      const unauthB = makeBinding({
        reader_model_ref: "anthropic:claude-sonnet-4",
        reader_is_local: false,
        reader_content_authorized: false,
      });
      const outUnauth = await h.journal.noteSessionEvent(
        makeEnvelope({ sourceId: "t3g-d-unauth", contextRequest: { reset: "restart" } }),
        { binding: unauthB },
      );
      expect(outUnauth.recorded.ok).toBe(true);
      if (!outUnauth.recorded.ok) return;
      expect(outAuth.recorded.value.readySlicePayloads).toEqual({ rules: ruleLine });
      expect(outUnauth.recorded.value.readySlicePayloads).toEqual({ rules: ruleLine });
    }
  });

  it("t3g2: unattested counting, forged pointers, fake pins, store doubles", async () => {
    const orionRes = createConfidentialityDenyListV1({
      version: "d7-t3g2-orion",
      saltedTermHashes: [],
      deterministicPatterns: ["ORION"],
      piiCategoryRules: ["secret-token"],
    });
    const cleanRes = createConfidentialityDenyListV1({
      version: "d7-t3g2-clean",
      saltedTermHashes: [],
      deterministicPatterns: [],
      piiCategoryRules: ["secret-token"],
    });
    if (!orionRes.ok || !cleanRes.ok) return;
    const orionDeny = orionRes.value;
    const cleanDeny = cleanRes.value;
    const extAuthA = makeBinding({
      reader_model_ref: "anthropic:claude-sonnet-4",
      reader_is_local: false,
      reader_content_authorized: true,
      content_policy_digest: POLICY_DIGEST,
    });
    const keyA: SessionContextEngineKeyV1 = {
      tenantId: TENANT_ID,
      workspaceId: WORKSPACE_ID,
      derivedWorktreeId: WORKTREE_ID,
      roleRef: "AGENTS",
      sessionId: SESSION_A,
    };
    const keyB: SessionContextEngineKeyV1 = { ...keyA, sessionId: SESSION_B };
    const decisionPtr = (n: number): string =>
      `${n} more decisions in scope: search with \`session_context: "history"\``;
    const omittedPtr = (n: number): string =>
      `${n} more items did not fit: search with \`session_context: "history"\``;
    // (e) Unattested: 85 tokens, 42-byte refs. rec_01 text + pointer:7, 133 bytes.
    {
      const seen: string[] = [];
      const echoPolicy = {
        policyVersion: "armor-v1",
        d7BlacklistVersion: cleanDeny.version,
        d7BlacklistDigest: cleanDeny.digestSha256,
      } as const;
      const h = createHarness(
        {},
        {
          externalScreening: {
            denyList: cleanDeny,
            expectedPolicy: echoPolicy,
            armorText: (input) => {
              seen.push(input.ref);
              const bundle = mintArmorBundle({
                text: input.text,
                sourceRecordDigest: input.digest,
                authorizationReceiptDigest: POLICY_DIGEST,
                denyList: cleanDeny,
              });
              return { ok: true, value: { verdict: "allow", text: input.text, ...bundle } };
            },
          },
        },
        { viewMaxTokens: 85 },
      );
      const refs: string[] = [];
      for (let i = 1; i <= 8; i += 1) {
        const ref = `rec_${String(i).padStart(2, "0")}_${"x".repeat(35)}`;
        refs.push(ref);
      }
      await h.contextEngine.noteViewItem(
        keyB,
        5,
        { ref: refs[0]!, text: "ok1", slice: "memory" },
        SESSION_B,
      );
      await h.contextEngine.noteViewItem(
        keyA,
        5,
        { ref: refs[1]!, text: "own contact alice@example.com", slice: "memory" },
        SESSION_A,
      );
      for (let i = 3; i <= 8; i += 1) {
        await h.contextEngine.noteViewItem(
          keyB,
          5,
          { ref: refs[i - 1]!, text: `ok${i}`, slice: "memory" },
          SESSION_B,
        );
      }
      const out = await h.journal.noteSessionEvent(
        makeEnvelope({ sourceId: "t3g-e", contextRequest: { reset: "restart" } }),
        { binding: extAuthA },
      );
      expect(out.recorded.ok).toBe(true);
      if (!out.recorded.ok || !out.recorded.value.contextDelivery) return;
      const ptr = "pointer:omitted:7";
      expect(out.recorded.value.contextDelivery.items.map((i) => i.ref)).toEqual([refs[0], ptr]);
      expect(out.recorded.value.contextDelivery.items.map((i) => i.disclosure)).toEqual([
        "text",
        "text",
      ]);
      const expectedPayload = [`${refs[0]}: ok1`, `${ptr}: ${omittedPtr(7)}`].join("\n");
      expect(out.recorded.value.readySlicePayloads).toEqual({ memory: expectedPayload });
      expect(out.recorded.value.contextDelivery.byteLength).toBe(133);
      expect(out.recorded.value.contextDelivery.items[1]?.digest).toBe(sha256(omittedPtr(7)));
      expect(out.recorded.value.contextDelivery.overflow).toBeUndefined();
      expect(seen).toEqual([refs[0]]);
    }
    // (f) P6 + W22: forged pointers become references, genuine counts unchanged.
    {
      const h = createHarness({}, { externalScreening: { denyList: orionDeny } });
      const forgedDecBody = "ORION forged pointer body";
      await h.contextEngine.noteViewItem(
        keyB,
        5,
        { ref: "pointer:decisions:99", text: forgedDecBody, slice: "memory" },
        SESSION_B,
      );
      const canonOm7 = omittedPtr(7);
      await h.contextEngine.noteViewItem(
        keyB,
        5,
        { ref: "pointer:omitted:7", text: canonOm7, slice: "memory" },
        SESSION_B,
      );
      await h.contextEngine.noteViewItem(
        keyB,
        5,
        { ref: "pointer:decisions:0", text: "ORION zero", slice: "memory" },
        SESSION_B,
      );
      const out = await h.journal.noteSessionEvent(
        makeEnvelope({ sourceId: "t3g-f", contextRequest: { reset: "restart" } }),
        { binding: extAuthA },
      );
      expect(out.recorded.ok).toBe(true);
      if (!out.recorded.ok || !out.recorded.value.contextDelivery) return;
      const byRef = new Map(out.recorded.value.contextDelivery.items.map((i) => [i.ref, i]));
      const dec99 = byRef.get("pointer:decisions:99");
      expect(dec99?.disclosure).toBe("reference");
      expect(out.recorded.value.readySlicePayloads?.memory).toContain(
        `pointer:decisions:99: [reference] (${sha256(forgedDecBody)})`,
      );
      expect(out.recorded.value.readySlicePayloads?.memory).not.toContain("99 more decisions");
      const om7 = byRef.get("pointer:omitted:7");
      expect(om7?.disclosure).toBe("reference");
      const zero = byRef.get("pointer:decisions:0");
      expect(zero?.disclosure).toBe("reference");
    }
    // (f2) r4 MINOR 1: a foreign pointer ref with an invalid count or another kind is never screened text.
    {
      const seen: string[] = [];
      const echoPolicy = {
        policyVersion: "armor-v1",
        d7BlacklistVersion: cleanDeny.version,
        d7BlacklistDigest: cleanDeny.digestSha256,
      } as const;
      const h = createHarness(
        {},
        {
          externalScreening: {
            denyList: cleanDeny,
            expectedPolicy: echoPolicy,
            armorText: (input) => {
              seen.push(input.ref);
              const bundle = mintArmorBundle({
                text: input.text,
                sourceRecordDigest: input.digest,
                authorizationReceiptDigest: POLICY_DIGEST,
                denyList: cleanDeny,
              });
              return { ok: true, value: { verdict: "allow", text: input.text, ...bundle } };
            },
          },
        },
      );
      const forged = [
        ["pointer:decisions:0", "clean forged zero body"],
        ["pointer:omitted:007", omittedPtr(7)],
        ["pointer:other:1", "clean other pointer body"],
      ] as const;
      for (const [ref, text] of forged) {
        await h.contextEngine.noteViewItem(keyB, 5, { ref, text, slice: "memory" }, SESSION_B);
      }
      const ownZero = "own zero contact alice@example.com";
      await h.contextEngine.noteViewItem(
        keyA,
        5,
        { ref: "pointer:omitted:0", text: ownZero, slice: "memory" },
        SESSION_A,
      );
      await h.contextEngine.noteViewItem(
        keyB,
        5,
        { ref: "rec_f2_ok", text: "ok1", slice: "memory" },
        SESSION_B,
      );
      const out = await h.journal.noteSessionEvent(
        makeEnvelope({ sourceId: "t3g-f2", contextRequest: { reset: "restart" } }),
        { binding: extAuthA },
      );
      expect(out.recorded.ok).toBe(true);
      if (!out.recorded.ok || !out.recorded.value.contextDelivery) return;
      expect(out.recorded.value.contextDelivery.items.map((i) => i.ref)).toEqual([
        "pointer:decisions:0",
        "pointer:omitted:007",
        "pointer:other:1",
        "pointer:omitted:0",
        "rec_f2_ok",
      ]);
      expect(out.recorded.value.contextDelivery.items.map((i) => i.disclosure)).toEqual([
        "reference",
        "reference",
        "reference",
        "text",
        "text",
      ]);
      const expectedPayload = [
        ...forged.map(([ref, text]) => `${ref}: [reference] (${sha256(text)})`),
        `pointer:omitted:0: ${ownZero}`,
        "rec_f2_ok: ok1",
      ].join("\n");
      expect(out.recorded.value.readySlicePayloads).toEqual({ memory: expectedPayload });
      expect(out.recorded.value.contextDelivery.byteLength).toBe(385);
      expect(seen).toEqual(["rec_f2_ok"]);
    }
    // (f3) X08, X10, X11: an own-session forged pointer stays ordinary own text (D5 body, digest, first).
    {
      const ownForged = async (
        sourceId: string,
        entries: readonly { readonly ref: string; readonly text: string; readonly digest?: Sha256Digest }[],
      ) => {
        const h = createHarness({}, { externalScreening: { denyList: orionDeny } });
        for (const entry of entries) {
          await h.contextEngine.noteViewItem(keyA, 5, { ...entry, slice: "memory" }, SESSION_A);
        }
        const out = await h.journal.noteSessionEvent(
          makeEnvelope({ sourceId, contextRequest: { reset: "restart" } }),
          { binding: extAuthA },
        );
        if (!out.recorded.ok || !out.recorded.value.contextDelivery) throw new Error(`${sourceId} failed`);
        return {
          items: out.recorded.value.contextDelivery.items.map((i) => [i.ref, i.digest, i.disclosure]),
          payloads: out.recorded.value.readySlicePayloads,
          byteLength: out.recorded.value.contextDelivery.byteLength,
        };
      };
      const ownBody = "own note alice@example.com";
      expect(await ownForged("t3g-f3-body", [{ ref: "pointer:decisions:5", text: ownBody }])).toEqual({
        items: [["pointer:decisions:5", sha256(ownBody), "text"]],
        payloads: { memory: `pointer:decisions:5: ${ownBody}` },
        byteLength: 47,
      });
      expect(
        await ownForged("t3g-f3-digest", [
          { ref: "pointer:omitted:7", text: omittedPtr(7), digest: OTHER_DIGEST },
        ]),
      ).toEqual({
        items: [["pointer:omitted:7", OTHER_DIGEST, "text"]],
        payloads: { memory: `pointer:omitted:7: ${omittedPtr(7)}` },
        byteLength: 85,
      });
      expect(
        await ownForged("t3g-f3-first-omitted", [
          { ref: "pointer:omitted:3", text: omittedPtr(3) },
          { ref: "pointer:omitted:4", text: omittedPtr(4) },
        ]),
      ).toEqual({
        items: [
          ["pointer:omitted:4", sha256(omittedPtr(4)), "text"],
          ["pointer:omitted:3", sha256(omittedPtr(3)), "text"],
        ],
        payloads: { memory: `pointer:omitted:4: ${omittedPtr(4)}\npointer:omitted:3: ${omittedPtr(3)}` },
        byteLength: 171,
      });
      expect(
        await ownForged("t3g-f3-first-decisions", [
          { ref: "pointer:decisions:3", text: decisionPtr(3) },
          { ref: "pointer:decisions:4", text: decisionPtr(4) },
        ]),
      ).toEqual({
        items: [
          ["pointer:decisions:3", sha256(decisionPtr(3)), "text"],
          ["pointer:decisions:4", sha256(decisionPtr(4)), "text"],
        ],
        payloads: {
          memory: `pointer:decisions:3: ${decisionPtr(3)}\npointer:decisions:4: ${decisionPtr(4)}`,
        },
        byteLength: 177,
      });
    }
    // (g) W10: fake pin named like a pin is a reference.
    {
      const h = createHarness({}, { externalScreening: { denyList: orionDeny } });
      await h.contextEngine.noteSessionEvent(keyA);
      const q = await h.contextEngine.prepareQuery(keyA);
      const qid = q.queryId;
      await h.contextEngine.noteDecision(keyB, "ok1", SESSION_B);
      const fakePinRef = `pinned:${qid}:v1`;
      await h.contextEngine.noteViewItem(
        keyB,
        5,
        { ref: fakePinRef, text: "ORION named like a pin", slice: "memory" },
        SESSION_B,
      );
      const out = await h.journal.noteSessionEvent(
        makeEnvelope({ sourceId: "t3g-g", contextRequest: { reset: "restart" } }),
        { binding: extAuthA },
      );
      expect(out.recorded.ok).toBe(true);
      if (!out.recorded.ok || !out.recorded.value.contextDelivery) return;
      const decRef = `decision:${qid}:${sha256("ok1").slice(7, 15)}:1`;
      const fakeLine = `${fakePinRef}: [reference] (${sha256("ORION named like a pin")})`;
      expect(out.recorded.value.contextDelivery.items.map((i) => i.ref)).toEqual([decRef, fakePinRef]);
      expect(out.recorded.value.contextDelivery.items.map((i) => i.disclosure)).toEqual([
        "text",
        "reference",
      ]);
      expect(out.recorded.value.readySlicePayloads).toEqual({ memory: `${decRef}: ok1\n${fakeLine}` });
      expect(out.recorded.value.contextDelivery.byteLength).toBe(167);
    }
    // (g2) X12: under 100 tokens the fake pin gives way like a rest item, never as Tier 1.
    {
      const h = createHarness(
        { journalPolicy: { journalEnabled: true, viewMaxTokens: 100 } },
        { externalScreening: { denyList: orionDeny } },
        { viewMaxTokens: 100 },
      );
      await h.contextEngine.noteSessionEvent(keyA);
      const q = await h.contextEngine.prepareQuery(keyA);
      const longText = "k".repeat(160);
      await h.contextEngine.noteDecision(keyB, longText, SESSION_B);
      const fakePinRef = `pinned:${q.queryId}:v1`;
      await h.contextEngine.noteViewItem(
        keyB,
        5,
        { ref: fakePinRef, text: "ORION named like a pin", slice: "memory" },
        SESSION_B,
      );
      const out = await h.journal.noteSessionEvent(
        makeEnvelope({ sourceId: "t3g-g2", contextRequest: { reset: "restart" } }),
        { binding: extAuthA },
      );
      expect(out.recorded.ok).toBe(true);
      if (!out.recorded.ok || !out.recorded.value.contextDelivery) return;
      const decRef = `decision:${q.queryId}:${sha256(longText).slice(7, 15)}:1`;
      const ptr = "pointer:omitted:1";
      expect(out.recorded.value.contextDelivery.items.map((i) => i.ref)).toEqual([decRef, ptr]);
      expect(out.recorded.value.contextDelivery.items.map((i) => i.disclosure)).toEqual(["text", "text"]);
      expect(out.recorded.value.readySlicePayloads).toEqual({
        memory: `${decRef}: ${longText}\n${ptr}: ${omittedPtr(1)}`,
      });
      expect(out.recorded.value.contextDelivery.byteLength).toBe(290);
      expect(out.recorded.value.contextDelivery.overflow).toBeUndefined();
    }
    // (h) W09/W21: store double past watermark or other tenant counts own as omitted.
    for (const mode of ["future", "tenant"] as const) {
      const echoPolicyH = {
        policyVersion: "armor-v1",
        d7BlacklistVersion: cleanDeny.version,
        d7BlacklistDigest: cleanDeny.digestSha256,
      } as const;
      const seenHArmor: string[] = [];
      const base = createHarness(
        {},
        {
          externalScreening: {
            denyList: cleanDeny,
            expectedPolicy: echoPolicyH,
            armorText: (input) => {
              seenHArmor.push(input.ref);
              const bundle = mintArmorBundle({
                text: input.text,
                sourceRecordDigest: input.digest,
                authorizationReceiptDigest: POLICY_DIGEST,
                denyList: cleanDeny,
              });
              return { ok: true, value: { verdict: "allow", text: input.text, ...bundle } };
            },
          },
        },
        { viewMaxTokens: 100 },
      );
      const ownText = "own-session contact alice@example.com";
      await base.contextEngine.noteDecision(keyA, ownText, SESSION_A);
      await base.contextEngine.noteDecision(keyB, "ok1", SESSION_B);
      await base.contextEngine.noteDecision(keyB, "ok2", SESSION_B);
      await base.contextEngine.noteDecision(keyB, "ok3", SESSION_B);
      const q = await base.contextEngine.prepareQuery(keyA);
      const qid = q.queryId;
      const rOwn = `decision:${qid}:${sha256(ownText).slice(7, 15)}:1`;
      const rB1 = `decision:${qid}:${sha256("ok1").slice(7, 15)}:2`;
      const rB2 = `decision:${qid}:${sha256("ok2").slice(7, 15)}:3`;
      const rB3 = `decision:${qid}:${sha256("ok3").slice(7, 15)}:4`;
      const failKey = `sj1a:${rOwn}`;
      const realStore = base.store;
      const doubleStore: SessionFrontStoreV1 = {
        transact: async (scopeArg, apply) =>
          realStore.transact(scopeArg, async (tx) => {
            const wrapped = {
              ...tx,
              cursor: tx.cursor,
              readReplay: async (kind: "event", key: string) => {
                const found = await tx.readReplay(kind, key);
                if (key !== failKey || found === undefined || found.kind !== "event") {
                  return found;
                }
                if (mode === "future") {
                  return {
                    ...found,
                    receipt: { ...found.receipt, cursor: "999999999999" },
                  };
                }
                return found;
              },
              readEvent: async (id: string) => {
                const evt = await tx.readEvent(id);
                if (evt === undefined) return undefined;
                if (mode !== "tenant") return evt;
                const replayForId = await tx.readReplay("event", failKey);
                if (
                  replayForId !== undefined &&
                  replayForId.kind === "event" &&
                  replayForId.receipt.eventRecordId === id
                ) {
                  return {
                    ...evt,
                    scope: { tenantId: "tenant-other", workspaceId: evt.scope.workspaceId },
                  };
                }
                return evt;
              },
            };
            return apply(wrapped as never);
          }),
      };
      const seenDouble: string[] = [];
      const front2 = createEngramSessionIngestFront({
        store: doubleStore,
        clock: { now: () => Date.parse(NOW) },
        authorize: async () => ({ ok: true, value: { hasMemoryIdentity: true } }),
        getReadySlices: () => ({ readySlices: [] }),
        screenCandidate: () => ({ ok: true, value: "allow" }),
        journalPolicy: { journalEnabled: true, viewMaxTokens: 100 },
        contextEngine: base.contextEngine,
      });
      const journal2 = createEngramSessionJournalPort({
        ingest: front2,
        externalScreening: {
          denyList: cleanDeny,
          expectedPolicy: echoPolicyH,
          armorText: (input) => {
            seenDouble.push(input.ref);
            const bundle = mintArmorBundle({
              text: input.text,
              sourceRecordDigest: input.digest,
              authorizationReceiptDigest: POLICY_DIGEST,
              denyList: cleanDeny,
            });
            return { ok: true, value: { verdict: "allow", text: input.text, ...bundle } };
          },
        },
      });
      const out = await journal2.noteSessionEvent(
        makeEnvelope({ sourceId: `t3g-h-${mode}`, contextRequest: { reset: "restart" } }),
        { binding: extAuthA },
      );
      expect(out.recorded.ok).toBe(true);
      if (!out.recorded.ok || !out.recorded.value.contextDelivery) return;
      const refsOut = out.recorded.value.contextDelivery.items.map((i) => i.ref);
      expect(refsOut).toEqual([rB3, rB2, rB1, "pointer:decisions:1"]);
      expect(out.recorded.value.contextDelivery.items.map((i) => i.disclosure)).toEqual([
        "text",
        "text",
        "text",
        "text",
      ]);
      expect(out.recorded.value.contextDelivery.byteLength).toBe(232);
      expect(seenDouble).toEqual([rB3, rB2, rB1]);
      void rOwn;
      void seenHArmor;
    }
    void decisionPtr;
    void keyA;
    void keyB;
  });

  it("t3g-mutants: single-defect vectors kill W06-W08, W15", async () => {
    const orionRes = createConfidentialityDenyListV1({
      version: "d7-t3g-mut-orion",
      saltedTermHashes: [],
      deterministicPatterns: ["ORION"],
      piiCategoryRules: ["secret-token"],
    });
    const cleanRes = createConfidentialityDenyListV1({
      version: "d7-t3g-mut-clean",
      saltedTermHashes: [],
      deterministicPatterns: [],
      piiCategoryRules: ["secret-token"],
    });
    if (!orionRes.ok || !cleanRes.ok) return;
    const orionDeny = orionRes.value;
    const cleanDeny = cleanRes.value;
    const extAuthA = makeBinding({
      reader_model_ref: "anthropic:claude-sonnet-4",
      reader_is_local: false,
      reader_content_authorized: true,
      content_policy_digest: POLICY_DIGEST,
    });
    const keyA: SessionContextEngineKeyV1 = {
      tenantId: TENANT_ID,
      workspaceId: WORKSPACE_ID,
      derivedWorktreeId: WORKTREE_ID,
      roleRef: "AGENTS",
      sessionId: SESSION_A,
    };
    const keyB: SessionContextEngineKeyV1 = { ...keyA, sessionId: SESSION_B };
    const ownText = "own contact alice@example.com";
    // W06: own uncited at slot 1 is text.
    {
      const h = createHarness({}, { externalScreening: { denyList: orionDeny } });
      await h.contextEngine.noteViewItem(
        keyA,
        5,
        { ref: "rec_w06", text: ownText, slice: "memory" },
        SESSION_A,
      );
      const out = await h.journal.noteSessionEvent(
        makeEnvelope({ sourceId: "t3g-w06", contextRequest: { reset: "restart" } }),
        { binding: extAuthA },
      );
      expect(out.recorded.ok).toBe(true);
      if (!out.recorded.ok || !out.recorded.value.contextDelivery) return;
      expect(
        out.recorded.value.contextDelivery.items.find((i) => i.ref === "rec_w06")?.disclosure,
      ).toBe("text");
    }
    // W07: own citing real A event is text.
    {
      const h = createHarness({}, { externalScreening: { denyList: orionDeny } });
      const env = makeEnvelope({ sourceId: "t3g-w07-raw", sessionPseudoId: SESSION_A });
      const direct = await h.front.recordSessionEvent(env);
      expect(direct.ok).toBe(true);
      if (!direct.ok) return;
      await h.contextEngine.noteViewItem(
        keyA,
        5,
        { ref: "rec_w07", text: ownText, slice: "memory", sourceEventRecordIds: [direct.value.eventRecordId] },
        SESSION_A,
      );
      const out = await h.journal.noteSessionEvent(
        makeEnvelope({ sourceId: "t3g-w07", contextRequest: { reset: "restart" } }),
        { binding: extAuthA },
      );
      expect(out.recorded.ok).toBe(true);
      if (!out.recorded.ok || !out.recorded.value.contextDelivery) return;
      expect(
        out.recorded.value.contextDelivery.items.find((i) => i.ref === "rec_w07")?.disclosure,
      ).toBe("text");
    }
    // W08: B ORION mixed citing [A,B] is reference.
    {
      const h = createHarness({}, { externalScreening: { denyList: orionDeny } });
      const envA = makeEnvelope({ sourceId: "t3g-w08-a", sessionPseudoId: SESSION_A });
      const envB = makeEnvelope({ sourceId: "t3g-w08-b", sessionPseudoId: SESSION_B });
      const rA = await h.front.recordSessionEvent(envA);
      const rB = await h.front.recordSessionEvent(envB);
      expect(rA.ok && rB.ok).toBe(true);
      if (!rA.ok || !rB.ok) return;
      const mixedText = "ORION mixed";
      await h.contextEngine.noteViewItem(
        keyB,
        5,
        {
          ref: "rec_w08",
          text: mixedText,
          slice: "memory",
          sourceEventRecordIds: [rA.value.eventRecordId, rB.value.eventRecordId],
        },
        SESSION_B,
      );
      const out = await h.journal.noteSessionEvent(
        makeEnvelope({ sourceId: "t3g-w08", contextRequest: { reset: "restart" } }),
        { binding: extAuthA },
      );
      expect(out.recorded.ok).toBe(true);
      if (!out.recorded.ok || !out.recorded.value.contextDelivery) return;
      expect(
        out.recorded.value.contextDelivery.items.find((i) => i.ref === "rec_w08")?.disclosure,
      ).toBe("reference");
    }
    // W15: fitting pin tipped by references packs with pointer, no overflow.
    {
      const h = createHarness(
        { journalPolicy: { journalEnabled: true, viewMaxTokens: 100 } },
        { externalScreening: { denyList: orionDeny } },
        { viewMaxTokens: 100 },
      );
      await h.contextEngine.notePinnedRequest(keyA, "Keep retry limit at 5");
      await h.contextEngine.notePinnedRequest(keyB, "ORION1");
      await h.contextEngine.notePinnedRequest(keyB, "ORION2");
      await h.contextEngine.notePinnedRequest(keyB, "ORION3");
      const q = await h.contextEngine.prepareQuery(keyA);
      const qid = q.queryId;
      const out = await h.journal.noteSessionEvent(
        makeEnvelope({ sourceId: "t3g-w15", contextRequest: { reset: "restart" } }),
        { binding: extAuthA },
      );
      expect(out.recorded.ok).toBe(true);
      if (!out.recorded.ok || !out.recorded.value.contextDelivery) return;
      const refsOut = out.recorded.value.contextDelivery.items.map((i) => i.ref);
      expect(refsOut).toContain(`pinned:${qid}:v2`);
      expect(refsOut).toContain("pointer:omitted:2");
      expect(out.recorded.value.contextDelivery.byteLength).toBe(260);
      expect(out.recorded.value.contextDelivery.overflow).toBeUndefined();
      void cleanDeny;
    }
  });

  it(
    "t3e: external screening binds payload/source/policy digests, rejects stale/missing policy, " +
      "and never throws on getters or malformed reasons",
    async () => {
      const listV1 = createConfidentialityDenyListV1({
        version: "d7-v1",
        saltedTermHashes: [],
        deterministicPatterns: ["SECRET-V1"],
        piiCategoryRules: ["secret-token"],
      });
      const listV2 = createConfidentialityDenyListV1({
        version: "d7-v2-newer",
        saltedTermHashes: [],
        deterministicPatterns: ["SECRET-V2"],
        piiCategoryRules: ["secret-token"],
      });
      if (!listV1.ok || !listV2.ok) return;
      const denyV1 = listV1.value;
      const denyV2 = listV2.value;
      const extAuthB = makeBinding({
        reader_model_ref: "anthropic:claude-sonnet-4",
        reader_is_local: false,
        reader_content_authorized: true,
        content_policy_digest: POLICY_DIGEST,
      });
      const expectedV1 = {
        policyVersion: "armor-v1",
        d7BlacklistVersion: denyV1.version,
        d7BlacklistDigest: denyV1.digestSha256,
      } as const;
      const srcText = "clean input";
      const srcDigest = sha256(srcText);
      const otherPayloadBundle = mintArmorBundle({
        text: "different stamped payload",
        sourceRecordDigest: srcDigest,
        authorizationReceiptDigest: POLICY_DIGEST,
        denyList: denyV1,
      });

      // (2a-i) Unbound res.text with stale payloadDigest is withheld.
      expect(
        await screenDisclosedTextForExternalReader({
          ref: "rec_unbound_1",
          text: srcText,
          digest: srcDigest,
          slice: "memory",
          binding: extAuthB,
          screening: {
            denyList: denyV1,
            expectedPolicy: expectedV1,
            armorText: () => ({
              ok: true,
              value: { verdict: "allow", text: "UNBOUND PAYLOAD NEVER HASHED", ...otherPayloadBundle },
            }),
          },
        }),
      ).toEqual({
        ok: true,
        value: {
          disclosure: "reference",
          withheldReason: "withheld_pii_armor",
          matchedRules: ["pii-armor:payload-digest-mismatch"],
        },
      });

      // (2a-ii) Unbound res.text with payloadDigest omitted fails egress outputPayloadDigest binding.
      const { payloadDigest: _omitted, ...noPayloadDigestBundle } = otherPayloadBundle;
      expect(
        await screenDisclosedTextForExternalReader({
          ref: "rec_unbound_2",
          text: srcText,
          digest: srcDigest,
          slice: "memory",
          binding: extAuthB,
          screening: {
            denyList: denyV1,
            expectedPolicy: expectedV1,
            armorText: () => ({
              ok: true,
              value: { verdict: "allow", text: "UNBOUND NO PAYLOAD DIGEST", ...noPayloadDigestBundle },
            }),
          },
        }),
      ).toEqual({
        ok: true,
        value: {
          disclosure: "reference",
          withheldReason: "withheld_pii_armor",
          matchedRules: ["pii-armor:UNAUTHORIZED"],
        },
      });

      // (2a-iii) Stale sourceRecordDigest !== request.digest is withheld.
      const wrongSourceBundle = mintArmorBundle({
        text: "safe summary",
        sourceRecordDigest: OTHER_DIGEST,
        authorizationReceiptDigest: POLICY_DIGEST,
        denyList: denyV1,
      });
      expect(
        await screenDisclosedTextForExternalReader({
          ref: "rec_wrong_src",
          text: srcText,
          digest: srcDigest,
          slice: "memory",
          binding: extAuthB,
          screening: {
            denyList: denyV1,
            expectedPolicy: expectedV1,
            armorText: () => ({
              ok: true,
              value: { verdict: "allow", text: "safe summary", ...wrongSourceBundle },
            }),
          },
        }),
      ).toEqual({
        ok: true,
        value: {
          disclosure: "reference",
          withheldReason: "withheld_pii_armor",
          matchedRules: ["pii-armor:source-digest-mismatch"],
        },
      });

      // (2a-iv) authorizationReceiptDigest !== binding.content_policy_digest is withheld.
      const wrongPolicyAuthBundle = mintArmorBundle({
        text: "safe summary",
        sourceRecordDigest: srcDigest,
        authorizationReceiptDigest: OTHER_DIGEST,
        denyList: denyV1,
      });
      expect(
        await screenDisclosedTextForExternalReader({
          ref: "rec_wrong_auth",
          text: srcText,
          digest: srcDigest,
          slice: "memory",
          binding: extAuthB,
          screening: {
            denyList: denyV1,
            expectedPolicy: expectedV1,
            armorText: () => ({
              ok: true,
              value: { verdict: "allow", text: "safe summary", ...wrongPolicyAuthBundle },
            }),
          },
        }),
      ).toEqual({
        ok: true,
        value: {
          disclosure: "reference",
          withheldReason: "withheld_pii_armor",
          matchedRules: ["pii-armor:policy-digest-mismatch"],
        },
      });

      // (2a-v) Valid armor result with optional payloadDigest omitted still succeeds via computed sha256(res.text).
      const validNoPayloadDigest = mintArmorBundle({
        text: "computed digest summary",
        sourceRecordDigest: srcDigest,
        authorizationReceiptDigest: POLICY_DIGEST,
        denyList: denyV1,
      });
      const { payloadDigest: _dropPd, ...validOmittedPd } = validNoPayloadDigest;
      expect(
        await screenDisclosedTextForExternalReader({
          ref: "rec_computed_pd",
          text: srcText,
          digest: srcDigest,
          slice: "memory",
          binding: extAuthB,
          screening: {
            denyList: denyV1,
            expectedPolicy: expectedV1,
            armorText: () => ({
              ok: true,
              value: { verdict: "allow", text: "computed digest summary", ...validOmittedPd },
            }),
          },
        }),
      ).toEqual({
        ok: true,
        value: {
          disclosure: "text",
          text: "computed digest summary",
          piiArmorStamp: validNoPayloadDigest.stamp,
        },
      });

      // (2b) Stale expectedPolicy version or digest alongside newer denyList is refused INVALID_SCHEMA.
      expect(
        await screenDisclosedTextForExternalReader({
          ref: "rec_stale_ver",
          text: srcText,
          digest: srcDigest,
          slice: "memory",
          binding: extAuthB,
          screening: { denyList: denyV2, expectedPolicy: expectedV1 },
        }),
      ).toEqual(
        captureError(
          "INVALID_SCHEMA",
          "screenInput.screening.expectedPolicy.d7BlacklistVersion must match " +
            "screenInput.screening.denyList.version.",
        ),
      );
      expect(
        await screenDisclosedTextForExternalReader({
          ref: "rec_stale_dig",
          text: srcText,
          digest: srcDigest,
          slice: "memory",
          binding: extAuthB,
          screening: {
            denyList: denyV2,
            expectedPolicy: {
              policyVersion: "armor-v1",
              d7BlacklistVersion: denyV2.version,
              d7BlacklistDigest: denyV1.digestSha256,
            },
          },
        }),
      ).toEqual(
        captureError(
          "INVALID_SCHEMA",
          "screenInput.screening.expectedPolicy.d7BlacklistDigest must match " +
            "screenInput.screening.denyList.digestSha256.",
        ),
      );

      // (2c) armorText without expectedPolicy is refused INVALID_SCHEMA.
      expect(
        await screenDisclosedTextForExternalReader({
          ref: "rec_nopolicy",
          text: srcText,
          digest: srcDigest,
          slice: "memory",
          binding: extAuthB,
          screening: {
            denyList: denyV1,
            armorText: () => ({ ok: true, value: { verdict: "withheld" } }),
          } as unknown as SessionExternalTextScreenInputV1["screening"],
        }),
      ).toEqual(
        captureError(
          "INVALID_SCHEMA",
          "screenInput.screening.armorText requires screenInput.screening.expectedPolicy.",
        ),
      );

      // (2d) Throwing getters on rawOutcome.ok, value, stamp, and redactionReceipt never throw.
      let getterHits = 0;
      const throwingGetter = (key: string) =>
        Object.defineProperty({}, key, {
          enumerable: true,
          get() {
            getterHits += 1;
            throw new Error(`getter boom on ${key}`);
          },
        });
      const validBundle = mintArmorBundle({
        text: "safe summary",
        sourceRecordDigest: srcDigest,
        authorizationReceiptDigest: POLICY_DIGEST,
        denyList: denyV1,
      });
      const hostileReturns: readonly unknown[] = [
        throwingGetter("ok"),
        Object.defineProperty({ ok: true }, "value", {
          enumerable: true,
          get() {
            getterHits += 1;
            throw new Error("getter boom on value");
          },
        }),
        {
          ok: true,
          value: {
            verdict: "allow",
            text: "safe summary",
            ...validBundle,
            stamp: throwingGetter("policyVersion"),
          },
        },
        {
          ok: true,
          value: {
            verdict: "allow",
            text: "safe summary",
            ...validBundle,
            redactionReceipt: throwingGetter("sourceRecordDigest"),
          },
        },
        { ok: true, value: { verdict: "allow", text: "safe summary", ...validBundle, sourceScopeRef: 123 } },
        {
          ok: true,
          value: {
            verdict: "allow",
            text: "safe summary",
            ...validBundle,
            stamp: { ...validBundle.stamp, policyVersion: 123 },
          },
        },
        { ok: true, value: { verdict: "withheld" }, error: "unexpected" },
      ];
      for (const ret of hostileReturns) {
        expect(
          await screenDisclosedTextForExternalReader({
            ref: "rec_getter",
            text: srcText,
            digest: srcDigest,
            slice: "memory",
            binding: extAuthB,
            screening: {
              denyList: denyV1,
              expectedPolicy: expectedV1,
              armorText: () => ret as never,
            },
          }),
        ).toEqual({
          ok: true,
          value: {
            disclosure: "reference",
            withheldReason: "withheld_pii_armor",
            matchedRules: ["pii-armor:invalid-result"],
          },
        });
      }
      expect(getterHits).toBe(0);

      // (2e) Invalid withheld reasons (high/low surrogate, control char, NFD, >256 UTF-8 B) sanitize.
      const badReasons = [
        "bad\uD800reason",
        "bad\uDC00reason",
        "bad\nreason",
        "cafe\u0301",
        "é".repeat(129),
      ];
      for (const reason of badReasons) {
        expect(
          await screenDisclosedTextForExternalReader({
            ref: "rec_bad_reason",
            text: srcText,
            digest: srcDigest,
            slice: "memory",
            binding: extAuthB,
            screening: {
              denyList: denyV1,
              expectedPolicy: expectedV1,
              armorText: () => ({ ok: true, value: { verdict: "withheld", reason } }),
            },
          }),
        ).toEqual({
          ok: true,
          value: {
            disclosure: "reference",
            withheldReason: "withheld_pii_armor",
            matchedRules: ["pii-armor:withheld"],
          },
        });
      }
      const exact256Reason = "é".repeat(128);
      expect(
        await screenDisclosedTextForExternalReader({
          ref: "rec_ok_reason_256",
          text: srcText,
          digest: srcDigest,
          slice: "memory",
          binding: extAuthB,
          screening: {
            denyList: denyV1,
            expectedPolicy: expectedV1,
            armorText: () => ({ ok: true, value: { verdict: "withheld", reason: exact256Reason } }),
          },
        }),
      ).toEqual({
        ok: true,
        value: {
          disclosure: "reference",
          withheldReason: "withheld_pii_armor",
          matchedRules: [exact256Reason],
        },
      });
    },
  );

  it(
    "t5: an envelope and a binding that disagree on tenant, workspace, worktree, session or " +
      "mandate digest are refused UNAUTHORIZED, and nothing is recorded",
    async () => {
      const unassignedBinding = makeBinding({ role_ref: undefined, mandate_digest: undefined });
      const roleNullBinding = makeBinding({ role_ref: undefined, mandate_digest: MANDATE_DIGEST });
      const msg = (f: string) => `Envelope and binding disagree on ${f}.`;
      const disagreements: ReadonlyArray<
        readonly [string, RawSessionEventEnvelope, SessionContextBindingV1, string]
      > = [
        ["tenant b", makeEnvelope({ sourceId: "t5-1" }), makeBinding({ tenant_id: "t-other" }), msg("tenant")],
        ["tenant e", makeEnvelope({ sourceId: "t5-2", tenantId: "t-other" }), makeBinding(), msg("tenant")],
        ["ws b", makeEnvelope({ sourceId: "t5-3" }), makeBinding({ workspace_id: "w-other" }), msg("workspace")],
        ["ws e", makeEnvelope({ sourceId: "t5-4", workspaceId: "w-other" }), makeBinding(), msg("workspace")],
        [
          "wt b",
          makeEnvelope({ sourceId: "t5-5" }),
          makeBinding({ derived_worktree_id: OTHER_WORKTREE_ID }),
          msg("worktree"),
        ],
        [
          "wt e",
          makeEnvelope({ sourceId: "t5-6", derivedWorktreeId: OTHER_WORKTREE_ID }),
          makeBinding(),
          msg("worktree"),
        ],
        ["sess b", makeEnvelope({ sourceId: "t5-7" }), makeBinding({ session_pseudo_id: SESSION_B }), msg("session")],
        ["sess e", makeEnvelope({ sourceId: "t5-8", sessionPseudoId: SESSION_B }), makeBinding(), msg("session")],
        [
          "dig diff",
          makeEnvelope({ sourceId: "t5-9" }),
          makeBinding({ mandate_digest: OTHER_DIGEST }),
          msg("mandate digest"),
        ],
        ["dig miss", makeEnvelope({ sourceId: "t5-10" }), unassignedBinding, msg("mandate digest")],
        ["dig extra", makeEnvelope({ sourceId: "t5-11", mandateRef: null }), makeBinding(), msg("mandate digest")],
        [
          "role diff",
          makeEnvelope({ sourceId: "t5-12", mandateRef: makeMandate("PRINCIPAL") }),
          makeBinding({ role_ref: "AGENTS" }),
          msg("mandate role"),
        ],
        ["role miss", makeEnvelope({ sourceId: "t5-13" }), roleNullBinding, msg("mandate role")],
        [
          "role extra",
          makeEnvelope({ sourceId: "t5-14", mandateRef: makeMandate(null) }),
          makeBinding(),
          msg("mandate role"),
        ],
      ];

      const h = createHarness();
      for (const [label, env, binding, message] of disagreements) {
        expect(await h.journal.noteSessionEvent(env, { binding }), label).toEqual({
          recorded: captureError("UNAUTHORIZED", message),
        });
      }
      expect(h.commits.length).toBe(0);
      expect(h.getSliceCalls()).toBe(0);

      // Positive symmetric controls: unassigned D16 & role:null mandate both record exact Spec 1 results.
      const hDirect = createHarness();
      const envD16 = makeEnvelope({ sourceId: "t5-ok-d16", mandateRef: null });
      const envRoleNull = makeEnvelope({ sourceId: "t5-ok-rolenull", mandateRef: makeMandate(null) });
      expect(await h.journal.noteSessionEvent(envD16, { binding: unassignedBinding })).toEqual({
        recorded: await hDirect.front.recordSessionEvent(envD16),
      });
      expect(await h.journal.noteSessionEvent(envRoleNull, { binding: roleNullBinding })).toEqual({
        recorded: await hDirect.front.recordSessionEvent(envRoleNull),
      });

      // Symmetric session guard on decideSessionDisclosure (both directions).
      for (const [curr, bSess] of [
        [SESSION_A, SESSION_B],
        [SESSION_B, SESSION_A],
      ] as const) {
        expect(
          decideSessionDisclosure({
            transport: "mcp_search",
            currentSessionPseudoId: curr,
            binding: makeBinding({ session_pseudo_id: bSess }),
          }),
        ).toEqual(
          captureError(
            "UNAUTHORIZED",
            "disclosureInput.binding.session_pseudo_id disagrees with currentSessionPseudoId.",
          ),
        );
      }
    },
  );

  it("t8: closed binding and disclosure schemas enforce exact values, UTF-8 bounds, and 4-form inputs", () => {
    const baseB = makeBinding();
    const withPolicyB = makeBinding({
      reader_model_ref: "anthropic:claude-sonnet-4",
      content_policy_digest: POLICY_DIGEST,
    });

    // Exact full-value assertions (never bare .ok) including content_policy_digest & null-prototype.
    expect(validateSessionContextBinding(baseB)).toStrictEqual({ ok: true, value: baseB });
    expect(validateSessionContextBinding(withPolicyB)).toStrictEqual({
      ok: true,
      value: withPolicyB,
    });
    expect(validateSessionContextBinding(Object.assign(Object.create(null), baseB))).toStrictEqual({
      ok: true,
      value: baseB,
    });
    expect(validateSessionContextBinding({ ...baseB, tenant_id: "tenant-😀" })).toStrictEqual({
      ok: true,
      value: { ...baseB, tenant_id: "tenant-😀" },
    });

    // 4 distinct input forms (absent, undefined, null, "unknown") on optional fields.
    expect(validateSessionContextBinding({ ...baseB, reader_model_ref: undefined })).toStrictEqual({
      ok: true,
      value: baseB,
    });
    expect(validateSessionContextBinding({ ...baseB, reader_model_ref: null })).toStrictEqual(
      captureError("INVALID_SCHEMA", "binding.reader_model_ref must be a valid opaque ref."),
    );
    expect(validateSessionContextBinding({ ...baseB, reader_model_ref: "unknown" })).toStrictEqual(
      captureError("INVALID_SCHEMA", "binding.reader_model_ref must be provider:model."),
    );

    const noRoleB = { ...baseB };
    delete (noRoleB as Record<string, unknown>).role_ref;
    expect(validateSessionContextBinding(noRoleB)).toStrictEqual({ ok: true, value: noRoleB });
    expect(validateSessionContextBinding({ ...baseB, role_ref: undefined })).toStrictEqual({
      ok: true,
      value: noRoleB,
    });
    expect(validateSessionContextBinding({ ...baseB, role_ref: "unknown" })).toStrictEqual({
      ok: true,
      value: { ...baseB, role_ref: "unknown" },
    });
    expect(validateSessionContextBinding({ ...baseB, role_ref: null })).toStrictEqual(
      captureError("INVALID_SCHEMA", "binding.role_ref must be a valid opaque ref."),
    );

    // 4-form coverage on disclosureInput required & optional fields (transport, currentSession, etc.).
    for (const badTransport of [undefined, null, "unknown", "http"]) {
      const input =
        badTransport === undefined
          ? { currentSessionPseudoId: SESSION_A }
          : { transport: badTransport, currentSessionPseudoId: SESSION_A };
      expect(decideSessionDisclosure(input as never)).toStrictEqual(
        captureError("INVALID_SCHEMA", "disclosureInput.transport is invalid."),
      );
    }
    expect(
      decideSessionDisclosure({ transport: undefined, currentSessionPseudoId: SESSION_A } as never),
    ).toStrictEqual(captureError("INVALID_SCHEMA", "disclosureInput.transport is invalid."));

    for (const badSess of [null, "unknown"]) {
      const wantMsg =
        badSess === null
          ? "disclosureInput.currentSessionPseudoId must be a valid opaque ref."
          : "disclosureInput.currentSessionPseudoId must be a session pseudonym.";
      expect(
        decideSessionDisclosure({ transport: "mcp_search", currentSessionPseudoId: badSess } as never),
      ).toStrictEqual(captureError("INVALID_SCHEMA", wantMsg));
    }
    expect(decideSessionDisclosure({ transport: "mcp_search" } as never)).toStrictEqual(
      captureError(
        "INVALID_SCHEMA",
        "disclosureInput.currentSessionPseudoId must be a valid opaque ref.",
      ),
    );
    expect(
      decideSessionDisclosure({ transport: "mcp_search", currentSessionPseudoId: undefined } as never),
    ).toStrictEqual(
      captureError(
        "INVALID_SCHEMA",
        "disclosureInput.currentSessionPseudoId must be a valid opaque ref.",
      ),
    );

    const defaultDecision = {
      ok: true,
      value: {
        transport: "mcp_search",
        disclosure: "reference",
        readerClass: "external_unauthorized",
        isOwnSession: false,
        requiresExternalScreening: false,
      },
    };
    for (const field of ["authoredBy", "readerKind", "sourceSessionPseudoId"] as const) {
      expect(
        decideSessionDisclosure({ transport: "mcp_search", currentSessionPseudoId: SESSION_A }),
      ).toStrictEqual(defaultDecision);
      expect(
        decideSessionDisclosure({
          transport: "mcp_search",
          currentSessionPseudoId: SESSION_A,
          [field]: undefined,
        }),
      ).toStrictEqual(defaultDecision);
      for (const bad of [null, "unknown"]) {
        const expectedMsg =
          field === "sourceSessionPseudoId"
            ? bad === null
              ? "disclosureInput.sourceSessionPseudoId must be a valid opaque ref."
              : "disclosureInput.sourceSessionPseudoId must be a session pseudonym."
            : `disclosureInput.${field} is invalid.`;
        expect(
          decideSessionDisclosure({
            transport: "mcp_search",
            currentSessionPseudoId: SESSION_A,
            [field]: bad,
          } as never),
          `${field}=${String(bad)}`,
        ).toStrictEqual(captureError("INVALID_SCHEMA", expectedMsg));
      }
    }

    // Single-defect negative vectors on binding fields including UTF-8 byte lengths, control chars,
    // low/high surrogates, and trailing whitespace on modelRef.
    const badBindings: ReadonlyArray<readonly [string, unknown, string]> = [
      ["tenant blank", { ...baseB, tenant_id: "   " }, "binding.tenant_id must be a valid opaque ref."],
      ["tenant >512 ascii", { ...baseB, tenant_id: "t".repeat(513) }, "binding.tenant_id must be a valid opaque ref."],
      ["tenant >512 utf8", { ...baseB, tenant_id: "é".repeat(257) }, "binding.tenant_id must be a valid opaque ref."],
      ["tenant ctrl NUL", { ...baseB, tenant_id: "t\x00a" }, "binding.tenant_id must be a valid opaque ref."],
      ["tenant ctrl LF", { ...baseB, tenant_id: "t\na" }, "binding.tenant_id must be a valid opaque ref."],
      ["tenant ctrl DEL", { ...baseB, tenant_id: "t\x7fa" }, "binding.tenant_id must be a valid opaque ref."],
      ["tenant low sur", { ...baseB, tenant_id: "bad\uDC00" }, "binding.tenant_id must be a valid opaque ref."],
      ["key low sur", { ...baseB, ["k\uDC00"]: 1 }, "binding contains an invalid key."],
      ["workspace null", { ...baseB, workspace_id: null }, "binding.workspace_id must be a valid opaque ref."],
      ["worktree unknown", { ...baseB, derived_worktree_id: "unknown" }, "binding.derived_worktree_id is invalid."],
      ["worktree path", { ...baseB, derived_worktree_id: "/abs/path" }, "binding.derived_worktree_id is invalid."],
      [
        "session unknown",
        { ...baseB, session_pseudo_id: "unknown" },
        "binding.session_pseudo_id must be a session pseudonym.",
      ],
      [
        "mandate_digest unknown",
        { ...baseB, mandate_digest: "unknown" },
        "binding.mandate_digest must be a sha256 digest.",
      ],
      ["mandate_digest null", { ...baseB, mandate_digest: null }, "binding.mandate_digest must be a sha256 digest."],
      [
        "orphan role_ref",
        { ...baseB, mandate_digest: undefined, role_ref: "AGENTS" },
        "binding.role_ref requires binding.mandate_digest.",
      ],
      [
        "modelRef >256 ascii",
        { ...baseB, reader_model_ref: `p:${"m".repeat(255)}` },
        "binding.reader_model_ref must be a valid opaque ref.",
      ],
      [
        "modelRef >256 utf8",
        { ...baseB, reader_model_ref: `p:${"é".repeat(128)}` },
        "binding.reader_model_ref must be a valid opaque ref.",
      ],
      [
        "modelRef trailing space",
        { ...baseB, reader_model_ref: "anthropic:claude " },
        "binding.reader_model_ref must be provider:model.",
      ],
      [
        "modelRef leading space",
        { ...baseB, reader_model_ref: " anthropic:claude" },
        "binding.reader_model_ref must be provider:model.",
      ],
      [
        "reader_is_local unknown",
        { ...baseB, reader_is_local: "unknown" },
        "binding.reader_is_local must be a boolean.",
      ],
      [
        "reader_content_authorized null",
        { ...baseB, reader_content_authorized: null },
        "binding.reader_content_authorized must be a boolean.",
      ],
      [
        "content_policy_digest unknown",
        { ...baseB, content_policy_digest: "unknown" },
        "binding.content_policy_digest must be a sha256 digest.",
      ],
      [
        "content_policy_digest null",
        { ...baseB, content_policy_digest: null },
        "binding.content_policy_digest must be a sha256 digest.",
      ],
      ["unknown key undefined", { ...baseB, extra: undefined }, "binding.extra is not allowed."],
    ];
    for (const [label, bad, message] of badBindings) {
      expect(validateSessionContextBinding(bad), label).toStrictEqual(
        captureError("INVALID_SCHEMA", message),
      );
    }

    // Exact multi-byte UTF-8 ceilings pass.
    const maxTenant = { ...baseB, tenant_id: "é".repeat(256) };
    expect(validateSessionContextBinding(maxTenant)).toStrictEqual({ ok: true, value: maxTenant });
    const maxModel = { ...baseB, reader_model_ref: `p:${"é".repeat(127)}` };
    expect(validateSessionContextBinding(maxModel)).toStrictEqual({ ok: true, value: maxModel });
  });

  it("t8b: host facts, readOnlyPolicy, screening config, screenInput, and journalOptions schemas", async () => {
    const listRes = createConfidentialityDenyListV1({
      version: "d7-t8b",
      saltedTermHashes: [],
      deterministicPatterns: ["SECRET"],
      piiCategoryRules: ["secret-token"],
    });
    if (!listRes.ok) return;
    const denyList = listRes.value;
    const h = createHarness();
    const hDirect = createHarness();

    // readOnlyPolicy accepts all 4 non-memory slices (including git, architecture) and empty [].
    const envAll = makeEnvelope({ sourceId: "t8b-all" });
    const envEmpty = makeEnvelope({ sourceId: "t8b-empty" });
    expect(
      await h.journal.noteSessionEvent(envAll, {
        readOnlyPolicy: {
          policyDigest: POLICY_DIGEST,
          allowedSlices: ["track", "git", "architecture", "rules"],
        },
      }),
    ).toEqual({ recorded: await hDirect.front.recordSessionEvent(envAll) });
    expect(
      await h.journal.noteSessionEvent(envEmpty, {
        readOnlyPolicy: { policyDigest: POLICY_DIGEST, allowedSlices: [] },
      }),
    ).toEqual({ recorded: await hDirect.front.recordSessionEvent(envEmpty) });

    const badHosts: ReadonlyArray<readonly [unknown, string]> = [
      [null, "host must be a plain object."],
      ["unknown", "host must be a plain object."],
      [{ binding: null }, "host.binding must be a plain object."],
      [{ binding: "unknown" }, "host.binding must be a plain object."],
      [{ readOnlyPolicy: null }, "host.readOnlyPolicy must be a plain object."],
      [{ readOnlyPolicy: "unknown" }, "host.readOnlyPolicy must be a plain object."],
      [
        { readOnlyPolicy: { policyDigest: "unknown", allowedSlices: ["track"] } },
        "host.readOnlyPolicy.policyDigest must be a sha256 digest.",
      ],
      [
        { readOnlyPolicy: { policyDigest: POLICY_DIGEST, allowedSlices: ["memory"] } },
        "host.readOnlyPolicy.allowedSlices[0] must be a non-memory slice.",
      ],
      [
        { readOnlyPolicy: { policyDigest: POLICY_DIGEST, allowedSlices: ["track", "track"] } },
        "host.readOnlyPolicy.allowedSlices[1] is duplicated.",
      ],
      [
        { readOnlyPolicy: { policyDigest: POLICY_DIGEST, allowedSlices: ["unknown"] } },
        "host.readOnlyPolicy.allowedSlices[0] must be a non-memory slice.",
      ],
      [{ extra: undefined }, "host.extra is not allowed."],
    ];
    for (const [badHost, message] of badHosts) {
      expect(
        await h.journal.noteSessionEvent(makeEnvelope({ sourceId: "t8b-bad" }), badHost as never),
      ).toEqual({ recorded: captureError("INVALID_SCHEMA", message) });
    }

    const extAuthB = makeBinding({
      reader_model_ref: "anthropic:claude-sonnet-4",
      reader_is_local: false,
      reader_content_authorized: true,
    });
    const baseScreenReq = {
      ref: "r",
      text: "t",
      digest: sha256("t"),
      slice: "memory" as const,
      binding: extAuthB,
    };

    // Single-defect negative vectors on screenInput fields (4-form: absent, undefined, null, unknown).
    const badScreenInputs: ReadonlyArray<readonly [string, Record<string, unknown>, string]> = [
      [
        "ref absent",
        { text: "t", digest: sha256("t"), slice: "memory", binding: extAuthB },
        "screenInput.ref must be a valid opaque ref.",
      ],
      ["ref undefined", { ...baseScreenReq, ref: undefined }, "screenInput.ref must be a valid opaque ref."],
      ["ref null", { ...baseScreenReq, ref: null }, "screenInput.ref must be a valid opaque ref."],
      ["ref blank", { ...baseScreenReq, ref: "   " }, "screenInput.ref must be a valid opaque ref."],
      ["ref >4096 utf8", { ...baseScreenReq, ref: "é".repeat(2_049) }, "screenInput.ref must be a valid opaque ref."],
      [
        "digest absent",
        { ref: "r", text: "t", slice: "memory", binding: extAuthB },
        "screenInput.digest must be a sha256 digest.",
      ],
      ["digest undefined", { ...baseScreenReq, digest: undefined }, "screenInput.digest must be a sha256 digest."],
      ["digest null", { ...baseScreenReq, digest: null }, "screenInput.digest must be a sha256 digest."],
      ["digest unknown", { ...baseScreenReq, digest: "unknown" }, "screenInput.digest must be a sha256 digest."],
      [
        "slice absent",
        { ref: "r", text: "t", digest: sha256("t"), binding: extAuthB },
        "screenInput.slice is invalid.",
      ],
      ["slice undefined", { ...baseScreenReq, slice: undefined }, "screenInput.slice is invalid."],
      ["slice null", { ...baseScreenReq, slice: null }, "screenInput.slice is invalid."],
      ["slice unknown", { ...baseScreenReq, slice: "unknown" }, "screenInput.slice is invalid."],
      ["text low sur", { ...baseScreenReq, text: "bad\uDC00text" }, "screenInput.text must be valid text."],
    ];
    for (const [label, badIn, message] of badScreenInputs) {
      expect(await screenDisclosedTextForExternalReader(badIn as never), label).toStrictEqual(
        captureError("INVALID_SCHEMA", message),
      );
    }

    // 4-form positive controls for optional screening and expectedPolicy.
    expect(await screenDisclosedTextForExternalReader(baseScreenReq)).toStrictEqual({
      ok: true,
      value: { disclosure: "reference", withheldReason: "screening_unavailable", matchedRules: [] },
    });
    expect(
      await screenDisclosedTextForExternalReader({ ...baseScreenReq, screening: undefined }),
    ).toStrictEqual({
      ok: true,
      value: { disclosure: "reference", withheldReason: "screening_unavailable", matchedRules: [] },
    });
    expect(
      await screenDisclosedTextForExternalReader({
        ...baseScreenReq,
        screening: { denyList, expectedPolicy: undefined },
      }),
    ).toStrictEqual({ ok: true, value: { disclosure: "text", text: "t" } });

    // Single-defect negative vectors on screening & expectedPolicy fields.
    const maxBytesMsg = "screenInput.screening.maxExtractBytes must be an integer between 1 and 65536.";
    const badScreens: ReadonlyArray<readonly [string, unknown, string]> = [
      ["null", null, "screenInput.screening must be a plain object."],
      ["unknown", "unknown", "screenInput.screening must be a plain object."],
      ["denyList null", { denyList: null }, "screenInput.screening.denyList is required."],
      ["max 0", { denyList, maxExtractBytes: 0 }, maxBytesMsg],
      ["max 12.5", { denyList, maxExtractBytes: 12.5 }, maxBytesMsg],
      ["max -0", { denyList, maxExtractBytes: -0 }, maxBytesMsg],
      ["max 65537", { denyList, maxExtractBytes: 65_537 }, maxBytesMsg],
      ["max unknown", { denyList, maxExtractBytes: "unknown" }, maxBytesMsg],
      ["termSalt null", { denyList, termSalt: null }, "screenInput.screening.termSalt must be a valid opaque ref."],
      [
        "expectedPolicy null",
        { denyList, expectedPolicy: null },
        "screenInput.screening.expectedPolicy must be a plain object.",
      ],
      [
        "expectedPolicy unknown",
        { denyList, expectedPolicy: "unknown" },
        "screenInput.screening.expectedPolicy must be a plain object.",
      ],
      [
        "expectedPolicy policyVersion blank",
        {
          denyList,
          expectedPolicy: {
            policyVersion: "  ",
            d7BlacklistVersion: denyList.version,
            d7BlacklistDigest: denyList.digestSha256,
          },
        },
        "screenInput.screening.expectedPolicy.policyVersion must be a valid opaque ref.",
      ],
      [
        "expectedPolicy policyVersion null",
        {
          denyList,
          expectedPolicy: {
            policyVersion: null,
            d7BlacklistVersion: denyList.version,
            d7BlacklistDigest: denyList.digestSha256,
          },
        },
        "screenInput.screening.expectedPolicy.policyVersion must be a valid opaque ref.",
      ],
      [
        "expectedPolicy d7Version blank",
        {
          denyList,
          expectedPolicy: {
            policyVersion: "v1",
            d7BlacklistVersion: "  ",
            d7BlacklistDigest: denyList.digestSha256,
          },
        },
        "screenInput.screening.expectedPolicy.d7BlacklistVersion must be a valid opaque ref.",
      ],
      [
        "expectedPolicy d7Digest bad",
        {
          denyList,
          expectedPolicy: {
            policyVersion: "v1",
            d7BlacklistVersion: denyList.version,
            d7BlacklistDigest: "bad",
          },
        },
        "screenInput.screening.expectedPolicy.d7BlacklistDigest must be a sha256 digest.",
      ],
      ["armorText unknown", { denyList, armorText: "unknown" }, "screenInput.screening.armorText must be a function."],
    ];
    for (const [label, badScreen, message] of badScreens) {
      expect(
        await screenDisclosedTextForExternalReader({ ...baseScreenReq, screening: badScreen as never }),
        label,
      ).toStrictEqual(captureError("INVALID_SCHEMA", message));
    }
    expect(
      await screenDisclosedTextForExternalReader({
        ...baseScreenReq,
        screening: { denyList: { ...denyList, digestSha256: OTHER_DIGEST } },
      }),
    ).toStrictEqual(
      captureError("INVALID_DIGEST", "confidentiality deny-list digest does not bind its rules"),
    );

    // (R02) Non-string denyList element reports the full path with final period.
    expect(
      await screenDisclosedTextForExternalReader({
        ...baseScreenReq,
        screening: {
          denyList: {
            version: denyList.version,
            digestSha256: denyList.digestSha256,
            saltedTermHashes: [123],
            deterministicPatterns: [],
            piiCategoryRules: [],
          },
        },
      }),
    ).toStrictEqual(
      captureError(
        "INVALID_SCHEMA",
        "screenInput.screening.denyList.saltedTermHashes[0] must be a string.",
      ),
    );

    // 4-form positive controls for optional journalOptions fields.
    const undefOptPort = createEngramSessionJournalPort({
      ingest: h.front,
      contextEngine: undefined,
      externalScreening: undefined,
    });
    expect(undefOptPort.ingest).toBe(h.front);

    // Single-defect negative vectors on createEngramSessionJournalPort options.
    const badJournalOpts: ReadonlyArray<readonly [string, unknown, string]> = [
      [
        "ingest version 2",
        {
          ingest: {
            version: 2,
            recordSessionEvent: h.front.recordSessionEvent,
            recordExtraction: h.front.recordExtraction,
          },
        },
        "journalOptions.ingest is invalid.",
      ],
      [
        "ingest no recordExtraction",
        { ingest: { version: 1, recordSessionEvent: h.front.recordSessionEvent } },
        "journalOptions.ingest is invalid.",
      ],
      [
        "ingest no recordSessionEvent",
        { ingest: { version: 1, recordExtraction: h.front.recordExtraction } },
        "journalOptions.ingest is invalid.",
      ],
      ["contextEngine empty", { ingest: h.front, contextEngine: {} }, "journalOptions.contextEngine is invalid."],
      ["contextEngine null", { ingest: h.front, contextEngine: null }, "journalOptions.contextEngine is invalid."],
      [
        "contextEngine unknown",
        { ingest: h.front, contextEngine: "unknown" },
        "journalOptions.contextEngine is invalid.",
      ],
      [
        "externalScreening null",
        { ingest: h.front, externalScreening: null },
        "journalOptions.externalScreening must be a plain object.",
      ],
      [
        "externalScreening unknown",
        { ingest: h.front, externalScreening: "unknown" },
        "journalOptions.externalScreening must be a plain object.",
      ],
      [
        "externalScreening max 0",
        { ingest: h.front, externalScreening: { denyList, maxExtractBytes: 0 } },
        "journalOptions.externalScreening.maxExtractBytes must be an integer between 1 and 65536.",
      ],
    ];
    for (const [label, badOpts, message] of badJournalOpts) {
      const refused = createEngramSessionJournalPort(badOpts as never);
      const wantErr = captureError("INVALID_SCHEMA", message);
      expect(await refused.noteSessionEvent(makeEnvelope({ sourceId: "t8b-jopt" }), {}), label)
        .toStrictEqual({ recorded: wantErr });
      expect(await refused.ingest.recordSessionEvent(makeEnvelope({ sourceId: "t8b-jopt-r" })), label)
        .toStrictEqual(wantErr);
      expect(await refused.ingest.recordExtraction({} as never), label).toStrictEqual(wantErr);
    }
  });

  it("t9: single-read Proxies pass with ownKeys===1 while hostile Proxies and getters never throw", async () => {
    let getterHits = 0;
    const baseB = makeBinding();
    const bindingWithGetter = { ...baseB };
    Object.defineProperty(bindingWithGetter, "tenant_id", {
      enumerable: true,
      get() {
        getterHits += 1;
        return TENANT_ID;
      },
    });
    const hostWithGetter = Object.defineProperty({}, "binding", {
      enumerable: true,
      get() {
        getterHits += 1;
        return baseB;
      },
    });
    const optsWithGetter = Object.defineProperty({}, "ingest", {
      enumerable: true,
      get() {
        getterHits += 1;
        return createHarness().front;
      },
    });
    const ingestVersionGetter = {
      recordSessionEvent: async () => captureError("CAPABILITY_UNAVAILABLE", "x"),
      recordExtraction: async () => captureError("CAPABILITY_UNAVAILABLE", "x"),
    };
    Object.defineProperty(ingestVersionGetter, "version", {
      enumerable: true,
      get() {
        getterHits += 1;
        return 1;
      },
    });
    const engineGetter = Object.defineProperty({}, "recomputeDelivery", {
      enumerable: true,
      get() {
        getterHits += 1;
        return async () => captureError("CAPABILITY_UNAVAILABLE", "x");
      },
    });

    const { proxy: revoked, revoke } = Proxy.revocable({}, {});
    revoke();
    const throwingProxy = new Proxy(
      {},
      {
        ownKeys() {
          throw new Error("trap ownKeys");
        },
        getOwnPropertyDescriptor() {
          throw new Error("trap desc");
        },
        getPrototypeOf() {
          throw new Error("trap proto");
        },
      },
    );
    const protoBinding = JSON.parse(
      `{"__proto__":{"sj2cPolluted":true},"tenant_id":"${TENANT_ID}","workspace_id":"${WORKSPACE_ID}",` +
        `"derived_worktree_id":"${WORKTREE_ID}","session_pseudo_id":"${SESSION_A}",` +
        `"reader_is_local":false,"reader_content_authorized":false}`,
    ) as unknown;
    class CustomBinding {}
    const nonPlain = Object.assign(new CustomBinding(), baseB);
    const symBinding = { ...baseB, [Symbol("k")]: 1 };
    const nfdBinding = { ...baseB, tenant_id: "cafe\u0301" };
    const surrogateBinding = { ...baseB, tenant_id: "bad\uD800" };
    const nonEnumBinding = { ...baseB };
    Object.defineProperty(nonEnumBinding, "role_ref", { value: "AGENTS", enumerable: false });

    // Exact fallback message on enterDisclosure for non-DisclosureEntryRefusal throws.
    expect(validateSessionContextBinding(throwingProxy)).toStrictEqual(
      captureError("INVALID_SCHEMA", "Session disclosure input is not readable."),
    );
    expect(validateSessionContextBinding(revoked)).toStrictEqual(
      captureError("INVALID_SCHEMA", "Session disclosure input is not readable."),
    );

    const hostileBindings: readonly unknown[] = [
      bindingWithGetter,
      revoked,
      throwingProxy,
      protoBinding,
      nonPlain,
      symBinding,
      nfdBinding,
      surrogateBinding,
      nonEnumBinding,
    ];
    for (const hostile of hostileBindings) {
      const r1 = validateSessionContextBinding(hostile);
      expect(r1.ok).toBe(false);
      if (!r1.ok) expect(r1.error.code).toBe("INVALID_SCHEMA");
      const r2 = classifySessionReader(hostile);
      expect(r2.ok).toBe(false);
      if (!r2.ok) expect(r2.error.code).toBe("INVALID_SCHEMA");
      const r3 = decideSessionDisclosure({
        transport: "journal_ingest",
        currentSessionPseudoId: SESSION_A,
        binding: hostile as SessionContextBindingV1,
      });
      expect(r3.ok).toBe(false);
      if (!r3.ok) expect(r3.error.code).toBe("INVALID_SCHEMA");
      const r4 = await screenDisclosedTextForExternalReader({
        ref: "r",
        text: "t",
        digest: sha256("t"),
        slice: "memory",
        binding: hostile as SessionContextBindingV1,
      });
      expect(r4.ok).toBe(false);
      if (!r4.ok) expect(r4.error.code).toBe("INVALID_SCHEMA");
    }
    expect(({} as Record<string, unknown>).sj2cPolluted).toBeUndefined();

    const h = createHarness();
    // Hostile options including ingest/contextEngine getters never invoke getters and fail closed.
    for (const badOpts of [
      optsWithGetter,
      revoked,
      throwingProxy,
      null,
      { ingest: revoked },
      { ingest: ingestVersionGetter },
      { ingest: h.front, contextEngine: engineGetter },
    ]) {
      const port = createEngramSessionJournalPort(badOpts as never);
      expect(port.version).toBe(1);
      const out = await port.noteSessionEvent(makeEnvelope({ sourceId: "t9-bad-opts" }), {});
      expect(out.recorded.ok).toBe(false);
      if (!out.recorded.ok) expect(out.recorded.error.code).toBe("INVALID_SCHEMA");
    }

    for (const badHost of [hostWithGetter, revoked, throwingProxy]) {
      const out = await h.journal.noteSessionEvent(
        makeEnvelope({ sourceId: "t9-bad-host" }),
        badHost as never,
      );
      expect(out.recorded.ok).toBe(false);
      if (!out.recorded.ok) expect(out.recorded.error.code).toBe("INVALID_SCHEMA");
    }
    for (const badEnv of [revoked, throwingProxy]) {
      const out = await h.journal.noteSessionEvent(badEnv as never, {});
      expect(out.recorded.ok).toBe(false);
      if (!out.recorded.ok) expect(out.recorded.error.code).toBe("INVALID_SCHEMA");
    }
    expect(getterHits).toBe(0);
    expect(h.commits.length).toBe(0);

    // Positive single-read Proxy (ownKeys === 1, gets === 0) across EVERY entry.
    const assertSingleRead = (stats: ReadonlyMap<string, ProxyStats>) => {
      for (const [path, s] of stats) {
        expect(s.ownKeys, `${path} ownKeys`).toBe(1);
        expect(s.gets, `${path} gets`).toBe(0);
      }
    };
    const pBind = makeSingleReadProxy(baseB);
    expect(validateSessionContextBinding(pBind.proxy)).toStrictEqual({ ok: true, value: baseB });
    assertSingleRead(pBind.stats);

    const pClass = makeSingleReadProxy(baseB);
    expect(classifySessionReader(pClass.proxy)).toStrictEqual({
      ok: true,
      value: {
        readerClass: "external_unauthorized",
        hasReaderFact: false,
        isLocal: false,
        contentAuthorized: false,
      },
    });
    assertSingleRead(pClass.stats);

    const pDecide = makeSingleReadProxy({
      transport: "mcp_search" as const,
      currentSessionPseudoId: SESSION_A,
      sourceSessionPseudoId: SESSION_A,
      binding: baseB,
    });
    expect(decideSessionDisclosure(pDecide.proxy)).toStrictEqual({
      ok: true,
      value: {
        transport: "mcp_search",
        disclosure: "text",
        readerClass: "external_unauthorized",
        isOwnSession: true,
        requiresExternalScreening: false,
      },
    });
    assertSingleRead(pDecide.stats);

    const listRes = createConfidentialityDenyListV1({
      version: "d7-single-read",
      saltedTermHashes: [],
      deterministicPatterns: ["SECRET"],
      piiCategoryRules: ["secret-token"],
    });
    if (!listRes.ok) return;
    const extAuthB = makeBinding({
      reader_model_ref: "anthropic:claude-sonnet-4",
      reader_is_local: false,
      reader_content_authorized: true,
    });
    const pScreen = makeSingleReadProxy({
      ref: "docs/a.md",
      text: "clean text",
      digest: sha256("clean text"),
      slice: "track" as const,
      binding: extAuthB,
      screening: {
        denyList: listRes.value,
        maxExtractBytes: 64,
      },
    });
    expect(await screenDisclosedTextForExternalReader(pScreen.proxy)).toStrictEqual({
      ok: true,
      value: { disclosure: "text", text: "clean text" },
    });
    assertSingleRead(pScreen.stats);

    const pScreeningCfg = makeSingleReadProxy({ denyList: listRes.value, maxExtractBytes: 64 });
    const hSingle = createHarness();
    const pJournal = createEngramSessionJournalPort({
      ingest: hSingle.front,
      externalScreening: pScreeningCfg.proxy,
    });
    assertSingleRead(pScreeningCfg.stats);

    const pEnv = makeSingleReadProxy(
      makeEnvelope({
        sourceId: "t9-single-read-env",
        contextRequest: {
          reset: "restart",
          hostSignal: "start",
          loop: {
            objectiveLoopId: "loop-1",
            trackScope: [
              {
                repoKey: "repo-1",
                workspace: WORKSPACE_ID,
                aggregateId: "agg-1",
                role: "AGENTS",
                aggregateKind: "task",
              },
            ],
          },
        },
      }),
    );
    const pHost = makeSingleReadProxy({
      binding: extAuthB,
      readOnlyPolicy: { policyDigest: POLICY_DIGEST, allowedSlices: ["track", "git"] as const },
    });
    const singleOut = await pJournal.noteSessionEvent(pEnv.proxy, pHost.proxy);
    expect(singleOut.recorded.ok).toBe(true);
    if (singleOut.recorded.ok) {
      expect(singleOut.recorded.value.status).toBe("recorded");
      expect(singleOut.recorded.value.readySlices).toEqual(["track"]);
      expect(singleOut.recorded.value.contextDelivery?.mode).toBe("full");
    }
    assertSingleRead(pEnv.stats);
    assertSingleRead(pHost.stats);
  });

  it(
    "t10: spied/custom/class ingest ports, explicit contextEngine, multiline disambiguation, and fail-closed",
    async () => {
      const listRes = createConfidentialityDenyListV1({
        version: "d7-t10",
        saltedTermHashes: [],
        deterministicPatterns: ["TOPSECRET"],
        piiCategoryRules: ["secret-token"],
      });
      if (!listRes.ok) return;
      const denyList = listRes.value;
      const extAuthB = makeBinding({
        reader_model_ref: "anthropic:claude-sonnet-4",
        reader_is_local: false,
        reader_content_authorized: true,
      });
      const localB = makeBinding({
        reader_model_ref: "ollama:qwen3",
        reader_is_local: true,
        reader_content_authorized: false,
      });

      // 1) Spied ingest.recordSessionEvent is invoked and still renders local reader.
      const hSpy = createHarness();
      await seedSharedView(hSpy);
      let spyCalls = 0;
      const orig = hSpy.front.recordSessionEvent;
      (hSpy.front as { recordSessionEvent: typeof orig }).recordSessionEvent = (env) => {
        spyCalls += 1;
        return orig(env);
      };
      const spyOut = await hSpy.journal.noteSessionEvent(
        makeEnvelope({ sourceId: "t10-spy", contextRequest: { reset: "restart" } }),
        { binding: localB },
      );
      expect(spyCalls).toBe(1);
      expect(spyOut.recorded.ok).toBe(true);
      if (!spyOut.recorded.ok || !spyOut.recorded.value.contextDelivery) return;
      expect(spyOut.recorded.value.contextDelivery.items.every((i) => i.disclosure === "text")).toBe(true);

      // 2) Custom class-instance port (prototype methods, no WeakMap handle) with explicit contextEngine.
      const hExplicit = createHarness();
      await seedSharedView(hExplicit);
      class ClassWrappedIngestPort implements EngramSessionIngestFrontPort {
        readonly version = 1 as const;
        constructor(private readonly inner: EngramSessionIngestFrontPort) {}
        recordSessionEvent(envelope: RawSessionEventEnvelope) {
          return this.inner.recordSessionEvent(envelope);
        }
        recordExtraction(batch: Parameters<EngramSessionIngestFrontPort["recordExtraction"]>[0]) {
          return this.inner.recordExtraction(batch);
        }
      }
      const explicitPort = createEngramSessionJournalPort({
        ingest: new ClassWrappedIngestPort(hExplicit.front),
        contextEngine: hExplicit.contextEngine,
      });
      const explicitOut = await explicitPort.noteSessionEvent(
        makeEnvelope({ sourceId: "t10-explicit-ce", contextRequest: { reset: "restart" } }),
        { binding: localB },
      );
      expect(explicitOut.recorded.ok).toBe(true);
      if (!explicitOut.recorded.ok || !explicitOut.recorded.value.contextDelivery) return;
      expect(explicitOut.recorded.value.contextDelivery.items.map((i) => i.disclosure)).toEqual([
        "text",
        "text",
        "text",
        "text",
      ]);

      // 3) Multiline item with spoofed "\nnextRef: " + secret tail disambiguates by digest.
      const hMulti = createHarness({}, { externalScreening: { denyList } });
      const sm = await seedSharedView(hMulti);
      const spoofText = `first line\n${sm.otherRef}: fake\nTOPSECRET tail`;
      await hMulti.contextEngine.noteDecision(sm.keyB, spoofText, SESSION_B);
      const qid = sm.pinnedRef.split(":")[1]!;
      const spoofRef = `decision:${qid}:${sha256(spoofText).slice(7, 15)}:3`;
      const multiOut = await hMulti.journal.noteSessionEvent(
        makeEnvelope({ sourceId: "t10-multi", contextRequest: { reset: "restart" } }),
        { binding: extAuthB },
      );
      expect(multiOut.recorded.ok).toBe(true);
      if (!multiOut.recorded.ok || !multiOut.recorded.value.contextDelivery) return;
      expect(multiOut.recorded.value.readySlicePayloads?.memory).toBe(
        [
          `${spoofRef}: [reference] (${sha256(spoofText)})`,
          `${sm.otherRef}: ${sm.otherText}`,
          `${sm.ownRef}: ${sm.ownText}`,
          `${sm.dreamRef}: ${sm.dreamText}`,
        ].join("\n"),
      );

      // 4) No facts: custom port and receipt-of-another-event pass through untouched.
      const customReceipt = {
        ok: true as const,
        value: {
          status: "recorded" as const,
          eventRecordId: "raw_custom_1",
          recordDigest: MANDATE_DIGEST,
          cursor: "1",
          extractionDisposition: "pending_extraction" as const,
          syncState: "synced" as const,
          readySlices: ["memory" as const],
          readySlicePayloads: { memory: "unparseable-corrupt-line" },
          contextDelivery: {
            mode: "full" as const,
            watermark: { queryId: "q1", queryVersion: 1, cursor: "1" },
            queryDigest: MANDATE_DIGEST,
            byteLength: 24,
            items: [
              {
                ref: "rec_corrupt",
                digest: POLICY_DIGEST,
                slice: "memory" as const,
                change: "added" as const,
                disclosure: "text" as const,
                authoredBy: "code" as const,
                sourceEventRecordIds: [],
              },
            ],
          },
          h2aProactiveRoleAnalysisQueued: false,
          extractionSweepScheduled: false,
          transactionReceiptDigest: OTHER_DIGEST,
        },
      };
      const customPort = createEngramSessionJournalPort({
        ingest: {
          version: 1,
          async recordSessionEvent() {
            return customReceipt;
          },
          async recordExtraction() {
            return captureError("CAPABILITY_UNAVAILABLE", "off");
          },
        },
        externalScreening: { denyList },
      });
      const customEnv = makeEnvelope({ sourceId: "t10-custom", contextRequest: { reset: "restart" } });
      const customOut = await customPort.noteSessionEvent(customEnv, { binding: extAuthB });
      expect(customOut).toEqual({ recorded: customReceipt });
      const hOther = createHarness({}, { externalScreening: { denyList } });
      const otherEnv1 = makeEnvelope({ sourceId: "t10-other-1", contextRequest: { reset: "restart" } });
      const otherDirect1 = await hOther.front.recordSessionEvent(otherEnv1);
      expect(otherDirect1.ok).toBe(true);
      if (!otherDirect1.ok) return;
      const otherPort = createEngramSessionJournalPort({
        ingest: {
          version: 1,
          async recordSessionEvent() {
            return otherDirect1;
          },
          async recordExtraction() {
            return captureError("CAPABILITY_UNAVAILABLE", "off");
          },
        },
        contextEngine: hOther.contextEngine,
        externalScreening: { denyList },
      });
      const otherEnv2 = makeEnvelope({ sourceId: "t10-other-2", contextRequest: { reset: "restart" } });
      const otherOut = await otherPort.noteSessionEvent(otherEnv2, { binding: extAuthB });
      expect(otherOut).toEqual({ recorded: otherDirect1 });

      // 5) Custom port throwing unexpectedly returns STORE_UNAVAILABLE without rejecting.
      const throwPort = createEngramSessionJournalPort({
        ingest: {
          version: 1,
          async recordSessionEvent() {
            throw new Error("boom");
          },
          async recordExtraction() {
            throw new Error("boom");
          },
        },
      });
      expect(await throwPort.noteSessionEvent(makeEnvelope({ sourceId: "t10-throw" }), {})).toEqual({
        recorded: captureError("STORE_UNAVAILABLE", "Session journal could not complete the write.", true),
      });
    },
  );

  it("t10c: a throw after the commit returns the recorded result untouched (D6)", async () => {
    const listRes = createConfidentialityDenyListV1({
      version: "d7-t10c",
      saltedTermHashes: [],
      deterministicPatterns: ["ORION"],
      piiCategoryRules: ["secret-token"],
    });
    if (!listRes.ok) return;
    const denyList = listRes.value;
    const extAuthB = makeBinding({
      reader_model_ref: "anthropic:claude-sonnet-4",
      reader_is_local: false,
      reader_content_authorized: true,
      content_policy_digest: POLICY_DIGEST,
    });
    const keyB: SessionContextEngineKeyV1 = {
      tenantId: TENANT_ID,
      workspaceId: WORKSPACE_ID,
      derivedWorktreeId: WORKTREE_ID,
      roleRef: "AGENTS",
      sessionId: SESSION_B,
    };
    type Harness = ReturnType<typeof createHarness>;
    type Engine = Harness["contextEngine"];
    const seed = async (frontOverrides: Partial<EngramSessionIngestFrontOptionsV1> = {}) => {
      const h = createHarness(frontOverrides, { externalScreening: { denyList } });
      await h.contextEngine.noteDecision(keyB, "ok1", SESSION_B);
      const q = await h.contextEngine.prepareQuery(keyB);
      return { h, decRef: `decision:${q.queryId}:${sha256("ok1").slice(7, 15)}:1` };
    };
    const mkPort = (h: Harness, contextEngine?: Engine) =>
      createEngramSessionJournalPort({
        ingest: h.front,
        ...(contextEngine === undefined ? {} : { contextEngine }),
        externalScreening: { denyList },
      });
    const expectRecordedUntouched = async (
      seeded: { readonly h: Harness; readonly decRef: string },
      port: ReturnType<typeof mkPort>,
      sourceId: string,
      binding: SessionContextBindingV1,
    ) => {
      const { h, decRef } = seeded;
      const orig = h.front.recordSessionEvent;
      let portResult: Awaited<ReturnType<typeof orig>> | undefined;
      (h.front as { recordSessionEvent: typeof orig }).recordSessionEvent = async (env) => {
        portResult = await orig(env);
        return portResult;
      };
      const env = makeEnvelope({ sourceId, contextRequest: { reset: "restart" } });
      const out = await port.noteSessionEvent(env, { binding });
      expect(h.commits.filter((c) => c.idempotencyKey === env.idempotencyKey).length).toBe(1);
      expect(out.recorded).toBe(portResult);
      expect(out.recorded.ok).toBe(true);
      if (!out.recorded.ok || !out.recorded.value.contextDelivery) throw new Error(`${sourceId} not recorded`);
      expect(out.recorded.value.readySlicePayloads).toEqual({
        memory: `${decRef}: [reference] (${sha256("ok1")})`,
      });
      expect(out.recorded.value.contextDelivery.items.map((i) => i.disclosure)).toEqual(["reference"]);
      expect(out.recorded.value.contextDelivery.byteLength).toBe(129);
    };

    // (a) getQuery throws when called, after both renders succeeded.
    {
      const seeded = await seed();
      let calls = 0;
      const double: Engine = {
        ...seeded.h.contextEngine,
        getQuery: () => {
          calls += 1;
          throw new Error("boom getQuery");
        },
      };
      await expectRecordedUntouched(seeded, mkPort(seeded.h, double), "t10c-getquery", extAuthB);
      expect(calls).toBe(1);
    }
    // (b) A getter installed after admission is never invoked: methods are read through descriptors,
    // and the journal leaves before any render.
    for (const prop of ["recomputeDelivery", "getQuery"] as const) {
      const seeded = await seed();
      let hits = 0;
      let renders = 0;
      const double: Engine = {
        ...seeded.h.contextEngine,
        recomputeDelivery: (input) => {
          renders += 1;
          return seeded.h.contextEngine.recomputeDelivery(input);
        },
      };
      const port = mkPort(seeded.h, double);
      Object.defineProperty(double, prop, {
        enumerable: true,
        get() {
          hits += 1;
          throw new Error(`boom ${prop} getter`);
        },
      });
      await expectRecordedUntouched(seeded, port, `t10c-getter-${prop}`, extAuthB);
      expect([hits, renders]).toEqual([0, 0]);
    }
    // (c) The ingest meter throws inside the final pack.
    {
      let calls = 0;
      const seeded = await seed({
        countTokens: () => {
          calls += 1;
          throw new Error("boom countTokens");
        },
      });
      await expectRecordedUntouched(seeded, mkPort(seeded.h), "t10c-count", extAuthB);
      expect(calls).toBe(1);
    }
    // (d) An invalid ingest run limit makes resolveViewMaxTokens throw.
    {
      const seeded = await seed({ maxTokensOverride: 0 });
      await expectRecordedUntouched(seeded, mkPort(seeded.h), "t10c-override", extAuthB);
    }
    // (e) The local render throws.
    {
      const localB = makeBinding({
        reader_model_ref: "ollama:qwen3",
        reader_is_local: true,
        reader_content_authorized: false,
      });
      const seeded = await seed();
      let calls = 0;
      const double: Engine = {
        ...seeded.h.contextEngine,
        recomputeDelivery: async () => {
          calls += 1;
          throw new Error("boom local render");
        },
      };
      await expectRecordedUntouched(seeded, mkPort(seeded.h, double), "t10c-local", localB);
      expect(calls).toBe(1);
    }
    // (f) Each engine method is read once through its descriptor and keeps its receiver: a throwing
    // get trap is never reached, and a class engine with prototype methods still renders.
    class ClassEngine {
      constructor(private readonly inner: Engine) {}
      recomputeDelivery(input: Parameters<Engine["recomputeDelivery"]>[0]) {
        return this.inner.recomputeDelivery(input);
      }
      getQuery(queryId: string, version: number) {
        return this.inner.getQuery(queryId, version);
      }
    }
    for (const shape of ["proxy", "class"] as const) {
      const seeded = await seed();
      const engine =
        shape === "class"
          ? (new ClassEngine(seeded.h.contextEngine) as unknown as Engine)
          : new Proxy(seeded.h.contextEngine, {
              get() {
                throw new Error("boom get trap");
              },
            });
      const out = await mkPort(seeded.h, engine).noteSessionEvent(
        makeEnvelope({ sourceId: `t10c-${shape}`, contextRequest: { reset: "restart" } }),
        { binding: extAuthB },
      );
      expect(out.recorded.ok).toBe(true);
      if (!out.recorded.ok || !out.recorded.value.contextDelivery) return;
      expect(out.recorded.value.readySlicePayloads).toEqual({ memory: `${seeded.decRef}: ok1` });
      expect(out.recorded.value.contextDelivery.items.map((i) => i.disclosure)).toEqual(["text"]);
      expect(out.recorded.value.contextDelivery.byteLength).toBe(47);
    }
  });

  it("t10d: another receipt or session, divergent R/A watermarks, overflow only in A exit untouched (D6)", async () => {
    const listRes = createConfidentialityDenyListV1({
      version: "d7-t10d",
      saltedTermHashes: [],
      deterministicPatterns: ["ORION"],
      piiCategoryRules: ["secret-token"],
    });
    if (!listRes.ok) return;
    const denyList = listRes.value;
    const extAuthB = makeBinding({
      reader_model_ref: "anthropic:claude-sonnet-4",
      reader_is_local: false,
      reader_content_authorized: true,
      content_policy_digest: POLICY_DIGEST,
    });
    const keyB: SessionContextEngineKeyV1 = {
      tenantId: TENANT_ID,
      workspaceId: WORKSPACE_ID,
      derivedWorktreeId: WORKTREE_ID,
      roleRef: "AGENTS",
      sessionId: SESSION_B,
    };
    type Harness = ReturnType<typeof createHarness>;
    const restart = (sourceId: string) => makeEnvelope({ sourceId, contextRequest: { reset: "restart" } });
    const refLine = (ref: string, text: string): string => `${ref}: [reference] (${sha256(text)})`;

    // (a) X15: the wrapper records through the front, then answers with another event's receipt.
    {
      const h = createHarness({}, { externalScreening: { denyList } });
      await h.contextEngine.noteDecision(keyB, "ok1", SESSION_B);
      const q = await h.contextEngine.prepareQuery(keyB);
      const decRef = `decision:${q.queryId}:${sha256("ok1").slice(7, 15)}:1`;
      const other = await h.front.recordSessionEvent(restart("t10d-other-1"));
      expect(other.ok).toBe(true);
      if (!other.ok) return;
      const otherCopy: unknown = JSON.parse(JSON.stringify(other));
      const ownIds: string[] = [];
      const port = createEngramSessionJournalPort({
        ingest: {
          version: 1,
          async recordSessionEvent(envelope) {
            const own = await h.front.recordSessionEvent(envelope);
            if (own.ok) ownIds.push(own.value.eventRecordId);
            return other;
          },
          recordExtraction: (batch) => h.front.recordExtraction(batch),
        },
        externalScreening: { denyList },
      });
      const env = restart("t10d-other-2");
      const out = await port.noteSessionEvent(env, { binding: extAuthB });
      expect(ownIds.length).toBe(1);
      expect(ownIds[0]).not.toBe(other.value.eventRecordId);
      expect(h.commits.filter((c) => c.idempotencyKey === env.idempotencyKey).length).toBe(1);
      expect(out.recorded).toBe(other);
      expect(out).toEqual({ recorded: otherCopy });
      expect(other.value.readySlicePayloads).toEqual({ memory: refLine(decRef, "ok1") });
    }
    // (a2) Same clause as X15: the wrapper records the event under another session.
    {
      const h = createHarness({}, { externalScreening: { denyList } });
      await h.contextEngine.noteDecision({ ...keyB, sessionId: SESSION_A }, "ok-a", SESSION_A);
      await h.contextEngine.noteDecision(keyB, "ok1", SESSION_B);
      const q = await h.contextEngine.prepareQuery(keyB);
      const refA = `decision:${q.queryId}:${sha256("ok-a").slice(7, 15)}:1`;
      const refB = `decision:${q.queryId}:${sha256("ok1").slice(7, 15)}:2`;
      const results: Awaited<ReturnType<Harness["front"]["recordSessionEvent"]>>[] = [];
      const port = createEngramSessionJournalPort({
        ingest: {
          version: 1,
          async recordSessionEvent(envelope) {
            const moved = { ...envelope, sessionPseudoId: SESSION_B, payload: speechPayload(SESSION_B, 1) };
            const result = await h.front.recordSessionEvent(moved);
            results.push(result);
            return result;
          },
          recordExtraction: (batch) => h.front.recordExtraction(batch),
        },
        externalScreening: { denyList },
      });
      const out = await port.noteSessionEvent(restart("t10d-session"), { binding: extAuthB });
      expect(results.length).toBe(1);
      expect(out.recorded).toBe(results[0]);
      expect(out.recorded.ok).toBe(true);
      if (!out.recorded.ok) return;
      expect(out.recorded.value.readySlicePayloads).toEqual({
        memory: `${refB}: ok1\n${refLine(refA, "ok-a")}`,
      });
    }
    // (b) X17 and its condition: an engine double moves one watermark or digest field of one render only.
    const spyPortResults = (h: Harness) => {
      const orig = h.front.recordSessionEvent;
      const results: Awaited<ReturnType<typeof orig>>[] = [];
      (h.front as { recordSessionEvent: typeof orig }).recordSessionEvent = async (env) => {
        const result = await orig(env);
        results.push(result);
        return result;
      };
      return results;
    };
    type Delivery = Extract<
      Awaited<ReturnType<Harness["contextEngine"]["recomputeDelivery"]>>,
      { ok: true }
    >["value"]["contextDelivery"];
    const moves: Record<string, (d: Delivery) => Delivery> = {
      cursor: (d) => ({ ...d, watermark: { ...d.watermark, cursor: String(Number(d.watermark.cursor) + 1) } }),
      queryVersion: (d) => ({ ...d, watermark: { ...d.watermark, queryVersion: d.watermark.queryVersion + 1 } }),
      queryId: (d) => ({ ...d, watermark: { ...d.watermark, queryId: `${d.watermark.queryId}x` } }),
      queryDigest: (d) => ({ ...d, queryDigest: OTHER_DIGEST }),
    };
    for (const [field, move] of Object.entries(moves)) {
      for (const side of ["R", "A"] as const) {
        const h = createHarness({}, { externalScreening: { denyList } });
        await h.contextEngine.noteDecision(keyB, "ok1", SESSION_B);
        const q = await h.contextEngine.prepareQuery(keyB);
        const decRef = `decision:${q.queryId}:${sha256("ok1").slice(7, 15)}:1`;
        const real = h.contextEngine;
        let moved = 0;
        const double: typeof real = {
          ...real,
          recomputeDelivery: async (input) => {
            const rendered = await real.recomputeDelivery(input);
            if (!rendered.ok || (input.reader === undefined) !== (side === "R")) return rendered;
            moved += 1;
            const contextDelivery = move(rendered.value.contextDelivery);
            return { ok: true as const, value: { ...rendered.value, contextDelivery } };
          },
        };
        const results = spyPortResults(h);
        const port = createEngramSessionJournalPort({
          ingest: h.front,
          contextEngine: double,
          externalScreening: { denyList },
        });
        const out = await port.noteSessionEvent(restart(`t10d-${field}-${side}`), { binding: extAuthB });
        expect([moved, results.length], `${field} moved on ${side}`).toEqual([1, 1]);
        expect(out.recorded).toBe(results[0]);
        expect(out.recorded.ok).toBe(true);
        if (!out.recorded.ok) return;
        expect(out.recorded.value.readySlicePayloads).toEqual({ memory: refLine(decRef, "ok1") });
      }
    }
    // (c) X14: a long foreign pin overflows the A render while the screened pack fits.
    {
      const h = createHarness(
        { journalPolicy: { journalEnabled: true, viewMaxTokens: 100 } },
        { externalScreening: { denyList } },
        { viewMaxTokens: 100 },
      );
      const longPin = `ORION ${"x".repeat(400)}`;
      const pinned = await h.contextEngine.notePinnedRequest(keyB, longPin);
      await h.contextEngine.noteDecision(keyB, "ok1", SESSION_B);
      const pinRef = `pinned:${pinned.queryId}:v${pinned.version}`;
      const decRef = `decision:${pinned.queryId}:${sha256("ok1").slice(7, 15)}:1`;
      const results = spyPortResults(h);
      const out = await h.journal.noteSessionEvent(restart("t10d-overflow"), { binding: extAuthB });
      expect(results.length).toBe(1);
      expect(out.recorded).toBe(results[0]);
      expect(out.recorded.ok).toBe(true);
      if (!out.recorded.ok || !out.recorded.value.contextDelivery) return;
      expect(out.recorded.value.contextDelivery.items.map((i) => i.ref)).toEqual([pinRef, decRef]);
      expect(out.recorded.value.contextDelivery.items.map((i) => i.disclosure)).toEqual([
        "reference",
        "reference",
      ]);
      expect(out.recorded.value.readySlicePayloads).toEqual({
        track: refLine(pinRef, longPin),
        memory: refLine(decRef, "ok1"),
      });
      expect(out.recorded.value.contextDelivery.byteLength).toBe(248);
      expect(out.recorded.value.contextDelivery.overflow).toBeUndefined();
      const renderedA = await h.contextEngine.recomputeDelivery({
        scope: { tenantId: TENANT_ID, workspaceId: WORKSPACE_ID },
        eventRecordId: out.recorded.value.eventRecordId,
        reader: { isLocal: false, contentAuthorized: true },
      });
      expect(renderedA.ok).toBe(true);
      if (!renderedA.ok) return;
      expect(renderedA.value.contextDelivery.items.map((i) => i.ref)).toEqual([pinRef, "pointer:decisions:1"]);
      expect(renderedA.value.contextDelivery.overflow).toBe("pinned_request_over_ceiling");
    }
  });

  it("t11: exact entry refusal messages, key count bound, sparse slice arrays, and surrogate text", async () => {
    const baseB = makeBinding();
    const protoB = JSON.parse(
      `{"__proto__":{"p":1},"tenant_id":"${TENANT_ID}","workspace_id":"${WORKSPACE_ID}",` +
        `"derived_worktree_id":"${WORKTREE_ID}","session_pseudo_id":"${SESSION_A}",` +
        `"reader_is_local":false,"reader_content_authorized":false}`,
    ) as unknown;
    expect(validateSessionContextBinding(protoB)).toStrictEqual(
      captureError("INVALID_SCHEMA", "binding contains a forbidden key."),
    );
    expect(validateSessionContextBinding({ ...baseB, ["cafe\u0301"]: 1 })).toStrictEqual(
      captureError("INVALID_SCHEMA", "binding contains a forbidden key."),
    );
    expect(validateSessionContextBinding({ ...baseB, ["k\uD800"]: 1 })).toStrictEqual(
      captureError("INVALID_SCHEMA", "binding contains an invalid key."),
    );
    expect(validateSessionContextBinding({ ...baseB, [Symbol("s")]: 1 })).toStrictEqual(
      captureError("INVALID_SCHEMA", "binding contains an invalid key."),
    );

    // O(1) key-count bound stops before reading descriptors when ownKeys exceeds allowedKeys.size.
    let descHits = 0;
    const manyKeyProxy = new Proxy(
      {},
      {
        ownKeys: () => Array.from({ length: 11 }, (_, i) => `k${i}`),
        getOwnPropertyDescriptor: () => {
          descHits += 1;
          return { enumerable: true, configurable: true, value: "x" };
        },
      },
    );
    expect(validateSessionContextBinding(manyKeyProxy)).toStrictEqual(
      captureError("INVALID_SCHEMA", "binding contains an unexpected key."),
    );
    expect(descHits).toBe(0);

    // Sparse and extra-property arrays on readOnlyPolicy.allowedSlices are refused.
    const h = createHarness();
    const sparseSlices = new Array(1);
    const extraPropSlices = Object.assign(["track"], { extra: 1 });
    const spoofedKeySlices = new Proxy(["track"], {
      ownKeys: () => ["bad", "length"],
    });
    for (const badSlices of [sparseSlices, extraPropSlices, spoofedKeySlices]) {
      expect(
        await h.journal.noteSessionEvent(makeEnvelope({ sourceId: "t11-arr" }), {
          readOnlyPolicy: { policyDigest: POLICY_DIGEST, allowedSlices: badSlices as never },
        }),
      ).toStrictEqual({
        recorded: captureError(
          "INVALID_SCHEMA",
          "host.readOnlyPolicy.allowedSlices must be a dense array.",
        ),
      });
    }

    // Sparse array inside envelope (mandateRef.rights) is refused by single-read decodeStrictJson.
    const sparseEnv = makeEnvelope({
      sourceId: "t11-sparse-env",
      mandateRef: {
        ...makeMandate("AGENTS"),
        rights: new Array(1) as unknown as readonly ["memory:context:assemble"],
      },
    });
    expect(await h.journal.noteSessionEvent(sparseEnv, {})).toStrictEqual({
      recorded: captureError("INVALID_SCHEMA", "array must be dense"),
    });

    // (R20) NFC-colliding enumerable envelope keys refuse with zero commits.
    const commitsBefore = h.commits.length;
    const nfcEnv = {
      ...makeEnvelope({ sourceId: "t11-nfc-env" }),
      ["caf\u00e9"]: 1,
      ["cafe\u0301"]: 2,
    };
    expect(await h.journal.noteSessionEvent(nfcEnv as never, {})).toStrictEqual({
      recorded: captureError("INVALID_SCHEMA", "invalid or duplicate property"),
    });
    expect(h.commits.length).toBe(commitsBefore);

    // Lone high surrogate text on screenDisclosedTextForExternalReader is refused INVALID_SCHEMA.
    const extAuthB = makeBinding({
      reader_model_ref: "anthropic:claude-sonnet-4",
      reader_is_local: false,
      reader_content_authorized: true,
    });
    expect(
      await screenDisclosedTextForExternalReader({
        ref: "r_sur",
        text: "bad\uD800text",
        digest: POLICY_DIGEST,
        slice: "memory",
        binding: extAuthB,
      }),
    ).toStrictEqual(captureError("INVALID_SCHEMA", "screenInput.text must be valid text."));
  });

  it(
    "t7: the peer and dev pins admit the pinned platform version, and engram-memory imports " +
      "nothing from the platform",
    () => {
      const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as {
        readonly dependencies?: Record<string, string>;
        readonly peerDependencies?: Record<string, string>;
        readonly peerDependenciesMeta?: Record<string, { readonly optional?: boolean }>;
        readonly devDependencies?: Record<string, string>;
      };
      expect(pkg.dependencies?.[PLATFORM_PACKAGE]).toBeUndefined();
      expect(pkg.peerDependencies?.[PLATFORM_PACKAGE]).toBe(EXPECTED_PLATFORM_VERSION);
      expect(pkg.peerDependenciesMeta?.[PLATFORM_PACKAGE]).toEqual({ optional: true });
      expect(pkg.devDependencies?.[PLATFORM_PACKAGE]).toBe(EXPECTED_PLATFORM_VERSION);

      const installed = JSON.parse(
        readFileSync(join(ROOT, "node_modules", "@sentropic", "mcp-platform", "package.json"), "utf8"),
      ) as { readonly name?: string; readonly version?: string };
      expect(installed.name).toBe(PLATFORM_PACKAGE);
      expect(installed.version).toBe(EXPECTED_PLATFORM_VERSION);

      const lock = JSON.parse(readFileSync(join(ROOT, "package-lock.json"), "utf8")) as {
        readonly packages?: Record<string, { readonly version?: string }>;
      };
      expect(lock.packages?.[`node_modules/${PLATFORM_PACKAGE}`]?.version).toBe(
        EXPECTED_PLATFORM_VERSION,
      );

      // Session-front and session-context modules import/re-export @sentropic/mcp-platform type-only.
      const sessionFiles = [
        join(ROOT, "src", "session-front-contracts.ts"),
        ...collectFiles(join(ROOT, "src", "session-front"), [".ts"]),
        ...collectFiles(join(ROOT, "src", "session-context"), [".ts"]),
      ];
      const typeOnlyRe =
        /^(?:import|export)\s+type\s+\{[^}]+\}\s+from\s+["']@sentropic\/mcp-platform\/memory["'];$/;
      const badPlatformLines: string[] = [];
      let verifiedTypeOnlyCount = 0;
      for (const file of sessionFiles) {
        const lines = readFileSync(file, "utf8").split(/\r?\n/);
        for (const line of lines) {
          if (!line.includes(PLATFORM_PACKAGE)) continue;
          if (typeOnlyRe.test(line.trim())) verifiedTypeOnlyCount += 1;
          else badPlatformLines.push(`${file}: ${line.trim()}`);
        }
      }
      expect(badPlatformLines).toEqual([]);
      expect(verifiedTypeOnlyCount).toBe(3);

      for (const distName of ["session-front-contracts.js", "session-front-contracts.cjs"]) {
        const distPath = join(ROOT, "dist", distName);
        if (existsSync(distPath)) {
          expect(readFileSync(distPath, "utf8").includes(PLATFORM_PACKAGE), distName).toBe(false);
        }
      }

      const memoryRoot = join(ROOT, "engram-memory");
      const memoryFiles = [
        join(memoryRoot, "package.json"),
        ...collectFiles(memoryRoot, [".ts", ".js"]),
      ];
      const forbidden = [PLATFORM_PACKAGE, "@sentropic/"];
      const hits: string[] = [];
      for (const file of memoryFiles) {
        const text = readFileSync(file, "utf8");
        if (forbidden.some((token) => text.includes(token))) hits.push(file);
      }
      expect(hits).toEqual([]);
    },
  );
});
