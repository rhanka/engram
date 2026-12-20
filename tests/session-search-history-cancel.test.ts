import { describe, expect, it } from 'vitest';
import { MemoryTrustedContextError } from '@sentropic/mcp-platform/memory';
import { TrustedContextUnavailableProtocolError } from '../src/mcp/memory/errors.js';
import { invocation, LATER, PACKET, pagedCursor, ports, provider, type Misbehave, type Mode } from './helpers/search-cancel-fixture.js';

// Oracle: .tmp design note "SJ-5b search cancellation", Search contract and
// Test matrix. Past the precedence gates, a stop (abort, clock, deadline)
// beats every port outcome, no port starts after it, and the runner waits for
// settlement; a handle issued and not published is disposed exactly once.
const PLAIN = ['authenticate#1', 'authorize#1', 'load#1', 'authorizeContinuation#1', 'recall#1', 'issue#1', 'authenticate#2', 'authorize#2', 'authorizeContinuation#2', 'recall#2'];
const HISTORY = ['authenticate#1', 'authorize#1', 'recall#1', 'journalEnabled#1', 'readHistory#1', 'authenticate#2', 'authorize#2', 'recall#2'];
const code = (r: any) => (r.ok ? 'ok' : r.error.code);

/** One traced facade search: plain continues a page from a handle; history asks `session_context: "history"`. */
async function run(kind: 'plain' | 'history', m: Misbehave = {}, over: Record<string, unknown> = {}) {
  const armed: Misbehave = {}, p = ports(armed); // armed after the first page, so the misbehaviour hits the traced call only
  const cursor = kind === 'plain' ? await pagedCursor(p) : undefined;
  Object.assign(armed, m);
  const input = kind === 'plain' ? { query: 'retry', purpose_ref: 'purpose:c', limit: 1, page_cursor: cursor, ...over } : { query: 'retry', purpose_ref: 'purpose:c', session_context: 'history', ...over };
  let result: any;
  try { result = await p.tools.search(input, invocation(), { signal: p.controller.signal }); } catch (error) { result = error; }
  return { ...p, result };
}

