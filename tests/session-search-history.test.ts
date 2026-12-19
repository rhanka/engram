import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { createMemoryReadFacetsV1 } from '../engram-memory/reads.js';
import { createMemoryReadToolsV1, createMemoryReadPageStoreV1 } from '../src/memory-tools/reads.js';
import { createSessionHistorySearchV1, sessionHistoryEventsFromCommitsV1, type SessionHistoryEventV1, type SessionHistoryJournalV1 } from '../src/memory-tools/session-history.js';
import { buildMemory, NOW, seedAccepted } from './memory-l7-fixture.js';
import { replayClaudeCodeSession } from './helpers/claude-code-replay.js';
import { EXPECTED_PROMPT_1_TEXT, fixtureBytes } from './helpers/claude-code-replay-test-fixtures.js';

// Oracle: SJ §2.4 (history = this session + earlier sessions of the same
// role in the same space; nothing written; another session's match is a
// reference for an unauthorized external reader) and SJ:665 (SJ-5b t1–t5).
const scope = { scope_ref: 'mem:scope', store_id: 'memory:canonical' };
const WT = `wt:${'a'.repeat(64)}`;
const ME = 'sess_pseudo:0001', PAST = 'sess_pseudo:0002', SIBLING = 'sess_pseudo:0003';
// Host lifecycle: PAST has closed; ME and SIBLING (same role, same space) are active.
const LIFECYCLE: Record<string, 'active' | 'closed'> = { [ME]: 'active', [PAST]: 'closed', [SIBLING]: 'active' };
const sha = (text: string) => `sha256:${createHash('sha256').update(text, 'utf8').digest('hex')}`;
const binding = (over: Record<string, unknown> = {}) => ({
  tenant_id: 'tenant:one', workspace_id: 'ws:one', derived_worktree_id: WT, session_pseudo_id: ME,
  role_ref: 'role:build', mandate_digest: sha('mandate'), reader_is_local: false, reader_content_authorized: false, ...over,
});
type Event = Omit<SessionHistoryEventV1, 'sessionClosed'>;
const event = (over: Partial<Event> = {}): Event => ({
  tenantId: 'tenant:one', workspaceId: 'ws:one', worktreeId: WT, sessionRef: PAST, roleRef: 'role:build',
  eventRecordId: 'event_past1', locator: 'entry:past-1', text: 'first line\nthe retry limit is five\nlast line', ...over,
});
/** The journal reads each event's closure from the host lifecycle, never from the event. */
function journal(events: readonly (Event | SessionHistoryEventV1)[], enabled = true): SessionHistoryJournalV1 {
  const read = () => events.map(e => ('sessionClosed' in e ? structuredClone(e) : { ...e, sessionClosed: LIFECYCLE[e.sessionRef] === 'closed' }));
  return { version: 1, journalEnabled: vi.fn(async () => enabled), readHistory: vi.fn(async () => read()) };
}
function invocation(sessionBinding?: Record<string, unknown>) {
  return {
    auditId: 'audit:sj5b', authorization: { credential: 'credential:l7' }, ...scope,
    principal_namespace: 'principal:test', principal_id: 'alice', tenant_id: (sessionBinding?.tenant_id as string) ?? 'tenant:one',
    connector_instance_id: 'connector:one', agent_id: 'agent:one', session_id: 'session:one',
    generation: '1', policy_id: 'policy:one', policy_version: '1', authorization_epoch: '0',
    deadline_at: '2026-08-16T12:35:16.789Z', ...(sessionBinding ? { session_binding: sessionBinding } : {}),
  } as any;
}
/** Every host port is traced in `trace`; `abortAt` aborts the invocation when that port resolves. */
async function setup(history?: SessionHistoryJournalV1, seeds: string[] = [], abortAt?: string) {
  const fixture = buildMemory({ authorizationExpiresAt: '2026-08-16T12:39:56.789Z' });
  for (const text of seeds) await seedAccepted(fixture.memory, text);
  const facets = createMemoryReadFacetsV1(fixture.dependencies, scope), controller = new AbortController(), trace: string[] = [];
  const port = <F extends (...args: any[]) => Promise<any>>(name: string | ((n: number) => string), fn: F, n = 0) => (async (...args: any[]) => {
    const value = await fn(...args), label = typeof name === 'string' ? name : name(n++);
    trace.push(label); if (label === abortAt) controller.abort(); return value;
  }) as F;
  const pages = createMemoryReadPageStoreV1({ clock: { now: () => NOW }, ttl_ms: 60_000, max_entries: 8 });
  const host = { clock: { now: () => NOW }, authenticate: port('authenticate', async () => true), authorize: port('authorize', async () => true), authorizeContinuation: port('authorizeContinuation', async () => true),
    pages: { issue: port('issue', (state: any) => pages.issue(state)), load: port('load', (handle: string) => pages.load(handle)), dispose: (handle: string) => pages.dispose(handle) } };
  const recallPort = { version: 3 as const, recall: port(n => (n % 2 ? 'final' : 'recall'), facets.recallPort.recall) };
  const tools = createMemoryReadToolsV1({ facets: { ...facets, recallPort }, host, v2: history ? { history: { search: port('journal', createSessionHistorySearchV1(history).search) } } : {} });
  return { tools, store: fixture.store, pages, controller, trace };
}
const ask = (query: string, over: Record<string, unknown> = {}) => ({ query, purpose_ref: 'purpose:l7', session_context: 'history', ...over });
const plain = (query: string, over: Record<string, unknown> = {}) => ({ query, purpose_ref: 'purpose:l7', ...over });
async function history(events: readonly (Event | SessionHistoryEventV1)[], query: string, sessionBinding = binding()) {
  const result: any = await (await setup(journal(events))).tools.search(ask(query), invocation(sessionBinding));
  expect(result.ok).toBe(true);
  return result.output.value.history_matches as any[];
}

