import type { Cursor, Digest, Instant, MemoryErrorCode, Result, RetentionV1 } from "./contracts/index.js";
import { CanonicalJsonError, normalizeCanonicalJson } from "./canonical-json.js";
import { receiptDigest, recordIdFromDigest } from "./digests.js";
import { assertDigest, assertString, isCanonicalCursor } from "./validation.js";

export interface SessionFrontScopeV1 {
  readonly tenantId: string;
  readonly workspaceId: string;
}

export interface SessionFrontCitationV1 {
  readonly sessionId: string;
  readonly entryId: string;
  readonly ordinal: number;
  readonly contentDigest: Digest;
  readonly branchEpoch?: number;
  readonly parentEntryId?: string;
}

export type SessionFrontDispositionV1 = "pending_extraction" | "proposed" | "empty_verified" | "withheld_d7";
type TerminalDisposition = Exclude<SessionFrontDispositionV1, "pending_extraction">;

interface SessionFrontWrite {
  readonly scope: SessionFrontScopeV1;
  readonly idempotencyKey: string;
  readonly worktreeId: string;
  readonly sessionRef: string;
  readonly purposeRef: string;
  readonly retention: RetentionV1;
}

interface EventBody extends SessionFrontWrite {
  readonly actorRef: string;
  readonly cloneId: string;
  readonly assignmentDigest: Digest | null;
  readonly occurredAt: Instant;
  readonly payload: Readonly<Record<string, unknown>> & { readonly kind: string };
  readonly citation?: SessionFrontCitationV1;
}

export interface SessionFrontWatermarkNeutralV1 {
  readonly queryId: string;
  readonly queryVersion: number;
  readonly cursor: Cursor;
}

export interface SessionFrontContextRecordV1 {
  readonly request: Readonly<Record<string, unknown>>;
  readonly answeredWatermark: SessionFrontWatermarkNeutralV1;
}

export interface SessionFrontEventInputV1 extends EventBody {
  readonly text?: string;
  readonly truncatedInProjection?: boolean;
  readonly queueExtraction: boolean;
  readonly contextRequest?: Readonly<Record<string, unknown>>;
}

export type SessionFrontDeliveryV1 =
  | { readonly syncState: "synced" | "local-only" }
  | { readonly syncState: "queued-degraded"; readonly degradedBanner: string };

export interface SessionFrontEventReceiptV1 {
  readonly status: "recorded" | "duplicate_exact";
  readonly eventRecordId: string;
  readonly recordDigest: Digest;
  readonly cursor: Cursor;
  readonly extractionDisposition: SessionFrontDispositionV1;
  readonly delivery: SessionFrontDeliveryV1;
  readonly roleAnalysisQueued: boolean;
  readonly extractionSweepScheduled: boolean;
  readonly contextRecord?: SessionFrontContextRecordV1;
  readonly transactionReceiptDigest: Digest;
}

export interface SessionFrontCandidateV1 extends Readonly<Record<string, unknown>> {
  readonly localCandidateKey: string;
  readonly domain: "project" | "harness";
  readonly sourceEventRecordIds: readonly string[];
}

export interface SessionFrontExtractionInputV1<Candidate extends SessionFrontCandidateV1> extends SessionFrontWrite {
  readonly sourceEventRecordIds: readonly string[];
  readonly extractor: Readonly<Record<string, string>>;
  readonly candidates: readonly Candidate[];
}

export interface SessionFrontExtractionReceiptV1 {
  readonly status: "committed" | "duplicate_exact";
  readonly batchCursor: Cursor;
  readonly outcomes: readonly {
    readonly localCandidateKey: string;
    readonly candidateId: string;
    readonly domain: SessionFrontCandidateV1["domain"];
    readonly recordDigest: Digest;
  }[];
  readonly d7BlockedKeys: readonly string[];
  readonly sourceDispositions: Readonly<Record<string, TerminalDisposition>>;
  readonly annotatedThroughOrdinal?: number;
  readonly transactionReceiptDigest: Digest;
}

interface CommitIdentity {
  readonly scope: SessionFrontScopeV1;
  readonly idempotencyKey: string;
  readonly inputDigest: Digest;
}

