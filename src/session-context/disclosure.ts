import { createHash } from "node:crypto";
import type { SessionContextBindingV1 } from "@sentropic/mcp-platform/memory";
import type { MemoryErrorCode, Result } from "../../engram-memory/dist/contracts/index.js";
import { assertDigest } from "../../engram-memory/dist/validation.js";
// SJ-5b: the deep privacy modules, never the barrel (which re-exports the session-front engine).
import { PII_CATEGORY_RULES_V1, createConfidentialityDenyListV1, screenForDenyListV1, validateConfidentialityDenyListV1, type ConfidentialityDenyListV1 } from "../../engram-memory/dist/privacy/deny-list.js";
import { evaluateEgressBoundaryV1, type PiiArmorExpectedPolicyV1, type PiiArmorRedactionReceiptV1, type PiiArmorStampV1 } from "../../engram-memory/dist/privacy/pii-armor.js";
import type { SessionContextItemRefV1, Sha256Digest } from "../session-front-contracts.js";
import { isValidWorktreeId } from "../session-front/worktree-id.js";
import { MAX_SELECTOR_REF_BYTES } from "./gate.js";
import { SESSION_CONTEXT_SLICE_ORDER, type SessionContextSliceV1 } from "./view.js";

declare const DISCLOSURE_ADMITTED: unique symbol;

export type AdmittedDisclosureValue<Kind extends string, Shape> = Shape & {
  readonly [DISCLOSURE_ADMITTED]: Kind;
};

export type SessionDisclosureTransportV1 = "journal_ingest" | "mcp_search";
export type SessionDisclosureReaderKindV1 = "main_model" | "shadow" | "dreaming";
export type SessionDisclosureReaderClassV1 =
  | "local"
  | "external_authorized"
  | "external_unauthorized";

export interface SessionReaderClassificationV1 {
  readonly readerClass: SessionDisclosureReaderClassV1;
  readonly hasReaderFact: boolean;
  readonly isLocal: boolean;
  readonly contentAuthorized: boolean;
  readonly readerModelRef?: string;
}

export type AdmittedSessionBinding = AdmittedDisclosureValue<"binding", SessionContextBindingV1>;

const CONTROL_CHAR_RE = /[\x00-\x1f\x7f]/;

export class DisclosureEntryRefusal {
  constructor(
    readonly code: MemoryErrorCode,
    readonly message: string,
  ) {}
}

export function disclosureFailure(
  code: MemoryErrorCode,
  message: string,
): Result<never> {
  return { ok: false, error: { operation: "capture", code, message, retryable: false } };
}

export function enterDisclosure<T>(read: () => T): Result<T> {
  try {
    return { ok: true, value: read() };
  } catch (thrown) {
    if (thrown instanceof DisclosureEntryRefusal) {
      return disclosureFailure(thrown.code, thrown.message);
    }
    return disclosureFailure("INVALID_SCHEMA", "Session disclosure input is not readable.");
  }
}

export function sha256Text(text: string): Sha256Digest {
  return `sha256:${createHash("sha256").update(text, "utf8").digest("hex")}` as Sha256Digest;
}

export function isWellFormedUnicode(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const unit = value.charCodeAt(index);
    if (unit >= 0xdc00 && unit <= 0xdfff) return false;
    if (unit >= 0xd800 && unit <= 0xdbff) {
      const next = value.charCodeAt(index + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return false;
      index += 1;
    }
  }
  return true;
}

export function readClosedObjectOnce(
  raw: unknown,
  label: string,
  allowedKeys: ReadonlySet<string>,
  apartKeys?: ReadonlySet<string>,
): {
  readonly fields: Readonly<Record<string, unknown>>;
  readonly apart: ReadonlyMap<string, unknown>;
} {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    throw new DisclosureEntryRefusal("INVALID_SCHEMA", `${label} must be a plain object.`);
  }
  const proto = Reflect.getPrototypeOf(raw);
  if (proto !== Object.prototype && proto !== null) {
    throw new DisclosureEntryRefusal("INVALID_SCHEMA", `${label} must be a plain object.`);
  }
  const ownKeys = Reflect.ownKeys(raw);
  if (ownKeys.length > allowedKeys.size) {
    throw new DisclosureEntryRefusal("INVALID_SCHEMA", `${label} contains an unexpected key.`);
  }
  const fields: Record<string, unknown> = Object.create(null);
  const apart = new Map<string, unknown>();
  for (const rawKey of ownKeys) {
    if (typeof rawKey !== "string" || !isWellFormedUnicode(rawKey)) {
      throw new DisclosureEntryRefusal("INVALID_SCHEMA", `${label} contains an invalid key.`);
    }
    const key = rawKey.normalize("NFC");
    if (rawKey === "__proto__" || key === "__proto__" || key !== rawKey) {
      throw new DisclosureEntryRefusal("INVALID_SCHEMA", `${label} contains a forbidden key.`);
    }
    if (!allowedKeys.has(key) || Object.hasOwn(fields, key) || apart.has(key)) {
      throw new DisclosureEntryRefusal("INVALID_SCHEMA", `${label}.${key} is not allowed.`);
    }
    const desc = Reflect.getOwnPropertyDescriptor(raw, rawKey);
    if (desc === undefined || desc.enumerable !== true || !("value" in desc)) {
      throw new DisclosureEntryRefusal(
        "INVALID_SCHEMA",
        `${label}.${key} must be an enumerable data property.`,
      );
    }
    if (apartKeys !== undefined && apartKeys.has(key)) apart.set(key, desc.value);
    else fields[key] = desc.value;
  }
  return { fields, apart };
}

