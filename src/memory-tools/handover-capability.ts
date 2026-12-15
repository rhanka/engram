
type CapabilityStatus = 'supported' | 'partial' | 'not-supported' | 'unknown';

function capability(id: string, status: CapabilityStatus, limit: string, ...evidence: string[]) {
  return Object.freeze({ id, status, limit, evidence: Object.freeze(evidence) });
}

export const HANDOVER_CAPABILITY_STATEMENT_V1 = Object.freeze({
  format: 'engram.handover-capability/v1',
  items: Object.freeze([
    capability('authored-memory-authorization', 'partial',
      "These checks qualify host-injected authority for memory operations, while the FT1 owner's authorization to activate authored memory in a live deployment remains unknown.",
      'src/memory-tools/writes.ts:536', 'engram-memory/engine.ts:249', 'engram-memory/engine.ts:1167',
      'tests/memory-mcp-l2-writes.test.ts:211', 'tests/memory-authz.test.ts:78'),
    capability('element-read-write', 'partial',
      "The evidence covers the SQLite adapter's named element operations, with live FT1 graph read-write integration unverified.",
      'src/storage/sqlite.ts:871', 'src/storage/sqlite.ts:892', 'src/storage/sqlite.ts:973',
      'tests/storage-sqlite.test.ts:213', 'tests/storage-sqlite.test.ts:225', 'tests/storage-sqlite.test.ts:232',
      'tests/storage-sqlite.test.ts:242', 'tests/storage-sqlite.test.ts:276'),
    capability('journal-replay', 'supported',
      'The proof covers canonical memory replay with verified journal events and required record blobs.',
      'engram-memory/memory-store.ts:301', 'engram-memory/module-storage-memory-store.ts:1802',
      'tests/memory-journal-replay.test.ts:34', 'tests/memory-journal-replay.test.ts:94', 'tests/memory-substrate.test.ts:1929'),
    capability('currentness-rewind', 'supported',
      'The evidence covers the canonical record lifecycle and current read ports, with client handover references outside that surface.',
      'engram-memory/memory-store.ts:357', 'engram-memory/memory-store.ts:1061', 'engram-memory/reads.ts:132',
      'tests/memory-lifecycle.test.ts:28', 'tests/memory-x2-resume-property.test.ts:169'),
    capability('exact-candidate-retrieval', 'partial',
      'Exact lookup requires a currently eligible admitted record ID, and resolution from an extraction candidate ID or structured handover reference has no test showing a published bridge.',
      'src/memory-tools/reads.ts:207', 'engram-memory/reads.ts:234', 'engram-memory/reads.ts:239',
      'tests/memory-mcp-l1-reads.test.ts:79'),
    capability('withdrawal-forget-propagation', 'partial',
      'The evidence covers pending withdrawal and canonical tombstone visibility with configured invalidation surfaces, with end-to-end deletion and propagation to FT1 handover references unverified.',
      'src/memory-tools/writes.ts:688', 'src/memory-tools/writes.ts:767', 'engram-memory/memory-store.ts:977',
      'engram-memory/projection-cascade.ts:46', 'tests/memory-mcp-l2-writes.test.ts:273',
      'tests/memory-mcp-l2-writes.test.ts:302', 'tests/memory-projection-cascade.test.ts:34', 'tests/memory-journal-replay.test.ts:52'),
    capability('provenance', 'partial',
      'The evidence preserves provenance in the session front, while a provenance round trip from an admitted structured handover summary has no test.',
      'engram-memory/session-front-engine.ts:303', 'engram-memory/session-front-engine.ts:367',
      'engram-memory/session-front-engine.ts:409', 'engram-memory/session-front-engine.ts:464',
      'tests/session-front-ingest.test.ts:205', 'tests/session-front-ingest.test.ts:305'),
    capability('growth-limits', 'partial',
      'The byte ceiling bounds one exported projection, while any bound on persistent graph cardinality or journal growth remains unknown.',
      'engram-memory/bounded-projection.ts:22', 'engram-memory/bounded-projection.ts:104',
      'tests/memory-projection-bound.test.ts:90', 'tests/memory-projection-bound.test.ts:132'),
    capability('contradictory-assertions', 'partial',
      'The evidence covers eligible opted-in pairs in the installed assertion family, with general bi-temporal correction and reconciliation unverified.',
      'engram-memory/assertion-family-registry.ts:165', 'engram-memory/engine.ts:849',
      'tests/memory-reconciliation.test.ts:149', 'tests/memory-reconciliation.test.ts:395'),
    capability('admission-receipt-semantics', 'partial',
      "The published engine implements host-injected admission policy, while FT1's human authority and the target independent-review rule remain unqualified.",
      'engram-memory/engine.ts:1403', 'engram-memory/engine.ts:1420', 'engram-memory/engine.ts:1467',
      'tests/memory-admission-envelope.test.ts:67', 'tests/memory-mcp-l2-writes.test.ts:211', 'tests/memory-mcp-l2-writes.test.ts:236'),
  ]),
});

export const receiptEstablishesAdmission = false as const;
export const receiptEstablishesAdmissionEvidence =
  'src/session-front-contracts.ts:332, src/session-front-contracts.ts:348, src/session-front/ingest.ts:515, ' +
  'tests/session-front-ingest.test.ts:205, engram-memory/engine.ts:1420, engram-memory/engine.ts:1467';

export function canEnableLiveHandover(required: readonly string[]):
  { ok: true } | { ok: false; unproven: readonly string[]; unknown: readonly string[] } {
  const malformed = { ok: false, unproven: [], unknown: [] } as const;
  const unproven: string[] = [];
  const unknown: string[] = [];
  try {
    if (!Array.isArray(required)) return malformed;
    // Descriptors only: no getter and no proxy get trap runs while validating.
    const keys = Reflect.ownKeys(required);
    const count: unknown = Object.getOwnPropertyDescriptor(required, 'length')?.value;
    if (typeof count !== 'number' || keys.length !== count + 1) return malformed;
    if (!Number.isInteger(count) || count < 1 || count > 0xffffffff) return malformed;
    for (let index = 0; index < count; index++) {
      if (!Object.hasOwn(required, index)) return malformed;
      const entry = Object.getOwnPropertyDescriptor(required, index);
      if (!entry || !Object.hasOwn(entry, 'value')) return malformed;
      const id: unknown = entry.value;
      if (typeof id !== 'string') return malformed;
      const item = HANDOVER_CAPABILITY_STATEMENT_V1.items.find((capability) => capability.id === id);
      if (!item) unknown.push(id);
      else if (item.status !== 'supported') unproven.push(id);
    }
    // Packed bundle allows no node:util: structuredClone refuses a proxy without invoking its traps.
    structuredClone(required);
  } catch {
    return malformed;
  }
  return unproven.length || unknown.length ? { ok: false, unproven, unknown } : { ok: true };
}