type EventCommit = CommitIdentity & {
  readonly kind: "event";
  readonly event: EventBody;
  readonly turnText?: {
    readonly citation: SessionFrontCitationV1;
    readonly text: string;
    readonly truncatedInProjection: boolean;
  };
  /** Advance the scope's session/branch high-water mark using max in the same commit. */
  readonly ordinal?: { readonly sessionId: string; readonly branchEpoch: number; readonly throughOrdinal: number };
  readonly contextRecord?: SessionFrontContextRecordV1;
  readonly receipt: SessionFrontEventReceiptV1;
};

type ExtractionCommit = CommitIdentity & {
  readonly kind: "extraction";
  readonly extraction: Omit<SessionFrontExtractionInputV1<SessionFrontCandidateV1>, "candidates">;
  readonly candidates: readonly SessionFrontCandidateV1[];
  readonly receipt: SessionFrontExtractionReceiptV1;
};

export type SessionFrontCommitV1 = EventCommit | ExtractionCommit;
type Replay = Pick<EventCommit, "kind" | "inputDigest" | "receipt"> | Pick<ExtractionCommit, "kind" | "inputDigest" | "receipt">;

export interface SessionFrontFrameScopeV1 extends SessionFrontScopeV1 {
  readonly worktreeId: string;
  readonly sessionRef: string;
  readonly mandateDigest: Digest | null;
  readonly taskId: string;
  readonly branchId: string;
}

export interface SessionFrontFrameOperationV1 {
  readonly operationId: string;
  readonly inputDigest: Digest;
  readonly expectedParent: Digest | null;
}

export interface SessionFrontFrameCommitV1 extends SessionFrontFrameOperationV1 {
  readonly kind: "frame";
  readonly scope: SessionFrontFrameScopeV1;
  /** Journal digest binding the verified request digest to its address, operation ID and parent. */
  readonly inputDigest: Digest;
  readonly root: Digest;
  readonly cursor: Cursor;
  /** Original wire bytes as a JSON-compatible array of octets. */
  readonly receiptBytes: readonly number[];
}

/** All durable session journal records, including frames introduced in J1. */
export type SessionFrontJournalCommitV1 = SessionFrontCommitV1 | SessionFrontFrameCommitV1;

export type SessionFrontFrameCommitResultV1 =
  | { readonly status: "committed"; readonly receiptBytes: Uint8Array }
  | { readonly status: "conflict" };

export interface SessionFrontFrameTransactionV1 {
  readReplay(
    scope: SessionFrontFrameScopeV1,
    operationId: string,
  ): Promise<Pick<SessionFrontFrameCommitV1, "inputDigest" | "receiptBytes"> | undefined>;
  readHead(scope: SessionFrontFrameScopeV1): Promise<Digest | null>;
  /**
   * Stage one record in the enclosing journal transaction. The frame head and replay
   * lookup must reflect the same committed records and be rebuildable from them.
   */
  write(commit: SessionFrontFrameCommitV1): Promise<void>;
}

export interface SessionFrontTransactionV1 {
  /** Next write cursor in this transaction. Read-only transactions do not advance it. */
  readonly cursor: Cursor;
  /** Optional frame capability at the same durable serialization point as ordinary writes. */
  readonly frames?: SessionFrontFrameTransactionV1;
  readReplay(kind: Replay["kind"], idempotencyKey: string): Promise<Replay | undefined>;
  /** Return only the scope and disposition of an already-committed event, including other scopes. */
  readEvent(eventRecordId: string): Promise<{
    readonly scope: SessionFrontScopeV1;
    readonly disposition: SessionFrontDispositionV1;
    readonly ordinal?: number;
    readonly sessionRef?: string;
    readonly contextRecord?: SessionFrontContextRecordV1;
  } | undefined>;
  /**
   * Stage a canonical commit. The same write includes the replay receipt, source disposition updates,
   * ordinal advance, and any required sync outbox or post-commit signals from the receipt.
   */
  write(commit: SessionFrontCommitV1): Promise<void>;
}

export interface SessionFrontStoreV1 {
  /**
   * Run against one consistent view and serialize conflicting writes. Commit staged work only if
   * apply succeeds, and return its value only once the commit is durable.
   */
  transact<T>(scope: SessionFrontScopeV1, apply: (transaction: SessionFrontTransactionV1) => Promise<Result<T>>): Promise<Result<T>>;
}

