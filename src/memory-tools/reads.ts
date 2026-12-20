import type { MemoryExecutionControlV1 } from './execution.js';
import { randomBytes } from 'node:crypto';
import { receiptDigest } from '../../engram-memory/dist/digests.js';
import type { MemoryReadFacetsV1 } from '../../engram-memory/dist/reads.js';
import type { AuthorizationContextV1, ClockPort, MemoryErrorV1 } from '../../engram-memory/dist/contracts/index.js';
import type { SessionContextBindingV1 } from './session-binding.js';
import type { SessionHistorySearchV1 } from './session-history.js';
import type { GetInputV1, ToolResultV1, PublicMemoryErrorCode } from '../mcp/memory/contracts.js';
import { createToolSuccessEnvelope, isValidTrustedAuditId, mapNeutralMemoryErrorToPublic, TrustedContextUnavailableProtocolError } from '../mcp/memory/errors.js';
import { isValidCursor, isValidInstant, isValidOpaqueRef, validateGetInputV1, validateGetOutputV1 } from '../mcp/memory/schemas.js';
import { runSteps } from './read-steps.js';
import { IDENTITY_REFS as refs, jsonSize as size } from './search-pages.js';
import { searchEntry, type SearchFacadeV1, type SearchResultV1, type SearchStep } from './search-pipeline.js';

type ReadTool = 'engram_memory_search' | 'engram_memory_get';
export interface MemoryReadInvocationV1 {
  auditId: string;
  authorization: AuthorizationContextV1;
  scope_ref: string;
  store_id: string;
  principal_namespace: string;
  principal_id: string;
  tenant_id: string;
  connector_instance_id: string;
  agent_id: string;
  session_id: string;
  generation: string;
  policy_id: string;
  policy_version: string;
  authorization_epoch: string;
  deadline_at: string;
  /**
   * SJ-5c: the host-verified session binding of the `v2` projection, copied
   * by the provider. Absent when the projection carries none.
   */
  readonly session_binding?: SessionContextBindingV1;
}
export interface MemoryReadPageStateV1 {
  readonly binding_digest: string;
  readonly internal_engine_cursor: string;
  readonly selected_profile: string;
  readonly profile_version: string;
  readonly valid_as_of: number;
  readonly system_as_of: string;
}
export interface MemoryReadPageStoreV1 {
  issue(state: MemoryReadPageStateV1): Promise<string | undefined>;
  load(handle: string): Promise<MemoryReadPageStateV1 | undefined>;
  dispose(handle: string): Promise<void>;
}
/** Host instantiates and owns this bounded state; no signing secret exists. */
export function createMemoryReadPageStoreV1(options: { clock: ClockPort; ttl_ms: number; max_entries: number }): MemoryReadPageStoreV1 {
  if (!options.clock || !Number.isSafeInteger(options.ttl_ms) || options.ttl_ms < 1 || options.ttl_ms > 300_000 || !Number.isSafeInteger(options.max_entries) || options.max_entries < 1 || options.max_entries > 10_000) throw new Error('Invalid pagination bounds');
  const { clock, ttl_ms, max_entries } = options;
  const entries = new Map<string, { state: MemoryReadPageStateV1; issued: number; expires: number }>();
  const prune = () => {
    const instant = clock.now();
    if (!isValidInstant(instant)) { entries.clear(); throw new Error('Invalid pagination clock'); }
    const now = Date.parse(instant);
    for (const [key, entry] of entries) if (now < entry.issued || now >= entry.expires) entries.delete(key);
    return now;
  };
  return {
    async issue(state) {
      const now = prune();
      if (entries.size >= max_entries) return undefined;
      const handle = `page_${randomBytes(24).toString('hex')}`;
      entries.set(handle, { state: structuredClone(state), issued: now, expires: now + ttl_ms });
      return handle;
    },
    async load(handle) { prune(); const entry = entries.get(handle); return entry ? structuredClone(entry.state) : undefined; },
    async dispose(handle) { entries.delete(handle); },
  };
}
export interface MemoryReadHostV1 {
  clock: ClockPort;
  /** Verifies out-of-band identity, authoritative tenant, session and selection. */
  authenticate(context: MemoryReadInvocationV1, tool: ReadTool): Promise<boolean>;
  /** Independent per-tool invocation authorization, including exact scope/purpose. */
  authorize(context: MemoryReadInvocationV1, tool: ReadTool, purpose_ref: string): Promise<boolean>;
  /** Fresh policy/epoch/eligibility admission for every handle continuation. */
  authorizeContinuation(state: MemoryReadPageStateV1, context: MemoryReadInvocationV1): Promise<boolean>;
  pages: MemoryReadPageStoreV1;
}

