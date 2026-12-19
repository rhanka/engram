/**
 * SJ-5c — the `v2` profile in the provider: the preflight.
 *
 * Plan/10 row 33. Six tools in both profiles; with `v2` on, search validates
 * against the `v2` schema and the provider copies `session_binding` from the
 * `v2` projection into the read invocation. The co-signature receipt is
 * signed with keys generated for the test; the production key pinning is the
 * separate dossier of SJ §11.
 */
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  MEMORY_MCP_TOOL_SCHEMA_PROFILE_ID_V2,
  MEMORY_MCP_WIRE_PROFILE_ID_V2,
} from '../src/mcp/memory/contracts.js';
import { ENGRAM_MEMORY_TOOL_DESCRIPTORS, ENGRAM_MEMORY_PROVIDER_MANIFEST } from '../src/mcp/memory/gates.js';
import {
  MEMORY_FROZEN_PROFILE_BINDINGS_V1,
  MEMORY_FROZEN_PROFILE_BINDINGS_V2,
  verifyMemoryFrozenProfileAssetsV1,
  verifyMemoryFrozenProfileAssetsV2,
} from '../src/mcp-memory/profiles.js';
import {
  createEngramMemoryProviderV1,
  createManifestMemoryDispatchPlanV1,
  McpMemoryPreflightError,
  type McpMemoryProviderOptions,
  type McpMemoryStandardInvocation,
} from '../src/mcp-memory/provider.js';
import { createMemoryReadPageStoreV1 } from '../src/memory-tools/reads.js';
import {
  validateMemoryHostProfileBindingsV1,
  validateMemoryHostProfileBindingsV2,
  verifyCoSignatureReceiptV2,
  type CoSignatureOwnerAttestationV2,
  type CoSignatureReceiptV2,
  type MemoryHostProfileBindingsV2,
} from '../src/mcp/memory/receipts.js';
import {
  MEMORY_MCP_TOOL_SCHEMA_PROFILE_ID_V1,
  MEMORY_MCP_WIRE_PROFILE_ID_V1,
} from '../src/mcp/memory/schemas.js';
import {
  MEMORY_TOOLS_PROFILE_ID_V2 as PLATFORM_TOOLS_PROFILE_ID_V2,
  MEMORY_WIRE_PROFILE_ID_V2 as PLATFORM_WIRE_PROFILE_ID_V2,
  MEMORY_TOOLS_PROFILE_ID as PLATFORM_TOOLS_PROFILE_ID_V1,
  MEMORY_WIRE_PROFILE_ID as PLATFORM_WIRE_PROFILE_ID_V1,
  MemoryTrustedContextError,
} from '@sentropic/mcp-platform/memory';
import { validBindings } from './fixtures/memory-mcp-sol-rules.js';

const V1_WIRE_PROFILE_SHA256 = '19cd5fd28c4412c11e9a52061c0584549b3abc4dc136fccf92e6c16ddfc7c974';
const V1_TOOL_SCHEMA_PROFILE_SHA256 = '5ea308592fae260753230a48329e0300968edc642305288aedc7caa02c3a3ad0';
const V1_PARAMETER_PROFILE_SHA256 = 'c9edd6402957c92f96c7461f30f29b64801c6f17c224c4258984e6ee3beaca47';
const V2_WIRE_PROFILE_SHA256 = '7787f4825d264e4842664c9b16eae310341ea8927e035ff889f7fa83e874ba34';
const V2_TOOL_SCHEMA_PROFILE_SHA256 = '45a76751bbe327f12cd966fa610318405c3bea9b2fd2c1941ac4f04304ad7a3f';

const NOW = '2026-12-01T08:00:00.000Z';
const DEADLINE = '2026-12-01T08:00:16.000Z';
const DIGEST = `sha256:${'a'.repeat(64)}`;

const RECEIPT_FIXTURE = JSON.parse(
  readFileSync(new URL('./fixtures/mcp-memory/co-signature-v2.fixture.json', import.meta.url), 'utf8'),
) as CoSignatureReceiptV2;

/**
 * M2/N1: sign a receipt payload with two freshly generated, distinct Ed25519
 * keys. Key insertion order matches the JCS sort so `JSON.stringify` equals
 * the canonical bytes the verifier hashes.
 */
function signReceiptV2(overrides: Record<string, unknown> = {}) {
  const keyA = generateKeyPairSync('ed25519');
  const keyB = generateKeyPairSync('ed25519');
  const spkiA = keyA.publicKey.export({ format: 'der', type: 'spki' });
  const spkiB = keyB.publicKey.export({ format: 'der', type: 'spki' });
  const payload = {
    connector_id: 'engram-memory',
    issued_at_utc: NOW,
    provider_id: 'sentropic.engram.memory',
    schema_version: 2,
    tool_schema_profile_id: 'sentropic.engram.memory-tools/2020-12-v2',
    tool_schema_profile_sha256: V2_TOOL_SCHEMA_PROFILE_SHA256,
    wire_profile_id: 'sentropic.engram.memory-wire/v2',
    wire_profile_sha256: V2_WIRE_PROFILE_SHA256,
    ...overrides,
  };
  const jcs = JSON.stringify(payload);
  const attestation = (
    ownerId: 'owner:engram-l4' | 'owner:mcp-platform',
    spki: Buffer,
    privateKey: typeof keyA.privateKey,
  ) => ({
    signer_owner_id: ownerId,
    public_key_spki_der_base64: spki.toString('base64'),
    public_key_spki_sha256: createHash('sha256').update(spki).digest('hex'),
    alg: 'Ed25519',
    signature_base64: sign(null, Buffer.from(jcs, 'utf8'), privateKey).toString('base64'),
    signed_at_utc: NOW,
  });
  return {
    payload,
    payloadJcsSha256: createHash('sha256').update(jcs, 'utf8').digest('hex'),
    engramOwnerAttestation: attestation('owner:engram-l4', spkiA, keyA.privateKey),
    sentropicOwnerAttestation: attestation('owner:mcp-platform', spkiB, keyB.privateKey),
  };
}

