/**
 * SJ-5b: the ordered search pipeline of the read facade, as one step chain.
 * Initial auth → schema → stop and entry checks → purpose auth → optional
 * handle load and continuation auth → recall → plain handle issue, or journal
 * opt-in and read → final auth and purpose auth → optional continuation auth →
 * pinned recall and page comparison → history projection, envelope. Past the
 * schema, every step carries the stop check (abort, clock, deadline).
 */
import type { MemoryErrorV1, RecallPacketV3 } from '../../engram-memory/dist/contracts/index.js';
import type { MemoryReadFacetsV1 } from '../../engram-memory/dist/reads.js';
import { receiptDigest } from '../../engram-memory/dist/digests.js';
import type { PublicMemoryErrorCode, SearchInputV2, SearchPageV1, SearchPageV2, ToolResultV1 } from '../mcp/memory/contracts.js';
import { TrustedContextUnavailableProtocolError } from '../mcp/memory/errors.js';
import { isValidOpaqueRef, validateSearchInputV1, validateSearchInputV2, validateSearchOutputV1, validateSearchOutputV2 } from '../mcp/memory/schemas.js';
import type { MemoryExecutionControlV1 } from './execution.js';
import type { MemoryReadHostV1, MemoryReadInvocationV1, MemoryReadPageStateV1 } from './reads.js';
import { stopCode, type Step } from './read-steps.js';
import { keepsPins, PAGE_HANDLE, pageBinding, pageState, recallRequest, samePage } from './search-pages.js';
import type { SessionHistoryEventV1, SessionHistorySearchV1 } from './session-history.js';

export type SearchResultV1 = ToolResultV1<SearchPageV1 | SearchPageV2>;
export type SearchStep = Step<SearchResultV1>;
const tool = 'engram_memory_search';

export interface SearchFacadeV1 {
  readonly facets: MemoryReadFacetsV1;
  readonly host: MemoryReadHostV1;
  readonly v2?: { readonly history?: SessionHistorySearchV1 };
  /** Clone and structural check of the trusted invocation; throws the protocol refusal. */
  trusted(invocation: MemoryReadInvocationV1): MemoryReadInvocationV1;
  /** The `>30_000` ms window, scope/store and facets, from the first stop's clock sample. */
  entry(ctx: MemoryReadInvocationV1, now: string): PublicMemoryErrorCode | undefined;
  failure(ctx: MemoryReadInvocationV1, code: PublicMemoryErrorCode): SearchResultV1;
  neutralFailure(ctx: MemoryReadInvocationV1, error: MemoryErrorV1): SearchResultV1;
  envelope<T>(ctx: MemoryReadInvocationV1, value: T, limit: number): ToolResultV1<T>;
}