export function readDenseArrayOnce(raw: unknown, label: string): readonly unknown[] {
  if (!Array.isArray(raw) || Reflect.getPrototypeOf(raw) !== Array.prototype) {
    throw new DisclosureEntryRefusal("INVALID_SCHEMA", `${label} must be a plain array.`);
  }
  const keys = Reflect.ownKeys(raw);
  const count = keys.length - 1;
  if (count < 0 || keys[count] !== "length") {
    throw new DisclosureEntryRefusal("INVALID_SCHEMA", `${label} must be a dense array.`);
  }
  const lengthDesc = Reflect.getOwnPropertyDescriptor(raw, "length");
  if (lengthDesc === undefined || lengthDesc.value !== count) {
    throw new DisclosureEntryRefusal("INVALID_SCHEMA", `${label} must be a dense array.`);
  }
  const out: unknown[] = [];
  for (let index = 0; index < count; index += 1) {
    if (keys[index] !== String(index)) {
      throw new DisclosureEntryRefusal("INVALID_SCHEMA", `${label} must be a dense array.`);
    }
    const desc = Reflect.getOwnPropertyDescriptor(raw, String(index));
    if (desc === undefined || desc.enumerable !== true || !("value" in desc)) {
      throw new DisclosureEntryRefusal(
        "INVALID_SCHEMA",
        `${label}[${index}] must be an enumerable data element.`,
      );
    }
    out.push(desc.value);
  }
  return out;
}

export function readOpaqueRef(value: unknown, field: string, maxBytes = 512): string {
  if (
    typeof value !== "string" ||
    !isWellFormedUnicode(value) ||
    value !== value.normalize("NFC") ||
    CONTROL_CHAR_RE.test(value) ||
    value.trim().length === 0 ||
    Buffer.byteLength(value, "utf8") > maxBytes
  ) {
    throw new DisclosureEntryRefusal("INVALID_SCHEMA", `${field} must be a valid opaque ref.`);
  }
  return value;
}

const SESSION_PSEUDO_RE = /^sess_pseudo:[0-9a-f]+$/;
const MODEL_REF_RE =
  /^[^\s:\x00-\x1f\x7f][^:\x00-\x1f\x7f]*:[^\s:\x00-\x1f\x7f][^\x00-\x1f\x7f]*$/;
const BINDING_KEYS: ReadonlySet<string> = new Set([
  "tenant_id",
  "workspace_id",
  "derived_worktree_id",
  "session_pseudo_id",
  "role_ref",
  "mandate_digest",
  "reader_model_ref",
  "reader_is_local",
  "reader_content_authorized",
  "content_policy_digest",
]);

export function readSha256Digest(value: unknown, field: string): Sha256Digest {
  try {
    assertDigest(value, field);
    return value as Sha256Digest;
  } catch {
    throw new DisclosureEntryRefusal("INVALID_SCHEMA", `${field} must be a sha256 digest.`);
  }
}

export function readSessionPseudoId(value: unknown, field: string): string {
  const ref = readOpaqueRef(value, field);
  if (!SESSION_PSEUDO_RE.test(ref)) {
    throw new DisclosureEntryRefusal("INVALID_SCHEMA", `${field} must be a session pseudonym.`);
  }
  return ref;
}

export function readModelRef(value: unknown, field: string): string {
  const ref = readOpaqueRef(value, field, 256);
  if (ref !== ref.trim() || !MODEL_REF_RE.test(ref)) {
    throw new DisclosureEntryRefusal("INVALID_SCHEMA", `${field} must be provider:model.`);
  }
  return ref;
}

export function readBoolean(value: unknown, field: string): boolean {
  if (typeof value !== "boolean") {
    throw new DisclosureEntryRefusal("INVALID_SCHEMA", `${field} must be a boolean.`);
  }
  return value;
}

export function admitSessionBinding(raw: unknown, label = "binding"): AdmittedSessionBinding {
  const { fields } = readClosedObjectOnce(raw, label, BINDING_KEYS);
  const tenantId = readOpaqueRef(fields.tenant_id, `${label}.tenant_id`);
  const workspaceId = readOpaqueRef(fields.workspace_id, `${label}.workspace_id`);
  const worktreeId = fields.derived_worktree_id;
  if (!isValidWorktreeId(worktreeId)) {
    throw new DisclosureEntryRefusal("INVALID_SCHEMA", `${label}.derived_worktree_id is invalid.`);
  }
  const sessionId = readSessionPseudoId(fields.session_pseudo_id, `${label}.session_pseudo_id`);
  const isLocal = readBoolean(fields.reader_is_local, `${label}.reader_is_local`);
  const contentAuth = readBoolean(
    fields.reader_content_authorized,
    `${label}.reader_content_authorized`,
  );
  const roleRef =
    fields.role_ref === undefined
      ? undefined
      : readOpaqueRef(fields.role_ref, `${label}.role_ref`);
  const mandateDigest =
    fields.mandate_digest === undefined
      ? undefined
      : readSha256Digest(fields.mandate_digest, `${label}.mandate_digest`);
  if (roleRef !== undefined && mandateDigest === undefined) {
    throw new DisclosureEntryRefusal(
      "INVALID_SCHEMA",
      `${label}.role_ref requires ${label}.mandate_digest.`,
    );
  }
  const readerModelRef =
    fields.reader_model_ref === undefined
      ? undefined
      : readModelRef(fields.reader_model_ref, `${label}.reader_model_ref`);
  const contentPolicyDigest =
    fields.content_policy_digest === undefined
      ? undefined
      : readSha256Digest(fields.content_policy_digest, `${label}.content_policy_digest`);
  return Object.freeze({
    tenant_id: tenantId,
    workspace_id: workspaceId,
    derived_worktree_id: worktreeId,
    session_pseudo_id: sessionId,
    ...(roleRef === undefined ? {} : { role_ref: roleRef }),
    ...(mandateDigest === undefined ? {} : { mandate_digest: mandateDigest }),
    ...(readerModelRef === undefined ? {} : { reader_model_ref: readerModelRef }),
    reader_is_local: isLocal,
    reader_content_authorized: contentAuth,
    ...(contentPolicyDigest === undefined ? {} : { content_policy_digest: contentPolicyDigest }),
  }) as AdmittedSessionBinding;
}