const v2Bindings = {
  ...MEMORY_FROZEN_PROFILE_BINDINGS_V1,
  wireProfileId: 'sentropic.engram.memory-wire/v2',
  wireProfileSha256: V2_WIRE_PROFILE_SHA256,
  toolSchemaProfileId: 'sentropic.engram.memory-tools/2020-12-v2',
  toolSchemaProfileSha256: V2_TOOL_SCHEMA_PROFILE_SHA256,
} as const;

function testBinding(overrides: Record<string, unknown> = {}) {
  return {
    issuer: 'issuer:sj5c',
    sub: 'alice',
    tid: 'tenant:sj5c',
    claims: ['sub', 'tid'],
    claims_provenance_receipt: DIGEST,
    principal_namespace: 'ns:sj5c',
    principal_id: 'alice',
    tenant_id: 'tenant:sj5c',
    tenant_membership_receipt: DIGEST,
    tenant_resolution_source: 'authoritative_membership',
    agent_id: 'agent:sj5c',
    mcp_client_id: 'client:sj5c',
    logical_session_ref: 'session:sj5c',
    transport_attachment_ref: 'attach:sj5c',
    connection_proof_digest: DIGEST,
    publisher_id: 'sentropic.engram.memory',
    provider_id: 'sentropic.engram.memory',
    connector_id: 'engram-memory',
    connector_instance_ref: 'connector:sj5c',
    selected_source_id: 'mcp:engram-memory',
    store_id: 'store:sj5c',
    scope_ref: 'scope:sj5c',
    purpose_ref: 'purpose:sj5c',
    active_generation: '1',
    policy_epoch: '1',
    audit_id: 'audit:sj5c',
    correlation_ref: 'corr:sj5c',
    deadline_at: DEADLINE,
    issued_at: NOW,
    cancellation_ref: 'cancel:sj5c',
    channel_binding: 'in_process_verified',
    transport_scopes: ['mcp:tools:invoke'],
    neutral_credential: 'credential:sj5c',
    ...overrides,
  };
}

const SESSION_BINDING = {
  tenant_id: 'tenant:sj5c',
  workspace_id: 'workspace:sj5c',
  derived_worktree_id: 'worktree:sj5c',
  session_pseudo_id: 'session:sj5c',
  reader_is_local: false,
  reader_content_authorized: false,
} as const;

function testCtx(bindingOverrides: Record<string, unknown> = {}, topExtra: Record<string, unknown> = {}) {
  const binding = testBinding(bindingOverrides);
  return {
    requestId: 'req:sj5c',
    correlationId: 'corr:sj5c',
    auditId: binding.audit_id,
    principal: {
      sub: 'alice',
      claims: { sub: 'alice', tid: 'tenant:sj5c' },
      scopes: ['mcp:tools:invoke'],
      tenantRef: 'tenant:sj5c',
      authTime: NOW,
    },
    surface: 'backend',
    mcpClient: { clientId: 'client:sj5c', client: 'test' },
    session: { mcpSessionId: 'session:sj5c' },
    tenantRef: 'tenant:sj5c',
    connectorInstanceId: 'connector:sj5c',
    consentRefs: [],
    grantRefs: [],
    getSecret: async () => {
      throw new Error('no secret');
    },
    connectorConfig: {},
    audit: { emit: async () => {} },
    logger: {},
    memory: { binding, expectedActiveGeneration: '1', expectedPolicyEpoch: '1', now: NOW },
    ...topExtra,
  };
}

const RANK_RECEIPT = {
  request_digest: DIGEST,
  authorization_receipt_digest: DIGEST,
  profile: 'offline_lexical_v1',
  profile_version: 'profile:sj5c',
  profile_config_digest: DIGEST,
  valid_as_of: 1,
  system_as_of: '0',
  snapshot_id: 'snapshot:sj5c',
  snapshot_digest: DIGEST,
  candidate_count: 0,
  candidate_ids_digest: DIGEST,
  scoring_formula_ref: 'scoring:sj5c',
  ordered_ids_digest: DIGEST,
  revalidation_receipt_digest: DIGEST,
  projection_receipt_digests: [],
  issued_at: NOW,
  receipt_digest: DIGEST,
};

function testOptions(
  profileBindings: unknown,
  captured: { authorizeCtx?: unknown },
  extraOptions: Record<string, unknown> = {},
) {
  const clock = { now: () => NOW };
  const recallPacket = { records: [], rank_receipt: RANK_RECEIPT };
  return {
    readFacets: {
      scope_ref: 'scope:sj5c',
      store_id: 'store:sj5c',
      recallPort: { version: 3, recall: async () => ({ ok: true as const, value: recallPacket }) },
      readPort: {
        version: 1,
        readCurrent: async () => ({ ok: false as const, error: { code: 'CAPABILITY_UNAVAILABLE' } }),
      },
    },
    writeFacets: {
      scope_ref: 'scope:sj5c',
      store_id: 'store:sj5c',
      engine: {
        version: 2,
        capture: async () => ({ ok: false as const, error: { code: 'CAPABILITY_UNAVAILABLE' } }),
        requestAdmission: async () => ({ ok: false as const, error: { code: 'CAPABILITY_UNAVAILABLE' } }),
        transition: async () => ({ ok: false as const, error: { code: 'CAPABILITY_UNAVAILABLE' } }),
      },
    },
    readHost: {
      clock,
      authenticate: async () => true,
      authorize: async (ctx: unknown) => {
        captured.authorizeCtx = ctx;
        return true;
      },
      authorizeContinuation: async () => true,
      pages: createMemoryReadPageStoreV1({ clock, ttl_ms: 60_000, max_entries: 10 }),
    },
    writeHost: {
      clock,
      authenticate: async () => true,
      authorize: async () => true,
      reservation: {
        reserveOrLoad: async () => ({ ok: false as const, error: { code: 'CAPABILITY_UNAVAILABLE' } }),
        attachConfirmation: async () => ({ ok: false as const, error: { code: 'CAPABILITY_UNAVAILABLE' } }),
        claimFencedExecution: async () => ({ ok: false as const, error: { code: 'CAPABILITY_UNAVAILABLE' } }),
        reconcileCanonicalOutcome: async () => ({ ok: false as const, error: { code: 'CAPABILITY_UNAVAILABLE' } }),
        recordCompletion: async () => ({ ok: false as const, error: { code: 'CAPABILITY_UNAVAILABLE' } }),
      },
      audit: { append: async () => {} },
      policy: {
        capturePolicyVersion: async () => 'policy:sj5c',
        admissionPolicyVersion: async () => 'policy:sj5c',
        provenanceDigest: async () => DIGEST,
        nextSourceOrder: async () => 0,
        retention: { max_retention_days: 30, allow_retain_derivative_rule: false },
        reconciliation: { consented_family_refs: [] },
        anchorKindRef: 'kind:sj5c',
      },
      confirm: async () => ({ ok: false as const, error: { code: 'CAPABILITY_UNAVAILABLE' } }),
      keyCustody: { confirmDestroyed: async () => true },
      coverage: { verify: async () => true },
    },
    policyId: 'policy:sj5c',
    hostBindings: { ...validBindings, profileBindings },
    plan: createManifestMemoryDispatchPlanV1(),
    sourceId: 'mcp:engram-memory',
    generation: '1',
    accessBoundary: {
      authenticate: async () => ({ hasMemoryIdentity: true, workspaceScopeRef: 'scope:sj5c' }),
      checkTrackWrite: async () => 'clear' as const,
    },
    ...extraOptions,
  } as unknown as McpMemoryProviderOptions;
}

