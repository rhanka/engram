/**
 * L0-A01/A07/A09 receipt contracts, not delivered publisher/host artifacts.
 * SPEC-memory-mcp-v3.1.md:900-908, 1432-1436, 1606, 1612, 1614;
 * registry-entry-contract-v9.md:124-206 (contract 1.1.4).
 * Deployment values and public versions remain unverified until their owning lot.
 */
import { createHash, createPublicKey, verify } from 'node:crypto';
import { isValidInstant, validatePublishedJsonSchemaDraft202012 } from './schemas.js';
import { canonicalizeJcs } from '../../../engram-memory/dist/canonical-json.js';
import type { MemoryHostBindingSetV1 } from './topology.js';

const sha256 = { type: 'string', pattern: '^[0-9a-f]{64}$', minLength: 64, maxLength: 64 } as const;
// Registry asset paths/receipt identifiers have no additional byte ceiling in M7.
const ref = { type: 'string', minLength: 1 } as const;
// Exact SemVer, including numeric prerelease rules and an absolute end anchor.
const version = { type: 'string', pattern: String.raw`^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9A-Za-z-]*))*))?(?:\+([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?![\s\S])` } as const;
function closed(properties: Record<string, unknown>) {
  return { type: 'object', additionalProperties: false, required: Object.keys(properties), properties } as const;
}
const asset = closed({ role: ref, path: ref, mediaType: ref, sha256 });
const digestBinding = closed({ id: ref, version, sha256 });
const packageBinding = closed({ packageName: ref, packageVersion: version });

/** R 1.1.4 §3.2, M7:896-906. The entry contains no digest of itself. */
export interface MemoryRegistryEntryV1 {
  format: 'sentropic.registry-entry/v1';
  contractVersion: '1.1.4';
  kind: 'mcp';
  id: 'sentropic.engram.memory';
  name: string;
  description: string;
  entryVersion: string;
  publisher: { packageName: '@sentropic/engram'; packageVersion: string };
  compatibility: {
    entryContract: string;
    packages: { name: string; range: string }[];
    schemaProfiles: string[];
    requiredHostFeatures: string[];
    optionalHostFeatures: string[];
  };
  parameters: { schemaVersion: '1.0.0'; schema: Record<string, unknown>; defaults: { mode: 'embedded-local' } };
  bindings: { key: string; contract: string; required: boolean }[];
  assets: { role: string; path: string; mediaType: string; sha256: string }[];
  mcp: {
    manifestAsset: string;
    connectorIds: ['engram-memory'];
    transportProfiles: { id: string; mode: 'in-process' | 'stdio' | 'streamable-http' | 'binding'; bindingKey?: string; protocolVersions: string[]; requiredHostFeatures: string[] }[];
    protocolVersions: string[];
  };
}
export interface MemoryRegistryPackageV1 {
  format: 'sentropic.registry-package/v1';
  entries: MemoryRegistryEntryV1[];
}

/** A02:1607: versioned profile IDs plus exact-byte asset digests, supplied by the host. */
export interface MemoryHostProfileBindingsV1 {
  wireProfileId: 'sentropic.engram.memory-wire/v1';
  wireProfileSha256: string;
  toolSchemaProfileId: 'sentropic.engram.memory-tools/2020-12-v1';
  toolSchemaProfileSha256: string;
  parameterProfileId: 'sentropic.parameters/2020-12-bounded-v1';
  parameterSchemaVersion: '1.0.0';
  parameterProfileSha256: string;
}
export const MEMORY_HOST_PROFILE_BINDINGS_V1_SCHEMA = closed({
  wireProfileId: { const: 'sentropic.engram.memory-wire/v1' }, wireProfileSha256: sha256,
  toolSchemaProfileId: { const: 'sentropic.engram.memory-tools/2020-12-v1' }, toolSchemaProfileSha256: sha256,
  parameterProfileId: { const: 'sentropic.parameters/2020-12-bounded-v1' }, parameterSchemaVersion: { const: '1.0.0' }, parameterProfileSha256: sha256,
});
export function validateMemoryHostProfileBindingsV1(
  value: unknown,
): { ok: true; value: MemoryHostProfileBindingsV1 } | { ok: false } {
  try {
    // SJ-5c: same single-read snapshot as the `v2` validator, so a Proxy, a
    // throwing getter or a revoked Proxy fails closed instead of throwing.
    // The snapshot is returned so the provider compares the frozen pins
    // against what the validator saw, never by re-reading the public input.
    const snapshot = snapshotPublicJson(value);
    if (!validatePublishedJsonSchemaDraft202012(MEMORY_HOST_PROFILE_BINDINGS_V1_SCHEMA, snapshot).ok) {
      return { ok: false };
    }
    return { ok: true, value: snapshot as MemoryHostProfileBindingsV1 };
  } catch {
    return { ok: false };
  }
}