export function classifyAdmittedReader(
  binding: AdmittedSessionBinding | undefined,
): SessionReaderClassificationV1 {
  if (binding === undefined || binding.reader_model_ref === undefined) {
    return Object.freeze({
      readerClass: "external_unauthorized",
      hasReaderFact: false,
      isLocal: false,
      contentAuthorized: false,
    });
  }
  const isLocal = binding.reader_is_local;
  const contentAuthorized = !isLocal && binding.reader_content_authorized;
  const readerClass: SessionDisclosureReaderClassV1 = isLocal
    ? "local"
    : contentAuthorized
      ? "external_authorized"
      : "external_unauthorized";
  return Object.freeze({
    readerClass,
    hasReaderFact: true,
    isLocal,
    contentAuthorized,
    readerModelRef: binding.reader_model_ref,
  });
}

export function validateSessionContextBinding(input: unknown): Result<SessionContextBindingV1> {
  return enterDisclosure(() => admitSessionBinding(input, "binding"));
}

export function classifySessionReader(binding: unknown): Result<SessionReaderClassificationV1> {
  return enterDisclosure(() =>
    classifyAdmittedReader(binding === undefined ? undefined : admitSessionBinding(binding)),
  );
}

export interface SessionDisclosureInputV1 {
  readonly transport: SessionDisclosureTransportV1;
  readonly currentSessionPseudoId: string;
  readonly sourceSessionPseudoId?: string;
  readonly authoredBy?: SessionContextItemRefV1["authoredBy"];
  readonly readerKind?: SessionDisclosureReaderKindV1;
  readonly binding?: SessionContextBindingV1;
}

export interface SessionDisclosureDecisionV1 {
  readonly transport: SessionDisclosureTransportV1;
  readonly disclosure: "text" | "reference";
  readonly readerClass: SessionDisclosureReaderClassV1;
  readonly isOwnSession: boolean;
  readonly requiresExternalScreening: boolean;
}

type AdmittedDisclosureRequest = AdmittedDisclosureValue<
  "disclosure-request",
  {
    readonly transport: SessionDisclosureTransportV1;
    readonly currentSessionPseudoId: string;
    readonly sourceSessionPseudoId?: string;
    readonly authoredBy: SessionContextItemRefV1["authoredBy"];
    readonly readerKind: SessionDisclosureReaderKindV1;
    readonly reader: SessionReaderClassificationV1;
  }
>;

const DISCLOSURE_INPUT_KEYS: ReadonlySet<string> = new Set([
  "transport",
  "currentSessionPseudoId",
  "sourceSessionPseudoId",
  "authoredBy",
  "readerKind",
  "binding",
]);
const AUTHORED_BY_VALUES: ReadonlySet<string> = new Set([
  "code",
  "shadow",
  "main_model",
  "dreaming",
]);
const READER_KIND_VALUES: ReadonlySet<string> = new Set(["main_model", "shadow", "dreaming"]);
const TRANSPORT_VALUES: ReadonlySet<string> = new Set(["journal_ingest", "mcp_search"]);

function admitDisclosureRequest(raw: unknown): AdmittedDisclosureRequest {
  const { fields } = readClosedObjectOnce(raw, "disclosureInput", DISCLOSURE_INPUT_KEYS);
  if (typeof fields.transport !== "string" || !TRANSPORT_VALUES.has(fields.transport)) {
    throw new DisclosureEntryRefusal("INVALID_SCHEMA", "disclosureInput.transport is invalid.");
  }
  const currentSessionPseudoId = readSessionPseudoId(
    fields.currentSessionPseudoId,
    "disclosureInput.currentSessionPseudoId",
  );
  const sourceSessionPseudoId =
    fields.sourceSessionPseudoId === undefined
      ? undefined
      : readSessionPseudoId(fields.sourceSessionPseudoId, "disclosureInput.sourceSessionPseudoId");
  const authoredBy = fields.authoredBy === undefined ? "code" : fields.authoredBy;
  if (typeof authoredBy !== "string" || !AUTHORED_BY_VALUES.has(authoredBy)) {
    throw new DisclosureEntryRefusal("INVALID_SCHEMA", "disclosureInput.authoredBy is invalid.");
  }
  const readerKind = fields.readerKind === undefined ? "main_model" : fields.readerKind;
  if (typeof readerKind !== "string" || !READER_KIND_VALUES.has(readerKind)) {
    throw new DisclosureEntryRefusal("INVALID_SCHEMA", "disclosureInput.readerKind is invalid.");
  }
  const binding =
    fields.binding === undefined
      ? undefined
      : admitSessionBinding(fields.binding, "disclosureInput.binding");
  if (binding !== undefined && binding.session_pseudo_id !== currentSessionPseudoId) {
    throw new DisclosureEntryRefusal(
      "UNAUTHORIZED",
      "disclosureInput.binding.session_pseudo_id disagrees with currentSessionPseudoId.",
    );
  }
  return Object.freeze({
    transport: fields.transport as SessionDisclosureTransportV1,
    currentSessionPseudoId,
    ...(sourceSessionPseudoId === undefined ? {} : { sourceSessionPseudoId }),
    authoredBy: authoredBy as SessionContextItemRefV1["authoredBy"],
    readerKind: readerKind as SessionDisclosureReaderKindV1,
    reader: classifyAdmittedReader(binding),
  }) as AdmittedDisclosureRequest;
}

