import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  createEngramSessionIngestFront,
  createEngramSessionJournalPort,
  deriveSessionFrontIdempotencyKey,
  fromSessionContextWire,
  toSessionContextWire,
  validateRawSessionEventEnvelope,
  type RawSessionEventEnvelope,
  type RawSessionEventPayload,
  type SessionContextAmendmentV1,
  type SessionContextBindingV1,
  type SessionContextQueryV1,
  type SessionFrontCommitV1,
  type SessionFrontStoreV1,
  type Sha256Digest,
} from '../src/session-front-contracts.js';
import {
  createSessionContextEngineV1,
  type SessionContextEngineKeyV1,
} from '../src/session-context/engine.js';
import { deriveSessionContextSelectorId } from '../src/session-context/gate.js';
import {
  askSessionContextV1,
  createSessionHistorySearchV1,
  projectSessionContextQueryWireV1,
  sessionHistoryEventsFromCommitsV1,
} from '../src/memory-tools/session-history.js';

// Oracle: SJ §2.4 (SJ:667, SJ-6b t1–t9) and plan row 35. Two transports, one
// commit: the search call asks (a pure projection over the query the host
// hands the facet; it writes nothing), the journal note of that call commits
// through the gate of row 9 (SJ-6a) and lists the verdict on its receipt.
const TENANT = 'tenant-sj6b', WORKSPACE = 'ws-sj6b';
const WT = `wt:${'a'.repeat(64)}`;
const ME = 'sess_pseudo:0001', OTHER = 'sess_pseudo:0002';
const ACTOR = 'actor_pseudo:0001', CLONE = 'clone:sj6b';
const NOW = '2026-12-20T12:00:00.000Z', DEADLINE = '2026-12-20T12:05:00.000Z';
const CREDENTIAL = 'credential:sj6b';
const MANDATE_DIGEST = `sha256:${'b'.repeat(64)}` as Sha256Digest;
const sha = (text: string) => `sha256:${createHash('sha256').update(text, 'utf8').digest('hex')}` as Sha256Digest;

const binding = (over: Record<string, unknown> = {}): SessionContextBindingV1 => ({
  tenant_id: TENANT, workspace_id: WORKSPACE, derived_worktree_id: WT, session_pseudo_id: ME,
  role_ref: 'AGENTS', mandate_digest: MANDATE_DIGEST, reader_is_local: false, reader_content_authorized: false, ...over,
} as SessionContextBindingV1);

function makeMandate(role: 'AGENTS' | 'PRINCIPAL' | null = 'AGENTS') {
  return {
    mandateId: `mandate-${role ?? 'none'}`, instance: 'instance-sj6b', role,
    scope: 'scope-sj6b', rights: ['memory:context:assemble'], envelopeDigest: MANDATE_DIGEST,
    signatures: [{ by: 'issuer-sj6b', alg: 'ed25519', value: 'sig-sj6b' }],
  } as const;
}

function toolResultPayload(sessionId: string, toolName: string, invocationId: string): RawSessionEventPayload {
  return {
    kind: 'tool_result', hostId: 'claude', toolName, invocationId, succeeded: true,
    significance: 'routine',
    sessionCitation: { sessionId, entryId: `entry-${invocationId}`, ordinal: 1, contentDigest: sha(invocationId) },
    touchedFiles: [],
  };
}

function speechPayload(sessionId: string, ordinal: number): RawSessionEventPayload {
  return {
    kind: 'speech_turn', speakerRole: 'owner', hostId: 'claude', deliveryPath: 'push-hook',
    sessionCitation: { sessionId, entryId: `entry-${sessionId}-${ordinal}`, ordinal, contentDigest: sha(`${sessionId}:${ordinal}`) },
    boundedTurnText: `turn ${ordinal}`, triggerTurnSweep: true,
  };
}

function makeEnvelope(overrides: {
  readonly sourceId: string;
  readonly sessionPseudoId?: string;
  readonly payload?: RawSessionEventPayload;
  readonly contextAmendments?: unknown;
  readonly credential?: string;
}): RawSessionEventEnvelope {
  const sessionPseudoId = overrides.sessionPseudoId ?? ME;
  return {
    schemaVersion: 'engram.session-event/v1',
    idempotencyKey: deriveSessionFrontIdempotencyKey({ sourceKind: 'sj6b-event', sourceId: overrides.sourceId }),
    tenantId: TENANT, workspaceId: WORKSPACE, derivedWorktreeId: WT, cloneId: CLONE,
    sessionPseudoId, actorPseudoId: ACTOR, mandateRef: makeMandate('AGENTS'),
    purposeRef: 'memory.capture.session/v1', retention: { derivative_rule: 'retain' },
    occurredAt: NOW, payload: overrides.payload ?? speechPayload(sessionPseudoId, 1),
    authorization: { credential: overrides.credential ?? CREDENTIAL }, deadlineAt: DEADLINE,
    ...(overrides.contextAmendments === undefined ? {} : { contextAmendments: overrides.contextAmendments }),
  } as RawSessionEventEnvelope;
}

