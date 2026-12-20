import { AsyncLocalStorage } from "node:async_hooks";
import { createHash } from "node:crypto";
import { canonicalizeJcs } from "../../engram-memory/dist/canonical-json.js";
import { decodeStrictObject } from "../../engram-memory/dist/privacy/pseudonym.js";
import {
  createSessionFrontEngineV1,
  sessionFrontQueryDigestV1,
  sessionFrontQueryIdV1,
  type SessionFrontContextRecordV1,
  type SessionFrontScopeV1,
  type SessionFrontStoreV1,
} from "../../engram-memory/dist/session-front-engine.js";
import type { Cursor, Result } from "../../engram-memory/dist/contracts/index.js";
import {
  assertDigest,
  assertExactKeys,
  assertSafeEpoch,
  assertString,
  isCanonicalCursor,
} from "../../engram-memory/dist/validation.js";
import { deepFreeze } from "../ontology-profile.js";
import {
  isValidModelRef,
  refusal as shadowRefusal,
  SESSION_SHADOW_MODES,
  snapshot,
  UNPAIRED_SURROGATE_RE,
  type SessionShadowModeV1,
} from "../session-extraction-adapter.js";
import {
  isValidWorktreeId,
  type SessionContextAmendmentV1,
  type SessionContextDeliveryV1,
  type SessionContextGateVerdictV1,
  type SessionContextItemRefV1,
  type SessionContextQueryV1,
  type SessionContextRequestV1,
  type SessionContextSelectorV1,
  type SessionContextWatermarkV1,
  type SessionTrackScopeRefV1,
  type Sha256Digest,
} from "../session-front-contracts.js";
import {
  deriveSessionContextSelectorId,
  evaluateSessionContextAmendment,
  MAX_SELECTOR_REF_BYTES,
  type SessionContextGateOptionsV1,
  type SessionContextRightsScopeV1,
} from "./gate.js";
import {
  diffSessionContextViews,
  evaluateSessionContextView,
  resolveViewMaxTokens,
  SESSION_CONTEXT_SLICE_ORDER,
  type SessionContextEvaluatedViewV1,
  type SessionContextRulesProviderV1,
  type SessionContextSliceV1,
  type SessionContextViewEntryV1,
} from "./view.js";
import { selectDreamingRecallForDeliveryV1 } from "../dreaming/index.js";
import type { LineageRegistryStore } from "../lineage-registry/ports.js";
import { LinkedRefusal } from "../retrieval/linked/refusal.js";

export { SESSION_SHADOW_MODES, type SessionShadowModeV1 };

export interface SessionContextAuthoredItemInputV1 {
  readonly ref: string;
  readonly text: string;
  readonly digest?: Sha256Digest;
  readonly slice?: SessionContextSliceV1;
  readonly disclosure?: SessionContextItemRefV1["disclosure"];
  readonly authoredBy: SessionContextItemRefV1["authoredBy"];
  readonly authorModelRef?: string;
  readonly sourceEventRecordIds: readonly string[];
  readonly subject?: string;
}

export interface SessionContextRecordAuthoredItemInputV1 {
  readonly key: SessionContextEngineKeyV1;
  readonly tier: 3 | 5;
  readonly entry: SessionContextAuthoredItemInputV1;
  readonly sourceSessionId?: string;
}

export interface SessionContextRecordAuthoredItemResultV1 {
  readonly cursor: Cursor;
  readonly ref: string;
  readonly disagreement?: true;
}

// MINOR-6: named hand-off input shape. The engine entry keeps `unknown` so a
// revoked Proxy or getter input maps to INVALID_SCHEMA instead of throwing
// past the entry (B1); this interface documents the accepted form.
export interface SessionContextNoteDreamingRecallInputV1 {
  readonly key: SessionContextEngineKeyV1;
  readonly memory_identity: string | null;
  readonly pass_idempotency_key: string;
  readonly stored_requests: readonly unknown[];
  readonly candidate_records: readonly unknown[];
  readonly shadow_gate_state: string;
  readonly session_files: readonly unknown[];
}

export interface SessionContextNoteDreamingRecallResultV1 {
  readonly cursor: string;
  readonly recalls: readonly { readonly ref: string;
    readonly digest: Sha256Digest }[];
}

export interface SessionContextApplyAmendmentsInputV1 {
  readonly key: SessionContextEngineKeyV1;
  readonly amendments: readonly SessionContextAmendmentV1[];
  readonly journalEnabled?: boolean;
  readonly maxSelectors?: number;
  readonly refScopes?: Readonly<Record<string, SessionContextRightsScopeV1>>;
}

export interface SessionContextApplyAmendmentsResultV1 {
  readonly verdicts: readonly SessionContextGateVerdictV1[];
  readonly query: SessionContextQueryV1;
}

declare const admittedShadowTag: unique symbol;
export type AdmittedSessionContextSelectorV1 = SessionContextSelectorV1 & {
  readonly [admittedShadowTag]: "selector";
};
export type AdmittedSessionContextViewEntryV1 = SessionContextAuthoredItemInputV1 & {
  readonly [admittedShadowTag]: "item";
};

const CONTROL_CHAR_RE = /[\x00-\x1f\x7f]/;
const VALID_AUTHORS: readonly SessionContextItemRefV1["authoredBy"][] = [
  "code",
  "shadow",
  "main_model",
  "dreaming",
];

function isValidEventId(value: unknown, maxBytes = 512): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value === value.trim() &&
    Buffer.byteLength(value, "utf8") <= maxBytes &&
    !UNPAIRED_SURROGATE_RE.test(value) &&
    !CONTROL_CHAR_RE.test(value)
  );
}

function hasModelAttribution(modelRef: unknown, sources: unknown): boolean {
  return (
    isValidModelRef(modelRef) &&
    Array.isArray(sources) &&
    sources.length > 0 &&
    sources.every((id) => isValidEventId(id))
  );
}

function isTargetScopeAllowed(
  caller: SessionContextEngineKeyV1,
  target: SessionContextRightsScopeV1,
): boolean {
  if (
    target.tenantId !== caller.tenantId ||
    target.workspaceId !== caller.workspaceId ||
    target.derivedWorktreeId !== caller.derivedWorktreeId
  ) {
    return false;
  }
  if (caller.roleRef !== undefined) {
    return target.roleRef !== undefined
      ? target.roleRef === caller.roleRef
      : target.sessionPseudoId === undefined;
  }
  return (
    target.roleRef === undefined &&
    (target.sessionPseudoId === undefined || target.sessionPseudoId === caller.sessionId)
  );
}

function decodeEventIdList(raw: unknown, maxLen: number): readonly string[] {
  if (!Array.isArray(raw) || raw.length > maxLen) throw new Error("Invalid event id list");
  if (!raw.every((id) => isValidEventId(id))) throw new Error("Invalid event id");
  return [...raw];
}

function decodeExistingIdsOption(rawOptions: unknown): ReadonlySet<string> | undefined {
  if (rawOptions === undefined) return undefined;
  const opts = decodeStrictObject(
    snapshot(rawOptions),
    "options",
    ["existingEventRecordIds"],
    [],
  );
  if (!Object.hasOwn(opts, "existingEventRecordIds")) return undefined;
  return new Set(decodeEventIdList(opts.existingEventRecordIds, 1024));
}

function decodeEngineKey(raw: unknown): SessionContextEngineKeyV1 {
  assertExactKeys(
    raw,
    "key",
    ["tenantId", "workspaceId", "derivedWorktreeId", "sessionId", "roleRef"],
    ["tenantId", "workspaceId", "derivedWorktreeId", "sessionId"],
  );
  if (
    !isValidEventId(raw.tenantId) ||
    !isValidEventId(raw.workspaceId) ||
    !isValidWorktreeId(raw.derivedWorktreeId) ||
    !isValidEventId(raw.sessionId) ||
    (Object.hasOwn(raw, "roleRef") && !isValidEventId(raw.roleRef))
  ) {
    throw new Error("Invalid key");
  }
  return {
    tenantId: raw.tenantId,
    workspaceId: raw.workspaceId,
    derivedWorktreeId: raw.derivedWorktreeId,
    ...(Object.hasOwn(raw, "roleRef") ? { roleRef: raw.roleRef as string } : {}),
    sessionId: raw.sessionId,
  };
}

function decodeScopeRecord(raw: unknown): Readonly<Record<string, SessionContextRightsScopeV1>> {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) throw new Error("Invalid scopes");
  const out: Record<string, SessionContextRightsScopeV1> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (!isValidEventId(k, MAX_SELECTOR_REF_BYTES)) throw new Error("Invalid scopeKey");
    assertExactKeys(
      v,
      "scope",
      ["tenantId", "workspaceId", "derivedWorktreeId", "roleRef", "mandateDigest", "sessionPseudoId"],
      ["tenantId", "workspaceId", "derivedWorktreeId"],
    );
    if (
      !isValidEventId(v.tenantId) ||
      !isValidEventId(v.workspaceId) ||
      !isValidWorktreeId(v.derivedWorktreeId) ||
      (Object.hasOwn(v, "roleRef") && !isValidEventId(v.roleRef)) ||
      (Object.hasOwn(v, "sessionPseudoId") && !isValidEventId(v.sessionPseudoId))
    ) {
      throw new Error("Invalid scope");
    }
    if (Object.hasOwn(v, "mandateDigest")) assertDigest(v.mandateDigest, "mandateDigest");
    out[k] = {
      tenantId: v.tenantId,
      workspaceId: v.workspaceId,
      derivedWorktreeId: v.derivedWorktreeId,
      ...(Object.hasOwn(v, "roleRef") ? { roleRef: v.roleRef as string } : {}),
      ...(Object.hasOwn(v, "mandateDigest") ? { mandateDigest: v.mandateDigest as Sha256Digest } : {}),
      ...(Object.hasOwn(v, "sessionPseudoId")
        ? { sessionPseudoId: v.sessionPseudoId as string }
        : {}),
    };
  }
  return out;
}