/**
 * SJ-5c: the host binds the `v2` profile set. Same bounded parameter profile
 * as `v1`; only the wire and tool-schema ids move to `v2`. The digests pin
 * the exact bytes of `dist/registry/wire-profile-v2.json` and
 * `dist/registry/tool-schema-profile-v2.json`.
 */
export interface MemoryHostProfileBindingsV2 {
  wireProfileId: 'sentropic.engram.memory-wire/v2';
  wireProfileSha256: string;
  toolSchemaProfileId: 'sentropic.engram.memory-tools/2020-12-v2';
  toolSchemaProfileSha256: string;
  parameterProfileId: 'sentropic.parameters/2020-12-bounded-v1';
  parameterSchemaVersion: '1.0.0';
  parameterProfileSha256: string;
}
export const MEMORY_HOST_PROFILE_BINDINGS_V2_SCHEMA = closed({
  wireProfileId: { const: 'sentropic.engram.memory-wire/v2' },
  wireProfileSha256: sha256,
  toolSchemaProfileId: { const: 'sentropic.engram.memory-tools/2020-12-v2' },
  toolSchemaProfileSha256: sha256,
  parameterProfileId: { const: 'sentropic.parameters/2020-12-bounded-v1' },
  parameterSchemaVersion: { const: '1.0.0' },
  parameterProfileSha256: sha256,
});
export function validateMemoryHostProfileBindingsV2(
  value: unknown,
): { ok: true; value: MemoryHostProfileBindingsV2 } | { ok: false } {
  try {
    // One enumeration up front: the generic draft validator below reads its
    // input more than once, so it runs on the plain snapshot, never on the
    // public input itself. The snapshot is returned so the provider compares
    // the frozen pins against what the validator saw (no re-read TOCTOU).
    const snapshot = snapshotPublicJson(value);
    if (!validatePublishedJsonSchemaDraft202012(MEMORY_HOST_PROFILE_BINDINGS_V2_SCHEMA, snapshot).ok) {
      return { ok: false };
    }
    return { ok: true, value: snapshot as MemoryHostProfileBindingsV2 };
  } catch {
    return { ok: false };
  }
}

/** SJ-5c: the host binding set with the `v2` profile set bound. */
export interface MemoryHostBindingSetV2 extends Omit<MemoryHostBindingSetV1, 'profileBindings'> {
  readonly profileBindings: MemoryHostProfileBindingsV2;
}

const instant = { type: 'string', pattern: String.raw`^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$` } as const;
const base64 = { type: 'string', pattern: String.raw`^[A-Za-z0-9+/]+={0,2}$`, minLength: 1 } as const;

/**
 * SJ-5c: the co-signature receipt that admits the `v2` profile set, retargeted
 * from the seventh-tool variant (`S6A-h`): six tools in both profiles, so the
 * payload binds the frozen `v2` profile ids and digests instead of a seventh
 * tool, a manifest hash or a package version. Key trust is not yet anchored:
 * each attestation is verified against its self-asserted key, so the two
 * attestations must carry distinct Ed25519 keys but are not pinned to the
 * production owner keys; that pinning is the separate dossier of SJ §11 and
 * this lot proves the mechanism with keys generated for the test.
 */
export interface CoSignaturePayloadV2 {
  schema_version: 2;
  provider_id: 'sentropic.engram.memory';
  connector_id: 'engram-memory';
  wire_profile_id: 'sentropic.engram.memory-wire/v2';
  wire_profile_sha256: string;
  tool_schema_profile_id: 'sentropic.engram.memory-tools/2020-12-v2';
  tool_schema_profile_sha256: string;
  issued_at_utc: string;
}
export interface CoSignatureOwnerAttestationV2 {
  signer_owner_id: 'owner:engram-l4' | 'owner:mcp-platform';
  public_key_spki_der_base64: string;
  public_key_spki_sha256: string;
  alg: 'Ed25519';
  signature_base64: string;
  signed_at_utc: string;
}
export interface CoSignatureReceiptV2 {
  payload: CoSignaturePayloadV2;
  payloadJcsSha256: string;
  engramOwnerAttestation: CoSignatureOwnerAttestationV2 & { signer_owner_id: 'owner:engram-l4' };
  sentropicOwnerAttestation: CoSignatureOwnerAttestationV2 & { signer_owner_id: 'owner:mcp-platform' };
}

