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

function testOptions(
  profileBindings: unknown,
  captured: { authorizeCtx?: unknown },
  extraOptions: Record<string, unknown> = {},
) {
  const clock = { now: () => NOW };
  const recall = async () => ({ ok: true as const, value: { records: [], rank_receipt: {} } });
  const noCap = async () => ({ ok: false as const, error: { code: 'CAPABILITY_UNAVAILABLE' } });
  return {
    readFacets: { scope_ref: 'scope:sj5c', store_id: 'store:sj5c',
      recallPort: { version: 3, recall }, readPort: { version: 1, readCurrent: noCap } },
    writeFacets: { scope_ref: 'scope:sj5c', store_id: 'store:sj5c',
      engine: { version: 2, capture: noCap, requestAdmission: noCap, transition: noCap } },
    readHost: { clock, authenticate: async () => true,
      authorize: async (ctx: unknown) => { captured.authorizeCtx = ctx; return true; },
      authorizeContinuation: async () => true,
      pages: createMemoryReadPageStoreV1({ clock, ttl_ms: 60_000, max_entries: 10 }) },
    writeHost: { clock, authenticate: async () => true, authorize: async () => true,
      reservation: { reserveOrLoad: noCap, attachConfirmation: noCap, claimFencedExecution: noCap,
        reconcileCanonicalOutcome: noCap, recordCompletion: noCap },
      audit: { append: async () => {} },
      policy: { capturePolicyVersion: async () => 'policy:sj5c', admissionPolicyVersion: async () => 'policy:sj5c',
        provenanceDigest: async () => DIGEST, nextSourceOrder: async () => 0,
        retention: { max_retention_days: 30, allow_retain_derivative_rule: false },
        reconciliation: { consented_family_refs: [] }, anchorKindRef: 'kind:sj5c' },
      confirm: noCap, keyCustody: { confirmDestroyed: async () => true }, coverage: { verify: async () => true } },
    policyId: 'policy:sj5c',
    hostBindings: { ...validBindings, profileBindings },
    plan: createManifestMemoryDispatchPlanV1(),
    sourceId: 'mcp:engram-memory',
    generation: '1',
    accessBoundary: { authenticate: async () => ({ hasMemoryIdentity: true, workspaceScopeRef: 'scope:sj5c' }),
      checkTrackWrite: async () => 'clear' as const },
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

});