function createStore() {
  const commits: SessionFrontCommitV1[] = [];
  const events = new Map<string, { scope: { tenantId: string; workspaceId: string }; disposition: 'pending_extraction'; sessionRef?: string }>();
  const store: SessionFrontStoreV1 = {
    async transact(scopeArg, apply) {
      const writes: SessionFrontCommitV1[] = [];
      const outcome = await apply({
        cursor: String(commits.length + 1),
        async readReplay(kind, key) {
          return commits.find(c => c.kind === kind && c.idempotencyKey === key && c.scope.tenantId === scopeArg.tenantId && c.scope.workspaceId === scopeArg.workspaceId);
        },
        async readEvent(id) {
          const entry = commits.find(c => c.kind === 'event' && c.receipt.eventRecordId === id);
          if (entry?.kind !== 'event') return events.get(id);
          return { scope: entry.scope, disposition: entry.receipt.extractionDisposition, sessionRef: entry.event.sessionRef };
        },
        async write(commit) { writes.push(structuredClone(commit)); },
      });
      if (outcome.ok) {
        for (const c of writes) {
          commits.push(c);
          if (c.kind === 'event') events.set(c.receipt.eventRecordId, { scope: c.scope, disposition: 'pending_extraction', sessionRef: c.event.sessionRef });
        }
      }
      return outcome;
    },
  };
  return { store, commits };
}

function createHarness(options: { readonly journalEnabled?: boolean; readonly captureRevoked?: boolean } = {}) {
  const { store, commits } = createStore();
  const contextEngine = createSessionContextEngineV1({ store, actorRef: ACTOR, cloneId: CLONE, now: () => NOW });
  const front = createEngramSessionIngestFront({
    store,
    clock: { now: () => Date.parse(NOW) },
    authorize: async ({ input }) => ({
      ok: true,
      value: { hasMemoryIdentity: options.captureRevoked !== true && (input.authorization.credential === CREDENTIAL) },
    }),
    getReadySlices: () => ({ readySlices: [] }),
    screenCandidate: () => ({ ok: true, value: 'allow' }),
    journalPolicy: { journalEnabled: options.journalEnabled !== false },
    contextEngine,
  });
  const journal = createEngramSessionJournalPort({ ingest: front, contextEngine });
  return { store, commits, contextEngine, front, journal };
}

const keyOf = (sessionId: string): SessionContextEngineKeyV1 => ({
  tenantId: TENANT, workspaceId: WORKSPACE, derivedWorktreeId: WT, roleRef: 'AGENTS', sessionId,
});

/** The query as the host hands it to the search facet: the engine's latest committed version. */
async function currentQuery(h: ReturnType<typeof createHarness>, sessionId = ME): Promise<SessionContextQueryV1 | undefined> {
  const head = await h.contextEngine.prepareQuery(keyOf(sessionId));
  return h.contextEngine.getQuery(head.queryId, head.version);
}