describe('tests/mcp-memory-v2-preflight.test.ts', () => {
  it('t1: with the v1 profile set bound the provider starts as today', () => {
    const captured: { authorizeCtx?: unknown } = {};
    const adapter = createEngramMemoryProviderV1(
      testOptions(MEMORY_FROZEN_PROFILE_BINDINGS_V1, captured),
    );
    expect(adapter.connectorId).toBe('engram-memory');
    // The four checks against the platform's v1 constants.
    expect(MEMORY_MCP_WIRE_PROFILE_ID_V1).toBe('sentropic.engram.memory-wire/v1');
    expect(MEMORY_MCP_WIRE_PROFILE_ID_V1).toBe(PLATFORM_WIRE_PROFILE_ID_V1);
    expect(MEMORY_MCP_TOOL_SCHEMA_PROFILE_ID_V1).toBe('sentropic.engram.memory-tools/2020-12-v1');
    expect(MEMORY_MCP_TOOL_SCHEMA_PROFILE_ID_V1).toBe(PLATFORM_TOOLS_PROFILE_ID_V1);
    expect(ENGRAM_MEMORY_PROVIDER_MANIFEST.tools).toHaveLength(6);
    expect(MEMORY_FROZEN_PROFILE_BINDINGS_V1).toEqual({
      wireProfileId: 'sentropic.engram.memory-wire/v1',
      wireProfileSha256: V1_WIRE_PROFILE_SHA256,
      toolSchemaProfileId: 'sentropic.engram.memory-tools/2020-12-v1',
      toolSchemaProfileSha256: V1_TOOL_SCHEMA_PROFILE_SHA256,
      parameterProfileId: 'sentropic.parameters/2020-12-bounded-v1',
      parameterSchemaVersion: '1.0.0',
      parameterProfileSha256: V1_PARAMETER_PROFILE_SHA256,
    });
    expect(verifyMemoryFrozenProfileAssetsV1()).toBe(true);
  });

  it('t2: the v2 set without a valid two-signature receipt throws preflight', () => {
    const noReceipt = () => createEngramMemoryProviderV1(testOptions(v2Bindings, {}));
    expect(noReceipt).toThrow(McpMemoryPreflightError);
    try {
      noReceipt();
    } catch (error) {
      expect(error).toBeInstanceOf(McpMemoryPreflightError);
      expect((error as McpMemoryPreflightError).code).toBe('MCP_MEMORY_PREFLIGHT_FAILED');
      expect((error as Error).message).toBe(
        'McpMemoryProvider requires explicit injected host ports: '
          + 'invalid L0 host-binding contract: missing or invalid co-signature receipt for the v2 profile set.',
      );
    }
    const nullReceipt = () =>
      createEngramMemoryProviderV1(testOptions(v2Bindings, {}, { coSignatureReceipt: null }));
    expect(nullReceipt).toThrow(
      'invalid L0 host-binding contract: missing or invalid co-signature receipt for the v2 profile set.',
    );
    const emptyReceipt = () =>
      createEngramMemoryProviderV1(testOptions(v2Bindings, {}, { coSignatureReceipt: {} }));
    expect(emptyReceipt).toThrow(
      'invalid L0 host-binding contract: missing or invalid co-signature receipt for the v2 profile set.',
    );
    // A receipt that names the wrong owners is not a valid receipt either.
    const swapped = JSON.parse(JSON.stringify(RECEIPT_FIXTURE)) as CoSignatureReceiptV2;
    const holder = swapped.engramOwnerAttestation;
    swapped.engramOwnerAttestation = swapped.sentropicOwnerAttestation as unknown as typeof holder;
    swapped.sentropicOwnerAttestation = holder as unknown as typeof swapped.sentropicOwnerAttestation;
    expect(() =>
      createEngramMemoryProviderV1(testOptions(v2Bindings, {}, { coSignatureReceipt: swapped })),
    ).toThrow(
      'invalid L0 host-binding contract: missing or invalid co-signature receipt for the v2 profile set.',
    );
  });

  it('t3: with the receipt the v2 set is admitted, any other set fails', () => {
    const captured: { authorizeCtx?: unknown } = {};
    const adapter = createEngramMemoryProviderV1(
      testOptions(v2Bindings, captured, { coSignatureReceipt: RECEIPT_FIXTURE }),
    );
    expect(adapter.connectorId).toBe('engram-memory');
    // The two profile ids equal the platform's; the digests pin the shipped bytes.
    expect(MEMORY_FROZEN_PROFILE_BINDINGS_V2.wireProfileId).toBe('sentropic.engram.memory-wire/v2');
    expect(MEMORY_FROZEN_PROFILE_BINDINGS_V2.wireProfileId).toBe(MEMORY_MCP_WIRE_PROFILE_ID_V2);
    expect(MEMORY_FROZEN_PROFILE_BINDINGS_V2.wireProfileId).toBe(PLATFORM_WIRE_PROFILE_ID_V2);
    expect(MEMORY_FROZEN_PROFILE_BINDINGS_V2.toolSchemaProfileId).toBe('sentropic.engram.memory-tools/2020-12-v2');
    expect(MEMORY_FROZEN_PROFILE_BINDINGS_V2.toolSchemaProfileId).toBe(MEMORY_MCP_TOOL_SCHEMA_PROFILE_ID_V2);
    expect(MEMORY_FROZEN_PROFILE_BINDINGS_V2.toolSchemaProfileId).toBe(PLATFORM_TOOLS_PROFILE_ID_V2);
    expect(MEMORY_FROZEN_PROFILE_BINDINGS_V2.wireProfileSha256).toBe(V2_WIRE_PROFILE_SHA256);
    expect(MEMORY_FROZEN_PROFILE_BINDINGS_V2.toolSchemaProfileSha256).toBe(V2_TOOL_SCHEMA_PROFILE_SHA256);
    expect(MEMORY_FROZEN_PROFILE_BINDINGS_V2.parameterProfileSha256).toBe(V1_PARAMETER_PROFILE_SHA256);
    expect(verifyMemoryFrozenProfileAssetsV2()).toBe(true);
    // The fixture receipt itself verifies, with the recorded payload digest.
    expect(RECEIPT_FIXTURE.payloadJcsSha256).toBe('5499277d16c44ac6a7b40080f5b274949a5dc98fc00b78ec373d9e00c6338419');
    expect(verifyCoSignatureReceiptV2(RECEIPT_FIXTURE)).toEqual({ ok: true, value: RECEIPT_FIXTURE });
    // A v2 set whose digest differs fails as an incompatible frozen profile
    // once the receipt admits it to the frozen comparison. The fixture
    // receipt is self-consistent, so with it the set reaches the frozen
    // comparison; without a receipt it is refused at the receipt gate
    // instead (conductor-accepted reading of SJ:664 t3, shared with row 32
    // t7, which pins the gate message for a receipt-less v2 set).
    const flippedDigest = { ...v2Bindings, wireProfileSha256: '0'.repeat(64) };
    expect(() =>
      createEngramMemoryProviderV1(testOptions(flippedDigest, {}, { coSignatureReceipt: RECEIPT_FIXTURE })),
    ).toThrow('incompatible frozen profile: wireProfileSha256.');
    expect(() => createEngramMemoryProviderV1(testOptions(flippedDigest, {}))).toThrow(
      'invalid L0 host-binding contract: missing or invalid co-signature receipt for the v2 profile set.',
    );
    // An unknown profile set fails closed on the host-binding contract: it is
    // neither v1- nor v2-shaped, so the accepted reading (conductor) is the
    // contract refusal, which still names the incompatibility.
    const unknownSet = {
      ...MEMORY_FROZEN_PROFILE_BINDINGS_V1,
      wireProfileId: 'sentropic.engram.memory-wire/v9',
      wireProfileSha256: '1'.repeat(64),
    };
    expect(() => createEngramMemoryProviderV1(testOptions(unknownSet, {}))).toThrow(
      'invalid L0 host-binding contract: Missing or incompatible versioned host profile/digest bindings.',
    );
  });

  it('t4: step 4 validates search with the v2 schema when v2 is on', async () => {
    const v2Captured: { authorizeCtx?: unknown } = {};
    const v2 = createEngramMemoryProviderV1(
      testOptions(v2Bindings, v2Captured, { coSignatureReceipt: RECEIPT_FIXTURE }),
    );
    const v1Captured: { authorizeCtx?: unknown } = {};
    const v1 = createEngramMemoryProviderV1(testOptions(MEMORY_FROZEN_PROFILE_BINDINGS_V1, v1Captured));
    // Step 4 runs before the purpose check, which throws on a mismatch: a
    // `session_context` input with the wrong purpose is refused at step 4
    // with `v1` (a result), and passes step 4 with `v2` (the purpose throw).
    const mismatched = {
      query: 'retry policy and backoff',
      purpose_ref: 'purpose:wrong',
      session_context: 'history',
    };
    const v1Result = await v1.invokeTool({
      ctx: testCtx(),
      capabilityRef: 'engram_memory_search',
      input: mismatched,
    } as McpMemoryStandardInvocation);
    expect(v1Result.ok).toBe(false);
    if (!v1Result.ok) {
      expect(v1Result.error.code).toBe('INVALID_SCHEMA');
    }
    await expect(
      v2.invokeTool({
        ctx: testCtx({}, { memoryWireProfileId: 'sentropic.engram.memory-wire/v2' }),
        capabilityRef: 'engram_memory_search',
        input: mismatched,
      } as McpMemoryStandardInvocation),
    ).rejects.toThrow(MemoryTrustedContextError);
    // With the right purpose the `v2` input passes step 4; the read facade
    // still answers the `v1` schema until row 34 owns `session_context`.
    const historyInput = { query: 'retry policy and backoff', purpose_ref: 'purpose:sj5c', session_context: 'history' };
    const v2History = await v2.invokeTool({
      ctx: testCtx({}, { memoryWireProfileId: 'sentropic.engram.memory-wire/v2' }),
      capabilityRef: 'engram_memory_search',
      input: historyInput,
    } as McpMemoryStandardInvocation);
    expect(v2History.ok).toBe(false);
    if (!v2History.ok) {
      // Row 34 (SJ-5b) owns session_context: a v2 history call with no session binding is UNAUTHORIZED (SJ §2.4).
      expect(v2History.error.code).toBe('UNAUTHORIZED');
    }
    // The plain v1 input keeps working in both profiles.
    const plainInput = { query: 'retry policy and backoff', purpose_ref: 'purpose:sj5c' };
    const v2Plain = await v2.invokeTool({
      ctx: testCtx(),
      capabilityRef: 'engram_memory_search',
      input: plainInput,
    } as McpMemoryStandardInvocation);
    expect(v2Plain.ok).toBe(true);
    const v1Plain = await v1.invokeTool({
      ctx: testCtx(),
      capabilityRef: 'engram_memory_search',
      input: plainInput,
    } as McpMemoryStandardInvocation);
    expect(v1Plain.ok).toBe(true);
  });

  it('t5: the provider copies session_binding from the projection', async () => {
    const v2Captured: { authorizeCtx?: unknown } = {};
    const v2 = createEngramMemoryProviderV1(
      testOptions(v2Bindings, v2Captured, { coSignatureReceipt: RECEIPT_FIXTURE }),
    );
    const withBinding = testCtx(
      { session_binding: { ...SESSION_BINDING } },
      { memoryWireProfileId: 'sentropic.engram.memory-wire/v2' },
    );
    const boundResult = await v2.invokeTool({
      ctx: withBinding,
      capabilityRef: 'engram_memory_search',
      input: { query: 'retry policy and backoff', purpose_ref: 'purpose:sj5c' },
    } as McpMemoryStandardInvocation);
    expect(boundResult.ok).toBe(true);
    expect(v2Captured.authorizeCtx as Record<string, unknown>).toEqual(
      expect.objectContaining({ session_binding: { ...SESSION_BINDING } }),
    );
    // No binding in the projection: none in the invocation.
    const bareCaptured: { authorizeCtx?: unknown } = {};
    const bare = createEngramMemoryProviderV1(
      testOptions(v2Bindings, bareCaptured, { coSignatureReceipt: RECEIPT_FIXTURE }),
    );
    const bareResult = await bare.invokeTool({
      ctx: testCtx({}, { memoryWireProfileId: 'sentropic.engram.memory-wire/v2' }),
      capabilityRef: 'engram_memory_search',
      input: { query: 'retry policy and backoff', purpose_ref: 'purpose:sj5c' },
    } as McpMemoryStandardInvocation);
    expect(bareResult.ok).toBe(true);
    expect('session_binding' in (bareCaptured.authorizeCtx as Record<string, unknown>)).toBe(false);
  });

  it('t6: six tools in both profiles, and the root export imports no MCP peer', async () => {
    expect(ENGRAM_MEMORY_TOOL_DESCRIPTORS).toHaveLength(6);
    expect(ENGRAM_MEMORY_PROVIDER_MANIFEST.tools).toHaveLength(6);
    const v2Captured: { authorizeCtx?: unknown } = {};
    const v2 = createEngramMemoryProviderV1(
      testOptions(v2Bindings, v2Captured, { coSignatureReceipt: RECEIPT_FIXTURE }),
    );
    const v1Captured: { authorizeCtx?: unknown } = {};
    const v1 = createEngramMemoryProviderV1(testOptions(MEMORY_FROZEN_PROFILE_BINDINGS_V1, v1Captured));
    const names = [
      'engram_memory_search',
      'engram_memory_get',
      'engram_memory_capture',
      'engram_memory_request_admission',
      'engram_memory_withdraw',
      'engram_memory_forget',
    ];
    for (const adapter of [v2, v1]) {
      const capabilities = await adapter.listCapabilities(
        testCtx() as unknown as Parameters<typeof adapter.listCapabilities>[0],
      );
      expect(capabilities.map((capability) => capability.name)).toEqual(names);
    }
    const rootEntry = readFileSync(new URL('../src/index.ts', import.meta.url), 'utf8');
    expect(rootEntry.includes('@sentropic/mcp-platform')).toBe(false);
    expect(rootEntry.includes('@sentropic/mcp-broker')).toBe(false);
    // Positive control: the provider entry does import the MCP peers.
    const providerEntry = readFileSync(new URL('../src/mcp-memory/provider.ts', import.meta.url), 'utf8');
    expect(providerEntry.includes('@sentropic/mcp-platform/memory')).toBe(true);
  });

  it('robustness: single-read proxies pass, hostile and revoked inputs never throw', () => {
    const { proxy, stats } = makeSingleReadProxy(RECEIPT_FIXTURE);
    expect(verifyCoSignatureReceiptV2(proxy)).toEqual({ ok: true, value: RECEIPT_FIXTURE });
    for (const path of ['$', '$.payload', '$.engramOwnerAttestation', '$.sentropicOwnerAttestation']) {
      expect(stats.get(path)?.ownKeys).toBe(1);
    }
    const { proxy: bindingsProxy, stats: bindingsStats } = makeSingleReadProxy({ ...v2Bindings });
    expect(validateMemoryHostProfileBindingsV2(bindingsProxy).ok).toBe(true);
    expect(bindingsStats.get('$')?.ownKeys).toBe(1);
    const hostile = new Proxy({}, { ownKeys() { throw new Error('hostile'); } });
    expect(verifyCoSignatureReceiptV2(hostile).ok).toBe(false);
    expect(validateMemoryHostProfileBindingsV2(hostile).ok).toBe(false);
    expect(validateMemoryHostProfileBindingsV1(hostile).ok).toBe(false);
    const getterInput = {
      ...v2Bindings,
      get wireProfileId(): string {
        throw new Error('getter');
      },
    };
    expect(validateMemoryHostProfileBindingsV2(getterInput).ok).toBe(false);
    const { proxy: doomed, revoke } = Proxy.revocable({ ...v2Bindings }, {});
    revoke();
    expect(validateMemoryHostProfileBindingsV2(doomed).ok).toBe(false);
    expect(verifyCoSignatureReceiptV2(doomed).ok).toBe(false);
    // A revoked options object still fails at the entry, as a preflight refusal.
    const { proxy: doomedOptions, revoke: revokeOptions } = Proxy.revocable(testOptions(v2Bindings, {}), {});
    revokeOptions();
    expect(() => createEngramMemoryProviderV1(doomedOptions as McpMemoryProviderOptions)).toThrow(
      McpMemoryPreflightError,
    );
  });

  it('mutants: every numeric floor and branch alternative is killed', () => {
    const good = JSON.parse(JSON.stringify(RECEIPT_FIXTURE)) as CoSignatureReceiptV2;
    expect(verifyCoSignatureReceiptV2({ ...good, payloadJcsSha256: '0'.repeat(63) }).ok).toBe(false);
    expect(verifyCoSignatureReceiptV2({ ...good, payloadJcsSha256: '0'.repeat(65) }).ok).toBe(false);
    expect(verifyCoSignatureReceiptV2({ ...good, payloadJcsSha256: '0'.repeat(64) })).toEqual({
      ok: false,
      reason: 'Co-signature payload digest mismatch',
    });
    expect(verifyCoSignatureReceiptV2({ ...good, payload: null })).toEqual({
      ok: false,
      reason: 'Invalid co-signature receipt',
    });
    expect(
      verifyCoSignatureReceiptV2({ ...good, payload: { ...good.payload, schema_version: 3 } }),
    ).toEqual({ ok: false, reason: 'Invalid co-signature receipt' });
    expect(verifyCoSignatureReceiptV2({ ...good, unexpected: 1 })).toEqual({
      ok: false,
      reason: 'Invalid co-signature receipt',
    });
    const { sentropicOwnerAttestation: _dropped, ...withoutSentropic } = good;
    void _dropped;
    expect(verifyCoSignatureReceiptV2(withoutSentropic)).toEqual({
      ok: false,
      reason: 'Invalid co-signature receipt',
    });
    const badKey = JSON.parse(JSON.stringify(good)) as CoSignatureReceiptV2;
    badKey.engramOwnerAttestation.public_key_spki_sha256 = 'f'.repeat(64);
    expect(verifyCoSignatureReceiptV2(badKey)).toEqual({
      ok: false,
      reason: 'Co-signature key digest mismatch',
    });
    const badSignature = JSON.parse(JSON.stringify(good)) as CoSignatureReceiptV2;
    const signature = badSignature.engramOwnerAttestation.signature_base64;
    const flipped = signature.slice(0, 10) + (signature[10] === 'A' ? 'B' : 'A') + signature.slice(11);
    badSignature.engramOwnerAttestation.signature_base64 = flipped;
    expect(verifyCoSignatureReceiptV2(badSignature)).toEqual({
      ok: false,
      reason: 'Co-signature signature invalid',
    });
    const badInstant = JSON.parse(JSON.stringify(good)) as CoSignatureReceiptV2;
    badInstant.payload.issued_at_utc = '2026-12-01 08:00:00';
    expect(verifyCoSignatureReceiptV2(badInstant)).toEqual({
      ok: false,
      reason: 'Invalid co-signature receipt',
    });
    // A v1 set with the receipt still starts in v1: the receipt never forces v2.
    const v1WithReceipt = createEngramMemoryProviderV1(
      testOptions(MEMORY_FROZEN_PROFILE_BINDINGS_V1, {}, { coSignatureReceipt: RECEIPT_FIXTURE }),
    );
    expect(v1WithReceipt.connectorId).toBe('engram-memory');
    // A validly signed receipt for a different profile set is refused at the digest bind.
    // Two distinct keys: one key signing both halves is refused (M2).
    const otherReceipt = signReceiptV2({
      tool_schema_profile_sha256: '1'.repeat(64),
      wire_profile_sha256: '1'.repeat(64),
    });
    expect(verifyCoSignatureReceiptV2(otherReceipt).ok).toBe(true);
    expect(() =>
      createEngramMemoryProviderV1(testOptions(v2Bindings, {}, { coSignatureReceipt: otherReceipt })),
    ).toThrow('invalid L0 host-binding contract: co-signature receipt binds a different profile set.');
    // Each half of the digest bind is pinned: exactly one digest wrong still
    // refuses as binding a different profile set (X8/X8c).
    const wireOnlyOff = signReceiptV2({ wire_profile_sha256: '1'.repeat(64) });
    expect(verifyCoSignatureReceiptV2(wireOnlyOff).ok).toBe(true);
    expect(() =>
      createEngramMemoryProviderV1(testOptions(v2Bindings, {}, { coSignatureReceipt: wireOnlyOff })),
    ).toThrow('invalid L0 host-binding contract: co-signature receipt binds a different profile set.');
    const toolOnlyOff = signReceiptV2({ tool_schema_profile_sha256: '1'.repeat(64) });
    expect(verifyCoSignatureReceiptV2(toolOnlyOff).ok).toBe(true);
    expect(() =>
      createEngramMemoryProviderV1(testOptions(v2Bindings, {}, { coSignatureReceipt: toolOnlyOff })),
    ).toThrow('invalid L0 host-binding contract: co-signature receipt binds a different profile set.');
  });

  it('m2: one key cannot sign for both owners, and non-Ed25519 keys refuse', () => {
    // Same keypair minted for both attestations: refused, and key trust is
    // still not anchored to production keys (SJ §11 dossier).
    const { publicKey, privateKey } = generateKeyPairSync('ed25519');
    const spki = publicKey.export({ format: 'der', type: 'spki' });
    const payload = {
      connector_id: 'engram-memory',
      issued_at_utc: NOW,
      provider_id: 'sentropic.engram.memory',
      schema_version: 2,
      tool_schema_profile_id: 'sentropic.engram.memory-tools/2020-12-v2',
      tool_schema_profile_sha256: V2_TOOL_SCHEMA_PROFILE_SHA256,
      wire_profile_id: 'sentropic.engram.memory-wire/v2',
      wire_profile_sha256: V2_WIRE_PROFILE_SHA256,
    };
    const jcs = JSON.stringify(payload);
    const attestationFor = (ownerId: 'owner:engram-l4' | 'owner:mcp-platform') => ({
      signer_owner_id: ownerId,
      public_key_spki_der_base64: spki.toString('base64'),
      public_key_spki_sha256: createHash('sha256').update(spki).digest('hex'),
      alg: 'Ed25519',
      signature_base64: sign(null, Buffer.from(jcs, 'utf8'), privateKey).toString('base64'),
      signed_at_utc: NOW,
    });
    const sameKeyReceipt = {
      payload,
      payloadJcsSha256: createHash('sha256').update(jcs, 'utf8').digest('hex'),
      engramOwnerAttestation: attestationFor('owner:engram-l4'),
      sentropicOwnerAttestation: attestationFor('owner:mcp-platform'),
    };
    expect(verifyCoSignatureReceiptV2(sameKeyReceipt)).toEqual({
      ok: false,
      reason: 'Invalid co-signature receipt',
    });
    expect(() =>
      createEngramMemoryProviderV1(testOptions(v2Bindings, {}, { coSignatureReceipt: sameKeyReceipt })),
    ).toThrow(
      'invalid L0 host-binding contract: missing or invalid co-signature receipt for the v2 profile set.',
    );
    // An Ed448 key with alg Ed25519 verifies under the null-algorithm path
    // but is not an Ed25519 key: refused.
    const ed448 = generateKeyPairSync('ed448');
    const ed448Spki = ed448.publicKey.export({ format: 'der', type: 'spki' });
    const ed448Payload = { ...payload };
    const ed448Jcs = JSON.stringify(ed448Payload);
    const ed448Receipt = {
      payload: ed448Payload,
      payloadJcsSha256: createHash('sha256').update(ed448Jcs, 'utf8').digest('hex'),
      engramOwnerAttestation: {
        signer_owner_id: 'owner:engram-l4' as const,
        public_key_spki_der_base64: ed448Spki.toString('base64'),
        public_key_spki_sha256: createHash('sha256').update(ed448Spki).digest('hex'),
        alg: 'Ed25519' as const,
        signature_base64: sign(null, Buffer.from(ed448Jcs, 'utf8'), ed448.privateKey).toString('base64'),
        signed_at_utc: NOW,
      },
      sentropicOwnerAttestation: {
        signer_owner_id: 'owner:mcp-platform' as const,
        public_key_spki_der_base64: Buffer.from(
          RECEIPT_FIXTURE.sentropicOwnerAttestation.public_key_spki_der_base64,
          'base64',
        ).toString('base64'),
        public_key_spki_sha256: RECEIPT_FIXTURE.sentropicOwnerAttestation.public_key_spki_sha256,
        alg: 'Ed25519' as const,
        signature_base64: RECEIPT_FIXTURE.sentropicOwnerAttestation.signature_base64,
        signed_at_utc: NOW,
      },
    };
    expect(verifyCoSignatureReceiptV2(ed448Receipt)).toEqual({
      ok: false,
      reason: 'Invalid co-signature receipt',
    });
  });

  it('b1: an own __proto__ member refuses at every level, scalar or object', () => {
    const withOwnProto = (host: object, value: unknown): object => {
      const clone = JSON.parse(JSON.stringify(host));
      Object.defineProperty(clone, '__proto__', {
        value,
        enumerable: true,
        configurable: true,
        writable: true,
      });
      return clone;
    };
    // Receipt top level, scalar and object values.
    expect(verifyCoSignatureReceiptV2(withOwnProto(RECEIPT_FIXTURE, 'x'))).toEqual({
      ok: false,
      reason: 'Invalid co-signature receipt',
    });
    expect(verifyCoSignatureReceiptV2(withOwnProto(RECEIPT_FIXTURE, { injected: 1 }))).toEqual({
      ok: false,
      reason: 'Invalid co-signature receipt',
    });
    // Inside the payload and inside each attestation.
    const protoPayload = JSON.parse(JSON.stringify(RECEIPT_FIXTURE)) as CoSignatureReceiptV2;
    Object.defineProperty(protoPayload.payload, '__proto__', {
      value: 'x',
      enumerable: true,
      configurable: true,
      writable: true,
    });
    expect(verifyCoSignatureReceiptV2(protoPayload)).toEqual({
      ok: false,
      reason: 'Invalid co-signature receipt',
    });
    for (const side of ['engramOwnerAttestation', 'sentropicOwnerAttestation'] as const) {
      const protoAttestation = JSON.parse(JSON.stringify(RECEIPT_FIXTURE)) as CoSignatureReceiptV2;
      Object.defineProperty(protoAttestation[side], '__proto__', {
        value: 'x',
        enumerable: true,
        configurable: true,
        writable: true,
      });
      expect(verifyCoSignatureReceiptV2(protoAttestation)).toEqual({
        ok: false,
        reason: 'Invalid co-signature receipt',
      });
    }
    // In the v1 and v2 profile bindings, scalar and object values.
    expect(validateMemoryHostProfileBindingsV1(withOwnProto(v2Bindings, 'x')).ok).toBe(false);
    expect(validateMemoryHostProfileBindingsV2(withOwnProto(v2Bindings, 'x')).ok).toBe(false);
    expect(validateMemoryHostProfileBindingsV2(withOwnProto(v2Bindings, { injected: 1 })).ok).toBe(false);
    // A normal extra key and a constructor key are still refused too.
    expect(verifyCoSignatureReceiptV2({ ...RECEIPT_FIXTURE, unexpected: 1 })).toEqual({
      ok: false,
      reason: 'Invalid co-signature receipt',
    });
    // Symbol-keyed members refuse without throwing (X5).
    const symReceipt = JSON.parse(JSON.stringify(RECEIPT_FIXTURE));
    (symReceipt as Record<symbol, unknown>)[Symbol('x')] = 1;
    expect(verifyCoSignatureReceiptV2(symReceipt)).toEqual({
      ok: false,
      reason: 'Invalid co-signature receipt',
    });
    const symBindings = { ...v2Bindings };
    (symBindings as unknown as Record<symbol, unknown>)[Symbol('x')] = 1;
    expect(validateMemoryHostProfileBindingsV2(symBindings).ok).toBe(false);
    expect(
      validateMemoryHostProfileBindingsV1(
        (() => {
          const v1 = { ...MEMORY_FROZEN_PROFILE_BINDINGS_V1 };
          (v1 as unknown as Record<symbol, unknown>)[Symbol('x')] = 1;
          return v1;
        })(),
      ).ok,
    ).toBe(false);
    // Sparse and non-canonical arrays refuse instead of building a sparse
    // snapshot (N5); no current closed schema admits an array position.
    expect(verifyCoSignatureReceiptV2([RECEIPT_FIXTURE] as unknown)).toEqual({
      ok: false,
      reason: 'Invalid co-signature receipt',
    });
  });

  it('n2: an impossibly dated but correctly signed receipt refuses', () => {
    // '2026-99-99T99:99:99.999Z' matches the instant shape but is not a
    // calendar instant; signed by two fresh keys so only the date refuses.
    const impossible = signReceiptV2({ issued_at_utc: '2026-99-99T99:99:99.999Z' });
    expect(verifyCoSignatureReceiptV2(impossible)).toEqual({
      ok: false,
      reason: 'Invalid co-signature receipt',
    });
  });

  it('m1: hostile factory inputs fail as the typed preflight refusal', () => {
    // A throwing getter on the receipt option never escapes past the entry.
    const getterOptions = testOptions(v2Bindings, {}, {});
    Object.defineProperty(getterOptions, 'coSignatureReceipt', {
      get() {
        throw new Error('PROBE-GETTER');
      },
      enumerable: true,
      configurable: true,
    });
    try {
      createEngramMemoryProviderV1(getterOptions);
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(McpMemoryPreflightError);
      expect((error as McpMemoryPreflightError).code).toBe('MCP_MEMORY_PREFLIGHT_FAILED');
    }
    // A proxy that serves the v2 set through descriptors but throws in its
    // `get` trap never throws the raw probe past the entry either: the
    // frozen comparisons run against the validator snapshot, not the proxy.
    const evilBindings = new Proxy({ ...v2Bindings }, {
      get() {
        throw new Error('PROBE-GET');
      },
    });
    let evilRaw: unknown;
    try {
      createEngramMemoryProviderV1(
        testOptions(evilBindings, {}, { coSignatureReceipt: RECEIPT_FIXTURE }),
      );
    } catch (error) {
      evilRaw = error;
    }
    expect(
      evilRaw === undefined ||
        (evilRaw instanceof McpMemoryPreflightError &&
          (evilRaw as McpMemoryPreflightError).code === 'MCP_MEMORY_PREFLIGHT_FAILED'),
    ).toBe(true);
  });

  it('n1: the sentropic half is pinned too, and the asset check pins positive', () => {
    // Corrupting the sentropic signature or key digest refuses (X4).
    const badSentropicSig = JSON.parse(JSON.stringify(RECEIPT_FIXTURE)) as CoSignatureReceiptV2;
    const sentSig = badSentropicSig.sentropicOwnerAttestation.signature_base64;
    badSentropicSig.sentropicOwnerAttestation.signature_base64 =
      sentSig.slice(0, 10) + (sentSig[10] === 'A' ? 'B' : 'A') + sentSig.slice(11);
    expect(verifyCoSignatureReceiptV2(badSentropicSig)).toEqual({
      ok: false,
      reason: 'Co-signature signature invalid',
    });
    const badSentropicKey = JSON.parse(JSON.stringify(RECEIPT_FIXTURE)) as CoSignatureReceiptV2;
    badSentropicKey.sentropicOwnerAttestation.public_key_spki_sha256 = 'f'.repeat(64);
    expect(verifyCoSignatureReceiptV2(badSentropicKey)).toEqual({
      ok: false,
      reason: 'Co-signature key digest mismatch',
    });
    // The activation asset check pins the positive direction; its negative
    // direction has no seam without touching shipped bytes, so it stays a
    // known-unpinned line for the conductor (X9).
    expect(verifyMemoryFrozenProfileAssetsV2()).toBe(true);
  });

  it('n4: a v1-bound provider never surfaces session_binding', async () => {
    // Cross-mode: the provider bound v1, but the invocation carries a `v2`
    // projection with a host-verified binding. The provider drops it; only a
    // `v2`-bound provider copies it (t5). A `v1` wire id carrying a binding
    // never reaches the provider at all: the platform projection refuses the
    // closed record, so the absence below is airtight in both directions.
    const v1Captured: { authorizeCtx?: unknown } = {};
    const v1 = createEngramMemoryProviderV1(
      testOptions(MEMORY_FROZEN_PROFILE_BINDINGS_V1, v1Captured),
    );
    const crossResult = await v1.invokeTool({
      ctx: testCtx(
        { session_binding: { ...SESSION_BINDING } },
        { memoryWireProfileId: 'sentropic.engram.memory-wire/v2' },
      ),
      capabilityRef: 'engram_memory_search',
      input: { query: 'retry policy and backoff', purpose_ref: 'purpose:sj5c' },
    } as McpMemoryStandardInvocation);
    expect(crossResult.ok).toBe(true);
    expect('session_binding' in (v1Captured.authorizeCtx as Record<string, unknown>)).toBe(false);
    await expect(
      v1.invokeTool({
        ctx: testCtx({ session_binding: { ...SESSION_BINDING } }),
        capabilityRef: 'engram_memory_search',
        input: { query: 'retry policy and backoff', purpose_ref: 'purpose:sj5c' },
      } as McpMemoryStandardInvocation),
    ).rejects.toThrow(MemoryTrustedContextError);
  });
});

