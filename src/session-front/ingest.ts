import {
  validateRawSessionEventEnvelope,
  validateSessionExtractionProposalBatch,
  type EngramSessionIngestFrontPort,
  type ExtractedCandidateItem,
  type RawSessionEventEnvelope,
  type RawSessionEventReceipt,
  type SessionContextPolicyV1,
  type SessionExtractionProposalBatch,
  type SessionExtractionReceipt,
} from "../session-front-contracts.js";
import type {
  SessionContextEngineKeyV1,
  SessionContextEngineV1,
  SessionContextReaderV1,
} from "../session-context/engine.js";
import {
  createSessionFrontEngineV1,
  type SessionFrontCandidateV1,
  type SessionFrontDeliveryV1,
  type SessionFrontEventInputV1,
  type SessionFrontExtractionInputV1,
  type SessionFrontScopeV1,
  type SessionFrontStoreV1,
} from "../../engram-memory/dist/session-front-engine.js";
import { receiptDigest } from "../../engram-memory/dist/digests.js";
import type { MemoryErrorV1, Result } from "../../engram-memory/dist/contracts/index.js";

export interface SessionFrontReadySlicesV1 {
  readonly readySlices: ReadonlyArray<"track" | "git" | "architecture" | "rules" | "memory">;
  readonly readySlicePayloads?: Partial<Record<"track" | "git" | "architecture" | "rules" | "memory", string>>;
  readonly syncState?: "synced" | "queued-degraded" | "local-only";
  readonly degradedBanner?: string;
}

export interface EngramSessionIngestFrontOptionsV1 {
  readonly store: SessionFrontStoreV1;
  readonly authorize: (input: {
    readonly input: RawSessionEventEnvelope | SessionExtractionProposalBatch;
  }) => Promise<Result<{ readonly hasMemoryIdentity: boolean }>> | Result<{ readonly hasMemoryIdentity: boolean }>;
  readonly getReadySlices: () => Promise<SessionFrontReadySlicesV1> | SessionFrontReadySlicesV1;
  readonly screenCandidate: (input: {
    readonly candidate: ExtractedCandidateItem;
  }) => Promise<Result<"allow" | "withheld">> | Result<"allow" | "withheld">;
  readonly clock?: { now(): number };
  readonly journalPolicy?:
    | Partial<SessionContextPolicyV1>
    | ((scope: SessionFrontScopeV1) => Promise<Partial<SessionContextPolicyV1> | undefined> | Partial<SessionContextPolicyV1> | undefined);
  readonly contextEngine?: SessionContextEngineV1;
  readonly maxTokensOverride?: number;
  readonly countTokens?: (text: string) => number;
}

const KNOWN_SLICES = ["track", "git", "architecture", "rules", "memory"] as const;
type KnownSlice = (typeof KNOWN_SLICES)[number];

function isKnownSlice(value: unknown): value is KnownSlice {
  return typeof value === "string" && (KNOWN_SLICES as readonly string[]).includes(value);
}

function fail(code: MemoryErrorV1["code"], message: string, retryable = false): Result<never> {
  return { ok: false, error: { operation: "capture", code, message, retryable } };
}

function refusedIdentity(): Result<never> {
  return fail("UNAUTHORIZED", "Session write requires a verified memory identity.");
}

function checkDeadline(deadlineAt: string, clock: EngramSessionIngestFrontOptionsV1["clock"]): Result<never> | undefined {
  if (clock === undefined) return undefined;
  let now: number;
  try {
    now = clock.now();
  } catch {
    return fail("STORE_UNAVAILABLE", "Session front clock is unavailable.", true);
  }
  if (!Number.isFinite(now)) {
    return fail("STORE_UNAVAILABLE", "Session front clock is unavailable.", true);
  }
  if (Date.parse(deadlineAt) <= now) {
    return fail("DEADLINE_EXCEEDED", "Session write arrived after deadlineAt.");
  }
  return undefined;
}

async function checkIdentity(
  authorize: EngramSessionIngestFrontOptionsV1["authorize"],
  input: RawSessionEventEnvelope | SessionExtractionProposalBatch,
): Promise<Result<never> | undefined> {
  let decision: Result<{ readonly hasMemoryIdentity: boolean }>;
  try {
    decision = await authorize({ input });
  } catch {
    return refusedIdentity();
  }
  if (!decision.ok || decision.value.hasMemoryIdentity !== true) {
    return refusedIdentity();
  }
  return undefined;
}

