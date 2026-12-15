import { expect, test } from 'vitest';
import * as memoryTools from '../../src/memory-tools/index.js';

test('r1_rejectsPrototypeBackedRequirements', () => {
  const required = Object.setPrototypeOf(Array(1), { 0: 'journal-replay' });
  expect(memoryTools.canEnableLiveHandover(required)).toEqual({ ok: false, unproven: [], unknown: [] });
});

test('r1_rejectsAccessorsWithoutReadingThem', () => {
  let reads = 0;
  const required = Object.defineProperty(Array(1), 0, {
    get() { reads++; return 'journal-replay'; },
  });
  expect(memoryTools.canEnableLiveHandover(required)).toEqual({ ok: false, unproven: [], unknown: [] });
  expect(reads).toBe(0);
});

test('r1_rejectsArrayProxiesWithoutReadingThem', () => {
  let reads = 0;
  const required = new Proxy(['journal-replay'], {
    get(target, key) { reads++; return Reflect.get(target, key); },
  });
  const revoked = Proxy.revocable(['journal-replay'], {});
  revoked.revoke();
  for (const input of [required, revoked.proxy]) {
    expect(memoryTools.canEnableLiveHandover(input)).toEqual({ ok: false, unproven: [], unknown: [] });
  }
  expect(reads).toBe(0);
});

test('unprovenCapabilityCannotEnableLiveHandover', () => {
  const { canEnableLiveHandover, HANDOVER_CAPABILITY_STATEMENT_V1, receiptEstablishesAdmission } = memoryTools;
  expect(canEnableLiveHandover).toBeTypeOf('function');
  expect(canEnableLiveHandover(['journal-replay', 'currentness-rewind'])).toEqual({ ok: true });
  expect(canEnableLiveHandover(['journal-replay', 'provenance', 'unlisted'])).toEqual({
    ok: false, unproven: ['provenance'], unknown: ['unlisted'],
  });
  for (const input of [[], null, {}, 'journal-replay', ['journal-replay', 1], Array(1)]) {
    expect(Reflect.apply(canEnableLiveHandover, undefined, [input])).toMatchObject({ ok: false });
  }

  const { items, format } = HANDOVER_CAPABILITY_STATEMENT_V1;
  expect(format).toBe('engram.handover-capability/v1');
  const expected = [
    ['authored-memory-authorization', 'partial',
      "These checks qualify host-injected authority for memory operations, while the FT1 owner's authorization to activate authored memory in a live deployment remains unknown.",
      ['src/memory-tools/writes.ts:536', 'engram-memory/engine.ts:249', 'engram-memory/engine.ts:1167',
        'tests/memory-mcp-l2-writes.test.ts:211', 'tests/memory-authz.test.ts:78']],
    ['element-read-write', 'partial',
      "The evidence covers the SQLite adapter's named element operations, with live FT1 graph read-write integration unverified.",
      ['src/storage/sqlite.ts:871', 'src/storage/sqlite.ts:892', 'src/storage/sqlite.ts:973',
        'tests/storage-sqlite.test.ts:213', 'tests/storage-sqlite.test.ts:225', 'tests/storage-sqlite.test.ts:232',
        'tests/storage-sqlite.test.ts:242', 'tests/storage-sqlite.test.ts:276']],
    ['journal-replay', 'supported',
      'The proof covers canonical memory replay with verified journal events and required record blobs.',
      ['engram-memory/memory-store.ts:301', 'engram-memory/module-storage-memory-store.ts:1802',
        'tests/memory-journal-replay.test.ts:34', 'tests/memory-journal-replay.test.ts:94', 'tests/memory-substrate.test.ts:1929']],
    ['currentness-rewind', 'supported',
      'The evidence covers the canonical record lifecycle and current read ports, with client handover references outside that surface.',
      ['engram-memory/memory-store.ts:357', 'engram-memory/memory-store.ts:1061', 'engram-memory/reads.ts:132',
        'tests/memory-lifecycle.test.ts:28', 'tests/memory-x2-resume-property.test.ts:169']],
    ['exact-candidate-retrieval', 'partial',
      'Exact lookup requires a currently eligible admitted record ID, and resolution from an extraction candidate ID or structured handover reference has no test showing a published bridge.',
      ['src/memory-tools/reads.ts:207', 'engram-memory/reads.ts:234', 'engram-memory/reads.ts:239',
        'tests/memory-mcp-l1-reads.test.ts:79']],
    ['withdrawal-forget-propagation', 'partial',
      'The evidence covers pending withdrawal and canonical tombstone visibility with configured invalidation surfaces, with end-to-end deletion and propagation to FT1 handover references unverified.',
      ['src/memory-tools/writes.ts:688', 'src/memory-tools/writes.ts:767', 'engram-memory/memory-store.ts:977',
        'engram-memory/projection-cascade.ts:46', 'tests/memory-mcp-l2-writes.test.ts:273',
        'tests/memory-mcp-l2-writes.test.ts:302', 'tests/memory-projection-cascade.test.ts:34', 'tests/memory-journal-replay.test.ts:52']],
    ['provenance', 'partial',
      'The evidence preserves provenance in the session front, while a provenance round trip from an admitted structured handover summary has no test.',
      ['engram-memory/session-front-engine.ts:303', 'engram-memory/session-front-engine.ts:367',
        'engram-memory/session-front-engine.ts:409', 'engram-memory/session-front-engine.ts:464',
        'tests/session-front-ingest.test.ts:205', 'tests/session-front-ingest.test.ts:305']],
    ['growth-limits', 'partial',
      'The byte ceiling bounds one exported projection, while any bound on persistent graph cardinality or journal growth remains unknown.',
      ['engram-memory/bounded-projection.ts:22', 'engram-memory/bounded-projection.ts:104',
        'tests/memory-projection-bound.test.ts:90', 'tests/memory-projection-bound.test.ts:132']],
    ['contradictory-assertions', 'partial',
      'The evidence covers eligible opted-in pairs in the installed assertion family, with general bi-temporal correction and reconciliation unverified.',
      ['engram-memory/assertion-family-registry.ts:165', 'engram-memory/engine.ts:849',
        'tests/memory-reconciliation.test.ts:149', 'tests/memory-reconciliation.test.ts:395']],
    ['admission-receipt-semantics', 'partial',
      "The published engine implements host-injected admission policy, while FT1's human authority and the target independent-review rule remain unqualified.",
      ['engram-memory/engine.ts:1403', 'engram-memory/engine.ts:1420', 'engram-memory/engine.ts:1467',
        'tests/memory-admission-envelope.test.ts:67', 'tests/memory-mcp-l2-writes.test.ts:211', 'tests/memory-mcp-l2-writes.test.ts:236']],
  ] as const;
  expect(items).toEqual(expected.map(([id, status, limit, evidence]) => ({ id, status, limit, evidence })));
  expect(Object.isFrozen(HANDOVER_CAPABILITY_STATEMENT_V1)).toBe(true);
  expect(Object.isFrozen(items)).toBe(true);
  for (const item of items) {
    expect(Object.isFrozen(item)).toBe(true);
    expect(Object.isFrozen(item.evidence)).toBe(true);
  }
  expect(receiptEstablishesAdmission).toBe(false);
});