function evaluateAdmittedDisclosure(
  request: AdmittedDisclosureRequest,
): SessionDisclosureDecisionV1 {
  const isOwnSession =
    request.authoredBy !== "dreaming" &&
    request.sourceSessionPseudoId !== undefined &&
    request.sourceSessionPseudoId === request.currentSessionPseudoId;
  const disclosure: "text" | "reference" =
    request.reader.readerClass === "local" || request.reader.readerClass === "external_authorized"
      ? "text"
      : request.readerKind === "main_model" && isOwnSession
        ? "text"
        : "reference";
  const requiresExternalScreening =
    disclosure === "text" &&
    request.reader.readerClass === "external_authorized" &&
    !(request.readerKind === "main_model" && isOwnSession);
  return Object.freeze({
    transport: request.transport,
    disclosure,
    readerClass: request.reader.readerClass,
    isOwnSession,
    requiresExternalScreening,
  });
}

/** The one disclosure function shared by the journal call and the search tool (SJ §6.5, SJ-2c t2). */
export function decideSessionDisclosure(
  input: SessionDisclosureInputV1,
): Result<SessionDisclosureDecisionV1> {
  return enterDisclosure(() => evaluateAdmittedDisclosure(admitDisclosureRequest(input)));
}

/** Compile-time proof that internal disclosure functions accept only branded values. */
function disclosureBrandsAreRequired(
  rawBinding: SessionContextBindingV1,
  rawRequest: SessionDisclosureInputV1,
): void {
  // @ts-expect-error raw SessionContextBindingV1 must cross admitSessionBinding first
  classifyAdmittedReader(rawBinding);
  // @ts-expect-error raw SessionDisclosureInputV1 must cross admitDisclosureRequest first
  evaluateAdmittedDisclosure(rawRequest);
}
void disclosureBrandsAreRequired;

export const DEFAULT_EXTERNAL_MAX_EXTRACT_BYTES = 4_096;
const MAX_EXTERNAL_EXTRACT_CEILING = 65_536;

export interface SessionPiiArmorResultV1 {
  readonly verdict: "allow" | "withheld";
  readonly text?: string;
  readonly stamp?: PiiArmorStampV1;
  readonly redactionReceipt?: PiiArmorRedactionReceiptV1;
  readonly sourceScopeRef?: string;
  readonly targetScopeRef?: string;
  readonly authorizationReceiptDigest?: Sha256Digest;
  readonly payloadDigest?: Sha256Digest;
  readonly reason?: string;
}

export type SessionPiiArmorCallbackV1 = (input: {
  readonly ref: string;
  readonly text: string;
  readonly digest: Sha256Digest;
  readonly slice: SessionContextSliceV1;
  readonly maxExtractBytes: number;
  readonly binding: SessionContextBindingV1;
  readonly denyList: ConfidentialityDenyListV1;
}) => Promise<Result<SessionPiiArmorResultV1>> | Result<SessionPiiArmorResultV1>;

interface SessionExternalScreeningBaseV1 {
  readonly denyList: ConfidentialityDenyListV1;
  readonly termSalt?: string;
  readonly maxExtractBytes?: number;
}

export type SessionExternalScreeningConfigV1 =
  | (SessionExternalScreeningBaseV1 & {
      readonly expectedPolicy?: PiiArmorExpectedPolicyV1;
      readonly armorText?: undefined;
    })
  | (SessionExternalScreeningBaseV1 & {
      readonly expectedPolicy: PiiArmorExpectedPolicyV1;
      readonly armorText: SessionPiiArmorCallbackV1;
    });

export interface SessionExternalTextScreenInputV1 {
  readonly ref: string;
  readonly text: string;
  readonly digest: Sha256Digest;
  readonly slice: SessionContextSliceV1;
  readonly binding: SessionContextBindingV1;
  readonly screening?: SessionExternalScreeningConfigV1;
}

export type SessionExternalTextScreenOutcomeV1 =
  | {
      readonly disclosure: "text";
      readonly text: string;
      readonly piiArmorStamp?: PiiArmorStampV1;
    }
  | {
      readonly disclosure: "reference";
      readonly withheldReason:
        | "screening_unavailable"
        | "withheld_d7"
        | "withheld_pii_armor"
        | "extract_over_limit";
      readonly matchedRules: readonly string[];
    };