interface ResolvedDelivery {
  readonly readySlices: readonly KnownSlice[];
  readonly readySlicePayloads?: Partial<Record<KnownSlice, string>>;
  readonly delivery: SessionFrontDeliveryV1;
}

async function resolveDelivery(
  getReadySlices: EngramSessionIngestFrontOptionsV1["getReadySlices"],
): Promise<Result<ResolvedDelivery>> {
  let provided: SessionFrontReadySlicesV1;
  try {
    provided = await getReadySlices();
  } catch {
    return fail("STORE_UNAVAILABLE", "Ready slices are unavailable.", true);
  }
  if (provided === null || typeof provided !== "object" || !Array.isArray(provided.readySlices)) {
    return fail("INVALID_SCHEMA", "Ready slices provider returned an invalid shape.");
  }
  const readySlices = [...new Set(provided.readySlices)].filter(isKnownSlice);
  let readySlicePayloads: Partial<Record<KnownSlice, string>> | undefined;
  const payloads = provided.readySlicePayloads;
  if (payloads !== undefined && payloads !== null && typeof payloads === "object") {
    const filtered: Partial<Record<KnownSlice, string>> = {};
    for (const key of readySlices) {
      const text = (payloads as Partial<Record<string, unknown>>)[key];
      if (typeof text === "string") filtered[key] = text;
    }
    if (Object.keys(filtered).length > 0) readySlicePayloads = filtered;
  }
  const syncState = provided.syncState ?? "synced";
  if (syncState !== "synced" && syncState !== "queued-degraded" && syncState !== "local-only") {
    return fail("INVALID_SCHEMA", "Ready slices provider returned an unknown sync state.");
  }
  if (syncState === "queued-degraded") {
    const banner = provided.degradedBanner;
    if (typeof banner !== "string" || banner.length === 0) {
      return fail("INVALID_SCHEMA", "Degraded mode requires a user-visible banner.");
    }
    return { ok: true, value: { readySlices, ...(readySlicePayloads && { readySlicePayloads }), delivery: { syncState, degradedBanner: banner } } };
  }
  return { ok: true, value: { readySlices, ...(readySlicePayloads && { readySlicePayloads }), delivery: { syncState } } };
}

function payloadCitation(payload: RawSessionEventEnvelope["payload"]): SessionFrontEventInputV1["citation"] {
  switch (payload.kind) {
    case "speech_turn":
    case "tool_result":
      return { ...payload.sessionCitation };
    case "file_ref":
      return payload.sessionCitation === undefined ? undefined : { ...payload.sessionCitation };
    default:
      return undefined;
  }
}

function envelopeKey(body: RawSessionEventEnvelope): SessionContextEngineKeyV1 {
  return {
    tenantId: body.tenantId,
    workspaceId: body.workspaceId,
    derivedWorktreeId: body.derivedWorktreeId,
    ...(body.mandateRef !== null && typeof body.mandateRef.role === "string"
      ? { roleRef: body.mandateRef.role }
      : {}),
    sessionId: body.sessionPseudoId,
  };
}

async function checkJournalEnabled(
  options: EngramSessionIngestFrontOptionsV1,
  scope: SessionFrontScopeV1,
  hasRequest: boolean,
): Promise<Result<{ readonly viewMaxTokens?: number }>> {
  const unavailable = (): Result<never> =>
    fail("CAPABILITY_UNAVAILABLE", "Session journal is not enabled for this workspace.");
  if (options.journalPolicy === undefined) {
    return options.contextEngine !== undefined || hasRequest
      ? unavailable()
      : { ok: true, value: {} };
  }
  try {
    const policy =
      typeof options.journalPolicy === "function"
        ? await options.journalPolicy({ ...scope })
        : options.journalPolicy;
    if (
      policy !== null &&
      typeof policy === "object" &&
      !Array.isArray(policy) &&
      policy.journalEnabled === true &&
      (!hasRequest || options.contextEngine !== undefined)
    ) {
      const vmt = policy.viewMaxTokens;
      const viewMaxTokens =
        typeof vmt === "number" && Number.isSafeInteger(vmt) && vmt >= 1 ? vmt : undefined;
      return { ok: true, value: viewMaxTokens === undefined ? {} : { viewMaxTokens } };
    }
    return unavailable();
  } catch {
    return unavailable();
  }
}

