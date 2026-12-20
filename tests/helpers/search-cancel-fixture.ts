// SJ-5b design note, test matrix: every search port is traced as `name#n`; the
// port named `at` misbehaves by `mode`. Modes: `reject`; `during` (abort while
// pending); `after` (abort between settlement and resumption); `unsettled`
// (abort, then settle later); `expire` (the fake clock passes the deadline);
// `value` (resolve with `value`, after aborting when `abort`). The stub ports keep pinned recall and pages consistent.
import { createMemoryReadPageStoreV1, createMemoryReadToolsV1 } from '../../src/memory-tools/reads.js';
import { createSessionHistorySearchV1 } from '../../src/memory-tools/session-history.js';
import { createEngramMemoryProviderV1, createManifestMemoryDispatchPlanV1 } from '../../src/mcp-memory/provider.js';
import { MEMORY_FROZEN_PROFILE_BINDINGS_V1 } from '../../src/mcp-memory/profiles.js';
import { validBindings } from '../fixtures/memory-mcp-sol-rules.js';

export const NOW = '2026-12-01T08:00:00.000Z', DEADLINE = '2026-12-01T08:00:16.000Z', LATER = '2026-12-01T08:00:20.000Z';
export type Mode = 'reject' | 'during' | 'after' | 'unsettled' | 'expire' | 'value';
export type Misbehave = { at?: string; mode?: Mode; value?: unknown; abort?: boolean; scope?: string };
const D = `sha256:${'a'.repeat(64)}`, WT = `wt:${'a'.repeat(64)}`, ME = 'sess_pseudo:0001';
const RANK = { request_digest: D, authorization_receipt_digest: D, profile: 'offline_lexical_v1', profile_version: 'profile:c', profile_config_digest: D, valid_as_of: 1, system_as_of: '0', snapshot_id: 'snapshot:c', snapshot_digest: D, candidate_count: 0, candidate_ids_digest: D, scoring_formula_ref: 'scoring:c', ordered_ids_digest: D, revalidation_receipt_digest: D, projection_receipt_digests: [], issued_at: NOW, receipt_digest: D };
export const PACKET = { ok: true, value: { records: [], rank_receipt: RANK, next_page_cursor: 'cursor:next', packet_digest: D } };
export const BINDING = { tenant_id: 'tenant:c', workspace_id: 'ws:c', derived_worktree_id: WT, session_pseudo_id: ME, role_ref: 'role:build', mandate_digest: D, reader_is_local: true, reader_model_ref: 'local:model', reader_content_authorized: false };
const EVENT = { tenantId: 'tenant:c', workspaceId: 'ws:c', worktreeId: WT, sessionRef: ME, roleRef: 'role:build', sessionClosed: false, eventRecordId: 'event_c1', locator: 'entry:c1', text: 'the retry limit is five' };
export const invocation = (over: Record<string, unknown> = {}) => ({
  auditId: 'audit:c', authorization: { credential: 'credential:c' }, scope_ref: 'scope:c', store_id: 'store:c', principal_namespace: 'ns:c', principal_id: 'alice', tenant_id: 'tenant:c',
  connector_instance_id: 'connector:c', agent_id: 'agent:c', session_id: 'session:c', generation: '1', policy_id: 'policy:c', policy_version: '1', authorization_epoch: '1', deadline_at: DEADLINE,
  session_binding: BINDING, ...over,
}) as any;

export function ports(m: Misbehave = {}) {
  const controller = new AbortController(), trace: string[] = [], disposed: unknown[] = [], counts: Record<string, number> = {}, state = { now: NOW as unknown };
  const clock = { now: () => (typeof state.now === 'function' ? state.now() : state.now) as string };
  const port = <F extends (...args: any[]) => any>(name: string, impl: F) => (async (...args: any[]) => {
    const label = `${name}#${(counts[name] = (counts[name] ?? 0) + 1)}`;
    trace.push(label);
    if (label !== m.at) return impl(...args);
    if (m.mode === 'reject') throw new Error('port down');
    if (m.mode === 'value') { if (m.abort) controller.abort(); return m.value; }
    if (m.mode === 'expire') state.now = LATER;
    if (m.mode === 'during' || m.mode === 'unsettled') controller.abort();
    if (m.mode === 'unsettled') await new Promise(resolve => setTimeout(resolve, 5));
    const settled = Promise.resolve(impl(...args));
    if (m.mode === 'after') void settled.then(() => controller.abort());
    return settled;
  }) as F;
  const store = createMemoryReadPageStoreV1({ clock: { now: () => NOW }, ttl_ms: 60_000, max_entries: 8 });
  const host = {
    clock, authenticate: port('authenticate', () => true), authorize: port('authorize', () => true), authorizeContinuation: port('authorizeContinuation', () => true),
    pages: { issue: port('issue', (s: any) => store.issue(s)), load: port('load', (h: string) => store.load(h)), dispose: async (h: string) => { disposed.push(h); await store.dispose(h); } },
  };
  const facets = { scope_ref: m.scope ?? 'scope:c', store_id: 'store:c', recallPort: { version: 3 as const, recall: port('recall', () => structuredClone(PACKET)) }, readPort: { version: 1 as const, readCurrent: async () => ({ ok: false, error: { code: 'CAPABILITY_UNAVAILABLE' } }) } } as any;
  const journal = { version: 1 as const, journalEnabled: port('journalEnabled', () => true), readHistory: port('readHistory', () => [EVENT]) };
  const tools = createMemoryReadToolsV1({ facets, host, v2: { history: createSessionHistorySearchV1(journal) } });
  return { tools, host, facets, controller, trace, disposed, counts, state };
}