describe('tests/session-search-history.test.ts', () => {
  it('t1: history finds an exact line of a closed session of the same role and space, with its event record id, locator, lines and digest, and finds one on the recording of row 6', async () => {
    const reader = binding({ reader_is_local: true, reader_model_ref: 'local:model' });
    expect(await history([event()], 'retry limit', reader)).toEqual([{
      event_record_id: 'event_past1', locator: 'entry:past-1', line_start: 2, line_end: 2,
      digest: sha('the retry limit is five'), disclosure: 'text', text: 'the retry limit is five',
    }]);
    // Control: the same line from an active sibling of the same role and space is not history.
    expect(await history([event({ sessionRef: SIBLING, eventRecordId: 'event_sib1' })], 'retry limit', reader)).toEqual([]);
    const run = await replayClaudeCodeSession(fixtureBytes());
    const recorded = run.commits.find((c: any) => c.kind === 'event' && c.turnText) as any;
    const sessions = { [recorded.event.sessionRef]: { roleRef: 'role:build', closed: true } };
    const events = sessionHistoryEventsFromCommitsV1(run.commits, sessions);
    expect(events.length).toBeGreaterThan(0);
    expect(events.every(e => e.sessionClosed)).toBe(true);
    expect(sessionHistoryEventsFromCommitsV1(run.commits, { [recorded.event.sessionRef]: { roleRef: 'role:build', closed: false } }).some(e => e.sessionClosed)).toBe(false);
    const onRecording = await history(events, 'Passe la limite de tentatives à 5', binding({
      tenant_id: recorded.scope.tenantId, workspace_id: recorded.scope.workspaceId, derived_worktree_id: recorded.event.worktreeId,
      reader_is_local: true, reader_model_ref: 'local:model',
    }));
    expect(onRecording.length).toBeGreaterThan(0);
    expect(onRecording[0]).toMatchObject({ disclosure: 'text', text: EXPECTED_PROMPT_1_TEXT, digest: sha(EXPECTED_PROMPT_1_TEXT) });
    expect(onRecording[0]).toMatchObject({ event_record_id: 'raw_s5cpzv5awk2ipnra2caulfa7i4mt5vnkwzt2cfo3rxzfu3q2wbdq', locator: 'entry:a3e2cabd-e7da-49d8-8c41-1ff12d365fa5' });
  });

  it('t2: another role, workspace or tenant gives no match, and a session with no role searches its own journal only', async () => {
    const others = [event({ roleRef: 'role:review' }), event({ workspaceId: 'ws:two' }), event({ tenantId: 'tenant:two' }), event({ worktreeId: `wt:${'b'.repeat(64)}` })];
    expect(await history(others, 'retry limit')).toEqual([]);
    const unassigned = binding({ role_ref: undefined, mandate_digest: undefined });
    delete (unassigned as any).role_ref; delete (unassigned as any).mandate_digest;
    const own = event({ sessionRef: ME, roleRef: undefined, eventRecordId: 'event_own1' });
    const found = await history([event({ roleRef: undefined }), event(), own], 'retry limit', unassigned);
    expect(found.map(m => m.event_record_id)).toEqual(['event_own1']);
  });

  it('t3: a match from another session is a reference for an external reader with no authorization, and an own-session match is text', async () => {
    const own = event({ sessionRef: ME, eventRecordId: 'event_own1', locator: 'entry:own-1' });
    const found = await history([event(), own], 'retry limit');
    expect(found).toEqual([
      { event_record_id: 'event_past1', locator: 'entry:past-1', line_start: 2, line_end: 2, digest: sha('the retry limit is five'), disclosure: 'reference' },
      { event_record_id: 'event_own1', locator: 'entry:own-1', line_start: 2, line_end: 2, digest: sha('the retry limit is five'), disclosure: 'text', text: 'the retry limit is five' },
    ]);
    expect(JSON.stringify(found[0])).not.toContain('retry limit is five');
    // D7/D8: a verified, content-authorized external reader still needs screening this facet lacks.
    const authorized = await history([event(), own], 'retry limit', binding({ reader_model_ref: 'external:model', reader_content_authorized: true }));
    expect(authorized.map(m => m.disclosure)).toEqual(['reference', 'text']);
    expect(JSON.stringify(authorized[0])).not.toContain('retry limit is five');
  });

  it('t4: no binding is UNAUTHORIZED, a binding with no journal facet is CAPABILITY_UNAVAILABLE, and a workspace that has not opted in gets no history while the call succeeds', async () => {
    const code = (r: any) => (r.ok ? undefined : r.error.code);
    expect(code(await (await setup(journal([event()]))).tools.search(ask('retry limit'), invocation()))).toBe('UNAUTHORIZED');
    expect(code(await (await setup()).tools.search(ask('retry limit'), invocation(binding())))).toBe('CAPABILITY_UNAVAILABLE');
    const off = journal([event()], false);
    const { tools } = await setup(off, ['the retry limit is five']);
    const base: any = await tools.search(plain('retry limit'), invocation(binding()));
    const result: any = await tools.search(ask('retry limit'), invocation(binding()));
    expect(result.ok).toBe(true);
    expect(result.output.value).not.toHaveProperty('history_matches');
    expect(result.output.value.records).toHaveLength(1);
    expect(result.output.value.records).toEqual(base.output.value.records);
    expect(result.output.value.rank_receipt).toEqual(base.output.value.rank_receipt);
    expect(off.readHistory).not.toHaveBeenCalled();
  });

  it('t5: the handler writes to no store', async () => {
    const j = journal([event(), event({ sessionRef: ME, eventRecordId: 'event_own1' })]);
    const { tools, store, pages } = await setup(j, ['the retry limit is five', 'the retry limit is six']);
    const issue = vi.spyOn(pages, 'issue');
    const control: any = await tools.search(plain('retry limit', { limit: 1 }), invocation(binding()));
    expect(control.output.value.next_page_cursor).toMatch(/^page_/);
    expect(issue).toHaveBeenCalledTimes(1);
    issue.mockClear();
    const before = (store as any).exportStateForPersistence();
    const result: any = await tools.search(ask('retry limit', { limit: 1 }), invocation(binding()));
    expect(result.ok).toBe(true);
    expect(result.output.value.history_matches).toHaveLength(1);
    expect(result.output.value).not.toHaveProperty('next_page_cursor');
    expect((store as any).exportStateForPersistence()).toEqual(before);
    expect(issue).not.toHaveBeenCalled();
    expect(Object.keys(j)).toEqual(['version', 'journalEnabled', 'readHistory']);
  });

  // SJ-5b r3 note §1: after EVERY awaited host port, a cancelled invocation is CANCELLED and no later port runs. N-A: load × history
  // (the v2 schema refuses a page handle with session_context), issue × history (no handle), journal × plain. Row journal × history is t6.
  it.each([['load', 'plain'], ['recall', 'plain'], ['issue', 'plain'], ['final', 'plain'], ['recall', 'history'], ['journal', 'history'], ['final', 'history']])('t6: a cancellation when %s resolves, %s search, is CANCELLED and no later port runs', async (abortAt, kind) => {
    for (const at of [undefined, abortAt]) { // undefined: the uncancelled positive control reaches the port and succeeds
      const { tools, controller, trace } = await setup(journal([event({ sessionRef: ME })]), ['the retry limit is five', 'the retry limit is six'], at);
      const base = plain('retry limit', { limit: 1 }), first: any = abortAt === 'load' ? await tools.search(base, invocation(binding())) : undefined;
      const input = { ...(kind === 'history' ? ask('retry limit', { limit: 1 }) : base), ...(first ? { page_cursor: first.output.value.next_page_cursor } : {}) };
      const result: any = await tools.search(input, invocation(binding()), { signal: controller.signal });
      expect(trace).toContain(abortAt);
      expect(at ? [result.error?.code, trace.at(-1)] : [result.ok]).toEqual(at ? ['CANCELLED', abortAt] : [true]);
    }
  });
});
