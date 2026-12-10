// Sparx bridge payload contract C1 (spec §4.1). The Zod envelope schema below is normative and the
// published JSON Schema in schema/payload-v1.json is generated from it, never hand-maintained, so the
// two cannot drift. Reads refuse an unknown major (migration required), an undeclared minor (no
// declared reader compatibility) and any undeclared envelope field before the structure is accepted.
//
// Staged binding (§4.1): the envelope references stable record resources that C4 (semantic-v1) and C5
// (view-v1) will register. Until then every resource is a rejecting placeholder, so no record is
// silently accepted. C6 binds the real validators, owns the per-field envelope checks and the §8.2
// projectBinding shape, and enforces the closed §4.1 keyword allowlist on the generated artifact.
//
// TODO(G0): the permanent bridge root namespace needs approval (§6.1). Only the document-namespace
// UUID form is fixed here; no namespace value is embedded.
// TODO(G0): EA GUID normalisation (§6.1, §6.3) is unknown, so GUID-valued fields stay unconstrained strings.

import { z } from "zod/v4";

/** Published schema identifier: the only envelope schema this reader accepts. */
export const SPARX_BRIDGE_PAYLOAD_SCHEMA_ID = "urn:sentropic:engram:sparx-bridge:payload:1";
export const SPARX_BRIDGE_FORMAT = "engram-sparx-bridge";
/** Major changes require migration; minors require explicit reader compatibility. */
export const SPARX_BRIDGE_PAYLOAD_MAJOR = 1;
export const SPARX_BRIDGE_PAYLOAD_MINORS: readonly number[] = [0];
export const SPARX_BRIDGE_DIGEST_PATTERN = "^sha256:[0-9a-f]{64}$";
export const SPARX_BRIDGE_UUID_PATTERN = "^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$";
/** Stable record resources: C4/C5 register the record schemas under exactly these identifiers. */
export const SPARX_BRIDGE_RECORD_RESOURCES = {
  elements: "urn:sentropic:engram:sparx-bridge:record:element:1",
  connectors: "urn:sentropic:engram:sparx-bridge:record:connector:1",
  diagrams: "urn:sentropic:engram:sparx-bridge:record:diagram:1",
  tombstones: "urn:sentropic:engram:sparx-bridge:record:tombstone:1",
  diagnostics: "urn:sentropic:engram:sparx-bridge:record:diagnostic:1",
} as const;

const digest = z.string().regex(new RegExp(SPARX_BRIDGE_DIGEST_PATTERN));
/** Rejecting placeholder: a record is refused until C4/C5 supply the schema registered under this id. */
const placeholderRecord = (resource: string): z.ZodNever => z.never().meta({ id: resource });

/** Normative envelope structure (§4.1); the published payload-v1.json is generated from this object. */
export const PayloadEnvelopeSchema = z.strictObject({
  format: z.literal(SPARX_BRIDGE_FORMAT),
  version: z.strictObject({ major: z.literal(SPARX_BRIDGE_PAYLOAD_MAJOR), minor: z.literal([...SPARX_BRIDGE_PAYLOAD_MINORS]) }),
  kind: z.enum(["desired", "observed"]),
  documentId: z.string().min(1),
  documentNamespace: z.string().regex(new RegExp(SPARX_BRIDGE_UUID_PATTERN)),
  sourceRevision: z.int().min(0),
  profileRefs: z.array(z.string().min(1)),
  mappingDigest: digest,
  conventionProfile: z.string().min(1),
  conventionDigest: digest,
  baselineDigest: z.union([z.null(), digest]),
  projectBinding: z.union([z.null(), z.looseObject({})]),
  coverage: z.enum(["complete", "partial"]),
  elements: z.array(placeholderRecord(SPARX_BRIDGE_RECORD_RESOURCES.elements)),
  connectors: z.array(placeholderRecord(SPARX_BRIDGE_RECORD_RESOURCES.connectors)),
  diagrams: z.array(placeholderRecord(SPARX_BRIDGE_RECORD_RESOURCES.diagrams)),
  tombstones: z.array(placeholderRecord(SPARX_BRIDGE_RECORD_RESOURCES.tombstones)),
  diagnostics: z.array(placeholderRecord(SPARX_BRIDGE_RECORD_RESOURCES.diagnostics)),
});
/** Every envelope field the schema declares; anything else is undeclared and refused. */
export const SPARX_BRIDGE_ENVELOPE_FIELDS: readonly string[] = Object.keys(PayloadEnvelopeSchema.shape);