export interface IngestRecordWithReaderResultV1 {
  readonly result: Result<RawSessionEventReceipt>;
  readonly viewMaxTokens?: number;
}

export interface IngestInternalHandleV1 {
  readonly originalRecordSessionEvent: EngramSessionIngestFrontPort["recordSessionEvent"];
  readonly contextEngine?: SessionContextEngineV1;
  readonly store: SessionFrontStoreV1;
  readonly maxTokensOverride?: number;
  readonly countTokens?: (text: string) => number;
  readonly recordWithReader: (
    envelope: RawSessionEventEnvelope,
    reader?: SessionContextReaderV1,
  ) => Promise<IngestRecordWithReaderResultV1>;
}

const INGEST_HANDLES = new WeakMap<EngramSessionIngestFrontPort, IngestInternalHandleV1>();
const RECEIPT_BUDGETS = new WeakMap<object, { readonly viewMaxTokens?: number }>();

export function getIngestInternalHandle(
  port: EngramSessionIngestFrontPort,
): IngestInternalHandleV1 | undefined {
  return INGEST_HANDLES.get(port);
}

export function getIngestReceiptBudget(
  receiptValue: object,
): { readonly viewMaxTokens?: number } | undefined {
  return RECEIPT_BUDGETS.get(receiptValue);
}

const FACTS_SLOT_KEY = "__engram_sj2c_facts_v1__";

interface IngestFactsSlotV1 {
  readonly eventRecordId: string;
  readonly sessionPseudoId: string;
  readonly store: SessionFrontStoreV1;
  readonly contextEngine?: SessionContextEngineV1;
  readonly viewMaxTokens?: number;
  readonly maxTokensOverride?: number;
  readonly countTokens?: (text: string) => number;
}

function factsSlotMap(): Map<string, unknown> | undefined {
  try {
    const g = globalThis as unknown as Record<string, unknown>;
    const existing = g[FACTS_SLOT_KEY];
    if (existing instanceof Map) return existing as Map<string, unknown>;
    return undefined;
  } catch {
    return undefined;
  }
}

function factsSlotKey(tenantId: string, workspaceId: string, idempotencyKey: string): string {
  return JSON.stringify([tenantId, workspaceId, idempotencyKey]);
}

/**
 * Product adapter implementing `EngramSessionIngestFrontPort` over the neutral
 * L0 engine. The store travels through the injected port; this module keeps no
 * native, database, or model-SDK import.
 */
