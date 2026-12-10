// Sparx bridge payload contract C1 (spec §4.1): published JSON Schema 2020-12 plus the reader-side gate.
// The schema is authoritative for shape. This module refuses what a reader must never accept silently:
// an unknown major (migration required), an undeclared minor (no declared reader compatibility) and any
// undeclared envelope field. Record and graph validation belong to C4–C7.
//
// TODO(G0): the permanent bridge root namespace needs approval (§6.1). Only the document-namespace UUID
// form is fixed here; no namespace value is embedded.
// TODO(G0): EA GUID normalisation (§6.1, §6.3) is unknown, so GUID-valued fields stay unconstrained strings.

/** Published schema identifier: the only envelope schema this reader accepts. */
export const SPARX_BRIDGE_PAYLOAD_SCHEMA_ID = "urn:sentropic:engram:sparx-bridge:payload:1";
export const SPARX_BRIDGE_FORMAT = "engram-sparx-bridge";
/** Major changes require migration; minors require explicit reader compatibility. */
export const SPARX_BRIDGE_PAYLOAD_MAJOR = 1;
export const SPARX_BRIDGE_PAYLOAD_MINORS: readonly number[] = [0];
export const SPARX_BRIDGE_DIGEST_PATTERN = "^sha256:[0-9a-f]{64}$";
export const SPARX_BRIDGE_UUID_PATTERN = "^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$";
/** Every envelope field the schema declares; anything else is undeclared and refused. */
export const SPARX_BRIDGE_ENVELOPE_FIELDS: readonly string[] = [
  "format", "version", "kind", "documentId", "namespace", "sourceRevision",
  "profileRefs", "mappingDigest", "conventionProfile", "conventionDigest", "baselineDigest",
  "projectBinding", "coverage", "elements", "connectors", "diagrams", "tombstones", "diagnostics",
];

export type PayloadKind = "desired" | "observed";
export type PayloadCoverage = "complete" | "partial";
export type PayloadVersion = { readonly major: number; readonly minor: number };
/** §8.2 local project binding: repository identity when available, managed root GUID, document, binding UUID. */
export type ProjectBinding = {
  readonly repository: string | null;
  readonly managedRootGuid: string;
  readonly documentId: string;
  readonly localBindingId: string;
};
/** Envelope shared by desired and observed payloads; record arrays are typed by C4 (semantic-v1) and C5 (view-v1). */
export type PayloadEnvelope = {
  readonly format: string;
  readonly version: PayloadVersion;
  readonly kind: PayloadKind;
  readonly coverage: PayloadCoverage;
  readonly documentId: string;
  readonly namespace: string;
  readonly sourceRevision: number;
  readonly profileRefs: readonly string[];
  readonly mappingDigest: string;
  readonly conventionProfile: string;
  readonly conventionDigest: string;
  readonly baselineDigest: string | null;
  readonly projectBinding: ProjectBinding | null;
  readonly elements: readonly unknown[];
  readonly connectors: readonly unknown[];
  readonly diagrams: readonly unknown[];
  readonly tombstones: readonly unknown[];
  readonly diagnostics: readonly unknown[];
};
export type ContractDiagnosticCode = "invalid_payload" | "unsupported_payload_version";
export type ContractDiagnostic = { readonly code: ContractDiagnosticCode; readonly severity: "error"; readonly path: string; readonly message: string };
export type EnvelopeRead =
  | { readonly ok: true; readonly envelope: PayloadEnvelope }
  | { readonly ok: false; readonly diagnostics: readonly ContractDiagnostic[] };

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const isFilled = (value: unknown): value is string => typeof value === "string" && value.length > 0;
const matches = (pattern: string, value: unknown): boolean => typeof value === "string" && new RegExp(pattern).test(value);
const isCount = (value: unknown, minimum: number): value is number => typeof value === "number" && Number.isInteger(value) && value >= minimum;
const isKind = (value: unknown): value is PayloadKind => value === "desired" || value === "observed";
const isCoverage = (value: unknown): value is PayloadCoverage => value === "complete" || value === "partial";
const isBinding = (value: unknown): boolean => value === null || isRecord(value);
const isTextArray = (value: unknown): boolean => Array.isArray(value) && value.every(isFilled);
const isDigest = (value: unknown): boolean => matches(SPARX_BRIDGE_DIGEST_PATTERN, value);
const isDigestOrNull = (value: unknown): boolean => value === null || isDigest(value);
const diagnostic = (code: ContractDiagnosticCode, path: string, message: string): ContractDiagnostic => ({ code, severity: "error", path, message });
const pushIf = (defects: ContractDiagnostic[], ok: boolean, path: string, message: string): void => {
  if (!ok) {
    defects.push(diagnostic("invalid_payload", path, message));
  }
};