const coSignaturePayloadV2Schema = closed({
  schema_version: { const: 2 },
  provider_id: { const: 'sentropic.engram.memory' },
  connector_id: { const: 'engram-memory' },
  wire_profile_id: { const: 'sentropic.engram.memory-wire/v2' },
  wire_profile_sha256: sha256,
  tool_schema_profile_id: { const: 'sentropic.engram.memory-tools/2020-12-v2' },
  tool_schema_profile_sha256: sha256,
  issued_at_utc: instant,
});
const coSignatureAttestationV2Schema = (ownerId: 'owner:engram-l4' | 'owner:mcp-platform') => closed({
  signer_owner_id: { const: ownerId },
  public_key_spki_der_base64: base64,
  public_key_spki_sha256: sha256,
  alg: { const: 'Ed25519' },
  signature_base64: base64,
  signed_at_utc: instant,
});
export const CO_SIGNATURE_RECEIPT_V2_SCHEMA = closed({
  payload: coSignaturePayloadV2Schema,
  payloadJcsSha256: sha256,
  engramOwnerAttestation: coSignatureAttestationV2Schema('owner:engram-l4'),
  sentropicOwnerAttestation: coSignatureAttestationV2Schema('owner:mcp-platform'),
});

/**
 * SJ-5c: snapshot a public JSON input with one key read per node and
 * descriptor reads only — no getter invocation, no prototype walk. Anything
 * that is not plain JSON data (an accessor, a symbol key, `__proto__`, a
 * function, a hole, a non-enumerable member, a non-plain prototype, a sparse
 * or non-canonical array) fails closed instead of being read. Mirrors the
 * row-32 `snapshotWireInput` gate style, which this row could not import.
 */
function snapshotPublicJson(value: unknown): unknown {
  if (value === null || typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }
  if (typeof value !== 'object') throw new Error('not JSON data');
  if (Array.isArray(value)) {
    if (Object.getPrototypeOf(value) !== Array.prototype) throw new Error('not JSON data');
    const len = value.length;
    // One key read per node: Reflect.ownKeys trips the single-read trap once.
    const ownKeys = Reflect.ownKeys(value);
    if (ownKeys.length !== len + 1) throw new Error('not JSON data');
    // Gate-style canonical-index check before any assignment: every
    // non-`length` key must be a canonical index below `len`. This refuses
    // holes and huge sparse lengths without building the sparse array first.
    for (const key of ownKeys) {
      if (typeof key !== 'string') throw new Error('not JSON data');
      if (key === 'length') continue;
      if (!/^(0|[1-9][0-9]*)$/.test(key)) throw new Error('not JSON data');
      if (Number(key) >= len) throw new Error('not JSON data');
    }
    const items: unknown[] = [];
    for (let i = 0; i < len; i += 1) {
      const desc = Object.getOwnPropertyDescriptor(value, String(i));
      if (!desc || !desc.enumerable || !('value' in desc)) throw new Error('not JSON data');
      items.push(snapshotPublicJson(desc.value));
    }
    return items;
  }
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) throw new Error('not JSON data');
  // One key read per node: Reflect.ownKeys trips the single-read trap once.
  const ownKeys = Reflect.ownKeys(value);
  const out: Record<string, unknown> = {};
  for (const key of ownKeys) {
    if (typeof key !== 'string') throw new Error('not JSON data');
    // `out[key] = ...` would silently drop a scalar `__proto__` through the
    // prototype setter and bypass the closed schemas, so refuse it outright
    // and define every kept member so no name can smuggle through.
    if (key === '__proto__') throw new Error('not JSON data');
    const desc = Object.getOwnPropertyDescriptor(value, key);
    if (!desc || !desc.enumerable || !('value' in desc)) throw new Error('not JSON data');
    if (
      typeof desc.value === 'function' ||
      typeof desc.value === 'symbol' ||
      typeof desc.value === 'undefined'
    ) {
      throw new Error('not JSON data');
    }
    Object.defineProperty(out, key, {
      value: snapshotPublicJson(desc.value),
      enumerable: true,
      configurable: true,
      writable: true,
    });
  }
  return out;
}

