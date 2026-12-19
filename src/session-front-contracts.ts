import { createHash } from "node:crypto";
import { CanonicalJsonError, canonicalizeJcs, normalizeCanonicalJson } from "../engram-memory/dist/canonical-json.js";
import {
  assertDigest, assertExactKeys, assertInstant, assertObject, assertOpaque,
  assertSafeEpoch, assertString, assertValidTime, SchemaFailure,
} from "../engram-memory/dist/validation.js";
import {
  isValidSessionContextSelectorId,
  MAX_SELECTOR_REF_BYTES,
  MAX_SELECTOR_TEXT_BYTES,
} from "./session-context/gate.js";
import type {
  H2AMandateEnvelope,
  OntologyTemplateEnvelopeRef,
  Sha256Digest,
} from './metamodel-contracts.js';
import type {
  AuthorizationContextV1,
  CitationV1,
  Cursor,
  Instant,
  OpaqueRef,
  Result,
  RetentionV1,
} from '../engram-memory/dist/contracts/index.js';
import type { SessionContextBindingV1 } from "@sentropic/mcp-platform/memory";

export type {
  H2AMandateEnvelope,
  LineageId,
  OntologyTemplateEnvelopeRef,
  Sha256Digest,
} from './metamodel-contracts.js';
export type {
  AuthorizationContextV1,
  CitationV1,
  Cursor,
  Instant,
  OpaqueRef,
  Result,
  RetentionV1,
} from '../engram-memory/dist/contracts/index.js';
export type { SessionContextBindingV1 } from "@sentropic/mcp-platform/memory";

export interface SessionDbCitationTuple {
  readonly sessionId: string;               // Neutral session-db session identifier (pseudonymized as sessionPseudoId in projections per D33)
  readonly entryId: string;                 // Immutable entry primary key in neutral session-db
  readonly ordinal: number;                 // Safe non-negative integer EntryRecord.ordinal within (sessionId, branchEpoch)
  readonly contentDigest: Sha256Digest;     // sha256:<64 lowercase hex> over UTF-8 RFC 8785 JCS bytes of the raw entry
  readonly branchEpoch?: number;            // Present when the session forks from an earlier ordinal
  readonly parentEntryId?: string;          // Parent entry anchor across a session branch
}

export type CliHostId =
  | 'claude' | 'codex' | 'gemini' | 'agy'
  | 'hermes' | 'opencode' | 'muse' | 'vibe'; // h2a:packages/h2a/src/hosts/plugin.ts:85-150

export type RawSessionEventKind =
  | 'speech_turn'
  | 'tool_result'
  | 'file_ref'
  | 'mandate_binding'
  | 'external_hmi_input'
  | 'context_saturation';

/**
 * F-07 terminal vs non-terminal extraction disposition persisted on every raw_event
 * so legitimate D7 rejections or empty-candidate turns never trigger perpetual gap alerts or re-extraction loops.
 */
export type RawEventExtractionDisposition =
  | 'pending_extraction'
  | 'proposed'
  | 'empty_verified'
  | 'withheld_d7';

export type ToolResultSignificance =
  | 'routine'
  | 'significant'
  | 'error'
  | 'security-gate'; // Drives D23 attention weighting in session history without dropping raw recording

export interface D6FileOrPathRef {
  /**
   * Deterministic path carrier:
   * - Allowed non-secret relative path when repo/content policy permits;
   * - `withheld-path:<sha256>` via protectedPathRef (engram-live/content-policy.ts:133-136)
   *   when classifyPath (:92-125) flags a secret-bearing basename/segment or when ungranted;
   * - Never an unmasked host-local absolute filesystem realpath (D6=refs, D33).
   */
  readonly pathRef: string;
  readonly contentFingerprint: Sha256Digest;
  readonly byteLength?: number;
  readonly lineRange?: { readonly start: number; readonly end: number };
  readonly contentDisclosureAuthorized: boolean; // False => zero excerpt/content reaches external models, caches, or logs (D6)
}

export interface SpeechTurnJournalFieldsV1 {
  readonly promptCitation?: SessionDbCitationTuple;
  readonly reasoningCitations?: readonly SessionDbCitationTuple[];
  readonly planCitation?: SessionDbCitationTuple;
  readonly authorModelRef?: string;
}

export interface ToolResultJournalFieldsV1 {
  readonly callCitation?: SessionDbCitationTuple;
  readonly durationMs?: number;
}

export type RawSessionEventPayload =
  | {
      readonly kind: 'speech_turn';
      readonly speakerRole: 'owner' | 'user' | 'assistant' | 'conductor' | 'system';
      readonly hostId: string;
      /**
       * Ingestion delivery path (M1, OQ-S1-4):
       * - `'push-hook'`: `UserPromptSubmit` / `Stop` on push-capable CLI hosts;
       * - `'post-agent-hook'`: `vibe-post-agent.mjs` / `h2a drumbeat record` turn-pair extraction;
       * - `'poll-scan'`: `SessionDbFallbackCursor` (`5_000 ms`, bounded `[1_000 ms, 30_000 ms]`) when `agy`/`muse` run inside an `h2a-runtime` PTY seat (`delegate.ts:758-810`) or on `h2a drumbeat scan`;
       * - `'mcp-opportunistic'`: immediate opportunistic flush on MCP tool calls (`h2a registry-bridge serve` / `mcp-central`) and `SessionStart` / `PreToolUse` (`plugin.ts:22-43`) for standalone `agy` / `muse` CLI sessions outside `h2a-runtime`;
       * - `'in-process'`: internal `cluster-mesh` host path.
       */
      readonly deliveryPath: 'push-hook' | 'post-agent-hook' | 'poll-scan' | 'mcp-opportunistic' | 'in-process';
      readonly sessionCitation: SessionDbCitationTuple;
      /** Bounded canonical UTF-8 text projection (`<= 65_536` bytes, F-02); omitted when ContentPolicyV1 withholds capture. */
      readonly boundedTurnText?: string;
      readonly truncatedInProjection?: boolean;
      readonly triggerTurnSweep: boolean; // True on outbound send per D12=turn
      readonly promptCitation?: SpeechTurnJournalFieldsV1['promptCitation'];
      readonly reasoningCitations?: SpeechTurnJournalFieldsV1['reasoningCitations'];
      readonly planCitation?: SpeechTurnJournalFieldsV1['planCitation'];
      readonly authorModelRef?: SpeechTurnJournalFieldsV1['authorModelRef'];
    }
  | {
      readonly kind: 'tool_result';
      readonly hostId: string;
      readonly toolName: string;
      readonly invocationId: string;
      readonly succeeded: boolean;
      readonly exitCode?: number;
      readonly significance: ToolResultSignificance;
      readonly sessionCitation: SessionDbCitationTuple;
      readonly touchedFiles: readonly D6FileOrPathRef[];
      readonly callCitation?: ToolResultJournalFieldsV1['callCitation'];
      readonly durationMs?: ToolResultJournalFieldsV1['durationMs'];
    }
  | {
      readonly kind: 'file_ref';
      readonly file: D6FileOrPathRef;
      readonly gitCommitOid?: { readonly algorithm: 'sha1' | 'sha256'; readonly oid: string };
      readonly sessionCitation?: SessionDbCitationTuple;
    }
  | {
      readonly kind: 'mandate_binding';
      /**
       * Verified by cluster-mesh against real H2AEnvelope<H2AMandate> (Spec 6A §2.3 :311-390).
       * Explicit `null` is valid and triggers proactive h2a role/rule analysis (D16).
       */
      readonly mandate: H2AMandateEnvelope | null;
      readonly unboundRoleAnalysisRequested: boolean; // Must be true when mandate === null (D16)
    }
  | {
      readonly kind: 'external_hmi_input'; // D30 separate HMI/GitHub input layer (Spec 1 Phase 1: PR flow only per F-05 / OQ-S1-5)
      readonly hmiSource: 'github-pr-sync' | 'github-webhook'; // github-issue, github-review, and project-board deferred to follow-up D30 spec (§6.1)
      readonly externalSourceId: OpaqueRef; // 1..512 UTF-8 bytes; revision-qualified for mutable entities (§6.2, F-03, F-06)
      readonly liveTrackingKind?: 'pr.merged' | 'owner.answer' | 'owner.request';
      readonly payloadDigest: Sha256Digest;
      readonly structuredAttributes: Readonly<Record<string, unknown>>;
      readonly citations: readonly CitationV1[];
    }
  | {
      readonly kind: 'context_saturation'; // D19 / D25 event trigger for local dreaming resynthesis
      readonly hostId: string;
      readonly observedTokenRatio: number; // 0..1
      readonly throughOrdinal: number;
    };

