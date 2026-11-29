import {
  decodeStrictJsonValue,
  decodeStrictObject,
  decodeStrictShallowEnvelope,
  privacyRefusal,
} from "../engram-memory/dist/privacy/pseudonym.js";
import {
  assertDigest,
  assertExactKeys,
  assertInstant,
  assertOpaque,
  assertString,
} from "../engram-memory/dist/validation.js";
import {
  isValidWorktreeId,
  type CitationV1,
  type EngramSessionIngestFrontPort,
  type ExtractedCandidateItem,
  type ExtractionBackendKind,
  type OntologyTemplateEnvelopeRef,
  type Result,
  type SessionExtractionProposalBatch,
} from "./session-front-contracts.js";
import { isExactSemVer, TEMPLATE_ID_RE } from "./metamodel/validate-common.js";
import type { LineageRegistryStore } from "./lineage-registry/ports.js";
import { canonicalBytes, parseCanonicalJsonObject } from "./ontology-guardian/canonical.js";
import { stableForHash, toInternalDigest } from "./ontology-guardian/digests.js";
import { NEUTRAL_MEMORY_ERROR_CODES } from "./mcp/memory/errors.js";
import { deepFreeze } from "./ontology-profile.js";
import type { Extraction, NormalizedOntologyProfile } from "./types.js";
import type { MetamodelTemplateDocument } from "./metamodel/types.js";

const TRACK_REVIEW = [
  [
    null,
    "stays-proposed",
    {
      reviewStatus: "proposed",
      substrateState: "pending",
    },
  ],
  [
    "allow",
    "accepted",
    {
      reviewStatus: "recorded-bounded-type",
      substrateState: "accepted_current",
    },
  ],
  [
    "flag-for-borne-review",
    "stays-proposed",
    {
      reviewStatus: "promotion-draft-awaiting-third-party",
      substrateState: "pending",
    },
  ],
  [
    "flag-for-borne-review",
    "accepted",
    {
      reviewStatus: "approved",
      substrateState: "accepted_current",
    },
  ],
  [
    "block",
    "refused",
    {
      reviewStatus: "rejected",
      substrateState: "rejected",
    },
  ],
] as const;

export type ProjectReviewState = (typeof TRACK_REVIEW)[number][2];

function refusal(
  code: Parameters<typeof privacyRefusal>[1],
  message: string,
  retryable = false,
): Result<never> {
  return deepFreeze(privacyRefusal<never>("capture", code, message, retryable));
}

const invalid = (message: string) => refusal("INVALID_SCHEMA", message);

/** Interpret the Track control record. Extraction itself can only propose. */
export function projectTrackReview(input: unknown): Result<ProjectReviewState> {
  const fields = ["verdictAuthority", "verdict", "proposalDisposition"];
  try {
    const record = decodeStrictObject(snapshot(input), "trackControl", fields, fields);
    if (record.verdictAuthority === "track") {
      const row = TRACK_REVIEW.find(
        ([verdict, disposition]) =>
          verdict === record.verdict && disposition === record.proposalDisposition,
      );
      if (row)
        return deepFreeze({
          ok: true,
          value: { ...row[2] },
        });
    }
  } catch {
    // Malformed objects and unreadable proxies are the same wire refusal.
  }
  return invalid("Invalid Track control verdict.");
}

export interface SessionExtractionSliceInput {
  readonly tenantId: string;
  readonly workspaceId: string;
  readonly derivedWorktreeId: string;
  readonly sessionPseudoId: string;
  readonly rawEvents: readonly {
    readonly eventRecordId: string;
    readonly citation: CitationV1;
    readonly boundedTurnText?: string;
  }[];
  readonly activeTemplateBundles: readonly {
    readonly domain: ExtractedCandidateItem["domain"];
    readonly templateRef: OntologyTemplateEnvelopeRef;
    readonly profileBundleJson: string;
  }[];
  readonly d6ContentAuthorized: boolean;
}

export interface SessionExtractionStrategyPort {
  readonly backendKind: ExtractionBackendKind;
  readonly adapterId: string;
  extractSlice(input: SessionExtractionSliceInput): Promise<Result<SessionExtractionProposalBatch>>;
}

export interface SessionExtractionPorts {
  readonly strategy: SessionExtractionStrategyPort;
  /** PreparedRouteAttempt.attemptRef from the mesh host. */
  readonly attemptRef: string;
  readonly resolveTemplateVersion: LineageRegistryStore["resolveTemplateVersion"];
  readonly recordExtraction: EngramSessionIngestFrontPort["recordExtraction"];
}

declare const admitted: unique symbol;
type AdmittedSlice = SessionExtractionSliceInput & { readonly [admitted]: "slice" };
type CheckedBatch = SessionExtractionProposalBatch & { readonly [admitted]: "batch" };