/** Closed-schema check plus dual Ed25519 verification over the payload JCS bytes. */
export function verifyCoSignatureReceiptV2(
  value: unknown,
): { ok: true; value: CoSignatureReceiptV2 } | { ok: false; reason: string } {
  const refused = (reason: string): { ok: false; reason: string } => ({ ok: false, reason });
  try {
    // Read the public input once, up front: every later read hits the plain
    // snapshot, so a Proxy, a throwing getter or a revoked Proxy can only
    // fail here, never past the entry.
    let snapshot: unknown;
    try {
      snapshot = snapshotPublicJson(value);
    } catch {
      return refused('Invalid co-signature receipt');
    }
    if (!validatePublishedJsonSchemaDraft202012(CO_SIGNATURE_RECEIPT_V2_SCHEMA, snapshot).ok) {
      return refused('Invalid co-signature receipt');
    }
    const receipt = snapshot as CoSignatureReceiptV2;
    // Calendar validity, not just shape: the closed schema above pins the
    // instant pattern, `isValidInstant` pins a real calendar instant.
    if (
      !isValidInstant(receipt.payload.issued_at_utc) ||
      !isValidInstant(receipt.engramOwnerAttestation.signed_at_utc) ||
      !isValidInstant(receipt.sentropicOwnerAttestation.signed_at_utc)
    ) {
      return refused('Invalid co-signature receipt');
    }
    // One key must not sign for both owners: each attestation is verified
    // against its self-asserted key, so identical keys would let a single
    // holder mint both halves.
    if (
      receipt.engramOwnerAttestation.public_key_spki_sha256 ===
      receipt.sentropicOwnerAttestation.public_key_spki_sha256
    ) {
      return refused('Invalid co-signature receipt');
    }
    const payloadJcs = canonicalizeJcs(receipt.payload);
    if (createHash('sha256').update(payloadJcs, 'utf8').digest('hex') !== receipt.payloadJcsSha256) {
      return refused('Co-signature payload digest mismatch');
    }
    const payloadBytes = Buffer.from(payloadJcs, 'utf8');
    for (const attestation of [receipt.engramOwnerAttestation, receipt.sentropicOwnerAttestation]) {
      const spki = Buffer.from(attestation.public_key_spki_der_base64, 'base64');
      if (createHash('sha256').update(spki).digest('hex') !== attestation.public_key_spki_sha256) {
        return refused('Co-signature key digest mismatch');
      }
      const key = createPublicKey({ key: spki, format: 'der', type: 'spki' });
      // `verify` accepts any curve its null-algorithm path supports; the
      // receipt names Ed25519, so a non-Ed25519 key (Ed448, X25519) refuses.
      if (key.asymmetricKeyType !== 'ed25519') return refused('Invalid co-signature receipt');
      const signature = Buffer.from(attestation.signature_base64, 'base64');
      if (!verify(null, payloadBytes, key, signature)) return refused('Co-signature signature invalid');
    }
    return { ok: true, value: receipt };
  } catch {
    return refused('Invalid co-signature receipt');
  }
}

/** Raw exact-byte SHA-256 is separate from the external RFC 8785 entry hash. */
export interface MemoryPublisherAssetsV1 {
  schema_version: 1;
  publisher: { packageName: '@sentropic/engram'; packageVersion: string };
  entryVersion: string;
  manifestVersion: string;
  providerContractVersion: '1.0.0';
  assets: { role: string; path: string; mediaType: string; sha256: string }[];
  entryJcsSha256: string;
  tarballSha256: string;
  tarballIntegrity: string;
  baseManifestSha256: string;
  effectiveManifestSha256: string;
  schemas: { tool: string; inputAsset: string; outputAsset: string }[];
  wireProfile: { id: 'sentropic.engram.memory-wire/v1'; version: string; sha256: string };
  toolSchemaProfile: { id: 'sentropic.engram.memory-tools/2020-12-v1'; version: string; sha256: string };
  parameterProfile: { id: 'sentropic.parameters/2020-12-bounded-v1'; version: string; sha256: string };
  validator: { id: string; version: string; sha256: string };
  executableProvenance: { sourceHead: string; codeArchiveSha256: string; dependencyClosureSha256: string };
}