/**
 * F-03 deterministic idempotency key derivation:
 * Maps any (sourceKind, sourceId) where sourceId is OpaqueRef (1..512 UTF-8 bytes, mcp-platform/src/memory/contracts.ts:107-111)
 * to a fixed 72-byte ASCII key `"idem:v1:" + sha256Hex(canonicalJcs({ sourceKind, sourceId }))` satisfying isValidIdempotencyKey (16..256 B, :114-118).
 */
function assertNoUnpairedSurrogates(value: string, field: string): void {
  for (let index = 0; index < value.length; index += 1) {
    const unit = value.charCodeAt(index);
    if (unit >= 0xd800 && unit <= 0xdbff) {
      const next = index + 1 < value.length ? value.charCodeAt(index + 1) : Number.NaN;
      if (!(next >= 0xdc00 && next <= 0xdfff)) {
        throw new SchemaFailure(`${field} contains an unpaired surrogate`);
      }
      index += 1;
    } else if (unit >= 0xdc00 && unit <= 0xdfff) {
      throw new SchemaFailure(`${field} contains an unpaired surrogate`);
    }
  }
}

export function deriveSessionFrontIdempotencyKey(input: {
  readonly sourceKind: string;
  readonly sourceId: OpaqueRef;
}): string {
  assertExactKeys(input, "idempotencySource", ["sourceKind", "sourceId"], ["sourceKind", "sourceId"]);
  if (typeof input.sourceKind !== "string" || typeof input.sourceId !== "string") {
    throw new SchemaFailure("idempotencySource must have string sourceKind and sourceId");
  }
  let normalized: { readonly sourceKind: string; readonly sourceId: string };
  try {
    normalized = normalizeCanonicalJson({ sourceKind: input.sourceKind, sourceId: input.sourceId }) as unknown as {
      readonly sourceKind: string;
      readonly sourceId: string;
    };
  } catch (error) {
    if (error instanceof CanonicalJsonError) {
      throw new SchemaFailure("idempotencySource is not canonical JSON");
    }
    throw error;
  }
  assertNoUnpairedSurrogates(normalized.sourceKind, "sourceKind");
  assertNoUnpairedSurrogates(normalized.sourceId, "sourceId");
  assertOpaque(normalized.sourceKind, "sourceKind");
  assertOpaque(normalized.sourceId, "sourceId");
  const hex = createHash("sha256")
    .update(canonicalizeJcs({ sourceKind: normalized.sourceKind, sourceId: normalized.sourceId }), "utf8")
    .digest("hex");
  return `idem:v1:${hex}`;
}

/**
 * `new` (Lots `1-E1` & `1-E4`, N-01): Dedicated string predicate `/^wt:[0-9a-f]{64}$/` for worktree identifier fields
 * (`derivedWorktreeId`, `parentWorktreeId`), complementing object-level `validateWorktreeIdentity`
 * (`engram-live/contracts.ts:1180-1208`; `sentropic:packages/cluster-mesh/src/live-storage/registration.ts:166-181`),
 * which validates full `WorktreeIdentityDto` records (`cloneId`, `worktreeId`, `worktreePath`, `gitDir`, `identityUncertainty`).
 */
export function isValidWorktreeId(id: unknown): id is string {
  return typeof id === "string" && id.length === 67 && /^wt:[0-9a-f]{64}$/.test(id);
}

export interface RawSessionEventEnvelope extends SessionJournalEnvelopeFieldsV1 {
  readonly schemaVersion: 'engram.session-event/v1';
  /** 16..256 UTF-8 bytes; MUST equal `deriveSessionFrontIdempotencyKey({ sourceKind, sourceId })` (`72` ASCII bytes, F-03). */
  readonly idempotencyKey: string;
  readonly tenantId: string;
  readonly workspaceId: string;
  /**
   * Canonical derived worktree entity id (`wt:<64 lowercase hex>`, §3, F-15, N-01):
   * MUST pass `isValidWorktreeId` (`/^wt:[0-9a-f]{64}$/`, `new` in `1-E1`/`1-E4`, matching `ID_PREFIXES.worktree` at `engram-live/contracts.ts:699`);
   * raw filesystem paths or non-`wt:<64hex>` strings are rejected (`INVALID_SCHEMA`) so zero host paths leak into D24 sync.
   */
  readonly derivedWorktreeId: string;
  readonly cloneId: string;
  /** D33 deterministic pseudonym (`sess_pseudo:<hex>`) derived from neutral sessionId under scope key (§5.1). */
  readonly sessionPseudoId: string;
  /** D33 deterministic pseudonym (`actor_pseudo:<hex>`) of the emitting human or NHI instance (§5.1). */
  readonly actorPseudoId: string;
  /** Verified mandate ref when bound; null triggers D16 proactive h2a analysis. */
  readonly mandateRef: H2AMandateEnvelope | null;
  /**
   * Dedicated capture purpose ref (`D11=dedicated`, §5.5):
   * `'memory.capture.session/v1'` for CLI session capture, `'memory.capture.hmi/v1'` for D30 external HMI input.
   */
  readonly purposeRef: 'memory.capture.session/v1' | 'memory.capture.hmi/v1';
  /** Host audit retention bound (`D13=host`, bounded by `computeRetentionDeadline` when `ContentPolicyV1` is finite, §5.3, F-15). */
  readonly retention: RetentionV1;
  readonly occurredAt: Instant;
  readonly payload: RawSessionEventPayload;
  readonly authorization: AuthorizationContextV1;
  readonly deadlineAt: Instant;
}

export interface RawSessionEventReceipt extends SessionJournalReceiptFieldsV1 {
  readonly status: 'recorded' | 'duplicate_exact';
  readonly eventRecordId: string;             // Canonical raw_event identifier (`raw_<base32(recordDigest)>`)
  readonly recordDigest: Sha256Digest;
  readonly cursor: Cursor;
  readonly extractionDisposition: RawEventExtractionDisposition; // Initial 'pending_extraction' on 'recorded' (F-07)
  readonly syncState: 'synced' | 'queued-degraded' | 'local-only';
  /** Present and non-null whenever D17=degraded mode is active; surfaced across all 8 CLI hosts via operator-notices.ts + status-surface.ts (6A-H3). */
  readonly degradedBanner?: string;
  /** Ready context slice identifiers eligible for immediate non-blocking hook delivery (D15=slices). */
  readonly readySlices: readonly ('track' | 'git' | 'architecture' | 'rules' | 'memory')[];
  /**
   * Optional pre-rendered UTF-8 slice text keyed by `readySlices` entry (`M1`, `D15=slices`):
   * Enables host hooks to inject ready slices in one non-blocking round-trip.
   */
  readonly readySlicePayloads?: Partial<Record<'track' | 'git' | 'architecture' | 'rules' | 'memory', string>>;
  /** Set true when mandateRef === null so h2a schedules proactive role/rule analysis (D16). */
  readonly h2aProactiveRoleAnalysisQueued: boolean;
  /** Set true when D12=turn sweep or D19 saturation schedules asynchronous post-record extraction/dreaming. */
  readonly extractionSweepScheduled: boolean;
  readonly transactionReceiptDigest: Sha256Digest;
}