export type AdmittedExternalScreeningConfig = AdmittedDisclosureValue<
  "screening-config",
  {
    readonly denyList: ConfidentialityDenyListV1;
    readonly termSalt?: string;
    readonly maxExtractBytes: number;
    readonly expectedPolicy?: PiiArmorExpectedPolicyV1;
    readonly armorText?: SessionPiiArmorCallbackV1;
  }
>;

const SCREENING_CONFIG_KEYS: ReadonlySet<string> = new Set([
  "denyList",
  "termSalt",
  "maxExtractBytes",
  "expectedPolicy",
  "armorText",
]);
const SCREENING_APART_KEYS: ReadonlySet<string> = new Set(["armorText"]);
const EXPECTED_POLICY_KEYS: ReadonlySet<string> = new Set([
  "policyVersion",
  "d7BlacklistVersion",
  "d7BlacklistDigest",
]);
const DENY_LIST_KEYS: ReadonlySet<string> = new Set([
  "version",
  "digestSha256",
  "saltedTermHashes",
  "deterministicPatterns",
  "piiCategoryRules",
]);

function snapshotDenyListOnce(raw: unknown, label: string): unknown {
  const { fields } = readClosedObjectOnce(raw, label, DENY_LIST_KEYS);
  const readStrings = (value: unknown, field: string): readonly string[] => {
    const items = readDenseArrayOnce(value, field);
    const out: string[] = [];
    for (let index = 0; index < items.length; index += 1) {
      const item = items[index];
      if (typeof item !== "string") {
        throw new DisclosureEntryRefusal("INVALID_SCHEMA", `${field}[${index}] must be a string.`);
      }
      out.push(item);
    }
    return out;
  };
  if (typeof fields.version !== "string") {
    throw new DisclosureEntryRefusal("INVALID_SCHEMA", `${label}.version must be a string.`);
  }
  if (typeof fields.digestSha256 !== "string") {
    throw new DisclosureEntryRefusal("INVALID_SCHEMA", `${label}.digestSha256 must be a string.`);
  }
  return {
    version: fields.version,
    digestSha256: fields.digestSha256,
    saltedTermHashes: readStrings(fields.saltedTermHashes, `${label}.saltedTermHashes`),
    deterministicPatterns: readStrings(
      fields.deterministicPatterns,
      `${label}.deterministicPatterns`,
    ),
    piiCategoryRules: readStrings(fields.piiCategoryRules, `${label}.piiCategoryRules`),
  };
}

function admitExpectedPolicy(raw: unknown, label: string): PiiArmorExpectedPolicyV1 {
  const { fields } = readClosedObjectOnce(raw, label, EXPECTED_POLICY_KEYS);
  return Object.freeze({
    policyVersion: readOpaqueRef(fields.policyVersion, `${label}.policyVersion`),
    d7BlacklistVersion: readOpaqueRef(fields.d7BlacklistVersion, `${label}.d7BlacklistVersion`),
    d7BlacklistDigest: readSha256Digest(fields.d7BlacklistDigest, `${label}.d7BlacklistDigest`),
  });
}

const BUILTIN_D8_PII_LIST: ConfidentialityDenyListV1 = (() => {
  const created = createConfidentialityDenyListV1({
    version: "engram-d8-pii-armor/v1",
    saltedTermHashes: [],
    deterministicPatterns: [],
    piiCategoryRules: [...PII_CATEGORY_RULES_V1],
  });
  if (!created.ok) throw new Error("Failed to build built-in D8 PII armor rules.");
  return Object.freeze(created.value);
})();

const ARMOR_OUTCOME_KEYS: ReadonlySet<string> = new Set(["ok", "value", "error"]);
const ARMOR_RESULT_KEYS: ReadonlySet<string> = new Set([
  "verdict",
  "text",
  "stamp",
  "redactionReceipt",
  "sourceScopeRef",
  "targetScopeRef",
  "authorizationReceiptDigest",
  "payloadDigest",
  "reason",
]);
const ARMOR_STAMP_KEYS: ReadonlySet<string> = new Set([
  "policyVersion",
  "redactionReceiptDigest",
  "d7BlacklistVersion",
  "d33Pseudonymized",
]);
const ARMOR_RECEIPT_KEYS: ReadonlySet<string> = new Set([
  "policyVersion",
  "d7BlacklistVersion",
  "d7BlacklistDigest",
  "sourceScopeRef",
  "targetScopeRef",
  "boundary",
  "authorizationReceiptDigest",
  "sourceRecordDigest",
  "portRedactionReceiptDigest",
  "outputPayloadDigest",
  "d33Pseudonymized",
  "receiptDigest",
]);

function readFlatPrimitivesOnce(
  raw: unknown,
  label: string,
  allowedKeys: ReadonlySet<string>,
): Record<string, string | boolean> {
  const { fields } = readClosedObjectOnce(raw, label, allowedKeys);
  const out: Record<string, string | boolean> = {};
  for (const [key, value] of Object.entries(fields)) {
    if (typeof value !== "string" && typeof value !== "boolean") {
      throw new DisclosureEntryRefusal("INVALID_SCHEMA", `${label}.${key} must be a primitive.`);
    }
    out[key] = value;
  }
  return out;
}

