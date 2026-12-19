import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { createMemoryReadFacetsV1 } from '../engram-memory/reads.js';
import { createMemoryReadToolsV1, createMemoryReadPageStoreV1 } from '../src/memory-tools/reads.js';
import { createSessionHistorySearchV1, sessionHistoryEventsFromCommitsV1, type SessionHistoryEventV1, type SessionHistoryJournalV1 } from '../src/memory-tools/session-history.js';
import { buildMemory, NOW } from './memory-l7-fixture.js';
import { replayClaudeCodeSession } from './helpers/claude-code-replay.js';
import { EXPECTED_PROMPT_1_TEXT, fixtureBytes } from './helpers/claude-code-replay-test-fixtures.js';

// Oracle: SJ §2.4 (history = this session + earlier sessions of the same
// role in the same space; nothing written; another session's match is a
// reference for an unauthorized external reader) and SJ:665 (SJ-5b t1–t5).
const scope = { scope_ref: 'mem:scope', store_id: 'memory:canonical' };
const WT = `wt:${'a'.repeat(64)}`;
const ME = 'sess_pseudo:0001', PAST = 'sess_pseudo:0002';
const sha = (text: string) => `sha256:${createHash('sha256').update(text, 'utf8').digest('hex')}`;
const binding = (over: Record<string, unknown> = {}) => ({
  tenant_id: 'tenant:one', workspace_id: 'ws:one', derived_worktree_id: WT, session_pseudo_id: ME,
  role_ref: 'role:build', mandate_digest: sha('mandate'), reader_is_local: false, reader_content_authorized: false, ...over,
});
const event = (over: Partial<SessionHistoryEventV1> = {}): SessionHistoryEventV1 => ({
  tenantId: 'tenant:one', workspaceId: 'ws:one', worktreeId: WT, sessionRef: PAST, roleRef: 'role:build',
  eventRecordId: 'event_past1', locator: 'entry:past-1', text: 'first line\nthe retry limit is five\nlast line', ...over,
});
function journal(events: SessionHistoryEventV1[], enabled = true): SessionHistoryJournalV1 {
  return { version: 1, journalEnabled: vi.fn(async () => enabled), readHistory: vi.fn(async () => structuredClone(events)) };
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
function setup(history?: SessionHistoryJournalV1) {
  const fixture = buildMemory({ authorizationExpiresAt: '2026-08-16T12:39:56.789Z' });
  const facets = createMemoryReadFacetsV1(fixture.dependencies, scope);
  const pages = createMemoryReadPageStoreV1({ clock: { now: () => NOW }, ttl_ms: 60_000, max_entries: 8 });
  const host = { clock: { now: () => NOW }, authenticate: vi.fn(async () => true), authorize: vi.fn(async () => true), authorizeContinuation: vi.fn(async () => true), pages };
  const tools = createMemoryReadToolsV1({ facets, host, v2: history ? { history: createSessionHistorySearchV1(history) } : {} });
  return { tools, store: fixture.store, pages };
}
const ask = (query: string) => ({ query, purpose_ref: 'purpose:l7', session_context: 'history' });
async function history(events: SessionHistoryEventV1[], query: string, sessionBinding = binding()) {
  const result: any = await setup(journal(events)).tools.search(ask(query), invocation(sessionBinding));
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
    const run = await replayClaudeCodeSession(fixtureBytes());
    const recorded = run.commits.find((c: any) => c.kind === 'event' && c.turnText) as any;
    const roles = { [recorded.event.sessionRef]: 'role:build' };
    const events = sessionHistoryEventsFromCommitsV1(run.commits, roles);
    const onRecording = await history(events, 'Passe la limite de tentatives à 5', binding({
      tenant_id: recorded.scope.tenantId, workspace_id: recorded.scope.workspaceId, derived_worktree_id: recorded.event.worktreeId,
      reader_is_local: true, reader_model_ref: 'local:model',
    }));
    expect(onRecording.length).toBeGreaterThan(0);
    expect(onRecording[0]).toMatchObject({ disclosure: 'text', text: EXPECTED_PROMPT_1_TEXT, digest: sha(EXPECTED_PROMPT_1_TEXT) });
    expect(events.map(e => e.eventRecordId)).toContain(onRecording[0].event_record_id);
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
  });

  it('t4: no binding is UNAUTHORIZED, a binding with no journal facet is CAPABILITY_UNAVAILABLE, and a workspace that has not opted in gets no history while the call succeeds', async () => {
    const code = (r: any) => (r.ok ? undefined : r.error.code);
    expect(code(await setup(journal([event()])).tools.search(ask('retry limit'), invocation()))).toBe('UNAUTHORIZED');
    expect(code(await setup().tools.search(ask('retry limit'), invocation(binding())))).toBe('CAPABILITY_UNAVAILABLE');
    const off = journal([event()], false);
    const result: any = await setup(off).tools.search(ask('retry limit'), invocation(binding()));
    expect(result.ok).toBe(true);
    expect(result.output.value).not.toHaveProperty('history_matches');
    expect(off.readHistory).not.toHaveBeenCalled();
  });

  it('t5: the handler writes to no store', async () => {
    const j = journal([event(), event({ sessionRef: ME, eventRecordId: 'event_own1' })]);
    const { tools, store, pages } = setup(j);
    const before = (store as any).exportStateForPersistence();
    const issue = vi.spyOn(pages, 'issue');
    const result: any = await tools.search(ask('retry limit'), invocation(binding()));
    expect(result.ok).toBe(true);
    expect(result.output.value.history_matches).toHaveLength(2);
    expect(result.output.value).not.toHaveProperty('next_page_cursor');
    expect((store as any).exportStateForPersistence()).toEqual(before);
    expect(issue).not.toHaveBeenCalled();
    expect(Object.keys(j)).toEqual(['version', 'journalEnabled', 'readHistory']);
  });
});