export type ExtractionBackendKind =
  | 'light-permanent-llm'
  | 'session-llm'
  | 'specialized-model';

export interface ExtractedCandidateItem {
  readonly localCandidateKey: string;
  /** D3 / D31 mandatory domain split: project (-> Track control & .track/) vs harness (-> h2a & .h2a/). */
  readonly domain: 'project' | 'harness';
  /**
   * Neutral template pin (Spec 0 §2.1 :149-154): (lineage, templateId, templateVersion, templateDigestSha256).
   * Required for all domain-typed candidates; zero closed list of Track or h2a types in engram (T-M-C).
   */
  readonly templateRef: OntologyTemplateEnvelopeRef;
  /** Open template-declared node or decision type id, validated against the registered ProfileBundleV1. */
  readonly candidateEntityTypeId: string;
  readonly candidateRelations: readonly {
    readonly relationTypeId: string;
    readonly targetRef: string;
    readonly attributes?: Readonly<Record<string, unknown>>;
  }[];
  readonly attributes: Readonly<Record<string, unknown>>;
  readonly validTime: { readonly t: number; readonly t_end?: number };
  /** Grounded citations back to committed raw_event records and/or D6 file refs. */
  readonly sourceEventRecordIds: readonly string[];
  readonly citations: readonly CitationV1[];
  /** Live-tracking classification when extracted or reconciled from a live-tracking signal (§6). */
  readonly liveTrackingBinding?: {
    readonly eventKind: 'pr.merged' | 'owner.answer' | 'owner.request';
    readonly sourceId: OpaqueRef;             // Full 1..512 B sourceId preserved alongside derived 72 B idempotencyKey (F-03)
  };
}

export interface SessionExtractionProposalBatch extends SessionExtractionBatchFieldsV1 {
  readonly schemaVersion: 'engram.session-extraction/v1';
  readonly idempotencyKey: string;            // 16..256 UTF-8 bytes (`idem:v1:<64hex>`)
  readonly tenantId: string;
  readonly workspaceId: string;
  /** Canonical `wt:<64 lowercase hex>` validated via `isValidWorktreeId` (F-15, N-01). */
  readonly derivedWorktreeId: string;
  readonly sessionPseudoId: string;
  /** Every referenced raw_event MUST already exist in engram and belong to `(tenantId, workspaceId)` (F-01, NOT_FOUND / 403). */
  readonly sourceEventRecordIds: readonly string[];
  readonly extractor: {
    readonly kind: ExtractionBackendKind;
    readonly modelOrAdapterId: string;        // Resolved via @sentropic/llm-mesh
    readonly extractionSemanticsVersion: string; // Pinned to EXTRACTION_SEMANTICS_VERSION (src/extraction-batch.ts)
    readonly llmMeshAttemptRef: string;       // Verifiable PreparedRouteAttempt.attemptRef (routing-contracts.ts:198, F-13)
  };
  readonly purposeRef: 'memory.capture.session/v1' | 'memory.capture.hmi/v1';
  readonly retention: RetentionV1;
  readonly candidates: readonly ExtractedCandidateItem[];
  readonly authorization: AuthorizationContextV1;
  readonly deadlineAt: Instant;
}

export interface RecordedExtractionOutcome {
  readonly localCandidateKey: string;
  readonly candidateId: string;
  readonly domain: 'project' | 'harness';
  /**
   * Initial post-extraction review status (`Point 5B`, `m1`):
   * - `domain === 'project'` ALWAYS enters `'proposed'` (`proposalDisposition: 'stays-proposed'`, `verdict: null`
   *   under the 5-state `engram-track.md:83-88,154-165` bijection in §2.3:
   *   `'proposed' | 'recorded-bounded-type' | 'promotion-draft-awaiting-third-party' | 'approved' | 'rejected'`)
   *   with `verdictAuthority: 'track'` and awaits an authoritative `TrackControlVerdict`.
   * - `domain === 'harness'` enters `'proposed'` unless a verified h2a mandate + master/overlay rule
   *   explicitly authorizes local overlay recording (`'accepted-harness-local'`, `D3`, `D4`, `D31`, `Point 4B`).
   */
  readonly reviewStatus: 'proposed' | 'accepted-harness-local';
  readonly verdictAuthority: 'track' | 'h2a';
  readonly recordDigest: Sha256Digest;
}

export interface SessionExtractionReceipt extends SessionExtractionReceiptFieldsV1 {
  readonly status: 'committed' | 'duplicate_exact';
  readonly batchCursor: Cursor;
  readonly outcomes: readonly RecordedExtractionOutcome[];
  readonly d7BlockedKeys: readonly string[];  // Candidates withheld by engram's D7 confidentiality deny-list
  /** Updated extractionDisposition per sourceEventRecordId (`proposed` | `empty_verified` | `withheld_d7`, F-07). */
  readonly sourceDispositions: Readonly<Record<string, Exclude<RawEventExtractionDisposition, 'pending_extraction'>>>;
  readonly transactionReceiptDigest: Sha256Digest;
}

export interface EngramSessionIngestFrontPort {
  readonly version: 1;
  recordSessionEvent(envelope: RawSessionEventEnvelope): Promise<Result<RawSessionEventReceipt>>;
  recordExtraction(batch: SessionExtractionProposalBatch): Promise<Result<SessionExtractionReceipt>>;
}

export { createEngramSessionIngestFront, type EngramSessionIngestFrontOptionsV1 } from "./session-front/ingest.js";
export type { ProactiveRoleProposalSignalScopeV1 } from "./session-front/ingest.js";
export type {
  SessionFrontCommitV1,
  SessionFrontDeliveryV1,
  SessionFrontScopeV1,
  SessionFrontStoreV1,
  SessionFrontTransactionV1,
} from "../engram-memory/dist/session-front-engine.js";

const commonFields = [
  "schemaVersion", "idempotencyKey", "tenantId", "workspaceId", "derivedWorktreeId", "sessionPseudoId",
  "purposeRef", "retention", "authorization", "deadlineAt",
];
const liveTrackingKinds = ["pr.merged", "owner.answer", "owner.request"];

function requireValue(condition: boolean, field: string): void {
  if (!condition) throw new SchemaFailure(`${field} is invalid`);
}

function choice(value: unknown, field: string, choices: readonly unknown[]): void {
  requireValue(choices.includes(value), field);
}

function shape(value: unknown, field: string, required: readonly string[], optional: readonly string[] = []):
  asserts value is Record<string, unknown> {
  assertExactKeys(value, field, [...required, ...optional], required);
}

function integer(value: unknown, field: string, minimum = 0): asserts value is number {
  assertSafeEpoch(value, field);
  requireValue(value >= minimum, field);
}

function list(value: unknown, field: string): asserts value is unknown[] {
  if (!Array.isArray(value)) throw new SchemaFailure(`${field} must be an array`);
}

function checkPseudonym(value: unknown, field: "sessionPseudoId" | "actorPseudoId"): void {
  assertOpaque(value, field);
  requireValue(
    field === "sessionPseudoId"
      ? /^sess_pseudo:[0-9a-f]+$/.test(value)
      : /^actor_pseudo:[0-9a-f]+$/.test(value),
    field,
  );
}

function checkHostId(value: unknown, field: string): void {
  assertOpaque(value, field);
  requireValue(typeof value === "string" && value.trim().length > 0, field);
}