export function admitExternalScreeningConfig(
  raw: unknown,
  label = "externalScreening",
): AdmittedExternalScreeningConfig {
  const { fields, apart } = readClosedObjectOnce(
    raw,
    label,
    SCREENING_CONFIG_KEYS,
    SCREENING_APART_KEYS,
  );
  if (fields.denyList === undefined || fields.denyList === null) {
    throw new DisclosureEntryRefusal("INVALID_SCHEMA", `${label}.denyList is required.`);
  }
  const denyListSnap = snapshotDenyListOnce(fields.denyList, `${label}.denyList`);
  const validatedList = validateConfidentialityDenyListV1(denyListSnap);
  if (!validatedList.ok) {
    throw new DisclosureEntryRefusal(validatedList.error.code, validatedList.error.message);
  }
  const termSalt =
    fields.termSalt === undefined
      ? undefined
      : readOpaqueRef(fields.termSalt, `${label}.termSalt`);
  const rawMax = fields.maxExtractBytes;
  const maxExtractBytes = rawMax === undefined ? DEFAULT_EXTERNAL_MAX_EXTRACT_BYTES : rawMax;
  if (
    typeof maxExtractBytes !== "number" ||
    !Number.isSafeInteger(maxExtractBytes) ||
    maxExtractBytes < 1 ||
    maxExtractBytes > MAX_EXTERNAL_EXTRACT_CEILING
  ) {
    throw new DisclosureEntryRefusal(
      "INVALID_SCHEMA",
      `${label}.maxExtractBytes must be an integer between 1 and ${MAX_EXTERNAL_EXTRACT_CEILING}.`,
    );
  }
  const expectedPolicy =
    fields.expectedPolicy === undefined
      ? undefined
      : admitExpectedPolicy(fields.expectedPolicy, `${label}.expectedPolicy`);
  if (expectedPolicy !== undefined) {
    if (expectedPolicy.d7BlacklistVersion !== validatedList.value.version) {
      throw new DisclosureEntryRefusal(
        "INVALID_SCHEMA",
        `${label}.expectedPolicy.d7BlacklistVersion must match ${label}.denyList.version.`,
      );
    }
    if (expectedPolicy.d7BlacklistDigest !== validatedList.value.digestSha256) {
      throw new DisclosureEntryRefusal(
        "INVALID_SCHEMA",
        `${label}.expectedPolicy.d7BlacklistDigest must match ${label}.denyList.digestSha256.`,
      );
    }
  }
  const rawArmor = apart.get("armorText");
  if (rawArmor !== undefined && typeof rawArmor !== "function") {
    throw new DisclosureEntryRefusal("INVALID_SCHEMA", `${label}.armorText must be a function.`);
  }
  if (rawArmor !== undefined && expectedPolicy === undefined) {
    throw new DisclosureEntryRefusal(
      "INVALID_SCHEMA",
      `${label}.armorText requires ${label}.expectedPolicy.`,
    );
  }
  return Object.freeze({
    denyList: validatedList.value,
    ...(termSalt === undefined ? {} : { termSalt }),
    maxExtractBytes,
    ...(expectedPolicy === undefined ? {} : { expectedPolicy }),
    ...(rawArmor === undefined ? {} : { armorText: rawArmor as SessionPiiArmorCallbackV1 }),
  }) as AdmittedExternalScreeningConfig;
}

function withheld(
  withheldReason: Extract<SessionExternalTextScreenOutcomeV1, { disclosure: "reference" }>["withheldReason"],
  matchedRules: readonly string[],
): SessionExternalTextScreenOutcomeV1 {
  return Object.freeze({
    disclosure: "reference" as const,
    withheldReason,
    matchedRules: Object.freeze([...matchedRules]),
  });
}

function screenD7AndBuiltinD8(
  screening: AdmittedExternalScreeningConfig,
  text: string,
): SessionExternalTextScreenOutcomeV1 | undefined {
  const d7 = screenForDenyListV1(
    screening.denyList,
    text,
    screening.termSalt === undefined ? undefined : { termSalt: screening.termSalt },
  );
  if (!d7.ok) return withheld("screening_unavailable", []);
  if (!d7.value.allowed) return withheld("withheld_d7", d7.value.matchedRules);
  const pii = screenForDenyListV1(BUILTIN_D8_PII_LIST, text);
  if (!pii.ok) return withheld("screening_unavailable", []);
  if (!pii.value.allowed) return withheld("withheld_pii_armor", pii.value.matchedRules);
  return undefined;
}

const SLICE_VALUES: ReadonlySet<string> = new Set(SESSION_CONTEXT_SLICE_ORDER);
const SCREEN_INPUT_KEYS: ReadonlySet<string> = new Set([
  "ref",
  "text",
  "digest",
  "slice",
  "binding",
  "screening",
]);

type AdmittedExternalTextScreenRequest = AdmittedDisclosureValue<
  "screen-request",
  {
    readonly ref: string;
    readonly text: string;
    readonly digest: Sha256Digest;
    readonly slice: SessionContextSliceV1;
    readonly binding: AdmittedSessionBinding;
    readonly reader: SessionReaderClassificationV1;
    readonly screening?: AdmittedExternalScreeningConfig;
  }
>;