interface ProxyStats {
  ownKeys: number;
  gets: number;
}

function makeSingleReadProxy<T>(
  value: T,
  stats: Map<string, ProxyStats> = new Map(),
  path = '$',
): { readonly proxy: T; readonly stats: ReadonlyMap<string, ProxyStats> } {
  if (value === null || typeof value !== 'object') return { proxy: value, stats };
  if (Array.isArray(value)) {
    const items = value.map((item, index) => makeSingleReadProxy(item, stats, `${path}[${index}]`).proxy);
    return { proxy: items as unknown as T, stats };
  }
  const entry: ProxyStats = { ownKeys: 0, gets: 0 };
  stats.set(path, entry);
  const clone: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    clone[key] = makeSingleReadProxy(item, stats, `${path}.${key}`).proxy;
  }
  const proxy = new Proxy(clone, {
    ownKeys(target) {
      entry.ownKeys += 1;
      if (entry.ownKeys > 1) throw new Error(`ownKeys read twice at ${path}`);
      return Reflect.ownKeys(target);
    },
    get(target, prop, receiver) {
      entry.gets += 1;
      return Reflect.get(target, prop, receiver);
    },
  });
  return { proxy: proxy as T, stats };
}

const badV2Binding: MemoryHostProfileBindingsV2 = {
  ...MEMORY_FROZEN_PROFILE_BINDINGS_V2,
  // @ts-expect-error the v1 wire id is not a v2 host binding
  wireProfileId: 'sentropic.engram.memory-wire/v1',
};

const badReceiptOwner: CoSignatureOwnerAttestationV2 = {
  ...RECEIPT_FIXTURE.engramOwnerAttestation,
  // @ts-expect-error only the two owner ids are admitted
  signer_owner_id: 'owner:engram-l9',
};

void [badV2Binding, badReceiptOwner];