function checkCommon(value: Record<string, unknown>): void {
  assertString(value.idempotencyKey, "idempotencyKey", 16, 256);
  requireValue(isValidWorktreeId(value.derivedWorktreeId), "derivedWorktreeId");
  for (const field of ["tenantId", "workspaceId"]) assertOpaque(value[field], field);
  checkPseudonym(value.sessionPseudoId, "sessionPseudoId");
  choice(value.purposeRef, "purposeRef", ["memory.capture.session/v1", "memory.capture.hmi/v1"]);
  shape(value.retention, "retention", ["derivative_rule"], ["expires_at"]);
  choice(value.retention.derivative_rule, "retention.derivative_rule", ["retain", "make-ineligible"]);
  if (Object.hasOwn(value.retention, "expires_at")) assertInstant(value.retention.expires_at, "retention.expires_at");
  shape(value.authorization, "authorization", ["credential"], ["context_ref"]);
  assertString(value.authorization.credential, "authorization.credential", 1, 512);
  requireValue(
    typeof value.authorization.credential === "string" && value.authorization.credential.trim().length > 0,
    "authorization.credential",
  );
  if (Object.hasOwn(value.authorization, "context_ref")) assertOpaque(value.authorization.context_ref, "authorization.context_ref");
  assertInstant(value.deadlineAt, "deadlineAt");
}

const MODEL_REF_RE = /^[^\s:\x00-\x1f\x7f][^:\x00-\x1f\x7f]*:[^\s:\x00-\x1f\x7f][^\x00-\x1f\x7f]*$/;

function checkModelRef(value: unknown, field: string): void {
  assertString(value, field, 0, 256);
  requireValue(value === value.trim() && MODEL_REF_RE.test(value), field);
}

function checkTuple(value: unknown, field = "sessionCitation"): void {
  shape(value, field, ["sessionId", "entryId", "ordinal", "contentDigest"], ["branchEpoch", "parentEntryId"]);
  assertOpaque(value.sessionId, `${field}.sessionId`);
  assertOpaque(value.entryId, `${field}.entryId`);
  integer(value.ordinal, `${field}.ordinal`);
  assertDigest(value.contentDigest, `${field}.contentDigest`);
  if (Object.hasOwn(value, "branchEpoch")) integer(value.branchEpoch, `${field}.branchEpoch`);
  if (Object.hasOwn(value, "parentEntryId")) assertOpaque(value.parentEntryId, `${field}.parentEntryId`);
}

function checkCitations(value: unknown): void {
  list(value, "citations");
  requireValue(value.length <= 256, "citations");
  const seen = new Set<unknown>();
  for (const citation of value) {
    shape(citation, "citation", ["citation_id", "source_ref", "locator", "content_digest"], ["observed_at"]);
    assertOpaque(citation.citation_id, "citation.citation_id");
    requireValue(!seen.has(citation.citation_id), "citation.citation_id");
    seen.add(citation.citation_id);
    assertOpaque(citation.source_ref, "citation.source_ref");
    shape(citation.locator, "citation.locator", ["scheme", "value"]);
    assertOpaque(citation.locator.scheme, "citation.locator.scheme");
    assertOpaque(citation.locator.value, "citation.locator.value");
    assertDigest(citation.content_digest, "citation.content_digest");
    if (Object.hasOwn(citation, "observed_at")) assertInstant(citation.observed_at, "citation.observed_at");
  }
}

const SECRET_BASENAMES: ReadonlySet<string> = new Set([
  "id_rsa",
  "id_dsa",
  "id_ecdsa",
  "id_ed25519",
  "credentials.json",
  "secrets.json",
  "service-account.json",
]);

const SECRET_PATH_SEGMENTS: ReadonlySet<string> = new Set(["secret", "secrets", "credentials"]);

const SECRET_TEXT_SIGNALS: readonly RegExp[] = [
  /:\/\/[^/\s:]+:[^/\s@]+@/,
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/,
  /(password|passwd|pwd|secret|api[_-]?key)\s*[:=]\s*\S+/i,
  /AKIA[0-9A-Z]{16}/,
  /gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9]{20,}/,
];

function carriesSecret(pathRef: string): boolean {
  const segments = pathRef.split(/[\\/]/);
  const base = segments[segments.length - 1] ?? "";
  if (base.startsWith(".env")) return true;
  if ((base.endsWith(".pem") || base.endsWith(".key")) && base.length > 4) return true;
  if (SECRET_BASENAMES.has(base)) return true;
  for (const segment of segments) {
    if (SECRET_PATH_SEGMENTS.has(segment)) return true;
  }
  for (const signal of SECRET_TEXT_SIGNALS) {
    if (signal.test(pathRef)) return true;
  }
  return false;
}

function checkFile(value: unknown): void {
  shape(value, "file", ["pathRef", "contentFingerprint", "contentDisclosureAuthorized"], ["byteLength", "lineRange"]);
  assertString(value.pathRef, "file.pathRef", 1, 4096);
  if (value.pathRef.startsWith("withheld-path:")) {
    requireValue(/^withheld-path:[0-9a-f]{64}(?![\s\S])/.test(value.pathRef) && value.contentDisclosureAuthorized === false, "file.pathRef");
  } else {
    const absoluteOrTraversal = /^(?:[\\/]|[a-z]:|file:)|(?:^|[\\/])\.\.(?:[\\/]|$)|\0/i;
    requireValue(!absoluteOrTraversal.test(value.pathRef), "file.pathRef");
    requireValue(!/^~/.test(value.pathRef), "file.pathRef");
    requireValue(!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(value.pathRef), "file.pathRef");
    requireValue(!/[\0-\x1f\x7f]/.test(value.pathRef), "file.pathRef");
    requireValue(!carriesSecret(value.pathRef), "file.pathRef");
  }
  assertDigest(value.contentFingerprint, "file.contentFingerprint");
  choice(value.contentDisclosureAuthorized, "file.contentDisclosureAuthorized", [true, false]);
  if (Object.hasOwn(value, "byteLength")) integer(value.byteLength, "file.byteLength");
  if (Object.hasOwn(value, "lineRange")) {
    shape(value.lineRange, "file.lineRange", ["start", "end"]);
    integer(value.lineRange.start, "file.lineRange.start", 1);
    integer(value.lineRange.end, "file.lineRange.end", value.lineRange.start);
  }
}

function checkMandate(value: unknown): void {
  if (value === null) return;
  shape(value, "mandate", ["mandateId", "instance", "role", "scope", "rights", "envelopeDigest", "signatures"], ["expiresAt"]);
  for (const field of ["mandateId", "instance", "scope"]) assertOpaque(value[field], field);
  choice(value.role, "mandate.role", ["PRINCIPAL", "EXECUTIF", "CONDUCTOR", "AGENTS", "CONTROL", "MANDATAIRE", null]);
  list(value.rights, "mandate.rights");
  for (const right of value.rights) assertOpaque(right, "mandate.right");
  assertDigest(value.envelopeDigest, "mandate.envelopeDigest");
  if (Object.hasOwn(value, "expiresAt")) assertInstant(value.expiresAt, "mandate.expiresAt");
  list(value.signatures, "mandate.signatures");
  requireValue(value.signatures.length >= 1, "mandate.signatures");
  for (const signature of value.signatures) {
    shape(signature, "mandate.signature", ["by", "alg", "value"]);
    assertOpaque(signature.by, "mandate.signature.by");
    assertOpaque(signature.alg, "mandate.signature.alg");
    assertString(signature.value, "mandate.signature.value", 1, 4096);
  }
}

