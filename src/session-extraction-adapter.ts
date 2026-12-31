import { types } from "node:util";
import { writeClaimDocuments } from "./annotation-authority/collection.js";

type AnnotationCapture = { root: string; stateDir: string };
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
  isCanonicalCursor,
  assertOpaque,
  assertString,
} from "../engram-memory/dist/validation.js";
import {
  isValidWorktreeId,
  validateSessionExtractionProposalBatch,
  type CitationV1,
  type EngramSessionIngestFrontPort,
  type ExtractedCandidateItem,
  type ExtractionBackendKind,
  type OntologyTemplateEnvelopeRef,
  type Result,
  type SessionContextAmendmentV1,
  type SessionContextGateVerdictV1,
  type SessionExtractionProposalBatch,
  type SessionExtractionReceipt,
} from "./session-front-contracts.js";
import {
  isExactSemVer,
  isSha256Digest,
  isValidPinShape,
  isNonEmptyString,
  TEMPLATE_ID_RE,
  VALID_LINEAGES,
} from "./metamodel/validate-common.js";
import type { LineageRegistryStore } from "./lineage-registry/ports.js";
import { canonicalBytes, parseCanonicalJsonObject } from "./ontology-guardian/canonical.js";
import { stableForHash, toInternalDigest } from "./ontology-guardian/digests.js";
import { NEUTRAL_MEMORY_ERROR_CODES } from "./mcp/memory/errors.js";
import { isMetamodelDiagnosticCode } from "./metamodel/diagnostics.js";
import { validateTemplateAgainstMetamodel } from "./metamodel/validate.js";
import { ROOT_FIELDS } from "./metamodel/semver-gate.js";
import { deepFreeze } from "./ontology-profile.js";
import { EXTRACTION_SEMANTICS_VERSION } from "./extraction-cache.js";
import type { Extraction, NormalizedOntologyProfile } from "./types.js";
import { mergeExtractionsWithCitations } from "./extract-git.js";
import { validateProfileExtraction } from "./profile-validate.js";
import type { AttributeDecl, MetamodelTemplateDocument } from "./metamodel/types.js";
import { deriveSessionContextSelectorId } from "./session-context/gate.js";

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