const VERSION_FIELDS: readonly string[] = ["major", "minor"];
const isVersion = (value: unknown): value is PayloadVersion =>
  isRecord(value) && Object.keys(value).length === VERSION_FIELDS.length && VERSION_FIELDS.every((field) => isCount(value[field], 0));
const RECORD_ARRAYS: readonly string[] = ["elements", "connectors", "diagrams", "tombstones", "diagnostics"];

/** Version gate: `null` when the payload is readable, otherwise the reason it must not be read further. */
export function checkPayloadVersion(value: unknown, path = "/version"): ContractDiagnostic | null {
  if (!isVersion(value)) {
    return diagnostic("invalid_payload", path, "version must declare non-negative integer major and minor only");
  }
  if (value.major !== SPARX_BRIDGE_PAYLOAD_MAJOR) {
    return diagnostic("unsupported_payload_version", path, `major ${value.major} requires migration to major ${SPARX_BRIDGE_PAYLOAD_MAJOR}`);
  }
  if (!SPARX_BRIDGE_PAYLOAD_MINORS.includes(value.minor)) {
    return diagnostic("unsupported_payload_version", path, `minor ${value.minor} has no declared reader compatibility`);
  }
  return null;
}

const envelopeDefects = (input: Record<string, unknown>): ContractDiagnostic[] => {
  const defects: ContractDiagnostic[] = [];
  pushIf(defects, input.format === SPARX_BRIDGE_FORMAT, "/format", `format must be "${SPARX_BRIDGE_FORMAT}"`);
  pushIf(defects, isKind(input.kind), "/kind", "kind must be desired or observed");
  pushIf(defects, isCoverage(input.coverage), "/coverage", "coverage must be complete or partial");
  pushIf(defects, isFilled(input.documentId), "/documentId", "documentId must be a non-empty string");
  pushIf(defects, matches(SPARX_BRIDGE_UUID_PATTERN, input.namespace), "/namespace", "namespace must be a document UUID");
  pushIf(defects, isCount(input.sourceRevision, 0), "/sourceRevision", "sourceRevision must be a non-negative integer");
  pushIf(defects, isTextArray(input.profileRefs), "/profileRefs", "profileRefs must be profile reference strings");
  pushIf(defects, isDigest(input.mappingDigest), "/mappingDigest", "mappingDigest must be a sha256 digest");
  pushIf(defects, isFilled(input.conventionProfile), "/conventionProfile", "conventionProfile must be a non-empty string");
  pushIf(defects, isDigest(input.conventionDigest), "/conventionDigest", "conventionDigest must be a sha256 digest");
  pushIf(defects, isDigestOrNull(input.baselineDigest), "/baselineDigest", "baselineDigest must be null or a sha256 digest");
  pushIf(defects, isBinding(input.projectBinding), "/projectBinding", "projectBinding must be null or a binding object");
  for (const field of RECORD_ARRAYS) {
    pushIf(defects, Array.isArray(input[field]), `/${field}`, `${field} must be an array`);
  }
  return defects;
};

/**
 * Reads a parsed payload envelope (spec §4.1). The version gate runs before field checks so an unknown
 * major is reported as `unsupported_payload_version`, never as a pile of shape defects. The schema's
 * §8.2 binding fields are published but not yet executed here; loader lots own binding application.
 */
export function readPayloadEnvelope(input: unknown): EnvelopeRead {
  if (!isRecord(input)) {
    return { ok: false, diagnostics: [diagnostic("invalid_payload", "/", "a bridge payload envelope must be a JSON object")] };
  }
  const undeclared = Object.keys(input).filter((field) => !SPARX_BRIDGE_ENVELOPE_FIELDS.includes(field));
  if (undeclared.length > 0) {
    return { ok: false, diagnostics: undeclared.map((field) => diagnostic("invalid_payload", `/${field}`, `undeclared envelope field "${field}"`)) };
  }
  const versionRefusal = checkPayloadVersion(input.version);
  if (versionRefusal !== null) {
    return { ok: false, diagnostics: [versionRefusal] };
  }
  const defects = envelopeDefects(input);
  if (defects.length > 0) {
    return { ok: false, diagnostics: defects };
  }
  return { ok: true, envelope: input as unknown as PayloadEnvelope };
}