function checkPayload(payload: unknown): void {
  assertObject(payload, "payload");
  switch (payload.kind) {
    case "speech_turn":
      shape(payload, "payload", ["kind", "speakerRole", "hostId", "deliveryPath", "sessionCitation", "triggerTurnSweep"],
        ["boundedTurnText", "truncatedInProjection", "promptCitation", "reasoningCitations", "planCitation", "authorModelRef"]);
      choice(payload.speakerRole, "speakerRole", ["owner", "user", "assistant", "conductor", "system"]);
      checkHostId(payload.hostId, "hostId");
      choice(payload.deliveryPath, "deliveryPath", ["push-hook", "post-agent-hook", "poll-scan", "mcp-opportunistic", "in-process"]);
      checkTuple(payload.sessionCitation);
      if (Object.hasOwn(payload, "boundedTurnText")) assertString(payload.boundedTurnText, "boundedTurnText", 0, Infinity);
      if (Object.hasOwn(payload, "truncatedInProjection")) choice(payload.truncatedInProjection, "truncatedInProjection", [true, false]);
      if (Object.hasOwn(payload, "promptCitation")) checkTuple(payload.promptCitation, "promptCitation");
      if (Object.hasOwn(payload, "reasoningCitations")) {
        list(payload.reasoningCitations, "reasoningCitations");
        requireValue(payload.reasoningCitations.length <= 256, "reasoningCitations");
        for (const entry of payload.reasoningCitations) checkTuple(entry, "reasoningCitations");
      }
      if (Object.hasOwn(payload, "planCitation")) checkTuple(payload.planCitation, "planCitation");
      if (Object.hasOwn(payload, "authorModelRef")) checkModelRef(payload.authorModelRef, "authorModelRef");
      choice(payload.triggerTurnSweep, "triggerTurnSweep", [true, false]);
      return;
    case "tool_result":
      shape(payload, "payload", ["kind", "hostId", "toolName", "invocationId", "succeeded", "significance", "sessionCitation", "touchedFiles"],
        ["exitCode", "callCitation", "durationMs"]);
      checkHostId(payload.hostId, "hostId");
      assertOpaque(payload.toolName, "toolName");
      assertOpaque(payload.invocationId, "invocationId");
      choice(payload.succeeded, "succeeded", [true, false]);
      choice(payload.significance, "significance", ["routine", "significant", "error", "security-gate"]);
      if (Object.hasOwn(payload, "exitCode")) assertSafeEpoch(payload.exitCode, "exitCode");
      checkTuple(payload.sessionCitation);
      list(payload.touchedFiles, "touchedFiles");
      for (const file of payload.touchedFiles) checkFile(file);
      if (Object.hasOwn(payload, "callCitation")) checkTuple(payload.callCitation, "callCitation");
      if (Object.hasOwn(payload, "durationMs")) integer(payload.durationMs, "durationMs");
      return;
    case "file_ref":
      shape(payload, "payload", ["kind", "file"], ["gitCommitOid", "sessionCitation"]);
      checkFile(payload.file);
      if (Object.hasOwn(payload, "sessionCitation")) checkTuple(payload.sessionCitation);
      if (Object.hasOwn(payload, "gitCommitOid")) {
        shape(payload.gitCommitOid, "gitCommitOid", ["algorithm", "oid"]);
        choice(payload.gitCommitOid.algorithm, "gitCommitOid.algorithm", ["sha1", "sha256"]);
        const size = payload.gitCommitOid.algorithm === "sha1" ? 40 : 64;
        assertString(payload.gitCommitOid.oid, "gitCommitOid.oid", size, size);
        requireValue(!/[^0-9a-f]/.test(payload.gitCommitOid.oid), "gitCommitOid.oid");
      }
      return;
    case "mandate_binding":
      shape(payload, "payload", ["kind", "mandate", "unboundRoleAnalysisRequested"]);
      checkMandate(payload.mandate);
      choice(payload.unboundRoleAnalysisRequested, "unboundRoleAnalysisRequested", payload.mandate === null ? [true] : [true, false]);
      return;
    case "external_hmi_input":
      shape(payload, "payload", ["kind", "hmiSource", "externalSourceId", "payloadDigest", "structuredAttributes", "citations"],
        ["liveTrackingKind"]);
      choice(payload.hmiSource, "hmiSource", ["github-pr-sync", "github-webhook"]);
      assertOpaque(payload.externalSourceId, "externalSourceId");
      if (Object.hasOwn(payload, "liveTrackingKind")) choice(payload.liveTrackingKind, "liveTrackingKind", liveTrackingKinds);
      assertDigest(payload.payloadDigest, "payloadDigest");
      assertObject(payload.structuredAttributes, "structuredAttributes");
      checkCitations(payload.citations);
      return;
    case "context_saturation":
      shape(payload, "payload", ["kind", "hostId", "observedTokenRatio", "throughOrdinal"]);
      checkHostId(payload.hostId, "hostId");
      requireValue(typeof payload.observedTokenRatio === "number" && payload.observedTokenRatio >= 0 && payload.observedTokenRatio <= 1,
        "observedTokenRatio");
      integer(payload.throughOrdinal, "throughOrdinal");
      return;
    default:
      throw new SchemaFailure("payload.kind is invalid");
  }
}

function checkSources(value: unknown): asserts value is string[] {
  list(value, "sourceEventRecordIds");
  for (const id of value) assertOpaque(id, "sourceEventRecordId");
}

function checkCandidate(value: unknown): asserts value is ExtractedCandidateItem {
  shape(value, "candidate", ["localCandidateKey", "domain", "templateRef", "candidateEntityTypeId", "candidateRelations",
    "attributes", "validTime", "sourceEventRecordIds", "citations"], ["liveTrackingBinding"]);
  assertOpaque(value.localCandidateKey, "localCandidateKey");
  choice(value.domain, "domain", ["project", "harness"]);
  shape(value.templateRef, "templateRef", ["lineage", "templateId", "templateVersion", "templateDigestSha256"]);
  choice(value.templateRef.lineage, "templateRef.lineage", ["archi", "h2a", "track", "engram"]);
  assertOpaque(value.templateRef.templateId, "templateRef.templateId");
  assertOpaque(value.templateRef.templateVersion, "templateRef.templateVersion");
  assertDigest(value.templateRef.templateDigestSha256, "templateRef.templateDigestSha256");
  assertOpaque(value.candidateEntityTypeId, "candidateEntityTypeId");
  list(value.candidateRelations, "candidateRelations");
  for (const relation of value.candidateRelations) {
    shape(relation, "relation", ["relationTypeId", "targetRef"], ["attributes"]);
    assertOpaque(relation.relationTypeId, "relationTypeId");
    assertOpaque(relation.targetRef, "targetRef");
    if (Object.hasOwn(relation, "attributes")) assertObject(relation.attributes, "relation.attributes");
  }
  assertObject(value.attributes, "attributes");
  assertValidTime(value.validTime);
  checkSources(value.sourceEventRecordIds);
  requireValue(value.sourceEventRecordIds.length >= 1, "sourceEventRecordIds");
  checkCitations(value.citations);
  if (Object.hasOwn(value, "liveTrackingBinding")) {
    shape(value.liveTrackingBinding, "liveTrackingBinding", ["eventKind", "sourceId"]);
    choice(value.liveTrackingBinding.eventKind, "liveTrackingBinding.eventKind", liveTrackingKinds);
    assertOpaque(value.liveTrackingBinding.sourceId, "liveTrackingBinding.sourceId");
  }
}