/** Validate a stored session context selector, enforcing shadow model and event attribution (SJ-10 t1). */
export function admitShadowSelector(
  input: unknown,
  options?: { readonly existingEventRecordIds?: readonly string[] },
): Result<AdmittedSessionContextSelectorV1> {
  try {
    const existingIds = decodeExistingIdsOption(options);
    const data = decodeStrictObject(
      snapshot(input),
      "selector",
      ["selectorId", "match", "by", "sourceEventRecordIds", "authorModelRef"],
      ["selectorId", "match", "by", "sourceEventRecordIds"],
    );
    const expectedId = deriveSessionContextSelectorId(data.match as never);
    if (data.selectorId !== expectedId || (data.by !== "agent" && data.by !== "shadow")) {
      return shadowRefusal("INVALID_SCHEMA", "Invalid session context selector.");
    }
    const sourceEventRecordIds = decodeEventIdList(data.sourceEventRecordIds, 256);
    const hasModel = Object.hasOwn(data, "authorModelRef");
    if (hasModel && !isValidModelRef(data.authorModelRef)) {
      return shadowRefusal(
        "INVALID_SCHEMA",
        data.by === "shadow"
          ? "Shadow selector requires authorModelRef and at least one cited event."
          : "Invalid session context selector.",
      );
    }
    if (data.by === "shadow" && (!hasModel || sourceEventRecordIds.length === 0)) {
      return shadowRefusal(
        "INVALID_SCHEMA",
        "Shadow selector requires authorModelRef and at least one cited event.",
      );
    }
    if (existingIds !== undefined && sourceEventRecordIds.some((id) => !existingIds.has(id))) {
      return shadowRefusal("NOT_FOUND", "Selector cites an unknown event.");
    }
    const selector: SessionContextSelectorV1 = {
      selectorId: expectedId,
      match: data.match as SessionContextSelectorV1["match"],
      by: data.by,
      ...(hasModel ? { authorModelRef: data.authorModelRef as string } : {}),
      sourceEventRecordIds,
    };
    return deepFreeze({ ok: true as const, value: selector }) as Result<AdmittedSessionContextSelectorV1>;
  } catch {
    return shadowRefusal("INVALID_SCHEMA", "Invalid session context selector.");
  }
}

/** Validate an authored context view item, enforcing model and event attribution (SJ-10 t1). */
export function admitAuthoredViewEntry(
  input: unknown,
  options?: { readonly existingEventRecordIds?: readonly string[] },
): Result<AdmittedSessionContextViewEntryV1> {
  try {
    const existingIds = decodeExistingIdsOption(options);
    const data = decodeStrictObject(
      snapshot(input),
      "viewEntry",
      [
        "ref",
        "text",
        "digest",
        "slice",
        "disclosure",
        "authoredBy",
        "authorModelRef",
        "sourceEventRecordIds",
        "subject",
      ],
      ["ref", "text", "authoredBy", "sourceEventRecordIds"],
    );
    if (!isValidEventId(data.ref, MAX_SELECTOR_REF_BYTES)) {
      return shadowRefusal("INVALID_SCHEMA", "Invalid authored view item.");
    }
    assertString(data.text, "text", 1, 65_536);
    if (Object.hasOwn(data, "digest")) assertDigest(data.digest, "digest");
    if (
      (Object.hasOwn(data, "slice") &&
        (typeof data.slice !== "string" ||
          !(SESSION_CONTEXT_SLICE_ORDER as readonly string[]).includes(data.slice))) ||
      (Object.hasOwn(data, "disclosure") &&
        data.disclosure !== "text" &&
        data.disclosure !== "reference") ||
      typeof data.authoredBy !== "string" ||
      !(VALID_AUTHORS as readonly string[]).includes(data.authoredBy) ||
      (Object.hasOwn(data, "subject") && !isValidEventId(data.subject, 256))
    ) {
      return shadowRefusal("INVALID_SCHEMA", "Invalid authored view item.");
    }
    const authoredBy = data.authoredBy as SessionContextItemRefV1["authoredBy"];
    const sourceEventRecordIds = decodeEventIdList(data.sourceEventRecordIds, 256);
    const hasModel = Object.hasOwn(data, "authorModelRef");
    if (authoredBy === "code" && hasModel) {
      return shadowRefusal("INVALID_SCHEMA", "Code-authored item must not set authorModelRef.");
    }
    if (authoredBy === "shadow" || authoredBy === "main_model") {
      if (!hasModel || !hasModelAttribution(data.authorModelRef, sourceEventRecordIds)) {
        return shadowRefusal(
          "INVALID_SCHEMA",
          "Model-authored item requires authorModelRef and at least one cited event.",
        );
      }
    } else if (hasModel && !isValidModelRef(data.authorModelRef)) {
      return shadowRefusal("INVALID_SCHEMA", "Invalid authored view item.");
    } else if (authoredBy === "dreaming" && sourceEventRecordIds.length === 0) {
      return shadowRefusal("INVALID_SCHEMA", "Dreaming item requires at least one cited event.");
    }
    if (existingIds !== undefined && sourceEventRecordIds.some((id) => !existingIds.has(id))) {
      return shadowRefusal("NOT_FOUND", "Item cites an unknown event.");
    }
    const entry: SessionContextAuthoredItemInputV1 = {
      ref: data.ref,
      text: data.text,
      ...(Object.hasOwn(data, "digest") ? { digest: data.digest as Sha256Digest } : {}),
      ...(Object.hasOwn(data, "slice") ? { slice: data.slice as SessionContextSliceV1 } : {}),
      ...(Object.hasOwn(data, "disclosure")
        ? { disclosure: data.disclosure as SessionContextItemRefV1["disclosure"] }
        : {}),
      authoredBy,
      ...(hasModel ? { authorModelRef: data.authorModelRef as string } : {}),
      sourceEventRecordIds,
      ...(Object.hasOwn(data, "subject") ? { subject: data.subject as string } : {}),
    };
    return deepFreeze({ ok: true as const, value: entry }) as Result<AdmittedSessionContextViewEntryV1>;
  } catch {
    return shadowRefusal("INVALID_SCHEMA", "Invalid authored view item.");
  }
}

export interface SessionContextEngineKeyV1 { readonly tenantId: string; readonly workspaceId: string; readonly derivedWorktreeId: string; readonly roleRef?: string; readonly sessionId: string; }

interface JournalQueryFacts {
  readonly key: SessionContextEngineKeyV1;
  readonly idempotencyKey: string;
  readonly binding?: { readonly mandate_digest?: Sha256Digest };
  readonly request?: SessionContextRequestV1;
}

interface JournalQueryNote extends JournalQueryFacts {
  readonly finished: Promise<void>;
  commit?: () => Promise<SessionContextQueryV1>;
  registryRefusal?: LinkedRefusal;
}

const journalQueryNote = new AsyncLocalStorage<JournalQueryNote>();

/** Carries admitted journal facts through the frozen ingest callbacks. */
export async function withSessionContextNoteV1<T>(facts: JournalQueryFacts, ingest: () => Promise<T>): Promise<T> {
  let release!: () => void;
  const finished = new Promise<void>((resolve) => { release = resolve; });
  const note: JournalQueryNote = { ...facts, finished };
  try {
    const result = await journalQueryNote.run(note, ingest);
    // Ingest converts prepareQuery errors to a generic write failure.
    if (note.registryRefusal !== undefined) throw note.registryRefusal;
    return result;
  } finally {
    release();
  }
}

type SessionReadOnlySliceV1 = "track" | "git" | "architecture" | "rules";

interface SessionReadOnlyComputationV1 {
  readonly key: SessionContextEngineKeyV1;
  readonly allowedSlices: readonly SessionReadOnlySliceV1[];
  readonly request: SessionContextRequestV1;
}

interface SessionReadOnlyComputedV1 {
  readonly queryId: string;
  readonly queryDigest: Sha256Digest;
  readonly mode: "diff" | "full";
  readonly watermark: SessionContextWatermarkV1;
  readonly items: readonly SessionContextItemRefV1[];
  readonly readySlicePayloads: Partial<Record<SessionReadOnlySliceV1, string>>;
  readonly byteLength: number;
}

export interface SessionContextReaderV1 {
  readonly isLocal?: boolean;
  readonly contentAuthorized?: boolean;
}

export interface SessionContextRenderedDeliveryV1 {
  readonly readySlices: readonly SessionContextSliceV1[];
  readonly readySlicePayloads?: Partial<Record<SessionContextSliceV1, string>>;
  readonly contextDelivery: SessionContextDeliveryV1;
}

export interface SessionContextEngineV1 {
  prepareQuery(key: SessionContextEngineKeyV1): Promise<SessionContextQueryV1>;
  noteSessionEvent(key: SessionContextEngineKeyV1): Promise<SessionContextQueryV1>;
  notePinnedRequest(key: SessionContextEngineKeyV1, requestText: string): Promise<SessionContextQueryV1>;
  noteDecision(key: SessionContextEngineKeyV1, decisionText: string, sourceSessionId?: string): Promise<{ readonly cursor: string }>;
  replaceDecision(key: SessionContextEngineKeyV1, replacedRef: string, replacementText: string, sourceSessionId?: string): Promise<{ readonly cursor: string; readonly ref: string }>;
  noteViewItem(
    key: SessionContextEngineKeyV1,
    tier: 3 | 5,
    entry: SessionContextViewEntryV1,
    sourceSessionId?: string,
  ): Promise<{ readonly cursor: string }>;
  recordAuthoredViewItem(
    input: SessionContextRecordAuthoredItemInputV1,
  ): Promise<Result<SessionContextRecordAuthoredItemResultV1>>;
  noteDreamingRecall(
    input: unknown,
  ): Promise<Result<SessionContextNoteDreamingRecallResultV1>>;
  applyContextAmendments(
    input: SessionContextApplyAmendmentsInputV1,
  ): Promise<Result<SessionContextApplyAmendmentsResultV1>>;
  noteShadowAnnotated(
    scope: {
      readonly tenantId: string;
      readonly workspaceId: string;
      readonly derivedWorktreeId: string;
      readonly sessionId: string;
    },
    throughOrdinal: number,
    atCursor: Cursor,
  ): void;
  requestContext(key: SessionContextEngineKeyV1, request: SessionContextRequestV1): Promise<Result<SessionContextDeliveryV1>>;
  computeReadOnlyDelivery(input: SessionReadOnlyComputationV1): Result<SessionReadOnlyComputedV1>;
  recomputeDelivery(input: {
    readonly scope: SessionFrontScopeV1;
    readonly eventRecordId: string;
    readonly reader?: SessionContextReaderV1;
  }): Promise<Result<SessionContextRenderedDeliveryV1>>;
  evaluateView(key: SessionContextEngineKeyV1, options?: { readonly maxTokensOverride?: number }): SessionContextEvaluatedViewV1 | undefined;
  getQuery(queryId: string, version: number): SessionContextQueryV1 | undefined;
  lastWatermark(sessionId: string): Promise<SessionContextWatermarkV1>;
}

