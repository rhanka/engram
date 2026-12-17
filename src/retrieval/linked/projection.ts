import { tryCanonicalBytes } from "../../ontology-guardian/canonical-core.js";
import type { Assertion } from "./assertions.js";
import { formatKey, LinkedRefusal, parseKey, type Digest, type EntryPin } from "./index.js";
import type { LexicalShard } from "./literal.js";

export type ProjectionScope = Readonly<{ partition: string; selectionDigest: Digest }>;
export type ProjectionSet = ProjectionScope & Readonly<{ generation: Digest }>;
type Metadata = ProjectionScope & Readonly<{ snapshot: Digest; fence: string }>;
type Member = Readonly<{ binding: EntryPin; storeId: string }>;
type RecordData = Readonly<{ key: string; label: string }>;
export type BlockKey = Readonly<{ entry: string; block: string }>;
type Block = BlockKey & Readonly<{ shard: LexicalShard }>;
export interface ProjectionInput extends Metadata {
  readonly members: readonly Member[];
  readonly records: readonly RecordData[];
  readonly lexical: readonly Block[];
  readonly assertions: readonly Assertion[];
}
export type MemberRow = ProjectionSet & Member & Readonly<{ entry: string }>;
export type RecordRow = ProjectionSet & RecordData & Readonly<{ localId: string; entryPin: EntryPin }>;
export type LexicalBlockRow = ProjectionSet & Block & Readonly<{ entryPin: EntryPin }>;
type Endpoints = Readonly<{ ownerPin: EntryPin; sourcePin: EntryPin; targetPin: EntryPin }>;
export type AssertionRow = ProjectionSet & Assertion & Endpoints;
export interface Projection {
  readonly header: ProjectionSet & Metadata & { readonly version: 1 };
  readonly members: readonly MemberRow[];
  readonly records: readonly RecordRow[];
  readonly lexical: readonly LexicalBlockRow[];
  readonly assertions: readonly AssertionRow[];
}
function fail(): never { throw new LinkedRefusal("integrity_failure"); }
function ordered<T>(rows: readonly T[], key: (row: T) => string): T[] {
  const map = new Map(rows.map(row => [key(row), row]));
  if (map.size !== rows.length) fail();
  return [...map.keys()].sort().map(k => map.get(k)!);
}
function entryKey(namespace: string, entryId: string) {
  return formatKey({ namespace, entryId, kind: "entry", localId: "" });
}
function owner(key: string) {
  const { namespace, entryId } = parseKey(key);
  return entryKey(namespace, entryId);
}

/** Locked members, verified records, built shards and coalesced assertions from one authority fence. */
export async function buildProjection(input: ProjectionInput): Promise<Projection> {
  const { partition, selectionDigest, snapshot, fence } = input;
  const header = { version: 1 as const, partition, selectionDigest, snapshot, fence };
  const members = ordered(input.members.map(({ binding, storeId }) => ({
    entry: entryKey(binding.namespace, binding.pin.id), binding, storeId,
  })), m => m.entry);
  const records = ordered(input.records, r => r.key);
  const lexical = ordered(input.lexical, b => JSON.stringify([b.entry, b.block]));
  const assertions = ordered(input.assertions, a => a.key);
  const preimage = { ...header, members, records, lexical, assertions };
  const bytes = tryCanonicalBytes(preimage);
  if (bytes === null) fail();
  // Detach and freeze the exact preimage before yielding to the digest operation.
  const data: typeof preimage = JSON.parse(bytes, (_, value) => Object.freeze(value));
  const pins = new Map(data.members.map(m => [m.entry, m.binding]));
  const pin = (entry: string) => pins.get(entry) ?? fail();
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(bytes));
  const generation = Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, "0")).join("");
  const set = { partition, selectionDigest, generation };
  function rows<T, U>(items: readonly T[], fields: (item: T) => U) {
    return Object.freeze(items.map(item => Object.freeze({ ...item, ...fields(item), ...set })));
  }
  return Object.freeze({
    header: Object.freeze({ ...header, generation }),
    members: rows(data.members, () => ({})),
    records: rows(data.records, r => {
      const { namespace, entryId, kind, localId } = parseKey(r.key);
      if (kind !== "record") fail();
      return { localId, entryPin: pin(entryKey(namespace, entryId)) };
    }),
    lexical: rows(data.lexical, b => {
      if (b.shard.rows.some(r => owner(r.key) !== b.entry)) fail();
      return { entryPin: pin(b.entry) };
    }),
    assertions: rows(data.assertions, a => {
      const { namespace, entryId, kind } = parseKey(a.key);
      if (kind !== "assertion" || entryKey(namespace, entryId) !== a.owner) fail();
      return { ownerPin: pin(a.owner), sourcePin: pin(owner(a.source)), targetPin: pin(owner(a.target)) };
    }),
  });
}

export type ReadBatch<K = string> = ProjectionSet & Readonly<{ keys: readonly K[] }>;
type Index<T, K = string> = (batch: ReadBatch<K>) => Promise<readonly T[]>;
/** Stage, validate joins and activate atomically. Head reflects the live authority fence.
 * Batch in a pinned transaction. Join all applicable pins to membership in this set.
 * Cover incidents by (partition, source) and (partition, target), including owner and both pins. */
export interface ProjectionDriver {
  replace(projection: Projection): Promise<void>;
  head(scope: ProjectionScope): Promise<Digest | undefined>;
  members: Index<MemberRow>;
  records: Index<RecordRow>;
  lexical: Index<LexicalBlockRow, BlockKey>;
  assertions: Index<AssertionRow>;
  outgoing: Index<AssertionRow>;
  incoming: Index<AssertionRow>;
}
export function projectionReader(driver: ProjectionDriver, set: ProjectionSet) {
  const { partition, selectionDigest, generation } = set;
  const scope = { partition, selectionDigest };
  async function current() {
    if (!generation || await driver.head(scope) !== generation) throw new LinkedRefusal("stale_snapshot");
  }
  async function checked<T extends readonly ProjectionSet[]>(read: () => Promise<T>) {
    await current();
    const result = await read();
    await current();
    if (result.some(r => r.partition !== partition || r.selectionDigest !== selectionDigest || r.generation !== generation))
      throw new LinkedRefusal("stale_snapshot");
    return result;
  }
  return {
    members: (keys: readonly string[]) => checked(() => driver.members({ ...scope, generation, keys })),
    records: (keys: readonly string[]) => checked(() => driver.records({ ...scope, generation, keys })),
    lexical: (keys: readonly BlockKey[]) => checked(() => driver.lexical({ ...scope, generation, keys })),
    assertions: (keys: readonly string[]) => checked(() => driver.assertions({ ...scope, generation, keys })),
    outgoing: (keys: readonly string[]) => checked(() => driver.outgoing({ ...scope, generation, keys })),
    incoming: (keys: readonly string[]) => checked(() => driver.incoming({ ...scope, generation, keys })),
  };
}