const scopeKeys = ["tenantId", "workspaceId", "derivedWorktreeId", "sessionPseudoId"] as const;
const pinKeys = ["lineage", "templateId", "templateVersion", "templateDigestSha256"];
const unavailable = () => refusal("REGISTRY_VERSION_UNAVAILABLE", "Unknown template pin.");

function requireValue(condition: unknown): asserts condition {
  if (!condition) throw new Error("Invalid extraction input");
}

/** Detach each data descriptor once, even when two parts of the input share the same object. */
function snapshot(raw: unknown, seen = new WeakMap<object, object | null>()): unknown {
  if (raw === null || typeof raw !== "object") return raw;
  if (seen.has(raw)) {
    const prior = seen.get(raw);
    requireValue(prior);
    return prior;
  }
  seen.set(raw, null);
  if (!Array.isArray(raw)) {
    const copy = shallowRecord(raw, (value) => snapshot(value, seen));
    seen.set(raw, copy);
    return copy;
  }
  requireValue(Object.getPrototypeOf(raw) === Array.prototype);
  const keys = Reflect.ownKeys(raw);
  const count = keys.length - 1;
  requireValue(
    keys[count] === "length" && Reflect.getOwnPropertyDescriptor(raw, "length")?.value === count,
  );
  const copy: unknown[] = [];
  for (const key of keys) {
    if (key === "length") continue;
    requireValue(key === String(copy.length));
    const descriptor = Reflect.getOwnPropertyDescriptor(raw, key);
    requireValue(descriptor?.enumerable && "value" in descriptor);
    copy.push(snapshot(descriptor.value, seen));
  }
  seen.set(raw, copy);
  return Object.freeze(copy);
}

function closed(
  value: unknown,
  required: readonly string[],
  optional: readonly string[] = [],
): asserts value is Record<string, unknown> {
  assertExactKeys(value, "extraction", [...required, ...optional], required);
}

function admitSlice(input: unknown): AdmittedSlice {
  const keys = [...scopeKeys, "rawEvents", "activeTemplateBundles", "d6ContentAuthorized"];
  const data = decodeStrictObject(snapshot(input), "slice", keys, keys);
  for (const field of scopeKeys) assertOpaque(data[field], field);
  requireValue(isValidWorktreeId(data.derivedWorktreeId));
  requireValue(/^sess_pseudo:[0-9a-f]+$/.test(String(data.sessionPseudoId)));
  requireValue(typeof data.d6ContentAuthorized === "boolean");
  requireValue(Array.isArray(data.rawEvents) && data.rawEvents.length > 0);
  const events = new Set<string>();
  const citations = new Set<string>();
  for (const event of data.rawEvents) {
    closed(event, ["eventRecordId", "citation"], ["boundedTurnText"]);
    assertOpaque(event.eventRecordId, "eventRecordId");
    const cite = event.citation;
    closed(cite, ["citation_id", "source_ref", "locator", "content_digest"], ["observed_at"]);
    assertOpaque(cite.citation_id, "citation_id");
    assertOpaque(cite.source_ref, "source_ref");
    assertDigest(cite.content_digest, "content_digest");
    closed(cite.locator, ["scheme", "value"]);
    assertOpaque(cite.locator.scheme, "locator.scheme");
    assertOpaque(cite.locator.value, "locator.value");
    if (Object.hasOwn(cite, "observed_at")) assertInstant(cite.observed_at, "observed_at");
    if (Object.hasOwn(event, "boundedTurnText"))
      assertString(event.boundedTurnText, "boundedTurnText", 0, 65_536);
    requireValue(!events.has(event.eventRecordId) && !citations.has(cite.citation_id));
    events.add(event.eventRecordId);
    citations.add(cite.citation_id);
  }
  requireValue(Array.isArray(data.activeTemplateBundles));
  const known = new Set<string>();
  for (const bundle of data.activeTemplateBundles) {
    closed(bundle, ["domain", "templateRef", "profileBundleJson"]);
    const pin = bundle.templateRef;
    closed(pin, pinKeys);
    requireValue(
      (bundle.domain === "project" && pin.lineage === "track") ||
        (bundle.domain === "harness" && pin.lineage === "h2a"),
    );
    requireValue(typeof pin.templateId === "string" && TEMPLATE_ID_RE.test(pin.templateId));
    requireValue(isExactSemVer(pin.templateVersion));
    assertDigest(pin.templateDigestSha256, "templateDigestSha256");
    requireValue(typeof bundle.profileBundleJson === "string");
    const key = canonicalBytes(pin);
    requireValue(!known.has(key));
    known.add(key);
  }
  return deepFreeze(data) as unknown as AdmittedSlice;
}