/** `enter(invocation)` starts the facade chain; every returned handle is recorded in `handles` before any stop check. */
export function searchEntry(facade: SearchFacadeV1, input: unknown, execution: MemoryExecutionControlV1, handles: Set<unknown>) {
  const { facets, host, v2 } = facade, signal = execution.signal;
  return (invocation: MemoryReadInvocationV1): SearchStep => {
    const ctx = facade.trusted(invocation), clone = () => structuredClone(ctx);
    const stop = () => { const code = stopCode(signal, () => host.clock.now(), ctx.deadline_at); return code && facade.failure(ctx, code); };
    const fail = (code: PublicMemoryErrorCode): SearchStep => ({ done: facade.failure(ctx, code), stop });
    const port = <V>(start: () => Promise<V>, ok: (value: V) => SearchStep): SearchStep => ({ port: start, ok, fail: () => fail('STORE_UNAVAILABLE'), stop });
    const protocol = () => { throw new TrustedContextUnavailableProtocolError(); };

    const checked = () => {
      const result = v2 ? validateSearchInputV2(input) : validateSearchInputV1(input);
      if (!result.ok) return { done: facade.failure(ctx, 'INVALID_SCHEMA') };
      let now = '';
      const first = () => { const code = stopCode(signal, () => (now = host.clock.now()), ctx.deadline_at); return code && facade.failure(ctx, code); };
      return { stop: first, then: () => entered(result.value as SearchInputV2, now), fail: () => fail('STORE_UNAVAILABLE') };
    };
    const entered = (arg: SearchInputV2, now: string): SearchStep => {
      const code = facade.entry(ctx, now), asked = arg.session_context, binding = ctx.session_binding, history = v2?.history;
      if (code) return fail(code);
      // SJ §2.4: no binding, no context; keep/drop belong to SJ-6b.
      if (asked !== undefined && (!binding || binding.tenant_id !== ctx.tenant_id)) return fail('UNAUTHORIZED');
      if (asked !== undefined && (asked !== 'history' || !history)) return fail('CAPABILITY_UNAVAILABLE');
      const limit = arg.limit ?? 10;
      let binding_digest = '';
      const scope = binding && { tenantId: binding.tenant_id, workspaceId: binding.workspace_id };

      const recall = (state?: MemoryReadPageStateV1): SearchStep => {
        const request = recallRequest(ctx, arg, state);
        const issued = (packet: RecallPacketV3) => port(async () => { const handle = await host.pages.issue(pageState(binding_digest, packet)); if (handle !== undefined) handles.add(handle); return handle; },
          handle => (!handle ? fail('RATE_LIMITED') : !PAGE_HANDLE.test(handle) || handle === packet.next_page_cursor ? fail('STORE_UNAVAILABLE') : final(packet, handle)));
        const final = (packet: RecallPacketV3, handle?: string, events?: readonly SessionHistoryEventV1[]): SearchStep => {
          const pinned = () => port(() => facets.recallPort.recall({ ...request, as_of: { valid_time: packet.rank_receipt.valid_as_of, system_cursor: packet.rank_receipt.system_as_of } }), last => {
            if (!last.ok) return { done: facade.neutralFailure(ctx, last.error), stop };
            if (!samePage(packet, last.value)) return fail('STALE_PAGE');
            const history_matches = events && history!.project(binding!, events, arg.query, limit);
            const body = { records: [...last.value.records], rank_receipt: last.value.rank_receipt, ...(handle ? { next_page_cursor: handle } : {}), ...(history_matches ? { history_matches } : {}) };
            const value = { ...body, response_digest: receiptDigest('memory-search-page', body, 'response_digest') };
            if (!(v2 ? validateSearchOutputV2(value) : validateSearchOutputV1(value)).ok) return fail('STORE_UNAVAILABLE');
            return { done: facade.envelope(ctx, value, arg.max_packet_bytes ?? 65536) as SearchResultV1, stop };
          });
          return port(() => host.authenticate(clone(), tool), authenticated => authenticated !== true ? fail('UNAUTHORIZED')
            : port(() => host.authorize(clone(), tool, arg.purpose_ref), authorized => authorized !== true ? fail('UNAUTHORIZED')
              : !state ? pinned() : port(() => host.authorizeContinuation(structuredClone(state), clone()), more => (more === true ? pinned() : fail('STALE_PAGE')))));
        };
        return port(() => facets.recallPort.recall(request), result => {
          if (!result.ok) return { done: facade.neutralFailure(ctx, result.error), stop };
          const packet = result.value;
          if (state && !keepsPins(state, packet)) return fail('STALE_PAGE');
          if (asked !== undefined) {
            return port(() => history!.journalEnabled(scope!), enabled => (enabled !== true ? final(packet)
              : port(() => history!.readHistory(scope!), events => final(packet, undefined, events))));
          }
          return packet.next_page_cursor !== undefined ? issued(packet) : final(packet);
        });
      };
      return port(() => host.authorize(clone(), tool, arg.purpose_ref), authorized => {
        if (authorized !== true) return fail('UNAUTHORIZED');
        binding_digest = pageBinding(ctx, arg);
        const cursor = arg.page_cursor;
        if (cursor === undefined) return recall();
        // Raw neutral cursors are never accepted at this surface.
        if (!PAGE_HANDLE.test(cursor)) return fail('STALE_PAGE');
        return port(() => host.pages.load(cursor), state => (!state || state.binding_digest !== binding_digest || !isValidOpaqueRef(state.internal_engine_cursor) ? fail('STALE_PAGE')
          : port(() => host.authorizeContinuation(structuredClone(state), clone()), more => (more === true ? recall(state) : fail('STALE_PAGE')))));
      });
    };
    // Initial auth precedes the gates: its refusal, rejection or throwing continuation is the protocol refusal.
    return { port: () => host.authenticate(clone(), tool), ok: authenticated => (authenticated === true ? { then: checked, fail: () => fail('STORE_UNAVAILABLE') } : protocol()), fail: protocol };
  };
}