export type PayloadEnvelope = z.infer<typeof PayloadEnvelopeSchema>;
export type ContractDiagnosticCode = "invalid_payload" | "unsupported_payload_version";
export type ContractDiagnostic = { readonly code: ContractDiagnosticCode; readonly severity: "error"; readonly path: string; readonly message: string };
export type EnvelopeRead =
  | { readonly ok: true; readonly envelope: PayloadEnvelope }
  | { readonly ok: false; readonly diagnostics: readonly ContractDiagnostic[] };

const diagnostic = (code: ContractDiagnosticCode, path: string, message: string): ContractDiagnostic => ({ code, severity: "error", path, message });
const refusal = (diagnostics: readonly ContractDiagnostic[]): EnvelopeRead => ({ ok: false, diagnostics });

/** Version as declared, before compatibility decides: only `checkPayloadVersion` interprets the numbers. */
const DeclaredVersion = z.strictObject({ major: z.int().min(0), minor: z.int().min(0) });
/** Version gate: `null` when the version is readable, otherwise why the payload must not be read further. */
export function checkPayloadVersion(value: unknown, path = "/version"): ContractDiagnostic | null {
  const declared = DeclaredVersion.safeParse(value);
  if (!declared.success) return diagnostic("invalid_payload", path, "version must declare non-negative integer major and minor only");
  if (declared.data.major !== SPARX_BRIDGE_PAYLOAD_MAJOR) {
    return diagnostic("unsupported_payload_version", path, `major ${declared.data.major} requires migration to major ${SPARX_BRIDGE_PAYLOAD_MAJOR}`);
  }
  if (!SPARX_BRIDGE_PAYLOAD_MINORS.includes(declared.data.minor)) {
    return diagnostic("unsupported_payload_version", path, `minor ${declared.data.minor} has no declared reader compatibility`);
  }
  return null;
}

const LINE_WIDTH = 130;
/** Published formatting: a node stays inline while it fits, otherwise one member per row. */
const renderJson = (value: unknown, indent = ""): string => {
  const pad = `${indent}  `;
  const flat = JSON.stringify(value);
  if (pad.length + flat.length <= LINE_WIDTH) return flat;
  if (!Array.isArray(value)) {
    const rows = Object.entries(value as Record<string, unknown>).map(([key, item]) => `${pad}${JSON.stringify(key)}: ${renderJson(item, pad)}`);
    return `{\n${rows.join(",\n")}\n${indent}}`;
  }
  const rows: string[] = [];
  for (const item of value.map((each) => JSON.stringify(each))) {
    const last = rows.length - 1;
    const row = last < 0 ? undefined : rows[last];
    if (row !== undefined && row.length + item.length + 2 <= LINE_WIDTH) rows[last] = `${row}, ${item}`;
    else rows.push(`${pad}${item}`);
  }
  return `[\n${rows.join(",\n")}\n${indent}]`;
};
/** Nested `id`/`$id` differ between zod builds and repeat the `$defs` key: drop them so the artifact reproduces. */
const stripNestedIdentifiers = (context: { jsonSchema: { id?: unknown; $id?: unknown } }): void => {
  for (const identifier of ["id", "$id"] as const) delete context.jsonSchema[identifier];
};
/** §4.1 generation mechanism: the committed artifact is always this function's output. */
export function generatePublishedPayloadSchema(): string {
  const { $schema, ...body } = z.toJSONSchema(PayloadEnvelopeSchema, { target: "draft-2020-12", io: "output", override: stripNestedIdentifiers });
  return `${renderJson({ $schema, $id: SPARX_BRIDGE_PAYLOAD_SCHEMA_ID, ...body })}\n`;
}

/**
 * Reads a parsed payload envelope (spec §4.1). The version gate runs before the structural parse so an
 * unknown major is reported as `unsupported_payload_version`, never as a pile of shape defects.
 */
export function readPayloadEnvelope(input: unknown): EnvelopeRead {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return refusal([diagnostic("invalid_payload", "/", "a bridge payload envelope must be a JSON object")]);
  }
  const record = input as Record<string, unknown>;
  const undeclared = Object.keys(record).filter((field) => !SPARX_BRIDGE_ENVELOPE_FIELDS.includes(field));
  if (undeclared.length > 0) {
    return refusal(undeclared.map((field) => diagnostic("invalid_payload", `/${field}`, `undeclared envelope field "${field}"`)));
  }
  const versionRefusal = checkPayloadVersion(record.version);
  if (versionRefusal !== null) return refusal([versionRefusal]);
  const parsed = PayloadEnvelopeSchema.safeParse(input);
  if (parsed.success) return { ok: true, envelope: parsed.data };
  return refusal(parsed.error.issues.map((issue) => diagnostic("invalid_payload", `/${issue.path.join("/")}`, issue.message)));
}