describe('tests/session-search-history-cancel.test.ts', () => {
  it.each([['plain', PLAIN], ['history', HISTORY]] as const)('the uncancelled %s search reaches every port in order and publishes its handle', async (kind, order) => {
    const { result, trace, disposed } = await run(kind);
    expect([code(result), trace, disposed]).toEqual(['ok', order, []]);
    if (kind === 'history') expect(result.output.value.history_matches).toEqual([expect.objectContaining({ event_record_id: 'event_c1', disclosure: 'text' })]);
  });

  const rows = [...PLAIN.map(at => ['plain', at] as const), ...HISTORY.map(at => ['history', at] as const)];
  it.each(rows)('%s search, port %s: abort during or after it, expiry and rejection all end the chain at that port', async (kind, at) => {
    const handle = kind === 'plain' && PLAIN.indexOf(at) >= PLAIN.indexOf('issue#1') ? 1 : 0;
    const expected: Record<Mode, string> = { during: 'CANCELLED', after: 'CANCELLED', unsettled: 'CANCELLED', expire: 'DEADLINE_EXCEEDED', reject: 'STORE_UNAVAILABLE', value: '' };
    for (const mode of ['during', 'after', 'expire', 'reject', ...(at === 'recall#1' ? ['unsettled'] : [])] as Mode[]) {
      const { result, trace, disposed } = await run(kind, { at, mode });
      const initial = at === 'authenticate#1' && mode === 'reject';
      expect([mode, initial ? result instanceof TrustedContextUnavailableProtocolError : code(result), trace.at(-1)]).toEqual([mode, initial ? true : expected[mode], at]);
      expect([mode, disposed.length]).toEqual([mode, at === 'issue#1' && mode === 'reject' ? 0 : handle]);
    }
  });

  it('refusals and denials of each port keep main\'s codes; a caller stop beats them', async () => {
    const value = async (kind: 'plain' | 'history', at: string, v: unknown, abort = false) => code((await run(kind, { at, mode: 'value', value: v, abort })).result);
    for (const [at, v, denied] of [['authorize#1', false, 'UNAUTHORIZED'], ['authenticate#2', false, 'UNAUTHORIZED'], ['authorize#2', false, 'UNAUTHORIZED'], ['load#1', undefined, 'STALE_PAGE'], ['authorizeContinuation#1', false, 'STALE_PAGE'], ['authorizeContinuation#2', false, 'STALE_PAGE']] as const) {
      expect([at, await value('plain', at, v), await value('plain', at, v, true)]).toEqual([at, denied, 'CANCELLED']);
    }
    expect(await value('plain', 'issue#1', undefined, true)).toBe('CANCELLED');
    const failed = { ok: false, error: { operation: 'recall_current', code: 'STORE_UNAVAILABLE', message: 'x', retryable: false } };
    expect(await value('history', 'recall#1', failed)).toBe('STORE_UNAVAILABLE');
    expect(await value('history', 'recall#2', { ...failed, error: { ...failed.error, code: 'CANCELLED' } })).toBe('CANCELLED'); // neutral CANCELLED, no caller abort
    const abortedFailure = await run('history', { at: 'recall#1', mode: 'during' }, {});
    expect(code(abortedFailure.result)).toBe('CANCELLED');
    expect(await value('plain', 'issue#1', undefined)).toBe('RATE_LIMITED');
    const malformed = await run('plain', { at: 'issue#1', mode: 'value', value: 'bad' });
    expect([code(malformed.result), malformed.disposed]).toEqual(['STORE_UNAVAILABLE', ['bad']]);
    const moved = await run('plain', { at: 'recall#2', mode: 'value', value: { ...PACKET, value: { ...PACKET.value, rank_receipt: { ...PACKET.value.rank_receipt, snapshot_digest: `sha256:${'b'.repeat(64)}` } } } });
    expect([code(moved.result), moved.disposed.length]).toEqual(['STALE_PAGE', 1]);
    const receipts = Array.from({ length: 80 }, () => `sha256:${'c'.repeat(64)}`);
    const big = ports({ at: 'recall#2', mode: 'value', value: { ...PACKET, value: { ...PACKET.value, rank_receipt: { ...PACKET.value.rank_receipt, projection_receipt_digests: receipts } } } });
    expect(code(await big.tools.search({ query: 'retry', purpose_ref: 'purpose:c', limit: 1, max_packet_bytes: 4096 }, invocation()))).toBe('RESULT_TOO_LARGE');
    expect([big.trace.includes('issue#1'), big.disposed.length]).toEqual([true, 1]);
  });

  it('journal opt-out keeps ordinary recall with no history; opt-out then abort, or a rejected opt-in, starts no journal read', async () => {
    const off = await run('history', { at: 'journalEnabled#1', mode: 'value', value: 'yes' });
    expect([code(off.result), off.result.output.value.history_matches, off.trace.includes('readHistory#1')]).toEqual(['ok', undefined, false]);
    expect(off.result.output.value.records).toEqual([]);
    const plain = await run('plain');
    expect(plain.trace.some(label => label.startsWith('journalEnabled') || label.startsWith('readHistory'))).toBe(false);
    for (const mode of ['after', 'reject'] as Mode[]) expect((await run('history', { at: 'journalEnabled#1', mode })).trace.at(-1)).toBe('journalEnabled#1');
  });

  it('schema precedes the stop; a valid pre-aborted search is CANCELLED before the entry checks; the stop clock fails closed after abort', async () => {
    const pre = async (input: Record<string, unknown>, m: Misbehave = {}, ctx = invocation()) => {
      const p = ports(m); p.controller.abort();
      return [code(await p.tools.search(input, ctx, { signal: p.controller.signal })), p.trace];
    };
    expect(await pre({ query: 'retry' })).toEqual(['INVALID_SCHEMA', ['authenticate#1']]);
    expect(await pre({ query: 'retry', purpose_ref: 'purpose:c', session_context: 'history', page_cursor: 'page_x' })).toEqual(['INVALID_SCHEMA', ['authenticate#1']]);
    expect(await pre({ query: 'retry', purpose_ref: 'purpose:c' }, { scope: 'scope:other' })).toEqual(['CANCELLED', ['authenticate#1']]);
    expect(await pre({ query: 'retry', purpose_ref: 'purpose:c', session_context: 'history' }, {}, invocation({ session_binding: undefined }))).toEqual(['CANCELLED', ['authenticate#1']]);
    for (const now of [() => { throw new Error('clock down'); }, 'not-an-instant']) {
      const p = ports(); p.state.now = now;
      expect(code(await p.tools.search({ query: 'retry', purpose_ref: 'purpose:c' }, invocation(), { signal: p.controller.signal }))).toBe('STORE_UNAVAILABLE');
      p.controller.abort(); p.trace.length = 0;
      expect(code(await p.tools.search({ query: 'retry', purpose_ref: 'purpose:c' }, invocation(), { signal: p.controller.signal }))).toBe('CANCELLED');
    }
    const late = ports(); late.state.now = LATER; late.controller.abort();
    expect(code(await late.tools.search({ query: 'retry', purpose_ref: 'purpose:c' }, invocation(), { signal: late.controller.signal }))).toBe('CANCELLED');
  });

  it('across the seam: provider host auth, access, then facade auth; refusals win over abort and expiry; a valid pre-abort starts no facade port', async () => {
    const input = { query: 'retry', purpose_ref: 'purpose:c' };
    const live = provider();
    expect([code(await live.search(input)), live.trace.slice(0, 4)]).toEqual(['ok', ['authenticate#1', 'access', 'authenticate#2', 'authorize#1']]);
    const aborted = (m: Misbehave = {}, access?: () => unknown) => { const p = provider(m, access); p.controller.abort(); return p; };
    const refused = aborted({ at: 'authenticate#1', mode: 'value', value: false });
    await expect(refused.search(input)).rejects.toBeInstanceOf(MemoryTrustedContextError);
    const mandate = { mandateId: 'm', instance: 'agent:c', scope: 'scope:c', rights: ['memory:read'], envelopeDigest: `sha256:${'a'.repeat(64)}`, signatures: [{ by: 'b', alg: 'a', value: 'v' }], expiresAt: '2026-12-01T08:00:01.000Z' };
    const denials = [() => ({ hasMemoryIdentity: false }), () => { throw new Error('down'); }, () => ({ hasMemoryIdentity: true, workspaceScopeRef: 'scope:other' }), () => ({ hasMemoryIdentity: true, workspaceScopeRef: 'scope:other', verifiedMandate: mandate })];
    for (const access of denials) {
      const p = aborted({ at: 'authenticate#1', mode: 'expire' }, access); // expired mandate and deadline, aborted: still UNAUTHORIZED
      expect([code(await p.search(input)), p.trace]).toEqual(['UNAUTHORIZED', ['authenticate#1', 'access']]);
    }
    const p = aborted();
    expect([code(await p.search({ query: 'retry' })), code(await p.search(input)), p.trace.filter(l => l !== 'access')]).toEqual(['INVALID_SCHEMA', 'CANCELLED', ['authenticate#1', 'authenticate#2']]);
    const expired = provider({ at: 'authenticate#1', mode: 'expire' });
    expect([code(await expired.search(input)), expired.trace]).toEqual(['DEADLINE_EXCEEDED', ['authenticate#1', 'access']]);
    const late = provider({ at: 'authenticate#2', mode: 'after' });
    expect([code(await late.search(input)), late.trace.at(-1)]).toEqual(['CANCELLED', 'authenticate#2']);
  });
});