export function createSessionContextEngineV1(options: {
  readonly store: SessionFrontStoreV1;
  readonly actorRef: string;
  readonly cloneId: string;
  readonly now?: () => string;
  readonly viewMaxTokens?: number;
  readonly maxTokensOverride?: number;
  readonly rulesProvider?: SessionContextRulesProviderV1;
  readonly countTokens?: (text: string) => number;
  readonly shadowMode?: SessionShadowModeV1;
  readonly lineageRegistryForWorkspace?: (scope: SessionFrontScopeV1) => Pick<LineageRegistryStore, "listTemplates"> | undefined;
}): SessionContextEngineV1 {
  const shadowMode = options.shadowMode;
  if (
    shadowMode !== undefined &&
    !(SESSION_SHADOW_MODES as readonly string[]).includes(shadowMode)
  ) {
    throw new RangeError("shadowMode must be llm, heuristic, finetuned, rl, or off.");
  }
  const effectiveMaxTokens = resolveViewMaxTokens(options.viewMaxTokens, options.maxTokensOverride);
  const l0 = createSessionFrontEngineV1(options.store);
  const now = options.now ?? (() => new Date().toISOString());
  const queries = new Map<string, SessionContextQueryV1[]>();
  const decisions = new Map<string, { ref: string; text: string; digest: Sha256Digest; cursor: string; source: string; replacedAtCursor?: string }[]>();
  const extraItems = new Map<
    string,
    { tier: 3 | 5; source: string; subject?: string; entry: SessionContextViewEntryV1 }[]
  >();
  const pinned = new Map<string, { readonly text: string; readonly source: string }>();
  const annotations = new Map<string, { readonly cursor: Cursor; readonly ordinal: number }[]>();
  const slotEventIds = new Map<string, Set<string>>();
  const seen = new Map<string, { watermark: SessionContextWatermarkV1; refs: Set<string> }>();
  const readOnlySeen = new Map<string, { watermark: SessionContextWatermarkV1; refs: Set<string> }>();
  const MAX_READONLY_SEEN_ENTRIES = 256;
  const rememberReadOnlySeen = (
    slot: string,
    value: { watermark: SessionContextWatermarkV1; refs: Set<string> },
  ): void => {
    if (!readOnlySeen.has(slot) && readOnlySeen.size >= MAX_READONLY_SEEN_ENTRIES) {
      const oldest = readOnlySeen.keys().next().value as string | undefined;
      if (oldest !== undefined) readOnlySeen.delete(oldest);
    }
    readOnlySeen.set(slot, value);
  };
  type FilteredReadOnly = {
    readonly items: readonly SessionContextItemRefV1[];
    readonly payloads: Partial<Record<SessionReadOnlySliceV1, string>>;
    readonly byteLength: number;
  };
  const filterReadOnlyOutput = (
    items: readonly SessionContextItemRefV1[],
    rawTextByRef: ReadonlyMap<string, string>,
    allowed: ReadonlySet<string>,
  ): FilteredReadOnly => {
    const kept = items.filter(
      (item) => item.slice !== "memory" && allowed.has(item.slice) && (item.authoredBy ?? "code") === "code",
    );
    const linesBySlice = new Map<SessionReadOnlySliceV1, string[]>();
    for (const item of kept) {
      if (item.slice !== "track" && item.slice !== "git" && item.slice !== "architecture") {
        if (item.slice !== "rules") continue;
      }
      const raw = rawTextByRef.get(item.ref);
      if (raw === undefined) continue;
      const line =
        item.change === "withdrawn"
          ? `${item.ref}: [withdrawn] (${item.digest})`
          : item.disclosure === "reference"
            ? `${item.ref}: [reference] (${item.digest})`
            : `${item.ref}: ${raw}`;
      const bucket = linesBySlice.get(item.slice as SessionReadOnlySliceV1) ?? [];
      bucket.push(line);
      linesBySlice.set(item.slice as SessionReadOnlySliceV1, bucket);
    }
    const keptPayloads: Partial<Record<SessionReadOnlySliceV1, string>> = {};
    for (const [slice, lines] of linesBySlice) {
      if (lines.length > 0) keptPayloads[slice] = lines.join("\n");
    }
    const byteLength = Object.values(keptPayloads).reduce(
      (sum, text) => sum + Buffer.byteLength(text as string, "utf8"),
      0,
    );
    return { items: kept, payloads: keptPayloads, byteLength };
  };
  const keyOfSession = new Map<string, string>();
  const sessionKeysBySpace = new Map<string, Set<string>>();
  const persisted = new Set<string>();
  const appliedNotes = new Set<string>();
  const pendingQueries = new Map<string, {
    key: SessionContextEngineKeyV1;
    query: SessionContextQueryV1;
    replayKey: string;
    occurredAt: string;
  }>();
  const chains = new Map<string, Promise<void>>();
  let cursor = "0";
  const fail = (
    message: string,
    code: "INVALID_SCHEMA" | "NOT_FOUND" | "UNAUTHORIZED" | "STORE_UNAVAILABLE" = "INVALID_SCHEMA",
  ): Result<never> => ({
    ok: false,
    error: { operation: "capture", code, message, retryable: code === "STORE_UNAVAILABLE" },
  });
  const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v) && (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null);
  const hasNull = (v: unknown, visited = new WeakSet<object>()): boolean => v === null || (typeof v === "object" && !visited.has(v) && (visited.add(v), (Array.isArray(v) ? v : Object.values(v)).some((x) => hasNull(x, visited))));
  const readPlain = (value: unknown): Record<string, unknown> | undefined => {
    if (!isObj(value) || Object.getOwnPropertySymbols(value).length > 0) return undefined;
    const out: Record<string, unknown> = Object.create(null);
    for (const key of Object.getOwnPropertyNames(value)) {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (key === "__proto__" || !descriptor || !descriptor.enumerable || !("value" in descriptor)) {
        return undefined;
      }
      out[key] = descriptor.value;
    }
    return out;
  };
  const discloseFor = (sessionId: string, reader?: SessionContextReaderV1) =>
    (source: string | undefined, authoredBy: SessionContextItemRefV1["authoredBy"] = "code"): "text" | "reference" => {
      if (reader?.isLocal === true || reader?.contentAuthorized === true) return "text";
      return authoredBy !== "dreaming" && source === sessionId ? "text" : "reference";
    };
  const annotatedAt = (
    scope: {
      readonly tenantId: string;
      readonly workspaceId: string;
      readonly derivedWorktreeId: string;
      readonly sessionId: string;
    },
    at: Cursor,
  ): number | undefined => {
    const key = JSON.stringify([scope.tenantId, scope.workspaceId, scope.derivedWorktreeId, scope.sessionId]);
    const list = annotations.get(key) ?? [];
    return list.reduce<number | undefined>((best, entry) => {
      if (BigInt(entry.cursor) > BigInt(at)) return best;
      return best === undefined ? entry.ordinal : Math.max(best, entry.ordinal);
    }, undefined);
  };
  const enqueue = <T>(keyString: string, run: () => Promise<T>): Promise<T> => {
    const next = (chains.get(keyString) ?? Promise.resolve()).then(run, run);
    const tail: Promise<void> = next.then(() => undefined, () => undefined).finally(() => { if (chains.get(keyString) === tail) chains.delete(keyString); });
    chains.set(keyString, tail); return next;
  };
  const textDigest = (text: string): Sha256Digest => `sha256:${createHash("sha256").update(text, "utf8").digest("hex")}` as Sha256Digest;
  const queryDigestOf = (bare: Omit<SessionContextQueryV1, "digest">): Sha256Digest => `sha256:${createHash("sha256").update(canonicalizeJcs(bare as Record<string, unknown>), "utf8").digest("hex")}` as Sha256Digest;
  const keyOf = (key: SessionContextEngineKeyV1): string => canonicalizeJcs({ tenantId: key.tenantId, workspaceId: key.workspaceId, worktreeId: key.derivedWorktreeId, ...(key.roleRef === undefined ? { kind: "session", sessionId: key.sessionId } : { kind: "role", roleRef: key.roleRef }) });
  const latest = (keyString: string): SessionContextQueryV1 | undefined => { const vs = queries.get(keyString); return vs === undefined || vs.length === 0 ? undefined : vs[vs.length - 1]!; };
  const versionsOf = (queryId: string): SessionContextQueryV1[] => { for (const vs of queries.values()) if (vs[0]?.queryId === queryId) return vs; return []; };
  const spaceSessionKey = (tenantId: string, workspaceId: string, sessionId: string): string =>
    JSON.stringify([tenantId, workspaceId, sessionId]);
  const bindSession = (key: SessionContextEngineKeyV1, keyString: string): void => {
    keyOfSession.set(key.sessionId, keyString);
    const spaceKey = spaceSessionKey(key.tenantId, key.workspaceId, key.sessionId);
    const observed = sessionKeysBySpace.get(spaceKey) ?? new Set<string>();
    observed.add(keyString);
    sessionKeysBySpace.set(spaceKey, observed);
  };
  const closedEventScope = (record: {
    readonly scope: SessionFrontScopeV1;
    readonly sessionRef?: string;
  }): SessionContextRightsScopeV1 => ({
    tenantId: record.scope.tenantId,
    workspaceId: record.scope.workspaceId,
    derivedWorktreeId: "",
    ...(record.sessionRef === undefined ? {} : { sessionPseudoId: record.sessionRef }),
  });
  const resolveEventScope = (
    record: {
      readonly scope: SessionFrontScopeV1;
      readonly sessionRef?: string;
      readonly contextRecord?: SessionFrontContextRecordV1;
    },
    callerKey: SessionContextEngineKeyV1,
  ): SessionContextRightsScopeV1 => {
    if (record.contextRecord !== undefined) {
      const queryFromRecord = versionsOf(record.contextRecord.answeredWatermark.queryId)[0];
      if (
        queryFromRecord === undefined ||
        queryFromRecord.tenantId !== record.scope.tenantId ||
        queryFromRecord.workspaceId !== record.scope.workspaceId
      ) {
        return closedEventScope(record);
      }
      return {
        tenantId: record.scope.tenantId,
        workspaceId: record.scope.workspaceId,
        derivedWorktreeId: queryFromRecord.derivedWorktreeId,
        ...(queryFromRecord.roleRef === undefined ? {} : { roleRef: queryFromRecord.roleRef }),
        ...(record.sessionRef === undefined ? {} : { sessionPseudoId: record.sessionRef }),
      };
    }
    if (record.sessionRef !== undefined) {
      const observed = sessionKeysBySpace.get(
        spaceSessionKey(record.scope.tenantId, record.scope.workspaceId, record.sessionRef),
      );
      if (observed !== undefined) {
        if (observed.size !== 1) return closedEventScope(record);
        const ownerQuery = latest([...observed][0]!)!;
        return {
          tenantId: record.scope.tenantId,
          workspaceId: record.scope.workspaceId,
          derivedWorktreeId: ownerQuery.derivedWorktreeId,
          ...(ownerQuery.roleRef === undefined ? {} : { roleRef: ownerQuery.roleRef }),
          sessionPseudoId: record.sessionRef,
        };
      }
      if (
        record.scope.tenantId === callerKey.tenantId &&
        record.scope.workspaceId === callerKey.workspaceId &&
        record.sessionRef === callerKey.sessionId
      ) {
        return {
          tenantId: record.scope.tenantId,
          workspaceId: record.scope.workspaceId,
          derivedWorktreeId: callerKey.derivedWorktreeId,
          ...(callerKey.roleRef === undefined ? {} : { roleRef: callerKey.roleRef }),
          sessionPseudoId: record.sessionRef,
        };
      }
      return closedEventScope(record);
    }
    return {
      tenantId: record.scope.tenantId,
      workspaceId: record.scope.workspaceId,
      derivedWorktreeId: callerKey.derivedWorktreeId,
    };
  };
  const disagreedRefsAt = (keyString: string, at: Cursor): ReadonlySet<string> => {
    const atBig = BigInt(at);
    const bySubject = new Map<
      string,
      {
        readonly ref: string;
        readonly authoredBy: SessionContextItemRefV1["authoredBy"];
        readonly digest: Sha256Digest;
      }[]
    >();
    for (const item of extraItems.get(keyString) ?? []) {
      if (item.subject === undefined) continue;
      if (item.entry.cursor !== undefined && BigInt(item.entry.cursor) > atBig) continue;
      const bucket = bySubject.get(item.subject) ?? [];
      bucket.push({
        ref: item.entry.ref,
        authoredBy: item.entry.authoredBy ?? "code",
        digest: item.entry.digest ?? textDigest(item.entry.text),
      });
      bySubject.set(item.subject, bucket);
    }
    const flagged = new Set<string>();
    for (const group of bySubject.values()) {
      for (const item of group) {
        if (
          group.some(
            (other) => other.authoredBy !== item.authoredBy && other.digest !== item.digest,
          )
        ) {
          flagged.add(item.ref);
        }
      }
    }
    return flagged;
  };
  const viewAt = (
    keyString: string,
    version: number,
    at: string,
    override?: number,
    disclose?: (source: string | undefined, authoredBy?: SessionContextItemRefV1["authoredBy"]) => "text" | "reference",
  ): SessionContextEvaluatedViewV1 => {
    const query = (queries.get(keyString) ?? []).find((entry) => entry.version === version) ?? latest(keyString)!;
    const extras = extraItems.get(keyString) ?? [];
    const disagreed = disagreedRefsAt(keyString, at);
    const disclosureOf = (source: string | undefined, authoredBy: SessionContextItemRefV1["authoredBy"] = "code") =>
      disclose ? { disclosure: disclose(source, authoredBy) } : {};
    const projectExtra = (item: {
      readonly tier: 3 | 5;
      readonly source: string;
      readonly entry: SessionContextViewEntryV1;
    }): SessionContextViewEntryV1 => ({
      ...item.entry,
      ...(disagreed.has(item.entry.ref) ? { text: `[disagreement] ${item.entry.text}` } : {}),
      ...disclosureOf(item.source, item.entry.authoredBy),
    });
    const evaluated = evaluateSessionContextView({
      query,
      cursor: at,
      pinnedRequests: query.pinnedEventRecordIds.flatMap((ref) => {
        const entry = pinned.get(ref);
        return entry === undefined ? [] : [{ ref, text: entry.text, ...disclosureOf(entry.source) }];
      }),
      decisions: (decisions.get(keyString) ?? []).map((decision) => ({
        ref: decision.ref,
        text: decision.text,
        digest: decision.digest,
        slice: "memory" as const,
        cursor: decision.cursor,
        ...disclosureOf(decision.source),
        ...(decision.replacedAtCursor === undefined ? {} : { replacedAtCursor: decision.replacedAtCursor }),
      })),
      trackItems: extras.filter((item) => item.tier === 3).map(projectExtra),
      rulesProvider: options.rulesProvider,
      selectorItems: extras.filter((item) => item.tier === 5).map(projectExtra),
      viewMaxTokens: effectiveMaxTokens,
      maxTokensOverride: override,
      countTokens: options.countTokens,
    });
    if (disagreed.size === 0) return evaluated;
    return {
      ...evaluated,
      items: evaluated.items.map((item) =>
        disagreed.has(item.ref) ? { ...item, disagreement: true as const } : item,
      ),
    };
  };
  const readable = (
    held: unknown,
    head: SessionContextQueryV1,
    maxCursor: Cursor = cursor,
  ): held is SessionContextWatermarkV1 => {
    if (
      !isObj(held) ||
      typeof held.queryId !== "string" ||
      versionsOf(held.queryId).length === 0 ||
      held.queryId !== head.queryId
    ) {
      return false;
    }
    if (
      typeof held.queryVersion !== "number" ||
      !Number.isSafeInteger(held.queryVersion) ||
      held.queryVersion < 1 ||
      held.queryVersion > head.version ||
      !isCanonicalCursor(held.cursor)
    ) {
      return false;
    }
    try {
      return BigInt(held.cursor) <= BigInt(maxCursor);
    } catch {
      return false;
    }
  };
  const buildInitialQuery = (key: SessionContextEngineKeyV1): SessionContextQueryV1 => {
    const bare = {
      schemaVersion: "engram.session-context-query/v1" as const,
      queryId: sessionFrontQueryIdV1({
        tenantId: key.tenantId,
        workspaceId: key.workspaceId,
        worktreeId: key.derivedWorktreeId,
        ...(key.roleRef === undefined ? { sessionId: key.sessionId } : { roleRef: key.roleRef }),
      }),
      version: 1,
      tenantId: key.tenantId,
      workspaceId: key.workspaceId,
      derivedWorktreeId: key.derivedWorktreeId,
      ...(key.roleRef === undefined ? {} : { roleRef: key.roleRef }),
      trackScope: [],
      ontologies: [],
      pinnedEventRecordIds: [],
      selectors: [],
    };
    return { ...bare, digest: queryDigestOf(bare) };
  };
  const persistQuery = async (key: SessionContextEngineKeyV1, query: SessionContextQueryV1, occurredAt = now()): Promise<void> => {
    const mark = `${query.queryId}:v${query.version}`;
    if (persisted.has(mark)) return;
    const neutral = { queryId: query.queryId, version: query.version, tenantId: query.tenantId, workspaceId: query.workspaceId, worktreeId: query.derivedWorktreeId, ...(query.roleRef === undefined ? { sessionId: key.sessionId } : { roleRef: query.roleRef }), pinnedRefs: [...query.pinnedEventRecordIds], selectorIds: query.selectors.map((selector) => selector.selectorId) };
    const receipt = await l0.recordEvent({ scope: { tenantId: key.tenantId, workspaceId: key.workspaceId }, idempotencyKey: `sj1a:${mark}`, worktreeId: key.derivedWorktreeId, sessionRef: key.sessionId, purposeRef: "memory.capture.session/v1", retention: { derivative_rule: "retain" }, actorRef: options.actorRef, cloneId: options.cloneId, assignmentDigest: null, occurredAt, payload: { kind: "session_context_query", ...neutral, neutralDigest: sessionFrontQueryDigestV1(neutral) }, queueExtraction: false }, { syncState: "synced" });
    if (!receipt.ok) throw new Error(`session_context_query v${query.version} not committed: ${receipt.error.code}`);
    persisted.add(mark);
    if (BigInt(receipt.value.cursor) > BigInt(cursor)) cursor = receipt.value.cursor;
  };
  const saveQuery = async (key: SessionContextEngineKeyV1, query: SessionContextQueryV1, occurredAt: string): Promise<void> => {
    const slot = keyOf(key);
    if (latest(slot) !== query) {
      await persistQuery(key, query, occurredAt);
      const versions = queries.get(slot) ?? [];
      versions.push(query);
      queries.set(slot, versions);
    }
  };
  const flushQuery = async (key: SessionContextEngineKeyV1): Promise<void> => {
    const slot = keyOf(key);
    const pending = pendingQueries.get(slot);
    if (pending !== undefined) {
      await saveQuery(pending.key, pending.query, pending.occurredAt);
      appliedNotes.add(pending.replayKey);
      bindSession(pending.key, slot);
      pendingQueries.delete(slot);
    }
  };
  const scopedQuery = async (
    key: SessionContextEngineKeyV1,
    note: JournalQueryNote,
  ): Promise<SessionContextQueryV1> => {
    const { request, binding } = note;
    const head = latest(keyOf(key));
    const { digest, objectiveLoopId, trackScope, mandateDigest, ...base } = head ?? buildInitialQuery(key);
    const registry = request === undefined ? undefined
      : options.lineageRegistryForWorkspace?.({ tenantId: key.tenantId, workspaceId: key.workspaceId });
    const listed = await registry?.listTemplates();
    if (listed?.ok === false) {
      note.registryRefusal = new LinkedRefusal("integrity_failure");
      throw note.registryRefusal;
    }
    // SJ-15 t1 clears the scope for any request without a loop, including a reset-only request.
    const loop = request === undefined ? { objectiveLoopId, trackScope } : request.loop;
    const mandate = binding === undefined ? mandateDigest : binding.mandate_digest;
    const bare = {
      ...base,
      ...(mandate === undefined ? {} : { mandateDigest: mandate }),
      ...(loop?.objectiveLoopId === undefined ? {} : { objectiveLoopId: loop.objectiveLoopId }),
      trackScope: loop?.trackScope ?? [],
      ontologies: listed?.records.map((record) => record.templateEnvelope) ?? base.ontologies,
    };
    if (head !== undefined && queryDigestOf(bare) === digest) return head;
    const next = { ...bare, version: head === undefined ? 1 : head.version + 1 };
    return deepFreeze({ ...next, digest: queryDigestOf(next) });
  };
  const activeNote = (key: SessionContextEngineKeyV1): JournalQueryNote | undefined => {
    const note = journalQueryNote.getStore();
    return note?.key.sessionId === key.sessionId && keyOf(note.key) === keyOf(key) ? note : undefined;
  };
  const stageNote = async (key: SessionContextEngineKeyV1, note: JournalQueryNote) => {
    await flushQuery(key);
    const slot = keyOf(key);
    const replayKey = JSON.stringify([slot, note.idempotencyKey]);
    const query = appliedNotes.has(replayKey) ? latest(slot)! : await scopedQuery(key, note);
    const commit = async (): Promise<SessionContextQueryV1> => {
      pendingQueries.set(slot, { key, query, replayKey, occurredAt: now() });
      await flushQuery(key);
      return query;
    };
    return { query, commit };
  };
  const ensureQuery = async (
    key: SessionContextEngineKeyV1,
    bind = true,
  ): Promise<SessionContextQueryV1> => {
    await flushQuery(key);
    const keyString = keyOf(key);
    const head = latest(keyString);
    if (head !== undefined) {
      if (bind) bindSession(key, keyString);
      return head;
    }
    const full = buildInitialQuery(key);
    await persistQuery(key, full);
    queries.set(keyString, [full]);
    if (bind) bindSession(key, keyString);
    return full;
  };
  const recordNeutral = async (key: SessionContextEngineKeyV1, idempotencyKey: string, sessionRef: string, payload: Readonly<Record<string, unknown>> & { readonly kind: string }): Promise<string> => {
    const receipt = await l0.recordEvent({ scope: { tenantId: key.tenantId, workspaceId: key.workspaceId }, idempotencyKey, worktreeId: key.derivedWorktreeId, sessionRef, purposeRef: "memory.capture.session/v1", retention: { derivative_rule: "retain" }, actorRef: options.actorRef, cloneId: options.cloneId, assignmentDigest: null, occurredAt: now(), payload, queueExtraction: false }, { syncState: "synced" });
    if (!receipt.ok) throw new Error(`${payload.kind} not committed: ${receipt.error.code}`);
    if (BigInt(receipt.value.cursor) > BigInt(cursor)) cursor = receipt.value.cursor;
    return receipt.value.cursor;
  };
  return {
    async prepareQuery(key) {
      const keyString = keyOf(key);
      const note = activeNote(key);
      if (note !== undefined) {
        // Hold the query queue through the raw event write. An unsuccessful
        // write never calls noteSessionEvent, so its candidate stays private.
        return new Promise((resolve, reject) => {
          void enqueue(keyString, async () => {
            const staged = await stageNote(key, note);
            note.commit = staged.commit;
            resolve(staged.query);
            await note.finished;
          }).catch(reject);
        });
      }
      const pending = chains.get(keyString);
      if (pending !== undefined) {
        await pending;
      }
      return latest(keyString) ?? buildInitialQuery(key);
    },
    noteSessionEvent(key) {
      const note = activeNote(key);
      return note?.commit?.() ?? enqueue(keyOf(key), async () => {
        if (note === undefined) return ensureQuery(key);
        return (await stageNote(key, note)).commit();
      });
    },
    notePinnedRequest(key, requestText) { return enqueue(keyOf(key), async () => {
      const head = await ensureQuery(key);
      const ref = `pinned:${head.queryId}:v${head.version + 1}`;
      const { digest: _digest, ...previous } = head;
      const bare = { ...previous, version: head.version + 1, pinnedEventRecordIds: [...head.pinnedEventRecordIds, ref] };
      const full = { ...bare, digest: queryDigestOf(bare) };
      await persistQuery(key, full);
      pinned.set(ref, { text: requestText, source: key.sessionId });
      queries.get(keyOf(key))!.push(full);
      return full;
    }); },
    noteDecision(key, decisionText, sourceSessionId) { return enqueue(keyOf(key), async () => {
      const head = await ensureQuery(key);
      const keyString = keyOf(key);
      const digest = textDigest(decisionText);
      const list = decisions.get(keyString) ?? [];
      const ref = `decision:${head.queryId}:${digest.slice(7, 15)}:${list.length + 1}`;
      const receipt = await l0.recordEvent({ scope: { tenantId: key.tenantId, workspaceId: key.workspaceId }, idempotencyKey: `sj1a:${ref}`, worktreeId: key.derivedWorktreeId, sessionRef: sourceSessionId ?? key.sessionId, purposeRef: "memory.capture.session/v1", retention: { derivative_rule: "retain" }, actorRef: options.actorRef, cloneId: options.cloneId, assignmentDigest: null, occurredAt: now(), payload: { kind: "session_context_decision", textDigest: digest }, queueExtraction: false }, { syncState: "synced" });
      if (!receipt.ok) throw new Error(`session_context_decision not committed: ${receipt.error.code}`);
      if (BigInt(receipt.value.cursor) > BigInt(cursor)) cursor = receipt.value.cursor;
      list.push({ ref, text: decisionText, digest, cursor: receipt.value.cursor, source: sourceSessionId ?? key.sessionId });
      decisions.set(keyString, list);
      return { cursor: receipt.value.cursor };
    }); },
    replaceDecision(key, replacedRef, replacementText, sourceSessionId) { return enqueue(keyOf(key), async () => {
      const head = await ensureQuery(key), keyString = keyOf(key), list = decisions.get(keyString) ?? [];
      const target = list.find((entry) => entry.ref === replacedRef && entry.replacedAtCursor === undefined);
      if (target === undefined) throw new Error(`decision not found or already replaced: ${replacedRef}`);
      const digest = textDigest(replacementText), ref = `decision:${head.queryId}:${digest.slice(7, 15)}:${list.length + 1}`;
      const committed = await recordNeutral(key, `sj1c:${ref}`, sourceSessionId ?? key.sessionId, { kind: "session_context_decision_replace", textDigest: digest, replacedRef });
      target.replacedAtCursor = committed; list.push({ ref, text: replacementText, digest, cursor: committed, source: sourceSessionId ?? key.sessionId }); decisions.set(keyString, list);
      return { cursor: committed, ref };
    }); },
    async noteViewItem(key, tier, entry, sourceSessionId) {
      if (
        (entry.authoredBy === "shadow" || entry.authoredBy === "main_model") &&
        !hasModelAttribution(entry.authorModelRef, entry.sourceEventRecordIds)
      ) {
        throw new RangeError("Model-authored item requires authorModelRef and at least one cited event.");
      }
      return enqueue(keyOf(key), async () => {
        const head = await ensureQuery(key);
        const keyString = keyOf(key);
        const digest = entry.digest ?? textDigest(entry.text);
        const list = extraItems.get(keyString) ?? [];
        const source = sourceSessionId ?? key.sessionId;
        const committed = await recordNeutral(
          key,
          `sj1c:item:${head.queryId}:${entry.ref}:${list.length + 1}`,
          source,
          { kind: "session_context_item", tier, textDigest: digest },
        );
        list.push({ tier, source, entry: { ...entry, digest, cursor: committed } });
        extraItems.set(keyString, list);
        return { cursor: committed };
      });
    },
    async recordAuthoredViewItem(rawInput) {
      let key: SessionContextEngineKeyV1;
      let tier: 3 | 5;
      let entry: AdmittedSessionContextViewEntryV1;
      let sourceSessionId: string | undefined;
      try {
        const obj = decodeStrictObject(
          snapshot(rawInput),
          "recordAuthoredViewItem",
          ["key", "tier", "entry", "sourceSessionId"],
          ["key", "tier", "entry"],
        );
        key = decodeEngineKey(obj.key);
        if (obj.tier !== 3 && obj.tier !== 5) {
          return shadowRefusal("INVALID_SCHEMA", "Invalid authored view item.");
        }
        tier = obj.tier;
        if (Object.hasOwn(obj, "sourceSessionId")) {
          if (!isValidEventId(obj.sourceSessionId)) {
            return shadowRefusal("INVALID_SCHEMA", "Invalid authored view item.");
          }
          sourceSessionId = obj.sourceSessionId;
        }
        const admitted = admitAuthoredViewEntry(obj.entry);
        if (!admitted.ok) return admitted;
        entry = admitted.value;
      } catch {
        return shadowRefusal("INVALID_SCHEMA", "Invalid authored view item.");
      }
      const keyString = keyOf(key);
      return enqueue(keyString, async () => {
        try {
          if (entry.sourceEventRecordIds.length > 0) {
            const scope: SessionFrontScopeV1 = {
              tenantId: key.tenantId,
              workspaceId: key.workspaceId,
            };
            const verified = await options.store.transact(scope, async (tx) => {
              for (const id of entry.sourceEventRecordIds) {
                const record = await tx.readEvent(id);
                if (!record) {
                  return shadowRefusal("NOT_FOUND", "Cited session event not found.");
                }
                const eventScope = resolveEventScope(record, key);
                if (!isTargetScopeAllowed(key, eventScope)) {
                  return shadowRefusal(
                    "UNAUTHORIZED",
                    "Cited session event is outside the authorized scope.",
                  );
                }
              }
              return { ok: true as const, value: true };
            });
            if (!verified.ok) return deepFreeze(verified);
          }
          const list = extraItems.get(keyString) ?? [];
          if (
            list.some(
              (item) => item.entry.ref === entry.ref && item.entry.replacedAtCursor === undefined,
            )
          ) {
            return shadowRefusal("DIGEST_CONFLICT", "View item ref already exists.");
          }
          const head = await ensureQuery(key, false);
          const digest = entry.digest ?? textDigest(entry.text);
          const source = sourceSessionId ?? key.sessionId;
          const committed = await recordNeutral(
            key,
            `sj10:item:${head.queryId}:${entry.ref}:${list.length + 1}`,
            source,
            { kind: "session_context_item", tier, textDigest: digest },
          );
          const viewEntry: SessionContextViewEntryV1 = {
            ref: entry.ref,
            text: entry.text,
            digest,
            ...(entry.slice === undefined ? {} : { slice: entry.slice }),
            ...(entry.disclosure === undefined ? {} : { disclosure: entry.disclosure }),
            authoredBy: entry.authoredBy,
            ...(entry.authorModelRef === undefined ? {} : { authorModelRef: entry.authorModelRef }),
            sourceEventRecordIds: [...entry.sourceEventRecordIds],
            cursor: committed,
          };
          list.push({
            tier,
            source,
            ...(entry.subject === undefined ? {} : { subject: entry.subject }),
            entry: viewEntry,
          });
          extraItems.set(keyString, list);
          bindSession(key, keyString);
          const disagreed = disagreedRefsAt(keyString, committed).has(entry.ref);
          return deepFreeze({
            ok: true as const,
            value: {
              cursor: committed,
              ref: entry.ref,
              ...(disagreed ? { disagreement: true as const } : {}),
            },
          });
        } catch {
          return shadowRefusal(
            "STORE_UNAVAILABLE",
            "Session storage could not record authored view item.",
            true,
          );
        }
      });
    },
    async noteDreamingRecall(rawInput) {
      let key;
      let recallInput;
      try {
        const obj = decodeStrictObject(snapshot(rawInput), "noteDreamingRecall",
          ["key", "memory_identity", "pass_idempotency_key", "stored_requests",
            "candidate_records", "shadow_gate_state", "session_files"],
          ["key", "memory_identity", "pass_idempotency_key", "stored_requests",
            "candidate_records", "shadow_gate_state", "session_files"]);
        key = decodeEngineKey(obj.key);
        recallInput = { session_id: key.sessionId,
          memory_identity: obj.memory_identity,
          pass_idempotency_key: obj.pass_idempotency_key,
          stored_requests: obj.stored_requests,
          candidate_records: obj.candidate_records,
          shadow_gate_state: obj.shadow_gate_state,
          session_files: obj.session_files };
      } catch {
        return shadowRefusal("INVALID_SCHEMA", "Invalid dreaming recall.");
      }
      const keyString = keyOf(key);
      return enqueue(keyString, async () => {
        try {
          // MINOR-3: citation validity is owned by the dreaming pass that
          // produced the candidates (S3 pass validation drops invalidated
          // sources before writing). The hand-off enforces shape plus
          // at-least-one cited event
          // (src/dreaming/index.ts validation); it does not re-verify each
          // cited id against this session store, unlike
          // recordAuthoredViewItem, because a permanent record can originate
          // cross-session and its provenance ids may not resolve here.
          const selected = selectDreamingRecallForDeliveryV1(recallInput, { now });
          if (selected.ok === false) {
            return shadowRefusal("INVALID_SCHEMA", "Invalid dreaming recall.");
          }
          if (selected.value.recalls.length === 0) {
            return deepFreeze({ ok: true, value: { cursor, recalls: [] } });
          }
          const head = await ensureQuery(key, false);
          // MINOR-5: stage entries locally and publish only after every commit
          // succeeds, so a failed batch leaves no partial view items visible.
          // Store neutral commits already made remain as neutral events; only
          // the view list publish is staged. The returned cursor is the
          // engine-global cursor after the batch (equal to the last commit).
          const existing = extraItems.get(keyString) ?? [];
          const staged: { readonly tier: 5; readonly source: string;
            readonly entry: SessionContextViewEntryV1 }[] = [];
          const added: { readonly ref: string; readonly digest: Sha256Digest }[] = [];
          for (const r of selected.value.recalls) {
            if (existing.some((item) => item.entry.ref === r.record_id &&
              item.entry.replacedAtCursor === undefined)) continue;
            if (staged.some((item) => item.entry.ref === r.record_id)) continue;
            const digest = r.source_digest_sha256 as Sha256Digest;
            const committed = await recordNeutral(key,
              "sjdream:"+head.queryId+":"+r.record_id+":"+(existing.length + staged.length),
              key.sessionId, { kind: "session_context_item", tier: 5, textDigest: digest });
            const viewEntry: SessionContextViewEntryV1 = { ref: r.record_id, text: r.record_text,
              digest, slice: "memory" as const, disclosure: "reference" as const,
              authoredBy: "dreaming" as const,
              sourceEventRecordIds: [...r.source_event_ids], cursor: committed as Cursor };
            staged.push({ tier: 5 as const, source: key.sessionId, entry: viewEntry });
            added.push({ ref: r.record_id, digest });
          }
          extraItems.set(keyString, [...existing, ...staged]);
          bindSession(key, keyString);
          return deepFreeze({ ok: true, value: { cursor, recalls: added } });
        } catch {
          return shadowRefusal("STORE_UNAVAILABLE",
            "Session storage could not record dreaming recall.", true);
        }
      });
    },
    async applyContextAmendments(rawInput) {
      let key: SessionContextEngineKeyV1;
      let amendments: readonly SessionContextAmendmentV1[];
      let journalEnabled: boolean | undefined;
      let maxSelectors: number | undefined;
      let refScopes: Readonly<Record<string, SessionContextRightsScopeV1>> | undefined;
      try {
        const obj = decodeStrictObject(
          snapshot(rawInput),
          "applyContextAmendments",
          ["key", "amendments", "journalEnabled", "maxSelectors", "refScopes"],
          ["key", "amendments"],
        );
        if (hasNull(obj)) {
          return shadowRefusal("INVALID_SCHEMA", "Invalid context amendments input.");
        }
        key = decodeEngineKey(obj.key);
        if (
          !Array.isArray(obj.amendments) ||
          obj.amendments.length > 256 ||
          obj.amendments.some((item) => item === null || typeof item !== "object" || Array.isArray(item))
        ) {
          return shadowRefusal("INVALID_SCHEMA", "Invalid context amendments input.");
        }
        amendments = obj.amendments as unknown as readonly SessionContextAmendmentV1[];
        if (Object.hasOwn(obj, "journalEnabled")) {
          if (typeof obj.journalEnabled !== "boolean") {
            return shadowRefusal("INVALID_SCHEMA", "Invalid context amendments input.");
          }
          journalEnabled = obj.journalEnabled;
        }
        if (Object.hasOwn(obj, "maxSelectors")) {
          assertSafeEpoch(obj.maxSelectors, "maxSelectors");
          if (obj.maxSelectors < 0) {
            return shadowRefusal("INVALID_SCHEMA", "Invalid context amendments input.");
          }
          maxSelectors = obj.maxSelectors;
        }
        if (Object.hasOwn(obj, "refScopes")) {
          refScopes = decodeScopeRecord(obj.refScopes);
        }
      } catch {
        return shadowRefusal("INVALID_SCHEMA", "Invalid context amendments input.");
      }
      const keyString = keyOf(key);
      return enqueue(keyString, async () => {
        try {
          await flushQuery(key);
          const citedIds = new Set<string>();
          for (const amendment of amendments) {
            const ids = (amendment as { sourceEventRecordIds?: unknown }).sourceEventRecordIds;
            if (Array.isArray(ids)) {
              for (const id of ids) {
                if (typeof id === "string" && id.length > 0) citedIds.add(id);
              }
            }
          }
          const resolvedEventScopes = new Map<string, SessionContextRightsScopeV1>();
          if (citedIds.size > 0) {
            const scope: SessionFrontScopeV1 = {
              tenantId: key.tenantId,
              workspaceId: key.workspaceId,
            };
            const lookedUp = await options.store.transact(scope, async (tx) => {
              for (const id of citedIds) {
                const record = await tx.readEvent(id);
                if (!record) continue;
                resolvedEventScopes.set(id, resolveEventScope(record, key));
              }
              return { ok: true as const, value: true };
            });
            if (!lookedUp.ok) return deepFreeze(lookedUp);
          }
          let current = latest(keyString) ?? buildInitialQuery(key);
          const gateOptions: SessionContextGateOptionsV1 = {
            ...(journalEnabled === undefined ? {} : { journalEnabled }),
            ...(maxSelectors === undefined ? {} : { maxSelectors }),
            callerScope: {
              tenantId: current.tenantId, workspaceId: current.workspaceId, derivedWorktreeId: current.derivedWorktreeId,
              ...(current.roleRef === undefined ? {} : { roleRef: current.roleRef }),
              ...(current.mandateDigest === undefined ? {} : { mandateDigest: current.mandateDigest }),
              sessionPseudoId: key.sessionId,
            },
            ...(refScopes === undefined ? {} : { refScopes }),
            eventScopes: resolvedEventScopes,
          };
          const verdicts: SessionContextGateVerdictV1[] = [];
          for (const amendment of amendments) {
            const evaluated = evaluateSessionContextAmendment(current, amendment, gateOptions);
            verdicts.push(
              evaluated.verdict.verdict === "refused"
                ? {
                    selectorId: evaluated.verdict.selectorId,
                    verdict: "refused",
                    reason: evaluated.verdict.reason,
                  }
                : {
                    selectorId: evaluated.verdict.selectorId,
                    verdict: evaluated.verdict.verdict,
                  },
            );
            if (evaluated.verdict.verdict === "accepted") {
              await ensureQuery(key, false);
              await persistQuery(key, evaluated.query);
              queries.get(keyString)!.push(evaluated.query);
              bindSession(key, keyString);
              current = evaluated.query;
            }
          }
          return deepFreeze({
            ok: true as const,
            value: {
              verdicts,
              query: current,
            },
          });
        } catch {
          return shadowRefusal(
            "STORE_UNAVAILABLE",
            "Session storage could not apply context amendments.",
            true,
          );
        }
      });
    },
    noteShadowAnnotated(rawScope, throughOrdinal, atCursor) {
      if (shadowMode === "off") return;
      if (
        typeof throughOrdinal !== "number" ||
        Object.is(throughOrdinal, -0) ||
        !Number.isSafeInteger(throughOrdinal) ||
        throughOrdinal < 0 ||
        !isCanonicalCursor(atCursor)
      ) {
        return;
      }
      let scope: {
        readonly tenantId: string;
        readonly workspaceId: string;
        readonly derivedWorktreeId: string;
        readonly sessionId: string;
      };
      try {
        const obj = decodeStrictObject(
          snapshot(rawScope),
          "shadowScope",
          ["tenantId", "workspaceId", "derivedWorktreeId", "sessionId"],
          ["tenantId", "workspaceId", "derivedWorktreeId", "sessionId"],
        );
        if (
          !isValidEventId(obj.tenantId) ||
          !isValidEventId(obj.workspaceId) ||
          !isValidWorktreeId(obj.derivedWorktreeId) ||
          !isValidEventId(obj.sessionId)
        ) {
          return;
        }
        scope = {
          tenantId: obj.tenantId,
          workspaceId: obj.workspaceId,
          derivedWorktreeId: obj.derivedWorktreeId,
          sessionId: obj.sessionId,
        };
      } catch {
        return;
      }
      const key = JSON.stringify([scope.tenantId, scope.workspaceId, scope.derivedWorktreeId, scope.sessionId]);
      const list = annotations.get(key) ?? [];
      list.push({ cursor: atCursor, ordinal: throughOrdinal });
      annotations.set(key, list);
      if (BigInt(atCursor) > BigInt(cursor)) {
        cursor = atCursor;
      }
    },
    async requestContext(key, request) {
      if (!isObj(request) || hasNull(request)) return fail("request must be an object with no null fields.");
      const { held, reset } = request as { readonly held?: unknown; readonly reset?: unknown };
      if ((held !== undefined) === (reset !== undefined)) return fail("Exactly one of held and reset must be set.");
      if (held !== undefined && (!isObj(held) || typeof held.queryId !== "string" || typeof held.queryVersion !== "number" || typeof held.cursor !== "string")) return fail("held must have string queryId, number queryVersion and string cursor.");
      if (reset !== undefined && reset !== "compaction" && reset !== "clear" && reset !== "restart") return fail("reset must be compaction, clear or restart.");
      const keyString = keyOf(key);
      return enqueue(keyString, async () => {
        const head = await ensureQuery(key);
        const slot = JSON.stringify([keyString, key.sessionId]);
        // Preserves SJ-1a raw-text byteLength contract on SessionContextDeliveryV1 while view.ts bounds rendered ref-prefixed slice payloads.
        const deliver = (
          items: readonly SessionContextItemRefV1[],
          rawTexts: ReadonlyMap<string, string>,
          mode: "full" | "diff",
          baseRefs: ReadonlySet<string>,
          overflow?: "pinned_request_over_ceiling",
        ): Result<SessionContextDeliveryV1> => {
          const watermark = { queryId: head.queryId, queryVersion: head.version, cursor };
          const nextRefs = new Set(baseRefs);
          for (const item of items) {
            if (item.change === "withdrawn") {
              nextRefs.delete(item.ref);
            } else {
              nextRefs.add(item.ref);
            }
          }
          seen.set(slot, { watermark, refs: nextRefs });
          const annotatedThroughOrdinal = annotatedAt(key, cursor);
          return {
            ok: true,
            value: {
              mode,
              watermark,
              queryDigest: head.digest,
              byteLength: items.reduce((n, item) => n + Buffer.byteLength(rawTexts.get(item.ref) ?? "", "utf8"), 0),
              items,
              ...(annotatedThroughOrdinal === undefined ? {} : { annotatedThroughOrdinal }),
              ...(overflow === undefined ? {} : { overflow }),
            },
          };
        };
        const nowView = viewAt(keyString, head.version, cursor);
        if (reset !== undefined || !seen.has(slot)) {
          return deliver(nowView.items, nowView.rawTextByRef, "full", new Set<string>(), nowView.overflow);
        }
        const isReadable = readable(held, head);
        const baselineCursor = isReadable ? held.cursor : seen.get(slot)!.watermark.cursor;
        const heldRefs = isReadable
          ? new Set(viewAt(keyString, held.queryVersion, held.cursor).items.map((item) => item.ref))
          : new Set(seen.get(slot)!.refs);
        const nowDisagreed = disagreedRefsAt(keyString, cursor);
        const heldDisagreed = disagreedRefsAt(keyString, baselineCursor);
        for (const ref of nowDisagreed) {
          if (!heldDisagreed.has(ref)) heldRefs.delete(ref);
        }
        const allDecisions = decisions.get(keyString) ?? [];
        for (const d of allDecisions) {
          if (d.source === key.sessionId && (d.replacedAtCursor === undefined || BigInt(d.replacedAtCursor) > BigInt(baselineCursor))) {
            heldRefs.add(d.ref);
          }
        }
        const withdrawnEntries = allDecisions
          .filter((d) => d.replacedAtCursor !== undefined && BigInt(d.replacedAtCursor) <= BigInt(cursor))
          .map((d) => ({
            ref: d.ref,
            text: d.text,
            digest: d.digest,
            slice: "memory" as const,
            cursor: d.cursor,
            replacedAtCursor: d.replacedAtCursor,
          }));
        const diff = diffSessionContextViews({
          nowView,
          heldRefs,
          withdrawnEntries,
          viewMaxTokens: effectiveMaxTokens,
          countTokens: options.countTokens,
        });
        return deliver(diff.items, diff.rawTextByRef, "diff", heldRefs, diff.overflow);
      });
    },
    computeReadOnlyDelivery(rawInput) {
      let key: SessionContextEngineKeyV1;
      let allowedRaw: readonly unknown[];
      let requestRaw: Record<string, unknown>;
      try {
        const obj = decodeStrictObject(
          snapshot(rawInput),
          "computeReadOnlyDelivery",
          ["key", "allowedSlices", "request"],
          ["key", "allowedSlices", "request"],
        );
        key = decodeEngineKey(obj.key);
        if (!Array.isArray(obj.allowedSlices)) return fail("Read-only allowedSlices must be an array.");
        if (obj.allowedSlices.length > 4) return fail("Read-only allowedSlices must be an array.");
        {
          const seenSlices = new Set<string>();
          for (const s of obj.allowedSlices) {
            if (typeof s !== "string") return fail("Read-only allowedSlices must be strings.");
            if (s !== "track" && s !== "git" && s !== "architecture" && s !== "rules") {
              return fail("Read-only allowedSlices must be strings.");
            }
            if (seenSlices.has(s)) return fail("Read-only allowedSlices must be strings.");
            seenSlices.add(s);
          }
        }
        allowedRaw = obj.allowedSlices as readonly unknown[];
        const req = obj.request as unknown;
        if (req === null || typeof req !== "object" || Array.isArray(req)) {
          return fail("Read-only request is invalid.");
        }
        const reqRec = req as Record<string, unknown>;
        for (const k of Object.keys(reqRec)) {
          if (k !== "held" && k !== "reset" && k !== "hostSignal" && k !== "loop") {
            return fail("Read-only request has an unexpected key.");
          }
        }
        const hasHeld = Object.hasOwn(reqRec, "held");
        const hasReset = Object.hasOwn(reqRec, "reset");
        if (hasHeld === hasReset) return fail("Read-only request must have exactly one of held and reset.");
        if (hasReset) {
          const r = reqRec.reset;
          if (r !== "compaction" && r !== "clear" && r !== "restart") {
            return fail("Read-only reset is invalid.");
          }
        }
        if (Object.hasOwn(reqRec, "hostSignal")) {
          const sig = reqRec.hostSignal;
          if (typeof sig !== "string" || sig.length < 1 || sig.length > 64) {
            return fail("Read-only hostSignal is invalid.");
          }
        }
        if (hasHeld) {
          const h = reqRec.held;
          if (h === null || typeof h !== "object" || Array.isArray(h)) {
            return fail("Read-only held is invalid.");
          }
          const ho = h as Record<string, unknown>;
          if (
            !Object.hasOwn(ho, "queryId") ||
            !Object.hasOwn(ho, "queryVersion") ||
            !Object.hasOwn(ho, "cursor") ||
            Object.keys(ho).length !== 3
          ) {
            return fail("Read-only held is invalid.");
          }
          if (typeof ho.queryId !== "string" || typeof ho.cursor !== "string") {
            return fail("Read-only held is invalid.");
          }
          if (typeof ho.queryVersion !== "number") {
            return fail("Read-only held is invalid.");
          }
        }
        if (Object.hasOwn(reqRec, "loop")) {
          const loop = reqRec.loop;
          if (loop === null || typeof loop !== "object" || Array.isArray(loop)) {
            return fail("Read-only loop is invalid.");
          }
          const lo = loop as Record<string, unknown>;
          if (
            !Object.hasOwn(lo, "objectiveLoopId") ||
            !Object.hasOwn(lo, "trackScope") ||
            Object.keys(lo).length !== 2
          ) {
            return fail("Read-only loop is invalid.");
          }
          if (!isValidEventId(lo.objectiveLoopId)) {
            return fail("Read-only loop is invalid.");
          }
          if (!Array.isArray(lo.trackScope) || (lo.trackScope as unknown[]).length > 256) {
            return fail("Read-only loop trackScope is invalid.");
          }
          for (const entry of lo.trackScope as unknown[]) {
            if (entry === null || typeof entry !== "object" || Array.isArray(entry)) {
              return fail("Read-only trackScope entry is invalid.");
            }
            const e = entry as Record<string, unknown>;
            const allowedEntryKeys = new Set([
              "repoKey",
              "workspace",
              "aggregateId",
              "role",
              "aggregateKind",
              "baselineCommit",
              "decisionGateId",
              "decisionGateDigest",
            ]);
            for (const k of Object.keys(e)) {
              if (!allowedEntryKeys.has(k)) return fail("Read-only trackScope entry is invalid.");
            }
            for (const k of ["repoKey", "workspace", "aggregateId", "role", "aggregateKind"] as const) {
              if (!isValidEventId(e[k])) {
                return fail("Read-only trackScope entry is invalid.");
              }
            }
            for (const k of ["baselineCommit", "decisionGateId"] as const) {
              if (Object.hasOwn(e, k) && !isValidEventId(e[k])) {
                return fail("Read-only trackScope entry is invalid.");
              }
            }
            if (Object.hasOwn(e, "decisionGateDigest")) {
              try {
                assertDigest(e.decisionGateDigest, "trackScope.decisionGateDigest");
              } catch {
                return fail("Read-only trackScope entry is invalid.");
              }
            }
          }
        }
        requestRaw = reqRec;
      } catch {
        return fail("Read-only computation input is invalid.");
      }
      try {
        // D18 serves only code-authored repo slices (track/git/architecture/rules) with
        // disclosure text. No session-derived text crosses: provider entries are filtered
        // to code-authored non-memory slices, track items come from the admitted loop
        // trackScope, and the output filter drops every memory or non-allowed item and
        // payload key. This matches the row-30 precedent where rules reach both readers
        // verbatim (t3g(d)), so no deny-list or PII screening applies to these slices.
        const base = buildInitialQuery(key);
        let query = base;
        const loopRaw = (requestRaw as Record<string, unknown>).loop as
          | { readonly trackScope: readonly Record<string, unknown>[] }
          | undefined;
        if (loopRaw !== undefined) {
          const cleanScope = (loopRaw.trackScope as readonly Record<string, unknown>[]).map((e) => ({
            repoKey: e.repoKey as string,
            workspace: e.workspace as string,
            aggregateId: e.aggregateId as string,
            role: e.role as string,
            aggregateKind: e.aggregateKind as string,
            ...(typeof e.baselineCommit === "string" ? { baselineCommit: e.baselineCommit as string } : {}),
            ...(typeof e.decisionGateId === "string" ? { decisionGateId: e.decisionGateId as string } : {}),
            ...(typeof e.decisionGateDigest === "string"
              ? { decisionGateDigest: e.decisionGateDigest as Sha256Digest }
              : {}),
          }));
          const bare = {
            schemaVersion: base.schemaVersion,
            queryId: base.queryId,
            version: base.version,
            tenantId: base.tenantId,
            workspaceId: base.workspaceId,
            derivedWorktreeId: base.derivedWorktreeId,
            ...(base.roleRef === undefined ? {} : { roleRef: base.roleRef }),
            trackScope: cleanScope,
            ontologies: base.ontologies,
            pinnedEventRecordIds: base.pinnedEventRecordIds,
            selectors: base.selectors,
          };
          query = { ...bare, digest: queryDigestOf(bare) };
        }
        const allowed = new Set<string>(allowedRaw as string[]);
        const scopedRules =
          options.rulesProvider === undefined
            ? undefined
            : (candidate: SessionContextQueryV1, at: Cursor) => {
                const entries = options.rulesProvider!(candidate, at);
                if (!Array.isArray(entries)) throw new Error("rulesProvider must return an array.");
                return entries.filter((entry) => {
                  if (entry === null || typeof entry !== "object") return false;
                  const slice = (entry as { readonly slice?: unknown }).slice ?? "rules";
                  const authored = (entry as { readonly authoredBy?: unknown }).authoredBy ?? "code";
                  return slice !== "memory" && typeof slice === "string" && allowed.has(slice) && authored === "code";
                });
              };
        const evaluated = evaluateSessionContextView({
          query,
          cursor,
          ...(scopedRules === undefined ? {} : { rulesProvider: scopedRules }),
          viewMaxTokens: effectiveMaxTokens,
          ...(options.maxTokensOverride === undefined ? {} : { maxTokensOverride: options.maxTokensOverride }),
          ...(options.countTokens === undefined ? {} : { countTokens: options.countTokens }),
        });
        const filteredEvaluated = filterReadOnlyOutput(
          evaluated.items,
          evaluated.rawTextByRef,
          allowed,
        );
        const filteredView = {
          ...evaluated,
          items: filteredEvaluated.items,
          readySlicePayloads: filteredEvaluated.payloads,
          byteLength: filteredEvaluated.byteLength,
        };
        const slot = JSON.stringify([keyOf(key), key.sessionId]);
        const prior = readOnlySeen.get(slot);
        const watermark: SessionContextWatermarkV1 = {
          queryId: query.queryId,
          queryVersion: query.version,
          cursor,
        };
        if (Object.hasOwn(requestRaw, "reset") || !Object.hasOwn(requestRaw, "held")) {
          const refs = new Set(filteredView.items.map((item) => item.ref));
          rememberReadOnlySeen(slot, { watermark, refs });
          return {
            ok: true as const,
            value: {
              queryId: query.queryId,
              queryDigest: query.digest,
              mode: "full" as const,
              watermark,
              items: [...filteredView.items],
              readySlicePayloads: { ...filteredView.readySlicePayloads },
              byteLength: filteredView.byteLength,
            },
          };
        }
        type HeldRef = {
          readonly queryId: string;
          readonly queryVersion: number;
          readonly cursor: string;
        };
        const held = requestRaw.held as HeldRef;
        const matchesPrior =
          prior !== undefined &&
          held.queryId === prior.watermark.queryId &&
          held.queryVersion === prior.watermark.queryVersion &&
          held.cursor === prior.watermark.cursor;
        const heldRefs = matchesPrior ? prior!.refs : new Set<string>();
        const diff = diffSessionContextViews({
          nowView: filteredView,
          heldRefs,
          viewMaxTokens: effectiveMaxTokens,
          ...(options.countTokens === undefined ? {} : { countTokens: options.countTokens }),
        });
        const filteredDiff = filterReadOnlyOutput(
          diff.items,
          diff.rawTextByRef,
          allowed,
        );
        const nextRefs = new Set(heldRefs);
        for (const item of filteredDiff.items) {
          if (item.change === "withdrawn") nextRefs.delete(item.ref);
          else nextRefs.add(item.ref);
        }
        rememberReadOnlySeen(slot, { watermark, refs: nextRefs });
        return {
          ok: true as const,
          value: {
            queryId: query.queryId,
            queryDigest: query.digest,
            mode: "diff" as const,
            watermark,
            items: [...filteredDiff.items],
            readySlicePayloads: { ...filteredDiff.payloads },
            byteLength: filteredDiff.byteLength,
          },
        };
      } catch {
        return fail("Session storage could not compute read-only delivery.", "STORE_UNAVAILABLE");
      }
    },
    async recomputeDelivery(rawInput) {
      let scopeObj: SessionFrontScopeV1;
      let eventRecordId: string;
      let reader: SessionContextReaderV1 | undefined;
      try {
        const obj = readPlain(rawInput);
        const scope = obj ? readPlain(obj.scope) : undefined;
        const hasReader = obj !== undefined && Object.hasOwn(obj, "reader");
        const parsedReader = hasReader ? readPlain(obj.reader) : undefined;
        if (
          !obj ||
          Object.keys(obj).some((key) => key !== "scope" && key !== "eventRecordId" && key !== "reader") ||
          !scope ||
          Object.keys(scope).length !== 2 ||
          typeof scope.tenantId !== "string" ||
          !scope.tenantId ||
          typeof scope.workspaceId !== "string" ||
          !scope.workspaceId ||
          typeof obj.eventRecordId !== "string" ||
          !obj.eventRecordId
        ) {
          return fail("recomputeDelivery input is invalid.");
        }
        if (hasReader) {
          if (
            !parsedReader ||
            Object.keys(parsedReader).some((key) => key !== "isLocal" && key !== "contentAuthorized") ||
            (Object.hasOwn(parsedReader, "isLocal") && typeof parsedReader.isLocal !== "boolean") ||
            (Object.hasOwn(parsedReader, "contentAuthorized") && typeof parsedReader.contentAuthorized !== "boolean")
          ) {
            return fail("recomputeDelivery reader is invalid.");
          }
          reader = parsedReader as SessionContextReaderV1;
        }
        scopeObj = { tenantId: scope.tenantId, workspaceId: scope.workspaceId };
        eventRecordId = obj.eventRecordId;
      } catch {
        return fail("recomputeDelivery input is invalid.");
      }

      try {
        return await options.store.transact(scopeObj, async (tx) => {
          const target = await tx.readEvent(eventRecordId);
          if (!target) return fail("Stored session event not found.", "NOT_FOUND");
          if (target.scope.tenantId !== scopeObj.tenantId || target.scope.workspaceId !== scopeObj.workspaceId) {
            return fail("Stored session event is outside the authorized scope.", "UNAUTHORIZED");
          }
          const stored = target.contextRecord;
          const watermark = stored?.answeredWatermark;
          const query = watermark
            ? versionsOf(watermark.queryId).find((entry) => entry.version === watermark.queryVersion)
            : undefined;
          if (
            !stored ||
            !watermark ||
            typeof target.sessionRef !== "string" ||
            !target.sessionRef ||
            !query ||
            query.tenantId !== scopeObj.tenantId ||
            query.workspaceId !== scopeObj.workspaceId ||
            !isCanonicalCursor(watermark.cursor)
          ) {
            return fail("Stored session event carries no resolvable context request.", "NOT_FOUND");
          }
          const storedRequest = readPlain(stored.request);
          if (!storedRequest || Object.hasOwn(storedRequest, "held") === Object.hasOwn(storedRequest, "reset")) {
            return fail("Stored context request is invalid.");
          }
          if (BigInt(watermark.cursor) > BigInt(cursor)) {
            cursor = watermark.cursor;
          }

          const key: SessionContextEngineKeyV1 = {
            tenantId: query.tenantId,
            workspaceId: query.workspaceId,
            derivedWorktreeId: query.derivedWorktreeId,
            ...(query.roleRef === undefined ? {} : { roleRef: query.roleRef }),
            sessionId: target.sessionRef,
          };
          const keyString = keyOf(key);
          const slot = JSON.stringify([keyString, target.sessionRef]);
          const ids = slotEventIds.get(slot) ?? new Set<string>();
          ids.add(eventRecordId);
          slotEventIds.set(slot, ids);

          const prior: SessionFrontContextRecordV1[] = [];
          for (const id of ids) {
            if (id === eventRecordId) continue;
            const previousEvent = await tx.readEvent(id);
            if (
              previousEvent?.contextRecord &&
              BigInt(previousEvent.contextRecord.answeredWatermark.cursor) < BigInt(watermark.cursor)
            ) {
              prior.push(previousEvent.contextRecord);
            }
          }
          prior.sort((a, b) => {
            const left = BigInt(a.answeredWatermark.cursor);
            const right = BigInt(b.answeredWatermark.cursor);
            return left > right ? 1 : left < right ? -1 : 0;
          });

          const disclose = discloseFor(target.sessionRef, reader);
          const allDecisions = decisions.get(keyString) ?? [];
          const step = (
            record: SessionFrontContextRecordV1,
            prev?: { readonly cursor: Cursor; readonly refs: ReadonlySet<string> },
          ) => {
            const at = record.answeredWatermark.cursor;
            const stepQuery = versionsOf(record.answeredWatermark.queryId).find(
              (entry) => entry.version === record.answeredWatermark.queryVersion,
            )!;
            const nowView = viewAt(keyString, stepQuery.version, at, undefined, disclose);
            const req = record.request as SessionContextRequestV1;
            if (req.reset !== undefined || prev === undefined) {
              return {
                mode: "full" as const,
                rendered: nowView,
                nextRefs: new Set(nowView.items.map((item) => item.ref)),
              };
            }
            const okHeld = readable(req.held, stepQuery, at);
            const baseCursor = okHeld ? req.held.cursor : prev.cursor;
            const heldRefs = okHeld
              ? new Set(
                  viewAt(keyString, req.held.queryVersion, req.held.cursor, undefined, disclose).items.map(
                    (item) => item.ref,
                  ),
                )
              : new Set(prev.refs);
            const nowDisagreed = disagreedRefsAt(keyString, at);
            const heldDisagreed = disagreedRefsAt(keyString, baseCursor);
            for (const ref of nowDisagreed) {
              if (!heldDisagreed.has(ref)) heldRefs.delete(ref);
            }
            for (const decision of allDecisions) {
              if (
                decision.source === target.sessionRef &&
                BigInt(decision.cursor) <= BigInt(at) &&
                (decision.replacedAtCursor === undefined || BigInt(decision.replacedAtCursor) > BigInt(baseCursor))
              ) {
                heldRefs.add(decision.ref);
              }
            }
            const withdrawnEntries = allDecisions
              .filter(
                (decision) =>
                  BigInt(decision.cursor) <= BigInt(at) &&
                  decision.replacedAtCursor !== undefined &&
                  BigInt(decision.replacedAtCursor) <= BigInt(at),
              )
              .map((decision) => ({
                ref: decision.ref,
                text: decision.text,
                digest: decision.digest,
                slice: "memory" as const,
                cursor: decision.cursor,
                replacedAtCursor: decision.replacedAtCursor,
                disclosure: disclose(decision.source, "code"),
              }));
            const diff = diffSessionContextViews({
              nowView,
              heldRefs,
              withdrawnEntries,
              viewMaxTokens: effectiveMaxTokens,
              countTokens: options.countTokens,
            });
            const nextRefs = new Set(heldRefs);
            for (const item of diff.items) {
              if (item.change === "withdrawn") {
                nextRefs.delete(item.ref);
              } else {
                nextRefs.add(item.ref);
              }
            }
            return { mode: "diff" as const, rendered: diff, nextRefs };
          };

          let state: { readonly cursor: Cursor; readonly refs: ReadonlySet<string> } | undefined;
          for (const record of prior) {
            state = { cursor: record.answeredWatermark.cursor, refs: step(record, state).nextRefs };
          }
          const final = step(stored, state);
          const annotatedThroughOrdinal = annotatedAt(key, watermark.cursor);
          const hasPayloads = final.rendered.readySlices.length > 0;
          return {
            ok: true,
            value: {
              readySlices: [...final.rendered.readySlices],
              ...(hasPayloads ? { readySlicePayloads: { ...final.rendered.readySlicePayloads } } : {}),
              contextDelivery: {
                mode: final.mode,
                watermark: { ...watermark },
                queryDigest: query.digest,
                byteLength: final.rendered.byteLength,
                items: final.rendered.items,
                ...(annotatedThroughOrdinal === undefined ? {} : { annotatedThroughOrdinal }),
                ...(final.rendered.overflow === undefined ? {} : { overflow: final.rendered.overflow }),
              },
            },
          };
        });
      } catch {
        return fail("Session storage could not recompute the delivery.", "STORE_UNAVAILABLE");
      }
    },
    evaluateView(key, opts) { const keyString = keyOf(key); const head = latest(keyString); return head === undefined ? undefined : viewAt(keyString, head.version, cursor, opts?.maxTokensOverride); },
    getQuery(queryId, version) { return versionsOf(queryId).find((entry) => entry.version === version); },
    async lastWatermark(sessionId) {
      const keyString = keyOfSession.get(sessionId);
      const head = keyString === undefined ? undefined : latest(keyString);
      if (head === undefined) return { queryId: "query_pending", queryVersion: 1, cursor: "0" };
      return seen.get(JSON.stringify([keyString, sessionId]))?.watermark ?? { queryId: head.queryId, queryVersion: head.version, cursor: "0" };
    },
  };
}

function readOnlyComputationProof(compute: SessionContextEngineV1["computeReadOnlyDelivery"]): void {
  // @ts-expect-error the read-only computation crosses the journal boundary, never a raw string
  void compute("not-a-read-only-computation");
  // @ts-expect-error the read-only key is shaped, never a raw envelope
  void compute({ key: "not-a-key", allowedSlices: [], request: {} });
}
void readOnlyComputationProof;

function shadowAdmissionProof(
  rawSelector: SessionContextSelectorV1,
  rawEntry: SessionContextAuthoredItemInputV1,
): void {
  // @ts-expect-error raw selector has not passed shadow attribution admission
  const selector: AdmittedSessionContextSelectorV1 = rawSelector;
  // @ts-expect-error raw view entry has not passed model attribution admission
  const entry: AdmittedSessionContextViewEntryV1 = rawEntry;
  void selector;
  void entry;
}