export function refusal(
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

export const SESSION_SHADOW_MODES = ["llm", "heuristic", "finetuned", "rl", "off"] as const;
export type SessionShadowModeV1 = (typeof SESSION_SHADOW_MODES)[number];

export interface SessionExtractionAmendmentDispatch {
  readonly tenantId: string;
  readonly workspaceId: string;
  readonly derivedWorktreeId: string;
  readonly sessionPseudoId: string;
  readonly amendments: readonly SessionContextAmendmentV1[];
  readonly sourceEventRecordIds: readonly string[];
}

export interface SessionExtractionPorts {
  readonly strategy: SessionExtractionStrategyPort;
  /** PreparedRouteAttempt.attemptRef from the mesh host. */
  readonly attemptRef: string;
  readonly resolveTemplateVersion: LineageRegistryStore["resolveTemplateVersion"];
  readonly recordExtraction: EngramSessionIngestFrontPort["recordExtraction"];
  readonly shadowMode?: SessionShadowModeV1;
  readonly applyContextAmendments?: (
    input: SessionExtractionAmendmentDispatch,
  ) => Promise<Result<readonly SessionContextGateVerdictV1[]>>;
}

declare const admitted: unique symbol;
type AdmittedSlice = SessionExtractionSliceInput & { readonly [admitted]: "slice" };
type AdmittedPorts = SessionExtractionPorts & { readonly [admitted]: "ports" };
type CheckedBatch = SessionExtractionProposalBatch & { readonly [admitted]: "batch" };
type CheckedVerdicts = readonly SessionContextGateVerdictV1[] & { readonly [admitted]: "verdicts" };

const scopeKeys = ["tenantId", "workspaceId", "derivedWorktreeId", "sessionPseudoId"] as const;
const pinKeys = ["lineage", "templateId", "templateVersion", "templateDigestSha256"];
const unavailable = () => refusal("REGISTRY_VERSION_UNAVAILABLE", "Unknown template pin.");

function requireValue(condition: unknown): asserts condition {
  if (!condition) throw new Error("Invalid extraction input");
}

/** Detach each data descriptor once, even when two parts of the input share the same object. */
export function snapshot(raw: unknown, seen = new WeakMap<object, object | null>()): unknown {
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

function admitPorts(input: unknown): AdmittedPorts {
  const required = ["strategy", "attemptRef", "resolveTemplateVersion", "recordExtraction"];
  const allowed = [...required, "shadowMode", "applyContextAmendments"];
  const ports = decodeStrictShallowEnvelope(snapshot(input), "ports", allowed, required);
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
  if (Object.hasOwn(ports, "shadowMode")) {
    requireValue(
      typeof ports.shadowMode === "string" &&
        (SESSION_SHADOW_MODES as readonly string[]).includes(ports.shadowMode),
    );
  }
  if (Object.hasOwn(ports, "applyContextAmendments")) {
    requireValue(typeof ports.applyContextAmendments === "function");
  }
  return deepFreeze({
    ...ports,
    strategy,
  }) as unknown as AdmittedPorts;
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

function checkEnvelope(value: unknown, extra: readonly string[] = []): void {
  closed(value, [...pinKeys, ...extra]);
  requireValue(typeof value.lineage === "string" && VALID_LINEAGES.has(value.lineage));
  requireValue(typeof value.templateId === "string" && TEMPLATE_ID_RE.test(value.templateId));
  requireValue(isExactSemVer(value.templateVersion));
  assertDigest(value.templateDigestSha256, "templateDigestSha256");
}

function checkDiagnostic(value: unknown): void {
  closed(value, ["code", "severity", "lineage", "subject", "path", "message"]);
  requireValue(isMetamodelDiagnosticCode(value.code));
  requireValue(value.severity === "error" || value.severity === "warning");
  requireValue(
    value.lineage === null || (typeof value.lineage === "string" && VALID_LINEAGES.has(value.lineage)),
  );
  requireValue([value.subject, value.path, value.message].every((field) => typeof field === "string"));
}

function checkMandate(value: unknown): void {
  closed(
    value,
    ["mandateId", "instance", "role", "scope", "rights", "envelopeDigest", "signatures"],
    ["expiresAt"],
  );
  requireValue([value.mandateId, value.instance, value.scope].every(isNonEmptyString));
  const roles = ["PRINCIPAL", "EXECUTIF", "CONDUCTOR", "AGENTS", "CONTROL", "MANDATAIRE"];
  requireValue(value.role === null || (typeof value.role === "string" && roles.includes(value.role)));
  requireValue(Array.isArray(value.rights) && value.rights.every(isNonEmptyString));
  assertDigest(value.envelopeDigest, "envelopeDigest");
  if (Object.hasOwn(value, "expiresAt")) assertInstant(value.expiresAt, "expiresAt");
  requireValue(Array.isArray(value.signatures) && value.signatures.length > 0);
  for (const signature of value.signatures) {
    closed(signature, ["by", "alg", "value"]);
    requireValue(
      isNonEmptyString(signature.by) && signature.alg === "ed25519" && isNonEmptyString(signature.value),
    );
  }
}

const registryDigests = ["presentationDigest", "rawSha256", "pinsDigest", "bundleDigest"];
const registryFields = [
  ...pinKeys,
  ...registryDigests,
  "metamodelVersion",
  "mappingDigestSha256",
  "parentPin",
  "mappingPin",
  "composedLineagePins",
  "nodeTypeIds",
  "locked",
  "pinnedRawBytes",
  "pinnedBundleJson",
  "provenance",
  "writerMandate",
  "registeredAtIso",
  "originTxId",
  "templateEnvelope",
  "document",
];

function checkRecord(record: Record<string, unknown>): void {
  requireValue(
    ["engram.metamodel/legacy-v0", "engram.metamodel/v1"].includes(record.metamodelVersion as string),
  );
  for (const key of registryDigests) assertDigest(record[key], key);
  if (record.mappingDigestSha256 !== null)
    assertDigest(record.mappingDigestSha256, "mappingDigestSha256");
  for (const pin of [record.parentPin, record.mappingPin]) {
    if (pin === null) continue;
    requireValue(isValidPinShape(pin));
  }
  requireValue(Array.isArray(record.composedLineagePins));
  for (const pin of record.composedLineagePins) {
    checkEnvelope(pin, ["importAlias"]);
    requireValue(isNonEmptyString(pin.importAlias));
  }
  requireValue(Array.isArray(record.nodeTypeIds) && record.nodeTypeIds.every(isNonEmptyString));
  requireValue(typeof record.locked === "boolean" && typeof record.pinnedBundleJson === "string");
  closed(record.provenance, ["sourceRepo", "sourcePath", "sourceRevision"]);
  requireValue(Object.values(record.provenance).every(isNonEmptyString));
  if (record.writerMandate !== null) checkMandate(record.writerMandate);
  assertInstant(record.registeredAtIso, "registeredAtIso");
  requireValue(isNonEmptyString(record.originTxId));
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

/** Read only data descriptors. Registry bytes are an opaque column and never cross into extraction. */
function readRegistryReply(raw: unknown, key: string): Result<MetamodelTemplateDocument> {
  try {
    const reply = shallowRecord(raw);
    // A nested member pointing back to either envelope is a cycle, even across the opaque byte column.
    const seen = new WeakMap<object, object | null>([[raw as object, null]]);
    if (reply.ok === false) {
      closed(reply, ["ok", "status", "diagnostics"]);
      requireValue(
        ["not-found", "refused-integrity-mismatch", "refused-metamodel-invalid"].includes(
          reply.status as string,
        ),
      );
      const diagnostics = decodeStrictJsonValue(snapshot(reply.diagnostics, seen));
      requireValue(Array.isArray(diagnostics));
      diagnostics.forEach(checkDiagnostic);
      return unavailable();
    }
    closed(reply, ["ok", "status", "record"]);
    requireValue(reply.ok === true && reply.status === "found");
    requireValue(reply.record !== raw);
    const row = shallowRecord(reply.record);
    seen.set(reply.record as object, null);
    closed(row, registryFields);
    const { pinnedRawBytes, ...members } = row;
    requireValue(types.isUint8Array(pinnedRawBytes));
    const record = decodeStrictJsonValue(snapshot(members, seen)) as Record<string, unknown>;
    checkRecord(record);
    checkEnvelope(record.templateEnvelope);
    const recordPin = Object.fromEntries(pinKeys.map((name) => [name, record[name]]));
    checkEnvelope(recordPin);
    if (record.document === null) return unavailable();
    closed(
      record.document,
      ["id", "version", "lineage", "metamodel_version", "node_types"],
      ROOT_FIELDS,
    );
    const checked = validateTemplateAgainstMetamodel(record.document);
    requireValue(checked.status === "accepted");
    if (canonicalBytes(record.templateEnvelope) !== key || canonicalBytes(recordPin) !== key) return unavailable();
    return {
      ok: true,
      value: checked.template,
    };
  } catch {
    return invalid("Invalid extraction port result.");
  }
}

async function registeredProfiles(
  slice: AdmittedSlice,
  resolve: SessionExtractionPorts["resolveTemplateVersion"],
  revalidate: RevalidateBundle,
): Promise<Result<Map<string, ActiveProfile>>> {
  const profiles = new Map<string, ActiveProfile>();
  for (const active of slice.activeTemplateBundles) {
    const key = canonicalBytes(active.templateRef);
    const registered = readRegistryReply(await resolve(active.templateRef), key);
    if (!registered.ok) return registered;
    const checked = checkBundle(active, registered.value, revalidate);
    if (!checked.ok) return checked;
    profiles.set(key, checked.value);
  }
  return {
    ok: true,
    value: profiles,
  };
}

function attributesFit(
  values: Readonly<Record<string, unknown>>,
  declarations: Readonly<Record<string, AttributeDecl>>,
): boolean {
  return (
    Object.keys(values).every((key) => Object.hasOwn(declarations, key)) &&
    Object.entries(declarations).every(([key, declaration]) =>
      Object.hasOwn(values, key)
        ? attributeFits(values[key], declaration)
        : declaration.required !== true,
    )
  );
}

function attributeFits(value: unknown, declaration: AttributeDecl): boolean {
  switch (declaration.kind) {
    case "record":
      return (
        value !== null &&
        typeof value === "object" &&
        !Array.isArray(value) &&
        attributesFit(value as Record<string, unknown>, declaration.attributes)
      );
    case "collection":
      return (
        Array.isArray(value) &&
        value.length >= (declaration.minItems ?? 0) &&
        value.length <= (declaration.maxItems ?? Infinity) &&
        value.every((item) => attributeFits(item, declaration.item))
      );
    case "boolean":
      return typeof value === "boolean";
    case "number":
    case "integer":
      return (
        typeof value === "number" &&
        (declaration.kind !== "integer" || Number.isSafeInteger(value)) &&
        value >= (declaration.min ?? -Infinity) &&
        value <= (declaration.max ?? Infinity)
      );
    case "enum":
      return typeof value === "string" && declaration.values?.includes(value) === true;
    case "ref":
      return typeof value === "string" && value.trim().length > 0;
    case "timestamp":
      try {
        assertInstant(value, "attribute");
      } catch {
        return false;
      }
      break;
    case "digest":
      if (!isSha256Digest(value)) return false;
      break;
    case "string":
      break;
    default:
      return false;
  }
  return (
    typeof value === "string" &&
    value.length >= (declaration.minLength ?? 0) &&
    value.length <= (declaration.maxLength ?? Infinity) &&
    (declaration.pattern === undefined || new RegExp(declaration.pattern, "u").test(value))
  );
}

function candidateFits(candidate: ExtractedCandidateItem, template: MetamodelTemplateDocument): boolean {
  const { candidateEntityTypeId: type, domain, candidateRelations } = candidate;
  if (
    template.lineage !== (domain === "project" ? "track" : "h2a") ||
    !Object.hasOwn(template.node_types, type)
  ) {
    return false;
  }
  if (!attributesFit(candidate.attributes, template.node_types[type]!.attributes ?? {})) return false;
  const relations = template.relation_types ?? {};
  return candidateRelations.every(
    ({ relationTypeId, attributes }) =>
      Object.hasOwn(relations, relationTypeId) &&
      attributesFit(attributes ?? {}, relations[relationTypeId]!.attributes ?? {}),
  );
}

function mergeCandidates(
  slice: AdmittedSlice,
  candidates: readonly ExtractedCandidateItem[],
  profiles: ReadonlyMap<string, ActiveProfile>,
): Result<{ candidates: ExtractedCandidateItem[]; claimFragments: Extraction[] }> {
  const events = new Map(slice.rawEvents.map((event) => [event.eventRecordId, event.citation]));
  const byKey = new Map(candidates.map((item) => [item.localCandidateKey, item]));
  const byCitation = new Map(slice.rawEvents.map(({ citation }) => [citation.citation_id, citation]));
  const groups = new Map<ActiveProfile, Extraction[]>();
  for (const item of candidates) {
    const active = profiles.get(canonicalBytes(item.templateRef));
    if (!active) return unavailable();
    if (!candidateFits(item, active.template))
      return invalid("Candidate does not fit its registered template.");
    const grounded = item.sourceEventRecordIds.map((id) => events.get(id)!);
    const allowed = new Set(grounded.map((citation) => canonicalBytes(citation)));
    if (item.citations.some((cite) => !allowed.has(canonicalBytes(cite))))
      return invalid("Ungrounded citation.");
    // The toolkit keys citations by document hash and locator. Use the committed citation ID in its page
    // slot and restore the complete session-db or file locator from the committed view after merging.
    const citations = grounded.map((cite) => ({
      source_file: cite.source_ref,
      docSha: toInternalDigest(cite.content_digest),
      page: cite.citation_id,
    }));
    const common = {
      source_file: slice.sessionPseudoId,
      citations,
    };
    const id = item.localCandidateKey;
    const chunks = groups.get(active) ?? [];
    chunks.push({
      nodes: [
        {
          ...common,
          id,
          label: id,
          file_type: "memory",
          node_type: item.candidateEntityTypeId,
          attributes: item.attributes,
        },
      ],
      edges: item.candidateRelations.map(({ relationTypeId, targetRef, attributes }) => ({
        ...common,
        source: id,
        target: targetRef,
        relation: relationTypeId,
        confidence: "EXTRACTED",
        ...(attributes === undefined ? {} : { attributes }),
      })),
      input_tokens: 0,
      output_tokens: 0,
    });
    groups.set(active, chunks);
  }
  const merged = new Map<string, ExtractedCandidateItem>();
  const claimFragments: Extraction[] = [];
  for (const [{ profile, template }, chunks] of groups) {
    // Keep the raw fragments for capture only after validation and recording.
    if (profile.annotation_authority) claimFragments.push(...structuredClone(chunks));
    const { extraction, conflicts } = mergeExtractionsWithCitations(chunks);
    if (conflicts.length) {
      const message = "Conflicting extraction fragments: " + canonicalBytes(conflicts);
      return refusal("DIGEST_CONFLICT", message);
    }
    if (
      !validateProfileExtraction(extraction, {
        profile,
        metamodelTemplate: template,
        validateAttributes: false,
      }).valid
    ) {
      return invalid("Candidate does not fit its registered template.");
    }
    for (const node of extraction.nodes) {
      const item = byKey.get(node.id)!;
      const relations = extraction.edges
        .filter((edge) => edge.source === node.id)
        .map((edge) => ({
          relationTypeId: edge.relation,
          targetRef: edge.target,
          ...(edge.attributes === undefined
            ? {}
            : { attributes: edge.attributes as Readonly<Record<string, unknown>> }),
        }));
      merged.set(node.id, {
        ...item,
        candidateRelations: relations,
        citations: node.citations!.map((cite) => byCitation.get(String(cite.page))!),
      });
    }
  }
  return {
    ok: true,
    value: { candidates: candidates.map((item) => merged.get(item.localCandidateKey)!), claimFragments },
  };
}

function admitBatch(
  input: unknown,
  slice: AdmittedSlice,
  ports: SessionExtractionPorts,
): Result<CheckedBatch> {
  const checked = validateSessionExtractionProposalBatch(input);
  if (!checked.ok) return checked;
  const batch = checked.value;
  const { kind, modelOrAdapterId, llmMeshAttemptRef, extractionSemanticsVersion } = batch.extractor;
  if (
    kind !== ports.strategy.backendKind ||
    modelOrAdapterId !== ports.strategy.adapterId ||
    llmMeshAttemptRef !== ports.attemptRef ||
    extractionSemanticsVersion !== EXTRACTION_SEMANTICS_VERSION
  ) {
    return invalid("Extraction does not match its mesh attempt.");
  }
  const expected = slice.rawEvents.map((event) => event.eventRecordId).sort();
  if (
    !scopeKeys.every((key) => slice[key] === batch[key]) ||
    canonicalBytes(expected) !== canonicalBytes([...batch.sourceEventRecordIds].sort())
  ) {
    return invalid("Extraction does not match its committed slice.");
  }
  return {
    ok: true,
    value: batch as CheckedBatch,
  };
}

export const UNPAIRED_SURROGATE_RE =
  /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
const MODEL_REF_RE =
  /^[^\s:\x00-\x1f\x7f][^:\x00-\x1f\x7f]*:[^\s:\x00-\x1f\x7f][^\x00-\x1f\x7f]*$/;

export function isValidModelRef(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value === value.trim() &&
    Buffer.byteLength(value, "utf8") <= 256 &&
    !UNPAIRED_SURROGATE_RE.test(value) &&
    MODEL_REF_RE.test(value)
  );
}

function checkAmendmentVerdicts(
  raw: unknown,
  amendments: readonly SessionContextAmendmentV1[],
): CheckedVerdicts {
  requireValue(Array.isArray(raw) && raw.length === amendments.length);
  for (let index = 0; index < amendments.length; index += 1) {
    const amendment = amendments[index]!;
    const verdict = raw[index];
    closed(verdict, ["selectorId", "verdict"], ["reason"]);
    const expectedId =
      amendment.op === "keep"
        ? deriveSessionContextSelectorId(amendment.match)
        : amendment.selectorId;
    requireValue(verdict.selectorId === expectedId);
    requireValue(
      verdict.verdict === "accepted" ||
        verdict.verdict === "no_change" ||
        verdict.verdict === "refused",
    );
    if (verdict.verdict === "refused") {
      requireValue(Object.hasOwn(verdict, "reason"));
      assertOpaque(verdict.reason, "verdict.reason");
      requireValue(verdict.reason === verdict.reason.trim());
    } else {
      requireValue(!Object.hasOwn(verdict, "reason"));
    }
    if (
      amendment.by === "shadow" &&
      (!isValidModelRef(amendment.authorModelRef) ||
        amendment.sourceEventRecordIds.length === 0)
    ) {
      requireValue(
        verdict.verdict === "refused" &&
          (verdict.reason === "unattributed" ||
            verdict.reason === "outside_rights" ||
            verdict.reason === "journal_off" ||
            verdict.reason === "invalid_amendment"),
      );
    }
  }
  return raw as unknown as CheckedVerdicts;
}

function checkReceipt(
  receipt: SessionExtractionReceipt,
  batch: CheckedBatch,
  expectEmbeddedVerdicts: boolean,
): Result<SessionExtractionReceipt> {
  try {
    const fields = [
      "status",
      "batchCursor",
      "outcomes",
      "d7BlockedKeys",
      "sourceDispositions",
      "transactionReceiptDigest",
      ...(expectEmbeddedVerdicts ? ["contextAmendmentVerdicts"] : []),
    ];
    closed(receipt, fields);
    requireValue(receipt.status === "committed" || receipt.status === "duplicate_exact");
    requireValue(isCanonicalCursor(receipt.batchCursor));
    requireValue(Array.isArray(receipt.outcomes) && Array.isArray(receipt.d7BlockedKeys));
    assertDigest(receipt.transactionReceiptDigest, "transactionReceiptDigest");
    closed(receipt.sourceDispositions, batch.sourceEventRecordIds);
    const terminal = ["proposed", "empty_verified", "withheld_d7"];
    requireValue(Object.values(receipt.sourceDispositions).every((value) => terminal.includes(value)));
    const pending = new Map(batch.candidates.map((item) => [item.localCandidateKey, item.domain]));
    for (const item of receipt.outcomes) {
      closed(item, [
        "localCandidateKey",
        "candidateId",
        "domain",
        "reviewStatus",
        "verdictAuthority",
        "recordDigest",
      ]);
      assertOpaque(item.localCandidateKey, "localCandidateKey");
      requireValue(
        pending.get(item.localCandidateKey) === item.domain && pending.delete(item.localCandidateKey),
      );
      assertOpaque(item.candidateId, "candidateId");
      assertDigest(item.recordDigest, "recordDigest");
      requireValue(
        item.domain === "project"
          ? item.verdictAuthority === "track" && item.reviewStatus === "proposed"
          : item.verdictAuthority === "h2a" &&
              (item.reviewStatus === "proposed" || item.reviewStatus === "accepted-harness-local"),
      );
    }
    for (const key of receipt.d7BlockedKeys) requireValue(pending.delete(key));
    requireValue(pending.size === 0);
    if (expectEmbeddedVerdicts) {
      checkAmendmentVerdicts(receipt.contextAmendmentVerdicts, batch.contextAmendments!);
    }
    return Object.freeze({
      ok: true,
      value: receipt,
    });
  } catch {
    return invalid("Invalid session extraction receipt.");
  }
}

function attachVerdicts(
  receipt: SessionExtractionReceipt,
  verdicts: CheckedVerdicts,
): Result<SessionExtractionReceipt> {
  return deepFreeze({
    ok: true as const,
    value: {
      ...receipt,
      contextAmendmentVerdicts: verdicts,
    },
  });
}

async function recordChecked(
  slice: AdmittedSlice,
  batch: CheckedBatch,
  profiles: ReadonlyMap<string, ActiveProfile>,
  ports: AdmittedPorts,
  annotationCapture?: AnnotationCapture,
): Promise<Result<SessionExtractionReceipt>> {
  const merged = mergeCandidates(slice, batch.candidates, profiles);
  if (!merged.ok) return merged;
  const recorded = readReply(
    await ports.recordExtraction(
      deepFreeze({
        ...batch,
        candidates: merged.value.candidates,
        extractor: {
          ...batch.extractor,
          llmMeshAttemptRef: ports.attemptRef,
        },
      }),
    ),
  );
  if (!recorded.ok) return recorded;
  const hasAmendments = batch.contextAmendments !== undefined;
  const useGatePort = hasAmendments && ports.applyContextAmendments !== undefined;
  const checkedReceipt = checkReceipt(recorded.value, batch, hasAmendments && !useGatePort);
  if (checkedReceipt.ok && annotationCapture && merged.value.claimFragments.length) {
    writeClaimDocuments(annotationCapture.stateDir, merged.value.claimFragments, { root: annotationCapture.root });
  }
  if (!checkedReceipt.ok || !useGatePort) return checkedReceipt;
  const gated = readReply(
    await ports.applyContextAmendments!(
      deepFreeze({
        tenantId: slice.tenantId,
        workspaceId: slice.workspaceId,
        derivedWorktreeId: slice.derivedWorktreeId,
        sessionPseudoId: slice.sessionPseudoId,
        amendments: batch.contextAmendments!,
        sourceEventRecordIds: batch.sourceEventRecordIds,
      }),
    ),
  );
  if (!gated.ok) return gated;
  try {
    const verdicts = checkAmendmentVerdicts(gated.value, batch.contextAmendments!);
    return attachVerdicts(checkedReceipt.value, verdicts);
  } catch {
    return invalid("Invalid session extraction receipt.");
  }
}

/** Bind the existing full-bundle verifier without publishing it as a separate package entry. */
export function sessionExtractionRunner(revalidate: RevalidateBundle) {
  return async (
    input: SessionExtractionSliceInput,
    capabilities: SessionExtractionPorts,
    annotationCapture?: AnnotationCapture,
  ): Promise<Result<SessionExtractionReceipt>> => {
    let slice: AdmittedSlice;
    let ports: AdmittedPorts;
    try {
      slice = admitSlice(input);
      ports = admitPorts(capabilities);
    } catch {
      return invalid("Invalid session extraction input.");
    }
    if (ports.shadowMode === "off") {
      return refusal("CAPABILITY_UNAVAILABLE", "Shadow annotation mode is off.");
    }
    try {
      const profiles = await registeredProfiles(slice, ports.resolveTemplateVersion, revalidate);
      if (!profiles.ok) return profiles;
      const proposal = readReply(await ports.strategy.extractSlice(slice));
      if (!proposal.ok) return proposal;
      const checked = admitBatch(proposal.value, slice, ports);
      if (!checked.ok) return deepFreeze(checked);
      return await recordChecked(slice, checked.value, profiles.value, ports, annotationCapture);
    } catch {
      return refusal("STORE_UNAVAILABLE", "Session extraction could not complete.", true);
    }
  };
}

function admissionProof(
  raw: SessionExtractionSliceInput,
  rawPorts: SessionExtractionPorts,
  batch: SessionExtractionProposalBatch,
  receipt: SessionExtractionReceipt,
  rawVerdicts: readonly SessionContextGateVerdictV1[],
  slice: AdmittedSlice,
  checked: CheckedBatch,
  profiles: Map<string, ActiveProfile>,
  ports: AdmittedPorts,
) {
  // @ts-expect-error a pending project review cannot also be an accepted_current record
  const impossible: ProjectReviewState = {
    reviewStatus: "proposed",
    substrateState: "accepted_current",
  };
  // @ts-expect-error the store boundary requires a slice admitted before routing
  void recordChecked(raw, checked, profiles, ports);
  // @ts-expect-error a wire batch has not been bound to the scope and routed attempt
  void recordChecked(slice, batch, profiles, ports);
  // @ts-expect-error raw capability ports have not passed closed-schema admission
  void recordChecked(slice, checked, profiles, rawPorts);
  // @ts-expect-error raw gate verdicts have not been bound to the batch amendments
  void attachVerdicts(receipt, rawVerdicts);
}