function admitPorts(input: unknown): SessionExtractionPorts {
  const keys = ["strategy", "attemptRef", "resolveTemplateVersion", "recordExtraction"];
  const ports = decodeStrictShallowEnvelope(snapshot(input), "ports", keys, keys);
  const fields = ["adapterId", "backendKind", "extractSlice"];
  const strategy = decodeStrictShallowEnvelope(ports.strategy, "strategy", fields, fields);
  requireValue(
    typeof ports.resolveTemplateVersion === "function" && typeof ports.recordExtraction === "function",
  );
  requireValue(typeof strategy.extractSlice === "function");
  requireValue(
    ["light-permanent-llm", "session-llm", "specialized-model"].includes(strategy.backendKind as string),
  );
  assertOpaque(strategy.adapterId, "adapterId");
  assertOpaque(ports.attemptRef, "attemptRef");
  return deepFreeze({
    ...ports,
    strategy,
  }) as unknown as SessionExtractionPorts;
}

/** Both injected operations return the neutral Result envelope. Read port-owned data before inspecting it. */
function readReply<T>(raw: Result<T>): Result<T> {
  try {
    const data = deepFreeze(decodeStrictJsonValue(snapshot(raw))) as unknown as Result<T>;
    if (data.ok === true) {
      closed(data, ["ok", "value"]);
      return data;
    }
    closed(data, ["ok", "error"]);
    const error = data.error;
    closed(error, ["operation", "code", "message", "retryable"], ["error_receipt_digest", "denial"]);
    requireValue(
      data.ok === false &&
        error.operation === "capture" &&
        NEUTRAL_MEMORY_ERROR_CODES.includes(error.code),
    );
    requireValue(typeof error.message === "string" && typeof error.retryable === "boolean");
    if (Object.hasOwn(error, "error_receipt_digest"))
      assertDigest(error.error_receipt_digest, "error_receipt_digest");
    if (Object.hasOwn(error, "denial")) requireValue(error.denial === true);
    return data;
  } catch {
    return invalid("Invalid extraction port result.");
  }
}

type RevalidateBundle = (
  input: unknown,
) =>
  | { readonly ok: true; readonly rederivedProfile: NormalizedOntologyProfile }
  | { readonly ok: false };
interface ActiveProfile {
  readonly profile: NormalizedOntologyProfile;
  readonly template: MetamodelTemplateDocument;
}
const bundleFields = [
  "schema",
  "digest",
  "profileId",
  "profileVersion",
  "profileHash",
  "profile",
  "documentProjection",
  "extensions",
  "registries",
  "registriesMode",
];

function checkBundle(
  active: SessionExtractionSliceInput["activeTemplateBundles"][number],
  template: MetamodelTemplateDocument,
  revalidate: RevalidateBundle,
): Result<ActiveProfile> {
  const malformed = () => invalid("Invalid full template bundle.");
  try {
    const parsed = parseCanonicalJsonObject(active.profileBundleJson);
    if (!parsed.ok) return malformed();
    const bundle = parsed.value;
    closed(bundle, bundleFields, ["presentationHash"]);
    const result = revalidate(bundle);
    if (!result.ok || canonicalBytes(bundle.profile) !== canonicalBytes(result.rederivedProfile))
      return malformed();
    const ref = active.templateRef;
    if (
      bundle.profileId !== ref.templateId ||
      bundle.profileVersion !== ref.templateVersion ||
      bundle.profileHash !== toInternalDigest(ref.templateDigestSha256)
    )
      return unavailable();
    for (const registry of Object.values(bundle.registries as Record<string, unknown>)) {
      closed(registry, ["registryId", "binding", "recordCount", "recordsDigest"]);
    }
    const { presentation_hash: _presentationHash, ...authored } = template;
    if (canonicalBytes(bundle.documentProjection) !== canonicalBytes(stableForHash(authored)))
      return unavailable();
    return {
      ok: true,
      value: {
        profile: result.rederivedProfile,
        template,
      },
    };
  } catch {
    return malformed();
  }
}

function shallowRecord(raw: unknown, read = (value: unknown) => value): Record<string, unknown> {
  requireValue(raw !== null && typeof raw === "object" && !Array.isArray(raw));
  const proto = Object.getPrototypeOf(raw);
  requireValue(proto === null || proto === Object.prototype);
  const record: Record<string, unknown> = {};
  for (const key of Reflect.ownKeys(raw)) {
    requireValue(typeof key === "string" && key !== "__proto__");
    const member = Reflect.getOwnPropertyDescriptor(raw, key);
    requireValue(member?.enumerable && "value" in member);
    Object.defineProperty(record, key, {
      value: read(member.value),
      enumerable: true,
    });
  }
  return Object.freeze(record);
}