function decodeStrictJson(v: unknown, seen = new WeakSet<object>()): unknown {
  if (v === null || typeof v === "boolean") return v;
  if (typeof v === "string") {
    assertNoUnpairedSurrogates(v, "input");
    return v.normalize("NFC");
  }
  if (typeof v === "number") {
    if (!Number.isFinite(v) || Object.is(v, -0) || (Number.isInteger(v) && !Number.isSafeInteger(v))) {
      throw new SchemaFailure("non-canonical number");
    }
    return v;
  }
  if (typeof v !== "object" || seen.has(v)) {
    throw new SchemaFailure("non-canonical JSON value");
  }
  seen.add(v);
  try {
    if (Array.isArray(v)) {
      if (Reflect.getPrototypeOf(v) !== Array.prototype) {
        throw new SchemaFailure("array must be dense");
      }
      const ownKeys = Reflect.ownKeys(v);
      const count = ownKeys.length - 1;
      if (count < 0 || ownKeys[count] !== "length") {
        throw new SchemaFailure("array must be dense");
      }
      const lenDesc = Reflect.getOwnPropertyDescriptor(v, "length");
      if (!lenDesc || lenDesc.value !== count) {
        throw new SchemaFailure("array must be dense");
      }
      const out: unknown[] = [];
      for (let i = 0; i < count; i += 1) {
        const key = ownKeys[i];
        if (key !== String(i)) {
          throw new SchemaFailure("array must be dense");
        }
        const descriptor = Reflect.getOwnPropertyDescriptor(v, key);
        if (!descriptor || !descriptor.enumerable || !("value" in descriptor)) {
          throw new SchemaFailure("array element must be enumerable data");
        }
        out.push(decodeStrictJson(descriptor.value, seen));
      }
      return out;
    }
    const proto = Reflect.getPrototypeOf(v);
    if (proto !== Object.prototype && proto !== null) {
      throw new SchemaFailure("value is not a plain object");
    }
    const ownKeys = Reflect.ownKeys(v);
    const out: Record<string, unknown> = {};
    for (const rawKey of ownKeys) {
      if (typeof rawKey !== "string") {
        throw new SchemaFailure("non-canonical JSON value");
      }
      assertNoUnpairedSurrogates(rawKey, "key");
      const key = rawKey.normalize("NFC");
      const descriptor = Reflect.getOwnPropertyDescriptor(v, rawKey);
      if (
        rawKey === "__proto__" ||
        key === "__proto__" ||
        Object.hasOwn(out, key) ||
        !descriptor ||
        !descriptor.enumerable ||
        !("value" in descriptor)
      ) {
        throw new SchemaFailure("invalid or duplicate property");
      }
      Object.defineProperty(out, key, {
        value: decodeStrictJson(descriptor.value, seen),
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }
    return out;
  } finally {
    seen.delete(v);
  }
}

function checkContextRequest(v: unknown): void {
  shape(v, "contextRequest", [], ["held", "reset", "hostSignal", "loop"]);
  const hasHeld = Object.hasOwn(v, "held");
  const hasReset = Object.hasOwn(v, "reset");
  requireValue(hasHeld !== hasReset, "contextRequest");
  if (hasHeld) {
    shape(v.held, "contextRequest.held", ["queryId", "queryVersion", "cursor"]);
    assertString(v.held.queryId, "contextRequest.held.queryId", 0, 512);
    requireValue(typeof v.held.queryVersion === "number", "contextRequest.held.queryVersion");
    assertString(v.held.cursor, "contextRequest.held.cursor", 0, 512);
  }
  if (hasReset) {
    choice(v.reset, "contextRequest.reset", ["compaction", "clear", "restart"]);
  }
  if (Object.hasOwn(v, "hostSignal")) {
    assertString(v.hostSignal, "contextRequest.hostSignal", 1, 64);
  }
  if (!Object.hasOwn(v, "loop")) return;
  shape(v.loop, "contextRequest.loop", ["objectiveLoopId", "trackScope"]);
  assertOpaque(v.loop.objectiveLoopId, "contextRequest.loop.objectiveLoopId");
  list(v.loop.trackScope, "contextRequest.loop.trackScope");
  requireValue(v.loop.trackScope.length <= 256, "contextRequest.loop.trackScope");
  for (const ref of v.loop.trackScope) {
    shape(
      ref,
      "contextRequest.loop.trackScope",
      ["repoKey", "workspace", "aggregateId", "role", "aggregateKind"],
      ["baselineCommit", "decisionGateId", "decisionGateDigest"],
    );
    for (const k of ["repoKey", "workspace", "aggregateId", "role", "aggregateKind"] as const) {
      assertOpaque(ref[k], `trackScope.${k}`);
    }
    for (const k of ["baselineCommit", "decisionGateId"] as const) {
      if (Object.hasOwn(ref, k)) assertOpaque(ref[k], `trackScope.${k}`);
    }
    if (Object.hasOwn(ref, "decisionGateDigest")) {
      assertDigest(ref.decisionGateDigest, "trackScope.decisionGateDigest");
    }
  }
}
function validated<T>(input: unknown, check: (snapshot: unknown) => void): Result<T> {
  try {
    const normalized = decodeStrictJson(input);
    check(normalized);
    return { ok: true, value: normalized as T };
  } catch (error) {
    const message = error instanceof SchemaFailure ? error.message : "Session-front input is not canonical JSON.";
    return { ok: false, error: { code: "INVALID_SCHEMA", operation: "capture", message, retryable: false } };
  }
}

/** Strict, side-effect-free validation of the wire envelope. */
export function validateRawSessionEventEnvelope(input: unknown): Result<RawSessionEventEnvelope> {
  return validated(input, (value) => {
    shape(value, "envelope", [...commonFields, "cloneId", "actorPseudoId", "mandateRef", "occurredAt", "payload"], ["contextRequest"]);
    choice(value.schemaVersion, "schemaVersion", ["engram.session-event/v1"]);
    checkCommon(value);
    assertOpaque(value.cloneId, "cloneId");
    checkPseudonym(value.actorPseudoId, "actorPseudoId");
    checkMandate(value.mandateRef);
    assertInstant(value.occurredAt, "occurredAt");
    checkPayload(value.payload);
    if (Object.hasOwn(value, "contextRequest")) checkContextRequest(value.contextRequest);
    assertObject(value.payload, "payload");
    requireValue((value.payload.kind === "external_hmi_input") === (value.purposeRef === "memory.capture.hmi/v1"), "purposeRef");
    if (value.payload.kind === "mandate_binding") {
      const refNull = value.mandateRef === null;
      const payloadNull = value.payload.mandate === null;
      requireValue(refNull === payloadNull, "mandateRef");
      if (!refNull && !payloadNull) {
        requireValue(canonicalizeJcs(value.mandateRef) === canonicalizeJcs(value.payload.mandate), "mandateRef");
      }
    }
  });
}

function checkContextAmendments(value: unknown): void {
  list(value, "contextAmendments");
  requireValue(value.length <= 256, "contextAmendments");
  for (const amendment of value) {
    assertObject(amendment, "contextAmendment");
    if (amendment.op === "keep") {
      shape(
        amendment,
        "contextAmendment",
        ["op", "by", "sourceEventRecordIds", "basedOnVersion", "match"],
        ["authorModelRef"],
      );
      assertObject(amendment.match, "contextAmendment.match");
      if (amendment.match.kind === "text") {
        shape(amendment.match, "contextAmendment.match", ["kind", "text"]);
        assertString(
          amendment.match.text,
          "contextAmendment.match.text",
          1,
          MAX_SELECTOR_TEXT_BYTES,
        );
      } else if (amendment.match.kind === "ref") {
        shape(amendment.match, "contextAmendment.match", ["kind", "ref"]);
        assertString(
          amendment.match.ref,
          "contextAmendment.match.ref",
          1,
          MAX_SELECTOR_REF_BYTES,
        );
      } else {
        throw new SchemaFailure("contextAmendment.match.kind is invalid");
      }
    } else if (amendment.op === "drop") {
      shape(
        amendment,
        "contextAmendment",
        ["op", "by", "sourceEventRecordIds", "basedOnVersion", "selectorId"],
        ["authorModelRef"],
      );
      requireValue(
        isValidSessionContextSelectorId(amendment.selectorId),
        "contextAmendment.selectorId",
      );
    } else {
      throw new SchemaFailure("contextAmendment.op is invalid");
    }
    choice(amendment.by, "contextAmendment.by", ["shadow"]);
    checkSources(amendment.sourceEventRecordIds);
    requireValue(
      amendment.sourceEventRecordIds.length <= 256,
      "contextAmendment.sourceEventRecordIds",
    );
    integer(amendment.basedOnVersion, "contextAmendment.basedOnVersion", 0);
    if (Object.hasOwn(amendment, "authorModelRef")) {
      assertString(amendment.authorModelRef, "contextAmendment.authorModelRef", 0, 512);
    }
  }
}

/** Strict, side-effect-free validation of the wire extraction batch. */
export function validateSessionExtractionProposalBatch(input: unknown): Result<SessionExtractionProposalBatch> {
  return validated(input, (value) => {
    shape(
      value,
      "batch",
      [...commonFields, "sourceEventRecordIds", "extractor", "candidates"],
      ["contextAmendments"],
    );
    choice(value.schemaVersion, "schemaVersion", ["engram.session-extraction/v1"]);
    checkCommon(value);
    checkSources(value.sourceEventRecordIds);
    requireValue(value.sourceEventRecordIds.length >= 1, "sourceEventRecordIds");
    shape(value.extractor, "extractor", ["kind", "modelOrAdapterId", "extractionSemanticsVersion", "llmMeshAttemptRef"]);
    choice(value.extractor.kind, "extractor.kind", ["light-permanent-llm", "session-llm", "specialized-model"]);
    for (const field of ["modelOrAdapterId", "extractionSemanticsVersion", "llmMeshAttemptRef"]) assertOpaque(value.extractor[field], field);
    list(value.candidates, "candidates");
    const keys = new Set<string>();
    const batchIds = new Set<string>(value.sourceEventRecordIds);
    for (const candidate of value.candidates) {
      checkCandidate(candidate);
      requireValue(!keys.has(candidate.localCandidateKey), "localCandidateKey");
      keys.add(candidate.localCandidateKey);
      requireValue(candidate.sourceEventRecordIds.length >= 1, "sourceEventRecordIds");
      for (const id of candidate.sourceEventRecordIds) requireValue(batchIds.has(id), "sourceEventRecordIds");
    }
    if (Object.hasOwn(value, "contextAmendments")) {
      checkContextAmendments(value.contextAmendments);
    }
  });
}

// ── Block A (SJ-1a): selector, Track scope reference, query, watermark,
// request, item reference, delivery, policy. One definition per symbol.
// SJ-5a adds the history match and the wire form below; the codec follows.
export type SessionContextSelectorMatchV1 = { readonly kind: "text"; readonly text: string } | { readonly kind: "ref"; readonly ref: string } | { readonly kind: "withheld"; readonly textDigest: Sha256Digest };
export interface SessionContextSelectorV1 { readonly selectorId: string; readonly match: SessionContextSelectorMatchV1; readonly by: "agent" | "shadow"; readonly authorModelRef?: string; readonly sourceEventRecordIds: readonly string[]; }
export interface SessionTrackScopeRefV1 { readonly repoKey: string; readonly workspace: string; readonly aggregateId: string; readonly role: string; readonly aggregateKind: string; readonly baselineCommit?: string; readonly decisionGateId?: string; readonly decisionGateDigest?: Sha256Digest; }
export interface SessionContextQueryV1 { readonly schemaVersion: "engram.session-context-query/v1"; readonly queryId: string; readonly version: number; readonly digest: Sha256Digest; readonly tenantId: string; readonly workspaceId: string; readonly derivedWorktreeId: string; readonly roleRef?: string; readonly mandateDigest?: Sha256Digest; readonly objectiveLoopId?: string; readonly trackScope: readonly SessionTrackScopeRefV1[]; readonly ontologies: readonly OntologyTemplateEnvelopeRef[]; readonly pinnedEventRecordIds: readonly string[]; readonly selectors: readonly SessionContextSelectorV1[]; }
export interface SessionContextWatermarkV1 { readonly queryId: string; readonly queryVersion: number; readonly cursor: Cursor; }
export interface SessionContextRequestV1 { readonly held?: SessionContextWatermarkV1; readonly reset?: "compaction" | "clear" | "restart"; readonly hostSignal?: string; readonly loop?: { readonly objectiveLoopId: string; readonly trackScope: readonly SessionTrackScopeRefV1[] }; }
export interface SessionContextItemRefV1 {
  readonly ref: string;
  readonly digest: Sha256Digest;
  readonly slice: RawSessionEventReceipt["readySlices"][number];
  readonly change: "added" | "withdrawn";
  readonly disclosure: "text" | "reference";
  readonly authoredBy: "code" | "shadow" | "main_model" | "dreaming";
  readonly authorModelRef?: string;
  readonly sourceEventRecordIds: readonly string[];
  readonly disagreement?: true;
}
export interface SessionContextDeliveryV1 { readonly mode: "diff" | "full"; readonly watermark: SessionContextWatermarkV1; readonly queryDigest: Sha256Digest; readonly byteLength: number; readonly items: readonly SessionContextItemRefV1[]; readonly annotatedThroughOrdinal?: number; readonly overflow?: "pinned_request_over_ceiling"; }
export interface SessionContextPolicyV1 { readonly journalEnabled: boolean; readonly maxSelectors: number; readonly viewMaxTokens: number; readonly rebuildAtTokens: number; }

// ── Block A (SJ-6a): amendment author, amendment, gate verdict.
export interface SessionContextAmendmentAuthorV1 { readonly by: "agent" | "shadow"; readonly authorModelRef?: string; readonly sourceEventRecordIds: readonly string[]; readonly basedOnVersion: number; }
export type SessionContextAmendmentV1 = (SessionContextAmendmentAuthorV1 & { readonly op: "keep"; readonly match: Exclude<SessionContextSelectorMatchV1, { readonly kind: "withheld" }>; }) | (SessionContextAmendmentAuthorV1 & { readonly op: "drop"; readonly selectorId: string; });
export interface SessionContextGateVerdictV1 { readonly selectorId: string; readonly verdict: "accepted" | "no_change" | "refused"; readonly reason?: string; }
// ── Block A (SJ-2a): journal envelope and receipt members (S1-d, S1-e).
export interface SessionJournalEnvelopeFieldsV1 {
  readonly contextRequest?: SessionContextRequestV1;
}

export interface SessionJournalReceiptFieldsV1 {
  readonly contextDelivery?: SessionContextDeliveryV1;
  /**
   * SJ-16e t1, t2 (S1-i): id of the role proposal ready for this workspace,
   * named once on the next receipt. Suppression is once per front instance
   * (in-memory); a new front instance re-signals the same id (MAJOR-1).
   */
  readonly pendingProactiveRoleProposalId?: string;
}

// ── Block A (SJ-16e): pending proactive role proposal signal (S1-i).
// Grammar mirrors ProposalId in src/h2a-lineage/proactive-role-analyzer.ts:45; keep the two in step.
declare const PROACTIVE_ROLE_PROPOSAL_ID_BRAND: unique symbol;
export type ProactiveRoleProposalIdV1 = string & {
  readonly [PROACTIVE_ROLE_PROPOSAL_ID_BRAND]: "proactive-role-proposal-id";
};
export const PROACTIVE_ROLE_PROPOSAL_ID_RE = /^prp_[0-9a-f]{32}$/;
export function isValidProactiveRoleProposalId(value: unknown): value is ProactiveRoleProposalIdV1 {
  return typeof value === "string" && PROACTIVE_ROLE_PROPOSAL_ID_RE.test(value);
}
export function proactiveRoleSignalBrandsAreRequired(): void {
  const good = `prp_${"c".repeat(32)}` as ProactiveRoleProposalIdV1;
  void good;
  // @ts-expect-error - a plain string is not a branded proposal id
  const badPlain: ProactiveRoleProposalIdV1 = `prp_${"c".repeat(32)}`;
  void badPlain;
  // @ts-expect-error - a number is not a branded proposal id
  const badKind: ProactiveRoleProposalIdV1 = 42;
  void badKind;
  const takeId = (id: ProactiveRoleProposalIdV1): string => id;
  // @ts-expect-error - an unprefixed string is not a proposal id
  takeId("cccccccccccccccccccccccccccccccc");
  // @ts-expect-error - null is never a pending signal (SJ-16e t2)
  takeId(null);
}

// ── Block A (SJ-10): extraction batch and receipt members (S1-f).
export interface SessionExtractionBatchFieldsV1 {
  readonly contextAmendments?: readonly SessionContextAmendmentV1[];
}

export interface SessionExtractionReceiptFieldsV1 {
  readonly contextAmendmentVerdicts?: readonly SessionContextGateVerdictV1[];
}

// ── Block A (SJ-5a): history match and wire form. One definition per symbol.
export interface SessionHistoryMatchV1 {
  readonly eventRecordId: string;
  readonly digest: Sha256Digest;
  readonly locator: string;
  readonly lineStart: number;
  readonly lineEnd: number;
  readonly disclosure: "text" | "reference";
  readonly text?: string;
}

/** Wire key: camelCase to snake_case, one underscore per uppercase letter. */
type SnakeKey<S extends string> = S extends `${infer H}${infer T}`
  ? `${H extends Lowercase<H> ? H : `_${Lowercase<H>}`}${SnakeKey<T>}`
  : S;

/** Wire form of T: every property name in snake_case, at every depth. */
export type SessionContextWire<T> = T extends readonly (infer U)[]
  ? readonly SessionContextWire<U>[]
  : T extends object
    ? { readonly [K in keyof T as SnakeKey<K & string>]: SessionContextWire<T[K]> }
    : T;

/** Every camelCase journal key the wire codec converts. Unknown keys refuse. */
const SESSION_CONTEXT_KNOWN_KEYS: ReadonlySet<string> = new Set([
  "op", "by", "authorModelRef", "sourceEventRecordIds", "basedOnVersion",
  "match", "kind", "text", "ref", "textDigest", "selectorId", "repoKey",
  "workspace", "aggregateId", "role", "aggregateKind", "baselineCommit",
  "decisionGateId", "decisionGateDigest", "schemaVersion", "queryId",
  "version", "digest", "tenantId", "workspaceId", "derivedWorktreeId",
  "roleRef", "mandateDigest", "objectiveLoopId", "trackScope", "ontologies",
  "pinnedEventRecordIds", "selectors", "lineage", "templateId",
  "templateVersion", "templateDigestSha256", "queryVersion", "cursor",
  "held", "reset", "hostSignal", "loop", "slice", "change", "disclosure",
  "authoredBy", "disagreement", "mode", "watermark", "queryDigest",
  "byteLength", "items", "annotatedThroughOrdinal", "overflow",
  "journalEnabled", "maxSelectors", "viewMaxTokens", "rebuildAtTokens",
  "verdict", "reason", "eventRecordId", "locator", "lineStart", "lineEnd",
  "contextRequest", "contextAmendments", "contextDelivery",
  "contextAmendmentVerdicts", "pendingProactiveRoleProposalId",
]);

function camelToWireKey(key: string): string {
  let out = "";
  for (const unit of key) {
    out += unit >= "A" && unit <= "Z" ? `_${unit.toLowerCase()}` : unit;
  }
  return out;
}

/** Every snake_case wire key the codec reads back. Built from the journal set. */
const SESSION_CONTEXT_WIRE_KEYS: ReadonlySet<string> = new Set(
  [...SESSION_CONTEXT_KNOWN_KEYS].map(camelToWireKey),
);

function wireToJournalKey(key: string): string {
  const parts = key.split("_");
  let out = parts[0] ?? "";
  for (let index = 1; index < parts.length; index += 1) {
    const part = parts[index] ?? "";
    out += part.slice(0, 1).toUpperCase() + part.slice(1);
  }
  return out;
}

function convertWireValue(
  fromJournal: boolean,
  value: unknown,
  field: string,
  ancestors: Set<object>,
): unknown {
  if (value === null || value === undefined) {
    throw new SchemaFailure(`${field} must not be null or undefined`);
  }
  if (typeof value === "string") {
    assertNoUnpairedSurrogates(value, field);
    return value;
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new SchemaFailure(`${field} is not finite JSON`);
    return value;
  }
  if (typeof value === "boolean") return value;
  if (Array.isArray(value)) {
    const items: unknown[] = [];
    const len = value.length;
    for (let index = 0; index < len; index += 1) {
      items.push(convertWireValue(fromJournal, value[index], `${field}[${index}]`, ancestors));
    }
    return items;
  }
  if (typeof value === "object") {
    if (ancestors.has(value)) throw new SchemaFailure(`${field} is circular JSON`);
    const proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) {
      throw new SchemaFailure(`${field} must be a plain object`);
    }
    const known = fromJournal ? SESSION_CONTEXT_KNOWN_KEYS : SESSION_CONTEXT_WIRE_KEYS;
    const record = value as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    ancestors.add(value);
    for (const key of Object.keys(record)) {
      if (!known.has(key)) throw new SchemaFailure(`${field}.${key} is an unknown session-context key`);
      const mapped = fromJournal ? camelToWireKey(key) : wireToJournalKey(key);
      out[mapped] = convertWireValue(fromJournal, record[key], `${field}.${key}`, ancestors);
    }
    ancestors.delete(value);
    return out;
  }
  throw new SchemaFailure(`${field} is not JSON data`);
}

/**
 * Journal form to wire form. Reads the input once; refuses unknown keys.
 *
 * SJ-5a N1: this codec is scoped to the four `SearchPageV2` wire types and
 * their members (history match, query, amendment, verdict). Closedness per
 * type is enforced by the wire validators and the gate; keys outside that
 * scope (for example read-only delivery members) are refused here.
 */
export function toSessionContextWire<T>(value: T): SessionContextWire<T> {
  try {
    return convertWireValue(true, value, "value", new Set()) as SessionContextWire<T>;
  } catch (error) {
    if (error instanceof SchemaFailure) throw error;
    throw new SchemaFailure("Session-context input is not convertible JSON");
  }
}

/** Wire form back to journal form. Reads the input once; refuses unknown keys. */
export function fromSessionContextWire<T>(wire: SessionContextWire<T>): T {
  try {
    return convertWireValue(false, wire, "wire", new Set()) as T;
  } catch (error) {
    if (error instanceof SchemaFailure) throw error;
    throw new SchemaFailure("Session-context wire input is not convertible JSON");
  }
}

// ── Block B (SJ-2c): read-only delivery type, host facts, outcome, journal wrapper.
/** D18: what a session without a memory identity receives. Never recorded. */
export interface SessionReadOnlyDeliveryV1 {
  readonly policyDigest: Sha256Digest;
  readonly allowedSlices: readonly ("track" | "git" | "architecture" | "rules")[];
  readonly readySlicePayloads: Partial<Record<"track" | "git" | "architecture" | "rules", string>>;
  readonly contextDelivery: SessionContextDeliveryV1;
}

/** Host-verified facts of one journal call. A separate argument: no request body can carry them. */
export interface SessionJournalHostFactsV1 {
  readonly binding?: SessionContextBindingV1;
  readonly readOnlyPolicy?: Pick<SessionReadOnlyDeliveryV1, "policyDigest" | "allowedSlices">;
}

export interface SessionJournalOutcomeV1 {
  readonly recorded: Result<RawSessionEventReceipt>;
  readonly readOnlyDelivery?: SessionReadOnlyDeliveryV1;
}

/** The one wrapper around the frozen Spec 1 port. */
export interface EngramSessionJournalPortV1 {
  readonly version: 1;
  readonly ingest: EngramSessionIngestFrontPort;
  noteSessionEvent(
    envelope: RawSessionEventEnvelope,
    host: SessionJournalHostFactsV1,
  ): Promise<SessionJournalOutcomeV1>;
}

export {
  createEngramSessionJournalPort,
  type EngramSessionJournalOptionsV1,
} from "./session-front/journal.js";
export {
  decideSessionDisclosure,
  type SessionDisclosureDecisionV1,
  type SessionDisclosureInputV1,
  type SessionDisclosureReaderClassV1,
  type SessionDisclosureReaderKindV1,
  type SessionDisclosureTransportV1,
  type SessionExternalScreeningConfigV1,
  type SessionPiiArmorCallbackV1,
  type SessionPiiArmorResultV1,
} from "./session-context/disclosure.js";