export const MEMORY_PUBLISHER_ASSETS_V1_SCHEMA = closed({
  schema_version: { const: 1 }, publisher: closed({ ...packageBinding.properties, packageName: { const: '@sentropic/engram' } }),
  entryVersion: version, manifestVersion: version, providerContractVersion: { const: '1.0.0' },
  assets: { type: 'array', minItems: 1, items: asset },
  entryJcsSha256: sha256, tarballSha256: sha256, tarballIntegrity: ref,
  baseManifestSha256: sha256, effectiveManifestSha256: sha256,
  schemas: { type: 'array', minItems: 6, maxItems: 6, items: closed({ tool: ref, inputAsset: ref, outputAsset: ref }) },
  wireProfile: closed({ ...digestBinding.properties, id: { const: 'sentropic.engram.memory-wire/v1' } }),
  toolSchemaProfile: closed({ ...digestBinding.properties, id: { const: 'sentropic.engram.memory-tools/2020-12-v1' } }),
  parameterProfile: closed({ ...digestBinding.properties, id: { const: 'sentropic.parameters/2020-12-bounded-v1' } }),
  validator: digestBinding,
  executableProvenance: closed({ sourceHead: ref, codeArchiveSha256: sha256, dependencyClosureSha256: sha256 }),
});

type Check = { ok: true } | { ok: false; reason: string };
const invalid = (reason: string): Check => ({ ok: false, reason });
const exactBytesSha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

/** Packed bytes are supplied by the caller; this contract does no IO or loading. */
export function validateMemoryPublisherAssetsV1(value: unknown, packedAssets: ReadonlyMap<string, Uint8Array>): Check {
  if (!validatePublishedJsonSchemaDraft202012(MEMORY_PUBLISHER_ASSETS_V1_SCHEMA, value).ok) return invalid('Invalid publisher receipt');
  const r = value as MemoryPublisherAssetsV1;
  if (r.entryVersion !== r.manifestVersion) return invalid('Entry and manifest publication versions differ');
  const paths = new Set<string>();
  for (const a of r.assets) {
    if (a.path.startsWith('/') || a.path.includes('\\') || a.path.includes(':') || a.path.split('/').some(p => p === '' || p === '.' || p === '..') || paths.has(a.path)) return invalid('Asset path escapes or duplicates package closure');
    paths.add(a.path);
    const bytes = packedAssets.get(a.path);
    if (!bytes || exactBytesSha256(bytes) !== a.sha256) return invalid('Asset bytes do not match digest');
  }
  const names = ['engram_memory_search', 'engram_memory_get', 'engram_memory_capture', 'engram_memory_request_admission', 'engram_memory_withdraw', 'engram_memory_forget'];
  if (new Set(r.schemas.map(s => s.tool)).size !== 6 || names.some(n => !r.schemas.some(s => s.tool === n)) ||
      r.schemas.some(s => !paths.has(s.inputAsset) || !paths.has(s.outputAsset))) return invalid('Six schema pairs must resolve in the asset closure');
  for (const role of ['manifest', 'wire-profile', 'tool-schema-profile', 'parameter-schema', 'validator']) {
    if (!r.assets.some(a => a.role === role)) return invalid('Incomplete manifest/profile/validator asset closure');
  }
  for (const [role, digest] of [['manifest', r.baseManifestSha256], ['wire-profile', r.wireProfile.sha256], ['tool-schema-profile', r.toolSchemaProfile.sha256], ['parameter-schema', r.parameterProfile.sha256], ['validator', r.validator.sha256]]) {
    if (!r.assets.some(a => a.role === role && a.sha256 === digest)) return invalid('Profile or manifest digest does not match its asset');
  }
  return { ok: true };
}