function admitExternalTextScreenRequest(raw: unknown): AdmittedExternalTextScreenRequest {
  const { fields } = readClosedObjectOnce(raw, "screenInput", SCREEN_INPUT_KEYS);
  const ref = readOpaqueRef(fields.ref, "screenInput.ref", MAX_SELECTOR_REF_BYTES);
  if (typeof fields.text !== "string" || !isWellFormedUnicode(fields.text)) {
    throw new DisclosureEntryRefusal("INVALID_SCHEMA", "screenInput.text must be valid text.");
  }
  const digest = readSha256Digest(fields.digest, "screenInput.digest");
  if (typeof fields.slice !== "string" || !SLICE_VALUES.has(fields.slice)) {
    throw new DisclosureEntryRefusal("INVALID_SCHEMA", "screenInput.slice is invalid.");
  }
  const binding = admitSessionBinding(fields.binding, "screenInput.binding");
  const screening =
    fields.screening === undefined
      ? undefined
      : admitExternalScreeningConfig(fields.screening, "screenInput.screening");
  return Object.freeze({
    ref,
    text: fields.text,
    digest,
    slice: fields.slice as SessionContextSliceV1,
    binding,
    reader: classifyAdmittedReader(binding),
    ...(screening === undefined ? {} : { screening }),
  }) as AdmittedExternalTextScreenRequest;
}

async function screenWithArmorCallback(
  request: AdmittedExternalTextScreenRequest,
  screening: AdmittedExternalScreeningConfig,
  expectedPolicy: PiiArmorExpectedPolicyV1,
  armorText: SessionPiiArmorCallbackV1,
): Promise<SessionExternalTextScreenOutcomeV1> {
  let rawOutcome: unknown;
  try {
    rawOutcome = await armorText({
      ref: request.ref,
      text: request.text,
      digest: request.digest,
      slice: request.slice,
      maxExtractBytes: screening.maxExtractBytes,
      binding: request.binding,
      denyList: screening.denyList,
    });
  } catch {
    return withheld("withheld_pii_armor", ["pii-armor:callback-failed"]);
  }
  const outcomeSnap = enterDisclosure(() =>
    readClosedObjectOnce(rawOutcome, "piiArmorOutcome", ARMOR_OUTCOME_KEYS).fields,
  );
  if (!outcomeSnap.ok) return withheld("withheld_pii_armor", ["pii-armor:invalid-result"]);
  const outcome = outcomeSnap.value;
  if (outcome.ok === false) return withheld("withheld_pii_armor", ["pii-armor:refused"]);
  if (
    outcome.ok !== true ||
    Object.hasOwn(outcome, "error") ||
    !Object.hasOwn(outcome, "value")
  ) {
    return withheld("withheld_pii_armor", ["pii-armor:invalid-result"]);
  }
  const parsed = enterDisclosure(() =>
    readClosedObjectOnce(outcome.value, "piiArmorResult", ARMOR_RESULT_KEYS).fields,
  );
  if (!parsed.ok) return withheld("withheld_pii_armor", ["pii-armor:invalid-result"]);
  const res = parsed.value;
  if (res.verdict === "withheld") {
    const validReason = enterDisclosure(() =>
      readOpaqueRef(res.reason, "piiArmorResult.reason", 256),
    );
    return withheld("withheld_pii_armor", [
      validReason.ok ? validReason.value : "pii-armor:withheld",
    ]);
  }
  if (res.verdict !== "allow" || typeof res.text !== "string" || !isWellFormedUnicode(res.text)) {
    return withheld("withheld_pii_armor", ["pii-armor:invalid-verdict"]);
  }
  const packetBytes = Buffer.byteLength(res.text, "utf8");
  if (packetBytes > screening.maxExtractBytes) {
    return withheld("extract_over_limit", ["pii-armor:max-extract-bytes"]);
  }
  const snapped = enterDisclosure(() => {
    for (const field of [
      "sourceScopeRef",
      "targetScopeRef",
      "authorizationReceiptDigest",
      "payloadDigest",
    ] as const) {
      if (res[field] !== undefined && typeof res[field] !== "string") {
        throw new DisclosureEntryRefusal("INVALID_SCHEMA", `piiArmorResult.${field} is invalid.`);
      }
    }
    const stamp =
      res.stamp === undefined
        ? undefined
        : readFlatPrimitivesOnce(res.stamp, "piiArmorResult.stamp", ARMOR_STAMP_KEYS);
    const redactionReceipt =
      res.redactionReceipt === undefined
        ? undefined
        : readFlatPrimitivesOnce(
            res.redactionReceipt,
            "piiArmorResult.redactionReceipt",
            ARMOR_RECEIPT_KEYS,
          );
    return { stamp, redactionReceipt };
  });
  if (!snapped.ok) return withheld("withheld_pii_armor", ["pii-armor:invalid-result"]);
  const actualPayloadDigest = sha256Text(res.text);
  if (res.payloadDigest !== undefined && res.payloadDigest !== actualPayloadDigest) {
    return withheld("withheld_pii_armor", ["pii-armor:payload-digest-mismatch"]);
  }
  const egress = evaluateEgressBoundaryV1({
    boundary: "external-model",
    metamodelClass: "context_summary",
    ...(res.sourceScopeRef === undefined ? {} : { sourceScopeRef: res.sourceScopeRef as string }),
    ...(res.targetScopeRef === undefined ? {} : { targetScopeRef: res.targetScopeRef as string }),
    ...(res.authorizationReceiptDigest === undefined
      ? {}
      : { authorizationReceiptDigest: res.authorizationReceiptDigest as Sha256Digest }),
    payloadDigest: actualPayloadDigest,
    ...(snapped.value.stamp === undefined
      ? {}
      : { piiArmorStamp: snapped.value.stamp as unknown as PiiArmorStampV1 }),
    ...(snapped.value.redactionReceipt === undefined
      ? {}
      : {
          redactionReceipt:
            snapped.value.redactionReceipt as unknown as PiiArmorRedactionReceiptV1,
        }),
    expectedPolicy,
    packetBytes,
    maxPacketBytes: screening.maxExtractBytes,
  });
  if (!egress.ok || !egress.value.crossesBoundary) {
    const code = egress.ok ? "UNAUTHORIZED" : egress.error.code;
    return withheld("withheld_pii_armor", [`pii-armor:${code}`]);
  }
  if (snapped.value.redactionReceipt?.sourceRecordDigest !== request.digest) {
    return withheld("withheld_pii_armor", ["pii-armor:source-digest-mismatch"]);
  }
  if (
    request.binding.content_policy_digest !== undefined &&
    res.authorizationReceiptDigest !== request.binding.content_policy_digest
  ) {
    return withheld("withheld_pii_armor", ["pii-armor:policy-digest-mismatch"]);
  }
  const postHit = screenD7AndBuiltinD8(screening, res.text);
  if (postHit !== undefined) return postHit;
  return Object.freeze({
    disclosure: "text" as const,
    text: res.text,
    piiArmorStamp: egress.value.stamp,
  });
}