/** M13 option B: explicit in-process operations, no listener, broker or activation. */
/** SJ-5b: `v2` validates the `v2` search input; `history` is the journal facet of `session_context: "history"`. */
export function createMemoryReadToolsV1(options: { facets: MemoryReadFacetsV1; host: MemoryReadHostV1; v2?: { history?: SessionHistorySearchV1 } }) {
  const { facets, host, v2 } = options;
  const executions = new WeakMap<MemoryReadInvocationV1, MemoryExecutionControlV1>();
  function trusted(input: MemoryReadInvocationV1): MemoryReadInvocationV1 {
    let ctx: MemoryReadInvocationV1;
    try { ctx = structuredClone(input); } catch { throw new TrustedContextUnavailableProtocolError(); }
    if (!ctx || !isValidTrustedAuditId(ctx.auditId) || refs.some(k => !isValidOpaqueRef(ctx[k])) || !isValidCursor(ctx.generation) || !isValidCursor(ctx.authorization_epoch) || !isValidInstant(ctx.deadline_at)
      || !ctx.authorization || typeof ctx.authorization.credential !== 'string' || Object.keys(ctx.authorization).some(k => !['credential', 'context_ref'].includes(k))
      || (ctx.authorization.context_ref !== undefined && !isValidOpaqueRef(ctx.authorization.context_ref))) throw new TrustedContextUnavailableProtocolError();
    return ctx;
  }
  async function context(input: MemoryReadInvocationV1, tool: ReadTool, execution: MemoryExecutionControlV1): Promise<MemoryReadInvocationV1> {
    const ctx = trusted(input);
    try {
      if (await host.authenticate(structuredClone(ctx), tool) !== true) throw new TrustedContextUnavailableProtocolError();
    } catch { throw new TrustedContextUnavailableProtocolError(); }
    executions.set(ctx, execution);
    return ctx;
  }
  const failure = (tool: ReadTool, ctx: MemoryReadInvocationV1, code: PublicMemoryErrorCode) => mapNeutralMemoryErrorToPublic({ tool, auditId: ctx.auditId, code, invocationAuthorized: false }).structuredContent;
  const neutralFailure = (tool: ReadTool, ctx: MemoryReadInvocationV1, error: MemoryErrorV1) =>
    mapNeutralMemoryErrorToPublic({ tool, auditId: ctx.auditId, error, targetAuthorized: tool === 'engram_memory_get' && facets.isTargetAuthorizedError?.(error) === true }).structuredContent;
  function check(ctx: MemoryReadInvocationV1): PublicMemoryErrorCode | undefined {
    if (executions.get(ctx)?.signal?.aborted) return 'CANCELLED';
    const now = host.clock.now();
    if (!isValidInstant(now)) return 'STORE_UNAVAILABLE';
    if (Date.parse(ctx.deadline_at) - Date.parse(now) <= 0) return 'DEADLINE_EXCEEDED';
    return entry(ctx, now);
  }
  function entry(ctx: MemoryReadInvocationV1, now: string): PublicMemoryErrorCode | undefined {
    if (Date.parse(ctx.deadline_at) - Date.parse(now) > 30_000) return 'INVALID_SCHEMA';
    if (ctx.scope_ref !== facets.scope_ref || ctx.store_id !== facets.store_id) return 'UNAUTHORIZED';
    if (facets.recallPort?.version !== 3 || typeof facets.recallPort.recall !== 'function' || facets.readPort?.version !== 1 || typeof facets.readPort.readCurrent !== 'function') return 'CAPABILITY_UNAVAILABLE';
    return undefined;
  }
  function envelope<T>(tool: ReadTool, ctx: MemoryReadInvocationV1, value: T, limit: number): ToolResultV1<T> {
    const result = createToolSuccessEnvelope(value, ctx.auditId);
    if (size(result.structuredContent) > limit || size(result) > 2_097_152) return failure(tool, ctx, 'RESULT_TOO_LARGE');
    return result.structuredContent;
  }
  const facade: SearchFacadeV1 = { facets, host, ...(v2 ? { v2 } : {}), trusted, entry, failure: (ctx, code) => failure('engram_memory_search', ctx, code), neutralFailure: (ctx, error) => neutralFailure('engram_memory_search', ctx, error), envelope: (ctx, value, limit) => envelope('engram_memory_search', ctx, value, limit) };
  /** SJ-5b: runs `chain(enter)` (the provider prepends its prefix); a handle not published by an accepted success is disposed once, outside the runner. */
  async function runSearch(input: unknown, execution: MemoryExecutionControlV1, chain: (enter: (ctx: MemoryReadInvocationV1) => SearchStep) => SearchStep): Promise<SearchResultV1> {
    const handles = new Set<unknown>();
    let result: SearchResultV1 | undefined;
    try { return (result = await runSteps(chain(searchEntry(facade, input, execution, handles)))); }
    finally { if (result?.ok !== true) for (const handle of handles) { try { await host.pages.dispose(handle as string); } catch { /* expires under the host's finite lifetime */ } } }
  }
  const search = (input: unknown, invocation: MemoryReadInvocationV1, execution: MemoryExecutionControlV1 = {}) => runSearch(input, execution, enter => enter(invocation));
  async function get(input: unknown, invocation: MemoryReadInvocationV1, execution: MemoryExecutionControlV1 = {}): Promise<ToolResultV1<import('../../engram-memory/dist/contracts/index.js').MemoryReadPacketV1>> {
    const ctx = await context(invocation, 'engram_memory_get', execution);
    const tool = 'engram_memory_get';
    try {
      const checked = validateGetInputV1(input);
      if (!checked.ok) return failure(tool, ctx, 'INVALID_SCHEMA');
      const arg: GetInputV1 = checked.value;
      const error = check(ctx);
      if (error) return failure(tool, ctx, error);
      let getAuthorized = false;
      try {
        getAuthorized = await host.authorize(structuredClone(ctx), tool, arg.purpose_ref) === true;
      } catch {
        return failure(tool, ctx, 'STORE_UNAVAILABLE');
      }
      if (execution.signal?.aborted) return failure(tool, ctx, 'CANCELLED');
      if (!getAuthorized) return failure(tool, ctx, 'UNAUTHORIZED');
      const result = await facets.readPort.readCurrent({ ...arg, authorization: ctx.authorization, max_packet_bytes: arg.max_packet_bytes ?? 65536, deadline_at: ctx.deadline_at });
      if (!result.ok) return neutralFailure(tool, ctx, result.error);
      if (!validateGetOutputV1(result.value).ok) return failure(tool, ctx, 'STORE_UNAVAILABLE');
      const finalError = check(ctx);
      if (finalError) return failure(tool, ctx, finalError);
      if (await host.authenticate(structuredClone(ctx), tool) !== true || await host.authorize(structuredClone(ctx), tool, arg.purpose_ref) !== true) return failure(tool, ctx, 'UNAUTHORIZED');
      const final = await facets.readPort.readCurrent({ ...arg, authorization: ctx.authorization, max_packet_bytes: arg.max_packet_bytes ?? 65536, deadline_at: ctx.deadline_at });
      if (!final.ok) return neutralFailure(tool, ctx, final.error);
      if (!validateGetOutputV1(final.value).ok) return failure(tool, ctx, 'STORE_UNAVAILABLE');
      if (execution.signal?.aborted) return failure(tool, ctx, 'CANCELLED');
      return envelope(tool, ctx, final.value, arg.max_packet_bytes ?? 65536);
    } catch { return failure(tool, ctx, 'STORE_UNAVAILABLE'); }
  }
  return { search, get, runSearch };
}