/** Host receipts identify policy/custody capabilities, never keys or credentials. */
export interface MemoryHostStorageReceiptsV1 {
  schema_version: 1;
  host: 'sentropic' | 'h2a';
  store_id: string;
  backend: { id: string; version: string; receipt_sha256: string };
  fence: { id: string; version: string; receipt_sha256: string };
  custody: { id: string; version: string; receipt_sha256: string };
  admin: { id: string; version: string; receipt_sha256: string };
  retention: { id: string; version: string; receipt_sha256: string };
  maintenance: { id: string; version: string; receipt_sha256: string };
  pagination: { id: string; version: string; receipt_sha256: string };
  recall_port_version: 3;
  read_port_version: 1;
  independent_store: true;
  cross_host_memory_calls: false;
}
const capabilityReceipt = closed({ id: ref, version: ref, receipt_sha256: sha256 });
export const MEMORY_HOST_STORAGE_RECEIPTS_V1_SCHEMA = closed({
  schema_version: { const: 1 }, host: { enum: ['sentropic', 'h2a'] }, store_id: ref,
  backend: capabilityReceipt, fence: capabilityReceipt, custody: capabilityReceipt, admin: capabilityReceipt,
  retention: capabilityReceipt, maintenance: capabilityReceipt, pagination: capabilityReceipt,
  recall_port_version: { const: 3 }, read_port_version: { const: 1 }, independent_store: { const: true }, cross_host_memory_calls: { const: false },
});
export function validateMemoryHostStorageReceiptsV1(value: unknown): Check {
  return validatePublishedJsonSchemaDraft202012(MEMORY_HOST_STORAGE_RECEIPTS_V1_SCHEMA, value).ok ? { ok: true } : invalid('Invalid host storage/fence/custody receipt');
}

/** Exact candidate/published tuple (M7:809-815, M11:1432-1436). */
export interface MemoryCandidateTupleV1 {
  schema_version: 1;
  status: 'candidate' | 'published';
  source: { head: string; base: string; merge: string; checkout: string };
  ci: { run_id: string; attempt: number };
  artifacts: { packageName: string; packageVersion: string; tarballSha256: string; integrity: string }[];
  entrySha256: string;
  profileSha256: string;
  schemaSha256: string;
  manifestSha256: string;
  indexSha256: string;
  declaredLockSha256: string;
  actualLockSha256: string;
  installedExternalClosureSha256: string;
  l5ContractSha256: string;
  l5ExportsSha256: string;
  referenceImplementationRevision: string;
}
export const MEMORY_CANDIDATE_TUPLE_V1_SCHEMA = closed({
  schema_version: { const: 1 }, status: { enum: ['candidate', 'published'] },
  source: closed({ head: ref, base: ref, merge: ref, checkout: ref }),
  ci: closed({ run_id: ref, attempt: { type: 'integer', minimum: 1 } }),
  artifacts: { type: 'array', minItems: 1, items: closed({ ...packageBinding.properties, tarballSha256: sha256, integrity: ref }) },
  entrySha256: sha256, profileSha256: sha256, schemaSha256: sha256, manifestSha256: sha256, indexSha256: sha256,
  declaredLockSha256: sha256, actualLockSha256: sha256, installedExternalClosureSha256: sha256,
  l5ContractSha256: sha256, l5ExportsSha256: sha256, referenceImplementationRevision: ref,
});
export function validateMemoryCandidateTupleV1(value: unknown): Check {
  return validatePublishedJsonSchemaDraft202012(MEMORY_CANDIDATE_TUPLE_V1_SCHEMA, value).ok ? { ok: true } : invalid('Invalid qualification tuple');
}

export interface MemoryQualificationReceiptV1 {
  checkpoint: 'L5-MEMORY-V1';
  qualified: MemoryCandidateTupleV1;
  published?: MemoryCandidateTupleV1;
}

// JSON member order is not identity; array order and every value still are.
function sortedTupleJson(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) => {
    if (item === null || typeof item !== 'object' || Array.isArray(item)) return item;
    return Object.fromEntries(Object.entries(item).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0));
  });
}

/** No accepted checkpoint can be reused for changed bytes or dependency closure. */
export function validateMemoryQualifiedTupleV1(qualified: unknown, consumed: unknown): Check {
  if (!validateMemoryCandidateTupleV1(qualified).ok || !validateMemoryCandidateTupleV1(consumed).ok) return invalid('Missing qualified or consumed tuple');
  const a = qualified as MemoryCandidateTupleV1, b = consumed as MemoryCandidateTupleV1;
  // CI and source receipts are retained separately; qualification identity is the artifact closure.
  for (const key of ['source', 'artifacts', 'entrySha256', 'profileSha256', 'schemaSha256', 'manifestSha256', 'indexSha256', 'declaredLockSha256', 'actualLockSha256', 'installedExternalClosureSha256', 'l5ContractSha256', 'l5ExportsSha256', 'referenceImplementationRevision'] as const) {
    if (sortedTupleJson(a[key]) !== sortedTupleJson(b[key])) return invalid('Changed tuple requires requalification: ' + key);
  }
  return { ok: true };
}