/** A plain first page with a handle, then the counters reset so the traced call starts at `#1`. */
export async function pagedCursor(p: ReturnType<typeof ports>) {
  const first: any = await p.tools.search({ query: 'retry', purpose_ref: 'purpose:c', limit: 1 }, invocation());
  p.trace.length = 0;
  for (const key of Object.keys(p.counts)) delete p.counts[key];
  return first.output.value.next_page_cursor as string;
}

const providerBinding = {
  issuer: 'issuer:c', sub: 'alice', tid: 'tenant:c', claims: ['sub', 'tid'], claims_provenance_receipt: D, principal_namespace: 'ns:c', principal_id: 'alice', tenant_id: 'tenant:c',
  tenant_membership_receipt: D, tenant_resolution_source: 'authoritative_membership', agent_id: 'agent:c', mcp_client_id: 'client:c', logical_session_ref: 'session:c', transport_attachment_ref: 'attach:c',
  connection_proof_digest: D, publisher_id: 'sentropic.engram.memory', provider_id: 'sentropic.engram.memory', connector_id: 'engram-memory', connector_instance_ref: 'connector:c',
  selected_source_id: 'mcp:engram-memory', store_id: 'store:c', scope_ref: 'scope:c', purpose_ref: 'purpose:c', active_generation: '1', policy_epoch: '1', audit_id: 'audit:c', correlation_ref: 'corr:c',
  deadline_at: DEADLINE, issued_at: NOW, cancellation_ref: 'cancel:c', channel_binding: 'in_process_verified', transport_scopes: ['mcp:tools:invoke'], neutral_credential: 'credential:c',
};
export const providerCtx = (over: Record<string, unknown> = {}) => ({
  requestId: 'req:c', correlationId: 'corr:c', auditId: 'audit:c', surface: 'backend', mcpClient: { clientId: 'client:c', client: 'test' }, session: { mcpSessionId: 'session:c' },
  principal: { sub: 'alice', claims: { sub: 'alice', tid: 'tenant:c' }, scopes: ['mcp:tools:invoke'], tenantRef: 'tenant:c', authTime: NOW }, tenantRef: 'tenant:c', connectorInstanceId: 'connector:c',
  consentRefs: [], grantRefs: [], getSecret: async () => { throw new Error('no secret'); }, connectorConfig: {}, audit: { emit: async () => {} }, logger: {},
  memory: { binding: { ...providerBinding, ...over }, expectedActiveGeneration: '1', expectedPolicyEpoch: '1', now: NOW },
}) as any;

/** A v1 provider over the traced ports; `access` is the traced access boundary port. */
export function provider(m: Misbehave = {}, access: () => unknown = () => ({ hasMemoryIdentity: true, workspaceScopeRef: 'scope:c' })) {
  const p = ports(m), nope = async () => ({ ok: false, error: { code: 'CAPABILITY_UNAVAILABLE' } });
  const writeHost = { clock: p.host.clock, authenticate: async () => true, authorize: async () => true, audit: { append: async () => {} }, confirm: nope, keyCustody: { confirmDestroyed: async () => true }, coverage: { verify: async () => true },
    reservation: { reserveOrLoad: nope, attachConfirmation: nope, claimFencedExecution: nope, reconcileCanonicalOutcome: nope, recordCompletion: nope },
    policy: { capturePolicyVersion: async () => 'p', admissionPolicyVersion: async () => 'p', provenanceDigest: async () => D, nextSourceOrder: async () => 0, retention: { max_retention_days: 30, allow_retain_derivative_rule: false }, reconciliation: { consented_family_refs: [] }, anchorKindRef: 'kind:c' } };
  const adapter = createEngramMemoryProviderV1({
    readFacets: p.facets, writeFacets: { scope_ref: 'scope:c', store_id: 'store:c', engine: { version: 2, capture: nope, requestAdmission: nope, transition: nope } }, readHost: p.host, writeHost,
    policyId: 'policy:c', hostBindings: { ...validBindings, profileBindings: MEMORY_FROZEN_PROFILE_BINDINGS_V1 }, plan: createManifestMemoryDispatchPlanV1(), sourceId: 'mcp:engram-memory', generation: '1',
    accessBoundary: { authenticate: (...args: unknown[]) => { p.trace.push('access'); return (access as any)(...args); }, checkTrackWrite: async () => 'clear' },
  } as any);
  const search = (input: unknown, ctx = providerCtx()) => adapter.invokeTool({ capabilityRef: 'engram_memory_search', input, ctx, signal: p.controller.signal } as any);
  return { ...p, search };
}