function refuse(code: MemoryErrorCode, message: string): Result<never> {
  return { ok: false, error: { operation: "capture", code, message, retryable: code === "STORE_UNAVAILABLE" } };
}

function recordIdentity(prefix: string, digest: Digest): string {
  return prefix + recordIdFromDigest(digest).slice("mem_".length);
}

function boundedText(text: string): { text: string; truncatedInProjection: boolean } {
  const { read } = new TextEncoder().encodeInto(text, new Uint8Array(65_536));
  return { text: text.slice(0, read), truncatedInProjection: read < text.length };
}

/**
 * Drop explicit `undefined` values from optional properties before canonical
 * hashing. Under `exactOptionalPropertyTypes: false` a caller may pass
 * `citation: undefined`; `normalizeCanonicalJson` rejects `undefined`, so the
 * engine strips it instead of throwing past the `Promise<Result<...>>`
 * boundary.
 */
function stripUndefined<T>(value: T, seen = new WeakSet<object>()): T {
  if (Array.isArray(value)) {
    if (seen.has(value)) throw new CanonicalJsonError("cyclic value is not JSON");
    seen.add(value);
    const out = value.map((item) => stripUndefined(item, seen));
    seen.delete(value);
    return out as unknown as T;
  }
  if (value !== null && typeof value === "object") {
    if (seen.has(value)) throw new CanonicalJsonError("cyclic value is not JSON");
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) return value;
    if (Object.getOwnPropertySymbols(value).length > 0) return value;
    seen.add(value);
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      if (item !== undefined) out[key] = stripUndefined(item, seen);
    }
    seen.delete(value);
    return out as T;
  }
  return value;
}

async function transact<T>(
  store: SessionFrontStoreV1,
  scope: SessionFrontScopeV1,
  apply: (transaction: SessionFrontTransactionV1) => Promise<Result<T>>,
): Promise<Result<T>> {
  try {
    return await store.transact(scope, apply);
  } catch (error) {
    if (error instanceof CanonicalJsonError) {
      return refuse("INVALID_SCHEMA", "Session-front input is not canonical JSON.");
    }
    return refuse("STORE_UNAVAILABLE", "Session storage could not complete the transaction.");
  }
}

function checkCursor(tx: SessionFrontTransactionV1): Result<never> | undefined {
  if (!isCanonicalCursor(tx.cursor)) {
    return refuse("STORE_UNAVAILABLE", "Session storage returned a non-canonical cursor.");
  }
  return undefined;
}

const MAX_FRAME_RECEIPT_BYTES = 1_048_576;
const typedArrayPrototype = Object.getPrototypeOf(Uint8Array.prototype);
const typedArrayLength = Object.getOwnPropertyDescriptor(typedArrayPrototype, "length")!.get!;
const typedArrayName = Object.getOwnPropertyDescriptor(typedArrayPrototype, Symbol.toStringTag)!.get!;

function readFrameFields<const Key extends string>(value: unknown, keys: readonly Key[]): Record<Key, unknown> {
  if (!isPlainRecord(value) || Reflect.ownKeys(value).length !== keys.length) throw new Error("Invalid frame fields");
  return Object.fromEntries(keys.map((key) => {
    const field = Reflect.getOwnPropertyDescriptor(value, key);
    if (!field?.enumerable || !("value" in field)) throw new Error("Invalid frame field");
    return [key, field.value];
  })) as Record<Key, unknown>;
}

function frameId(value: unknown): string {
  if (typeof value !== "string" || value.length > 512) throw new Error("Invalid frame identifier");
  assertString(value, "frame identifier");
  if (!value.trim() || /[\x00-\x1f\x7f]/u.test(value) || normalizeCanonicalJson(value) !== value) {
    throw new Error("Invalid frame identifier");
  }
  return value;
}

/** Commit a pre-authorized request. The caller verifies its wire digest and supplies a pure receipt builder. */
export async function commitSessionFrontFrameV1(
  store: SessionFrontStoreV1,
  scope: SessionFrontFrameScopeV1,
  operation: SessionFrontFrameOperationV1,
  prepare: (cursor: Cursor) => { readonly root: Digest; readonly receiptBytes: Uint8Array },
): Promise<Result<SessionFrontFrameCommitResultV1>> {
  return commitSessionFrontFrame(store, scope, operation, prepare);
}