describe('tests/session-context-amend.test.ts', () => {
  it('t1: keep returns the query, the amendment and the verdict and changes no store, and a drop names the id and carries no text', async () => {
    const h = createHarness();
    await h.front.recordSessionEvent(makeEnvelope({ sourceId: 't1-seed' }));
    const query = await currentQuery(h);
    expect(query).toBeDefined();
    const before = JSON.stringify(h.commits);
    const keep = askSessionContextV1({ binding: binding(), query, journalEnabled: true, op: 'keep', queryText: 'the retry limit is five' });
    expect(keep.session_context_query).toBeDefined();
    expect(keep.session_context_amendment).toMatchObject({
      op: 'keep', by: 'agent', based_on_version: query!.version,
      match: { kind: 'text', text: 'the retry limit is five' },
    });
    expect(keep.session_context_verdict).toMatchObject({ verdict: 'accepted' });
    expect(JSON.stringify(h.commits)).toBe(before);
    const kept = deriveSessionContextSelectorId({ kind: 'text', text: 'the retry limit is five' });
    expect(keep.session_context_verdict).toMatchObject({ selector_id: kept });
    // A drop whose query is the selectorId names the id and carries no text.
    const dropById = askSessionContextV1({ binding: binding(), query, journalEnabled: true, op: 'drop', queryText: kept });
    expect(dropById.session_context_amendment).toMatchObject({ op: 'drop', by: 'agent', selector_id: kept });
    expect(JSON.stringify(dropById.session_context_amendment)).not.toContain('retry limit');
    // A drop whose query is the text of a selector resolves to the same id, still no text.
    const seeded = await h.contextEngine.applyContextAmendments({
      key: keyOf(ME),
      amendments: [{ op: 'keep', by: 'agent', sourceEventRecordIds: [], basedOnVersion: query!.version, match: { kind: 'text', text: 'the retry limit is five' } }],
    });
    expect(seeded.ok).toBe(true);
    const withSelector = await currentQuery(h);
    const dropByText = askSessionContextV1({ binding: binding(), query: withSelector, journalEnabled: true, op: 'drop', queryText: 'the retry limit is five' });
    expect(dropByText.session_context_amendment).toMatchObject({ op: 'drop', selector_id: kept });
    expect(JSON.stringify(dropByText.session_context_amendment)).not.toContain('retry limit');
  });

  it('t2: the note of that call commits the next version, the selector cites that note, and the receipt lists the verdict', async () => {
    const h = createHarness();
    await h.journal.noteSessionEvent(makeEnvelope({ sourceId: 't2-seed' }), { binding: binding() });
    const query = await currentQuery(h);
    const ask = askSessionContextV1({ binding: binding(), query, journalEnabled: true, op: 'keep', queryText: 'the retry limit is five' });
    const amendment = fromSessionContextWire(ask.session_context_amendment!) as SessionContextAmendmentV1;
    const note = makeEnvelope({
      sourceId: 't2-note', payload: toolResultPayload(ME, 'engram_memory_search', 'inv-t2'),
      contextAmendments: [toSessionContextWire(amendment)],
    });
    const outcome = await h.journal.noteSessionEvent(note, { binding: binding() });
    expect(outcome.recorded.ok).toBe(true);
    if (!outcome.recorded.ok) return;
    const receipt = outcome.recorded.value;
    expect(receipt.contextAmendmentVerdicts).toHaveLength(1);
    expect(receipt.contextAmendmentVerdicts![0]).toMatchObject({ verdict: 'accepted' });
    const selectorId = deriveSessionContextSelectorId({ kind: 'text', text: 'the retry limit is five' });
    expect(receipt.contextAmendmentVerdicts![0]).toMatchObject({ selectorId });
    const next = await currentQuery(h);
    expect(next!.version).toBe(query!.version + 1);
    const selector = next!.selectors.find(s => s.selectorId === selectorId);
    expect(selector).toBeDefined();
    expect(selector!.sourceEventRecordIds).toContain(receipt.eventRecordId);
    // The next delivery is computed at the committed version.
    const delivery = await h.contextEngine.requestContext(keyOf(ME), { reset: 'compaction' });
    expect(delivery.ok).toBe(true);
    if (!delivery.ok) return;
    expect(delivery.value.watermark.queryVersion).toBe(next!.version);
  });

  it('t3: the same note delivered twice gives one version', async () => {
    const h = createHarness();
    await h.journal.noteSessionEvent(makeEnvelope({ sourceId: 't3-seed' }), { binding: binding() });
    const query = await currentQuery(h);
    const ask = askSessionContextV1({ binding: binding(), query, journalEnabled: true, op: 'keep', queryText: 'the retry limit is five' });
    const amendment = fromSessionContextWire(ask.session_context_amendment!) as SessionContextAmendmentV1;
    const note = makeEnvelope({
      sourceId: 't3-note', payload: toolResultPayload(ME, 'engram_memory_search', 'inv-t3'),
      contextAmendments: [toSessionContextWire(amendment)],
    });
    const first = await h.journal.noteSessionEvent(note, { binding: binding() });
    expect(first.recorded.ok).toBe(true);
    const second = await h.journal.noteSessionEvent(note, { binding: binding() });
    expect(second.recorded.ok).toBe(true);
    if (!second.recorded.ok) return;
    expect(second.recorded.value.status).toBe('duplicate_exact');
    const after = await currentQuery(h);
    expect(after!.version).toBe(query!.version + 1);
    expect(after!.selectors).toHaveLength(1);
  });

  it('t4: with capture revoked the note is refused, the version does not move, and history still answers', async () => {
    const h = createHarness();
    await h.journal.noteSessionEvent(makeEnvelope({ sourceId: 't4-seed' }), { binding: binding() });
    const query = await currentQuery(h);
    const ask = askSessionContextV1({ binding: binding(), query, journalEnabled: true, op: 'keep', queryText: 'the retry limit is five' });
    const amendment = fromSessionContextWire(ask.session_context_amendment!) as SessionContextAmendmentV1;
    const note = makeEnvelope({
      sourceId: 't4-note', payload: toolResultPayload(ME, 'engram_memory_search', 'inv-t4'),
      contextAmendments: [toSessionContextWire(amendment)], credential: 'credential:revoked',
    });
    const outcome = await h.journal.noteSessionEvent(note, { binding: binding() });
    expect(outcome.recorded.ok).toBe(false);
    const after = await currentQuery(h);
    expect(after!.version).toBe(query!.version);
    expect(after!.selectors).toHaveLength(0);
    // History still answers: the read projection is untouched by the refused capture.
    const events = sessionHistoryEventsFromCommitsV1(h.commits, { [ME]: { roleRef: 'AGENTS', closed: false } });
    const history = createSessionHistorySearchV1({
      version: 1,
      journalEnabled: async () => true,
      readHistory: async () => events,
    });
    expect(history.project(binding(), events, 'turn 1', 10)).toHaveLength(1);
  });

  it('t5: journal off gives the memory results with the verdict refused journal_off', () => {
    const ask = askSessionContextV1({
      binding: binding(), query: undefined, journalEnabled: false, op: 'keep', queryText: 'the retry limit is five',
    });
    expect(ask.session_context_verdict).toMatchObject({
      selector_id: deriveSessionContextSelectorId({ kind: 'text', text: 'the retry limit is five' }),
      verdict: 'refused',
      reason: 'journal_off',
    });
    expect(ask.session_context_query).toBeUndefined();
    expect(ask.session_context_amendment).toBeUndefined();
  });

  it('t6: contextAmendments on any other event is INVALID_SCHEMA', async () => {
    const amendment = toSessionContextWire<SessionContextAmendmentV1>({
      op: 'keep', by: 'agent', sourceEventRecordIds: [], basedOnVersion: 1, match: { kind: 'text', text: 'x' },
    });
    const onSpeech = validateRawSessionEventEnvelope(makeEnvelope({ sourceId: 't6-a', contextAmendments: [amendment] }));
    expect(onSpeech.ok).toBe(false);
    if (!onSpeech.ok) expect(onSpeech.error.code).toBe('INVALID_SCHEMA');
    const onOtherTool = validateRawSessionEventEnvelope(makeEnvelope({
      sourceId: 't6-b', payload: toolResultPayload(ME, 'engram_memory_get', 'inv-t6'), contextAmendments: [amendment],
    }));
    expect(onOtherTool.ok).toBe(false);
    if (!onOtherTool.ok) expect(onOtherTool.error.code).toBe('INVALID_SCHEMA');
    const onSearch = validateRawSessionEventEnvelope(makeEnvelope({
      sourceId: 't6-c', payload: toolResultPayload(ME, 'engram_memory_search', 'inv-t6c'), contextAmendments: [amendment],
    }));
    expect(onSearch.ok).toBe(true);
  });

  it('t7: a selector written in another session reaches an external reader as withheld, and that reader drops it by its id', async () => {
    const h = createHarness();
    await h.front.recordSessionEvent(makeEnvelope({ sourceId: 't7-seed' }));
    // Session ME keeps a selector; the role-scoped query is shared with session OTHER.
    const query = await currentQuery(h);
    const seeded = await h.contextEngine.applyContextAmendments({
      key: keyOf(ME),
      amendments: [{ op: 'keep', by: 'agent', sourceEventRecordIds: [], basedOnVersion: query!.version, match: { kind: 'text', text: 'the retry limit is five' } }],
    });
    expect(seeded.ok).toBe(true);
    const shared = await currentQuery(h);
    const selectorId = deriveSessionContextSelectorId({ kind: 'text', text: 'the retry limit is five' });
    // The external reader (another session, no authorization) sees the selector withheld, with its id and digest.
    const readerBinding = binding({ session_pseudo_id: OTHER });
    const projected = projectSessionContextQueryWireV1(readerBinding, shared!);
    const wire = projected.selectors.find(s => s.selector_id === selectorId);
    expect(wire).toBeDefined();
    expect(wire!.match).toMatchObject({ kind: 'withheld' });
    expect(JSON.stringify(wire)).not.toContain('retry limit is five');
    // That reader drops it by the id; the drop commits on its note.
    const ask = askSessionContextV1({ binding: readerBinding, query: shared, journalEnabled: true, op: 'drop', queryText: selectorId });
    expect(ask.session_context_amendment).toMatchObject({ op: 'drop', selector_id: selectorId });
    const amendment = fromSessionContextWire(ask.session_context_amendment!) as SessionContextAmendmentV1;
    const note = makeEnvelope({
      sourceId: 't7-note', sessionPseudoId: OTHER, payload: toolResultPayload(OTHER, 'engram_memory_search', 'inv-t7'),
      contextAmendments: [toSessionContextWire(amendment)],
    });
    const outcome = await h.journal.noteSessionEvent(note, { binding: readerBinding });
    expect(outcome.recorded.ok).toBe(true);
    if (!outcome.recorded.ok) return;
    expect(outcome.recorded.value.contextAmendmentVerdicts![0]).toMatchObject({ selectorId, verdict: 'accepted' });
    const after = await currentQuery(h, OTHER);
    expect(after!.selectors.find(s => s.selectorId === selectorId)).toBeUndefined();
  });

  it('t8: with nothing noted the amendment names basedOnVersion 0, and its note creates version 1 then commits version 2', async () => {
    const h = createHarness();
    // Nothing noted yet for that key: no query exists.
    const probe = await h.contextEngine.prepareQuery(keyOf(ME));
    const existing = h.contextEngine.getQuery(probe.queryId, probe.version);
    expect(existing).toBeUndefined();
    const ask = askSessionContextV1({ binding: binding(), query: undefined, journalEnabled: true, op: 'keep', queryText: 'the retry limit is five' });
    expect(ask.session_context_query).toBeUndefined();
    expect(ask.session_context_amendment).toMatchObject({ based_on_version: 0 });
    const amendment = fromSessionContextWire(ask.session_context_amendment!) as SessionContextAmendmentV1;
    const note = makeEnvelope({
      sourceId: 't8-note', payload: toolResultPayload(ME, 'engram_memory_search', 'inv-t8'),
      contextAmendments: [toSessionContextWire(amendment)],
    });
    const outcome = await h.journal.noteSessionEvent(note, { binding: binding() });
    expect(outcome.recorded.ok).toBe(true);
    const head = await h.contextEngine.prepareQuery(keyOf(ME));
    const v1 = h.contextEngine.getQuery(head.queryId, 1);
    const v2 = h.contextEngine.getQuery(head.queryId, 2);
    expect(v1).toBeDefined();
    expect(v2).toBeDefined();
    expect(v1!.selectors).toHaveLength(0);
    expect(v2!.selectors).toHaveLength(1);
  });

  it('t9: an amendment whose match is withheld, or a drop that carries a match, is INVALID_SCHEMA on both transports', async () => {
    const withheld = toSessionContextWire({
      op: 'keep', by: 'agent', sourceEventRecordIds: [], basedOnVersion: 1,
      match: { kind: 'withheld', textDigest: sha('secret') },
    });
    const dropWithMatch = toSessionContextWire({
      op: 'drop', by: 'agent', sourceEventRecordIds: [], basedOnVersion: 1,
      selectorId: `scs_${'c'.repeat(64)}`, match: { kind: 'text', text: 'x' },
    });
    // Journal transport: the envelope validator refuses both.
    for (const [sourceId, bad] of [['t9-a', withheld], ['t9-b', dropWithMatch]] as const) {
      const result = validateRawSessionEventEnvelope(makeEnvelope({
        sourceId, payload: toolResultPayload(ME, 'engram_memory_search', `inv-${sourceId}`), contextAmendments: [bad],
      }));
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error.code).toBe('INVALID_SCHEMA');
    }
    // Search transport: the ask projection refuses to build either amendment.
    const h = createHarness();
    await h.front.recordSessionEvent(makeEnvelope({ sourceId: 't9-seed' }));
    const query = await currentQuery(h);
    expect(() => askSessionContextV1({
      binding: binding(), query, journalEnabled: true, op: 'keep',
      queryText: 'x', match: { kind: 'withheld', textDigest: sha('secret') },
    })).toThrow(/INVALID_SCHEMA/);
    expect(() => askSessionContextV1({
      binding: binding(), query, journalEnabled: true, op: 'drop',
      queryText: `scs_${'c'.repeat(64)}`, match: { kind: 'text', text: 'x' },
    })).toThrow(/INVALID_SCHEMA/);
  });
});