async function screenAdmittedExternalText(
  request: AdmittedExternalTextScreenRequest,
): Promise<SessionExternalTextScreenOutcomeV1> {
  if (request.reader.readerClass !== "external_authorized" || request.screening === undefined) {
    return withheld("screening_unavailable", []);
  }
  const screening = request.screening;
  const d7Pre = screenForDenyListV1(
    screening.denyList,
    request.text,
    screening.termSalt === undefined ? undefined : { termSalt: screening.termSalt },
  );
  if (!d7Pre.ok) return withheld("screening_unavailable", []);
  if (!d7Pre.value.allowed) return withheld("withheld_d7", d7Pre.value.matchedRules);
  if (screening.armorText !== undefined && screening.expectedPolicy !== undefined) {
    return screenWithArmorCallback(request, screening, screening.expectedPolicy, screening.armorText);
  }
  if (screening.expectedPolicy !== undefined) {
    return withheld("withheld_pii_armor", ["pii-armor:stamp-required"]);
  }
  if (Buffer.byteLength(request.text, "utf8") > screening.maxExtractBytes) {
    return withheld("extract_over_limit", ["pii-armor:max-extract-bytes"]);
  }
  const pii = screenForDenyListV1(BUILTIN_D8_PII_LIST, request.text);
  if (!pii.ok) return withheld("screening_unavailable", []);
  if (!pii.value.allowed) return withheld("withheld_pii_armor", pii.value.matchedRules);
  return Object.freeze({ disclosure: "text" as const, text: request.text });
}

export async function screenAdmittedItemForExternalReader(input: {
  readonly ref: string;
  readonly text: string;
  readonly digest: Sha256Digest;
  readonly slice: SessionContextSliceV1;
  readonly binding: AdmittedSessionBinding;
  readonly screening?: AdmittedExternalScreeningConfig;
}): Promise<SessionExternalTextScreenOutcomeV1> {
  const req = Object.freeze({
    ref: input.ref,
    text: input.text,
    digest: input.digest,
    slice: input.slice,
    binding: input.binding,
    reader: classifyAdmittedReader(input.binding),
    ...(input.screening === undefined ? {} : { screening: input.screening }),
  }) as AdmittedExternalTextScreenRequest;
  return screenAdmittedExternalText(req);
}

/** Screens text for an authorized external reader through D7 deny-list and D8 PII armor (SJ-2c t3). */
export async function screenDisclosedTextForExternalReader(
  input: SessionExternalTextScreenInputV1,
): Promise<Result<SessionExternalTextScreenOutcomeV1>> {
  const admitted = enterDisclosure(() => admitExternalTextScreenRequest(input));
  if (!admitted.ok) return admitted;
  try {
    return { ok: true, value: await screenAdmittedExternalText(admitted.value) };
  } catch {
    return { ok: true, value: withheld("screening_unavailable", []) };
  }
}

function screeningBrandsAreRequired(
  rawInput: SessionExternalTextScreenInputV1,
  rawScreening: SessionExternalScreeningConfigV1,
  rawBinding: SessionContextBindingV1,
  admittedBinding: AdmittedSessionBinding,
): void {
  const digest =
    "sha256:0000000000000000000000000000000000000000000000000000000000000000" as Sha256Digest;
  // @ts-expect-error raw SessionExternalTextScreenInputV1 must cross admitExternalTextScreenRequest
  void screenAdmittedExternalText(rawInput);
  void screenAdmittedItemForExternalReader({
    ref: "r",
    text: "t",
    digest,
    slice: "memory",
    binding: admittedBinding,
    // @ts-expect-error raw SessionExternalScreeningConfigV1 must cross admitExternalScreeningConfig
    screening: rawScreening,
  });
  void screenAdmittedItemForExternalReader({
    ref: "r",
    text: "t",
    digest,
    slice: "memory",
    // @ts-expect-error raw SessionContextBindingV1 must cross admitSessionBinding
    binding: rawBinding,
  });
}
void screeningBrandsAreRequired;