/** Internal wire adapter: map only an operation replay with a changed digest to a frame conflict. */
export function commitSessionFrontFrameForWireV1(...args: Parameters<typeof commitSessionFrontFrameV1>) {
  return commitSessionFrontFrame(...args, true);
}

async function commitSessionFrontFrame(
  store: SessionFrontStoreV1,
  scope: SessionFrontFrameScopeV1,
  operation: SessionFrontFrameOperationV1,
  prepare: (cursor: Cursor) => { readonly root: Digest; readonly receiptBytes: Uint8Array },
  replayMismatchIsConflict = false,
): Promise<Result<SessionFrontFrameCommitResultV1>> {
  let frame: SessionFrontFrameScopeV1;
  let operationId: string;
  let expectedParent: Digest | null;
  let inputDigest: Digest;
  try {
    const address = readFrameFields(scope, ["tenantId", "workspaceId", "worktreeId", "sessionRef", "mandateDigest", "taskId", "branchId"]);
    const mandate = address.mandateDigest;
    if (mandate !== null) assertDigest(mandate, "mandateDigest");
    frame = {
      tenantId: frameId(address.tenantId), workspaceId: frameId(address.workspaceId), worktreeId: frameId(address.worktreeId),
      sessionRef: frameId(address.sessionRef), mandateDigest: mandate, taskId: frameId(address.taskId), branchId: frameId(address.branchId),
    };
    const request = readFrameFields(operation, ["operationId", "inputDigest", "expectedParent"]);
    operationId = frameId(request.operationId);
    assertDigest(request.inputDigest, "inputDigest");
    if (request.expectedParent !== null) assertDigest(request.expectedParent, "expectedParent");
    expectedParent = request.expectedParent;
    if (typeof prepare !== "function") throw new Error("Invalid frame builder");
    inputDigest = receiptDigest("session-frame-input", { scope: frame, operationId, inputDigest: request.inputDigest, expectedParent });
  } catch {
    return refuse("INVALID_SCHEMA", "The frame address or operation is invalid.");
  }
  const { tenantId, workspaceId } = frame;
  const conflict = { ok: true, value: { status: "conflict" } } as const;
  return transact<SessionFrontFrameCommitResultV1>(store, { tenantId, workspaceId }, async (tx) => {
    const frames = tx.frames;
    if (frames === undefined) {
      return refuse("CAPABILITY_UNAVAILABLE", "Session storage does not support atomic frame commits.");
    }

    const replay = await frames.readReplay(frame, operationId);
    if (replay !== undefined) {
      if (replay.inputDigest !== inputDigest) {
        if (replayMismatchIsConflict) return conflict;
        return refuse("DIGEST_CONFLICT", "The operation ID already identifies a different frame request.");
      }
      const bytes = replay.receiptBytes;
      if (Array.isArray(bytes) && bytes.length > 0 && bytes.length <= MAX_FRAME_RECEIPT_BYTES) {
        const copy = new Uint8Array(bytes.length);
        for (let index = 0; index < copy.length; index += 1) {
          const byte = Object.getOwnPropertyDescriptor(bytes, index)?.value;
          if (!Number.isInteger(byte) || byte < 0 || byte > 255) {
            return refuse("STORE_UNAVAILABLE", "The journal contains an invalid frame receipt.");
          }
          copy[index] = byte;
        }
        return { ok: true, value: { status: "committed", receiptBytes: copy } };
      }
      return refuse("STORE_UNAVAILABLE", "The journal contains an invalid frame receipt.");
    }
    if (await frames.readHead(frame) !== expectedParent) return conflict;

    const invalidCursor = checkCursor(tx);
    if (invalidCursor !== undefined) return invalidCursor;
    let root: Digest;
    let bytes: Uint8Array;
    try {
      const prepared = prepare(tx.cursor);
      root = prepared.root;
      const receipt = prepared.receiptBytes;
      const length = typedArrayName.call(receipt) === "Uint8Array" ? typedArrayLength.call(receipt) : 0;
      if (!length || length > MAX_FRAME_RECEIPT_BYTES) throw new Error("Invalid receipt bytes");
      bytes = new Uint8Array(length);
      for (let index = 0; index < length; index += 1) bytes[index] = receipt[index]!;
    } catch {
      return refuse("INVALID_SCHEMA", "Frame preparation failed or returned invalid receipt bytes.");
    }
    try {
      assertDigest(root, "root");
      if (root === expectedParent) throw new Error("Root did not advance");
    } catch {
      return refuse("INVALID_DIGEST", "A committed frame must have a valid successor root.");
    }
    await frames.write({
      kind: "frame", scope: frame, operationId, inputDigest, expectedParent,
      root, cursor: tx.cursor, receiptBytes: Array.from(bytes),
    });
    return { ok: true, value: { status: "committed", receiptBytes: bytes } };
  });
}

function isPlainRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return false;
  return Object.getOwnPropertySymbols(value).length === 0;
}

function parseContextQuery(
  value: unknown,
): { readonly queryId: string; readonly queryVersion: number } | undefined {
  try {
    if (!isPlainRecord(value)) return undefined;
    let queryId: unknown;
    let queryVersion: unknown;
    let hasQueryId = false;
    let hasQueryVersion = false;
    for (const key of Object.getOwnPropertyNames(value)) {
      if (key === "__proto__") return undefined;
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (!descriptor || !descriptor.enumerable || !("value" in descriptor)) return undefined;
      if (key === "queryId") {
        queryId = descriptor.value;
        hasQueryId = true;
      } else if (key === "queryVersion") {
        queryVersion = descriptor.value;
        hasQueryVersion = true;
      } else {
        return undefined;
      }
    }
    if (!hasQueryId || !hasQueryVersion) return undefined;
    if (typeof queryId !== "string" || queryId.length === 0) return undefined;
    if (typeof queryVersion !== "number" || !Number.isSafeInteger(queryVersion) || queryVersion < 1) {
      return undefined;
    }
    return { queryId, queryVersion };
  } catch {
    return undefined;
  }
}

export function createSessionFrontEngineV1(store: SessionFrontStoreV1) {
  return {
    async recordEvent(
      input: SessionFrontEventInputV1,
      delivery: SessionFrontDeliveryV1,
      contextQuery?: { readonly queryId: string; readonly queryVersion: number },
    ): Promise<Result<SessionFrontEventReceiptV1>> {
      let cleaned: SessionFrontEventInputV1;
      let inputDigest: Digest;
      try {
        cleaned = stripUndefined(input);
        const { deliveryPath: _deliveryPath, ...speech } = cleaned.payload;
        inputDigest = receiptDigest("session-event-input", {
          ...cleaned,
          // A CLI may flush the same source entry by either hook or poll.
          payload: cleaned.payload.kind === "speech_turn" ? speech : cleaned.payload,
        });
      } catch (error) {
        if (error instanceof CanonicalJsonError) {
          return refuse("INVALID_SCHEMA", "Session-front input is not canonical JSON.");
        }
        throw error;
      }
      const { text, truncatedInProjection, queueExtraction, contextRequest, ...event } = cleaned;
      if (contextRequest !== undefined && !isPlainRecord(contextRequest)) {
        return refuse("INVALID_SCHEMA", "A context request must be a plain object.");
      }
      const validatedQuery =
        contextQuery === undefined ? undefined : parseContextQuery(contextQuery);
      if (contextQuery !== undefined && validatedQuery === undefined) {
        return refuse("INVALID_SCHEMA", "A context query reference is invalid.");
      }
      if (contextRequest !== undefined && validatedQuery === undefined) {
        return refuse("INVALID_SCHEMA", "A context request requires a query reference.");
      }
      const committedText = event.citation && text !== undefined ? {
        ...boundedText(text), citation: event.citation,
      } : undefined;
      const turnText = committedText && {
        ...committedText,
        truncatedInProjection: committedText.truncatedInProjection || truncatedInProjection === true,
      };
      const ordinal = event.citation && {
        sessionId: event.citation.sessionId,
        branchEpoch: event.citation.branchEpoch ?? 0,
        throughOrdinal: event.citation.ordinal,
      };
      const { scope, idempotencyKey } = event;
      // The canonical digest preimage excludes the operational delivery path
      // and never retains unbounded turn text: only the bounded `turnText`
      // projection is hashed and committed. The stored commit keeps the
      // delivery path as operational metadata but drops `boundedTurnText` /
      // `truncatedInProjection` from the payload so `> 64 KiB` text never
      // persists in `commit.event`.
      let commitPayload: EventBody["payload"] = event.payload;
      let digestPayload: EventBody["payload"] = event.payload;
      if (event.payload.kind === "speech_turn") {
        const { boundedTurnText: _bounded, truncatedInProjection: _truncated, ...withoutText } = event.payload;
        commitPayload = withoutText;
        const { deliveryPath: _delivery, ...withoutDelivery } = withoutText;
        digestPayload = withoutDelivery;
      }
      return transact<SessionFrontEventReceiptV1>(store, scope, async (tx) => {
        const badCursor = checkCursor(tx);
        if (badCursor) return badCursor;
        const previous = await tx.readReplay("event", idempotencyKey);
        if (previous) {
          if (previous.kind !== "event" || previous.inputDigest !== inputDigest) {
            return refuse("DIGEST_CONFLICT", "The key already identifies a different session event.");
          }
          return { ok: true, value: { ...previous.receipt, status: "duplicate_exact" } };
        }
        const contextRecord =
          contextRequest !== undefined && validatedQuery !== undefined
            ? {
                request: contextRequest,
                answeredWatermark: {
                  queryId: validatedQuery.queryId,
                  queryVersion: validatedQuery.queryVersion,
                  cursor: tx.cursor,
                },
              }
            : undefined;
        const recordDigest = receiptDigest("raw-event", {
          event: { ...event, payload: digestPayload },
          ...(turnText && { turnText }),
          ...(contextRequest !== undefined && { contextRequest }),
        });
        const body = {
          status: "recorded" as const,
          eventRecordId: recordIdentity("raw_", recordDigest),
          recordDigest,
          cursor: tx.cursor,
          extractionDisposition: "pending_extraction" as const,
          delivery,
          roleAnalysisQueued: event.assignmentDigest === null,
          extractionSweepScheduled: queueExtraction,
          ...(contextRecord && { contextRecord }),
        };
        const receipt = { ...body, transactionReceiptDigest: receiptDigest("session-event-commit", body) };
        await tx.write({
          kind: "event",
          scope,
          idempotencyKey,
          inputDigest,
          event: { ...event, payload: commitPayload },
          receipt,
          ...(turnText && { turnText }),
          ...(ordinal && { ordinal }),
          ...(contextRecord && { contextRecord }),
        });
        return { ok: true, value: receipt };
      });
    },

    async recordExtraction<Candidate extends SessionFrontCandidateV1>(
      input: SessionFrontExtractionInputV1<Candidate>,
      screen: (candidate: Candidate) => Result<"allow" | "withheld">,
    ): Promise<Result<SessionFrontExtractionReceiptV1>> {
      let cleaned: SessionFrontExtractionInputV1<Candidate>;
      let inputDigest: Digest;
      try {
        cleaned = stripUndefined(input);
        inputDigest = receiptDigest("session-extraction-input", { ...cleaned });
      } catch (error) {
        if (error instanceof CanonicalJsonError) {
          return refuse("INVALID_SCHEMA", "Session-front input is not canonical JSON.");
        }
        throw error;
      }
      const { candidates, ...extraction } = cleaned;
      const { scope, idempotencyKey } = extraction;
      return transact<SessionFrontExtractionReceiptV1>(store, scope, async (tx) => {
        const badCursor = checkCursor(tx);
        if (badCursor) return badCursor;
        const previous = await tx.readReplay("extraction", idempotencyKey);
        if (previous) {
          if (previous.kind !== "extraction" || previous.inputDigest !== inputDigest) {
            return refuse("DIGEST_CONFLICT", "The key already identifies a different extraction batch.");
          }
          return { ok: true, value: { ...previous.receipt, status: "duplicate_exact" } };
        }
        const ids = new Set([...cleaned.sourceEventRecordIds, ...candidates.flatMap((candidate) => candidate.sourceEventRecordIds)]);
        const sources = new Map<string, TerminalDisposition>();
        let maxOrdinal: number | undefined;
        for (const id of ids) {
          const record = await tx.readEvent(id);
          if (!record) return refuse("NOT_FOUND", "An extraction source is not committed.");
          if (record.scope.tenantId !== scope.tenantId || record.scope.workspaceId !== scope.workspaceId) {
            return refuse("UNAUTHORIZED", "An extraction source is outside the authorized scope.");
          }
          if (
            (record.sessionRef === undefined || record.sessionRef === extraction.sessionRef) &&
            typeof record.ordinal === "number" &&
            Number.isSafeInteger(record.ordinal) &&
            record.ordinal >= 0
          ) {
            maxOrdinal = maxOrdinal === undefined ? record.ordinal : Math.max(maxOrdinal, record.ordinal);
          }
          sources.set(id, record.disposition === "pending_extraction" ? "empty_verified" : record.disposition);
        }

        const allowed: Candidate[] = [];
        const outcomes: SessionFrontExtractionReceiptV1["outcomes"][number][] = [];
        const d7BlockedKeys: string[] = [];
        for (const candidate of candidates) {
          const screened = screen(candidate);
          if (!screened.ok) return screened;
          if (screened.value === "withheld") {
            d7BlockedKeys.push(candidate.localCandidateKey);
            for (const id of candidate.sourceEventRecordIds) {
              if (sources.get(id) !== "proposed") sources.set(id, "withheld_d7");
            }
            continue;
          }
          if (screened.value !== "allow") {
            return refuse("INVALID_SCHEMA", "Candidate screening returned an unexpected verdict.");
          }
          allowed.push(candidate);
          for (const id of candidate.sourceEventRecordIds) sources.set(id, "proposed");
          const recordDigest = receiptDigest("session-extraction-candidate", { extraction, candidate });
          outcomes.push({
            localCandidateKey: candidate.localCandidateKey,
            candidateId: recordIdentity("candidate_", recordDigest),
            domain: candidate.domain,
            recordDigest,
          });
        }
        const body = {
          status: "committed" as const,
          batchCursor: tx.cursor,
          outcomes,
          d7BlockedKeys,
          sourceDispositions: Object.fromEntries(sources),
          ...(maxOrdinal !== undefined && { annotatedThroughOrdinal: maxOrdinal }),
        };
        const receipt = { ...body, transactionReceiptDigest: receiptDigest("session-extraction-commit", body) };
        await tx.write({ kind: "extraction", scope, idempotencyKey, inputDigest, extraction, candidates: allowed, receipt });
        return { ok: true, value: receipt };
      });
    },
  };
}