export function createEngramSessionIngestFront(
  options: EngramSessionIngestFrontOptionsV1,
): EngramSessionIngestFrontPort {
  const engine = createSessionFrontEngineV1(options.store);
  const fillFactsSlot = (
    body: RawSessionEventEnvelope,
    eventRecordId: string,
    viewMaxTokens: number | undefined,
  ): void => {
    try {
      const map = factsSlotMap();
      if (map === undefined) return;
      const slotKey = factsSlotKey(body.tenantId, body.workspaceId, body.idempotencyKey);
      if (!map.has(slotKey)) return;
      const facts: IngestFactsSlotV1 = {
        eventRecordId,
        sessionPseudoId: body.sessionPseudoId,
        store: options.store,
        ...(options.contextEngine === undefined ? {} : { contextEngine: options.contextEngine }),
        ...(viewMaxTokens === undefined ? {} : { viewMaxTokens }),
        ...(options.maxTokensOverride === undefined
          ? {}
          : { maxTokensOverride: options.maxTokensOverride }),
        ...(options.countTokens === undefined ? {} : { countTokens: options.countTokens }),
      };
      map.set(slotKey, facts);
    } catch {
      return;
    }
  };
  const internal = {
    async recordWithReader(
      envelope: RawSessionEventEnvelope,
      reader?: SessionContextReaderV1,
    ): Promise<IngestRecordWithReaderResultV1> {
      try {
        const valid = validateRawSessionEventEnvelope(envelope);
        if (!valid.ok) return { result: valid };
        const late = checkDeadline(valid.value.deadlineAt, options.clock);
        if (late) return { result: late };
        const identity = await checkIdentity(options.authorize, valid.value);
        if (identity) return { result: identity };
        const body = valid.value;
        const policyCheck = await checkJournalEnabled(
          options,
          { tenantId: body.tenantId, workspaceId: body.workspaceId },
          body.contextRequest !== undefined,
        );
        if (!policyCheck.ok) return { result: policyCheck };
        const viewMaxTokens = policyCheck.value.viewMaxTokens;
        const slices = await resolveDelivery(options.getReadySlices);
        if (!slices.ok) return { result: slices };
        const key = options.contextEngine ? envelopeKey(body) : undefined;
        const preparedQuery =
          body.contextRequest !== undefined && options.contextEngine && key
            ? await options.contextEngine.prepareQuery(key)
            : undefined;
        const contextQuery = preparedQuery
          ? { queryId: preparedQuery.queryId, queryVersion: preparedQuery.version }
          : undefined;
        const citation = payloadCitation(body.payload);
        const input: SessionFrontEventInputV1 = {
          scope: { tenantId: body.tenantId, workspaceId: body.workspaceId },
          idempotencyKey: body.idempotencyKey,
          worktreeId: body.derivedWorktreeId,
          sessionRef: body.sessionPseudoId,
          purposeRef: body.purposeRef,
          retention: body.retention,
          actorRef: body.actorPseudoId,
          cloneId: body.cloneId,
          assignmentDigest: body.mandateRef === null ? null : receiptDigest("session-mandate", { ...body.mandateRef }),
          occurredAt: body.occurredAt,
          payload: body.payload,
          ...(citation !== undefined && { citation }),
          ...(body.payload.kind === "speech_turn" && body.payload.boundedTurnText !== undefined && {
            text: body.payload.boundedTurnText,
          }),
          ...(body.payload.kind === "speech_turn" && body.payload.truncatedInProjection !== undefined && {
            truncatedInProjection: body.payload.truncatedInProjection,
          }),
          ...(body.contextRequest !== undefined && {
            contextRequest: body.contextRequest as unknown as Readonly<Record<string, unknown>>,
          }),
          queueExtraction: body.payload.kind === "speech_turn"
            ? body.payload.triggerTurnSweep
            : body.payload.kind === "context_saturation",
        };
        const recorded = await engine.recordEvent(input, slices.value.delivery, contextQuery);
        if (!recorded.ok) return { result: recorded };
        const receipt = recorded.value;
        if (options.contextEngine && key) {
          await options.contextEngine.noteSessionEvent(key);
        }
        const delivered =
          body.contextRequest !== undefined && options.contextEngine
            ? await options.contextEngine.recomputeDelivery({
                scope: input.scope,
                eventRecordId: receipt.eventRecordId,
                ...(reader === undefined ? {} : { reader }),
              })
            : undefined;
        if (delivered && !delivered.ok) return { result: delivered };
        const readySlices = delivered
          ? delivered.value.readySlices
          : options.contextEngine
            ? []
            : slices.value.readySlices;
        const readySlicePayloads = delivered
          ? delivered.value.readySlicePayloads
          : options.contextEngine
            ? undefined
            : slices.value.readySlicePayloads;
        const out = {
          ...(viewMaxTokens === undefined ? {} : { viewMaxTokens }),
          result: {
            ok: true as const,
            value: {
              status: receipt.status,
              eventRecordId: receipt.eventRecordId,
              recordDigest: receipt.recordDigest,
              cursor: receipt.cursor,
              extractionDisposition: receipt.extractionDisposition,
              syncState: slices.value.delivery.syncState,
              ...(slices.value.delivery.syncState === "queued-degraded" && {
                degradedBanner: slices.value.delivery.degradedBanner,
              }),
              readySlices: [...readySlices],
              ...(readySlicePayloads && { readySlicePayloads: { ...readySlicePayloads } }),
              ...(delivered && { contextDelivery: delivered.value.contextDelivery }),
              h2aProactiveRoleAnalysisQueued: receipt.roleAnalysisQueued,
              extractionSweepScheduled: receipt.extractionSweepScheduled,
              transactionReceiptDigest: receipt.transactionReceiptDigest,
            },
          },
        };
        try {
          fillFactsSlot(body, receipt.eventRecordId, viewMaxTokens);
        } catch {
          return out;
        }
        RECEIPT_BUDGETS.set(
          out.result.value,
          viewMaxTokens === undefined ? {} : { viewMaxTokens },
        );
        return out;
      } catch {
        return { result: fail("STORE_UNAVAILABLE", "Session front could not complete the write.", true) };
      }
    },
  };
  const port: EngramSessionIngestFrontPort = {
    version: 1 as const,
    async recordSessionEvent(envelope: RawSessionEventEnvelope): Promise<Result<RawSessionEventReceipt>> {
      return (await internal.recordWithReader(envelope, undefined)).result;
    },

    async recordExtraction(batch: SessionExtractionProposalBatch): Promise<Result<SessionExtractionReceipt>> {
      try {
        const valid = validateSessionExtractionProposalBatch(batch);
        if (!valid.ok) return valid;
        const late = checkDeadline(valid.value.deadlineAt, options.clock);
        if (late) return late;
        const identity = await checkIdentity(options.authorize, valid.value);
        if (identity) return identity;
        const body = valid.value;
        const policyCheck = await checkJournalEnabled(
          options,
          { tenantId: body.tenantId, workspaceId: body.workspaceId },
          false,
        );
        if (!policyCheck.ok) return policyCheck;
        const input: SessionFrontExtractionInputV1<SessionFrontCandidateV1> = {
          scope: { tenantId: body.tenantId, workspaceId: body.workspaceId },
          idempotencyKey: body.idempotencyKey,
          worktreeId: body.derivedWorktreeId,
          sessionRef: body.sessionPseudoId,
          purposeRef: body.purposeRef,
          retention: body.retention,
          sourceEventRecordIds: [...body.sourceEventRecordIds],
          extractor: { ...body.extractor },
          candidates: body.candidates.map((candidate) => ({ ...candidate })),
        };
        const verdicts = new Map<string, "allow" | "withheld">();
        for (const candidate of body.candidates) {
          let screened: Result<"allow" | "withheld">;
          try {
            screened = await options.screenCandidate({ candidate });
          } catch {
            return fail("STORE_UNAVAILABLE", "Candidate screening is unavailable.", true);
          }
          if (!screened.ok) return screened;
          if (screened.value !== "allow" && screened.value !== "withheld") {
            return fail("INVALID_SCHEMA", "Candidate screening returned an unexpected verdict.");
          }
          verdicts.set(candidate.localCandidateKey, screened.value);
        }
        const committed = await engine.recordExtraction(input, (candidate) => ({
          ok: true as const,
          value: verdicts.get(candidate.localCandidateKey) ?? ("withheld" as const),
        }));
        if (!committed.ok) return committed;
        const receipt = committed.value;
        if (options.contextEngine && receipt.annotatedThroughOrdinal !== undefined) {
          options.contextEngine.noteShadowAnnotated(
            {
              tenantId: body.tenantId,
              workspaceId: body.workspaceId,
              derivedWorktreeId: body.derivedWorktreeId,
              sessionId: body.sessionPseudoId,
            },
            receipt.annotatedThroughOrdinal,
            receipt.batchCursor,
          );
        }
        return {
          ok: true,
          value: {
            status: receipt.status,
            batchCursor: receipt.batchCursor,
            outcomes: receipt.outcomes.map((outcome) => ({
              localCandidateKey: outcome.localCandidateKey,
              candidateId: outcome.candidateId,
              domain: outcome.domain,
              reviewStatus: "proposed" as const,
              verdictAuthority: outcome.domain === "harness" ? ("h2a" as const) : ("track" as const),
              recordDigest: outcome.recordDigest,
            })),
            d7BlockedKeys: [...receipt.d7BlockedKeys],
            sourceDispositions: { ...receipt.sourceDispositions },
            transactionReceiptDigest: receipt.transactionReceiptDigest,
          },
        };
      } catch {
        return fail("STORE_UNAVAILABLE", "Session front could not complete the write.", true);
      }
    },
  };
  INGEST_HANDLES.set(port, {
    originalRecordSessionEvent: port.recordSessionEvent,
    ...(options.contextEngine === undefined ? {} : { contextEngine: options.contextEngine }),
    store: options.store,
    ...(options.maxTokensOverride === undefined ? {} : { maxTokensOverride: options.maxTokensOverride }),
    ...(options.countTokens === undefined ? {} : { countTokens: options.countTokens }),
    recordWithReader: internal.recordWithReader,
  });
  return port;
}