/**
 * Neutral query-version record for SJ-1a. Product code hands only neutral
 * values (no role or mandate semantics); the digest covers every other field.
 */
export interface SessionFrontQueryNeutralV1 { readonly queryId: string; readonly version: number; readonly digest: Digest; readonly tenantId: string; readonly workspaceId: string; readonly worktreeId: string; readonly roleRef?: string; readonly sessionId?: string; readonly pinnedRefs: readonly string[]; readonly selectorIds: readonly string[]; }
export function sessionFrontQueryIdV1(input: { readonly tenantId: string; readonly workspaceId: string; readonly worktreeId: string; readonly roleRef?: string; readonly sessionId?: string }): string {
  const scope = input.roleRef === undefined ? { kind: "session", sessionId: input.sessionId ?? "none" } : { kind: "role", roleRef: input.roleRef };
  return `query_${recordIdFromDigest(receiptDigest("session-context-query-id", { tenantId: input.tenantId, workspaceId: input.workspaceId, worktreeId: input.worktreeId, ...scope })).slice(4, 20)}`;
}
export function sessionFrontQueryDigestV1(input: Omit<SessionFrontQueryNeutralV1, "digest">): Digest {
  const { queryId, version, tenantId, workspaceId, worktreeId, roleRef, sessionId, pinnedRefs, selectorIds } = input;
  return receiptDigest("session-context-query", { queryId, version, tenantId, workspaceId, worktreeId, ...(roleRef === undefined ? {} : { roleRef }), ...(sessionId === undefined ? {} : { sessionId }), pinnedRefs: [...pinnedRefs], selectorIds: [...selectorIds] });
}
