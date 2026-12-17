import { tryCanonicalBytes } from "../../ontology-guardian/canonical-core.js";
import { isDigest } from "../../ontology-guardian/types.js";
import type { Assertion } from "./assertions.js";
import { formatKey, LinkedRefusal, parseKey, type Digest, type EntryPin, type RefusalCode } from "./index.js";
import type { LexicalShard } from "./literal.js";

export type ProjectionScope = Readonly<{ partition: string; selectionDigest: Digest }>;
export type ProjectionSet = ProjectionScope & Readonly<{ generation: Digest }>;
type Metadata = ProjectionScope & Readonly<{ snapshot: Digest; fence: string }>;
type Member = Readonly<{ binding: EntryPin; storeId: string }>;
type RecordData = Readonly<{ key: string; label: string }>;
export type BlockKey = Readonly<{ entry: string; block: string }>;
type Block = BlockKey & Readonly<{ shard: LexicalShard }>;
type Tables<M, R, L, A> = Readonly<{
  members: readonly M[]; records: readonly R[]; lexical: readonly L[]; assertions: readonly A[];
}>;
export type ProjectionInput = Metadata & Tables<Member, RecordData, Block, Assertion>;
/** blocks lists this entry's unique lexical block IDs in UTF-16 order, including an empty list for no blocks. */
export type MemberRow = ProjectionSet & Member & Readonly<{ entry: string; blocks: readonly string[] }>;
export type RecordRow = ProjectionSet & RecordData & Readonly<{ localId: string; entryPin: EntryPin }>;
export type LexicalBlockRow = ProjectionSet & Block & Readonly<{ entryPin: EntryPin }>;
type Endpoints = Readonly<{ ownerPin: EntryPin; sourcePin: EntryPin; targetPin: EntryPin }>;
export type AssertionRow = ProjectionSet & Assertion & Endpoints;
export type Projection = Tables<MemberRow, RecordRow, LexicalBlockRow, AssertionRow> & {
  readonly header: ProjectionSet & Metadata & { readonly version: 1 };
};
function fail(code: RefusalCode = "integrity_failure"): never { throw new LinkedRefusal(code); }
function nonempty(s: string) { return typeof s === "string" && s.length > 0; }
function required(s: string) { return nonempty(s) ? s : fail("invalid_input"); }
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
  if (!nonempty(partition) || !nonempty(fence) || !isDigest(selectionDigest) || !isDigest(snapshot)) fail("invalid_input");
  const header = { version: 1 as const, partition, selectionDigest, snapshot, fence };
  const members = ordered(input.members.map(({ binding, storeId }) => ({
    entry: entryKey(binding.namespace, binding.pin.id), binding, storeId: required(storeId),
  })), m => m.entry);
  const records = ordered(input.records.map(({ key, label }) => ({ key, label })), r => r.key);
  const lexical = ordered(input.lexical.map(({ entry, block, shard }) => ({ entry, block: required(block), shard })),
    b => JSON.stringify([b.entry, b.block]));
  const assertions = ordered(input.assertions.map(({ key, owner, source, predicate, target, status, evidence, qualifiers }) =>
    ({ key, owner, source, predicate, target, ...(status !== undefined && { status }),
      ...(evidence !== undefined && { evidence }), ...(qualifiers !== undefined && { qualifiers }) })), a => a.key);
  const preimage = { ...header, members, records, lexical, assertions };
  const bytes = tryCanonicalBytes(preimage);
  if (bytes === null) fail();
  // Detach and freeze the exact preimage before yielding to the digest operation.
  const data: typeof preimage = JSON.parse(bytes, (_, value) => Object.freeze(value));
  const directory = new Map(data.members.map(m => [m.entry, { pin: m.binding, blocks: [] as string[] }]));
  const member = (entry: string) => directory.get(entry) ?? fail();
  for (const { entry, block } of data.lexical) member(entry).blocks.push(block);
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(bytes));
  const generation = Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, "0")).join("");
  const set = { partition, selectionDigest, generation };
  function rows<T, U>(items: readonly T[], fields: (item: T) => U) {
    return Object.freeze(items.map(item => Object.freeze({ ...item, ...fields(item), ...set })));
  }
  return Object.freeze({
    header: Object.freeze({ ...header, generation }),
    members: rows(data.members, m => ({ blocks: Object.freeze(member(m.entry).blocks.sort()) })),
    records: rows(data.records, r => {
      const { namespace, entryId, kind, localId } = parseKey(r.key);
      if (kind !== "record") fail();
      return { localId, entryPin: member(entryKey(namespace, entryId)).pin };
    }),
    lexical: rows(data.lexical, b => {
      if (b.shard.rows.some(r => owner(r.key) !== b.entry)) fail();
      return { entryPin: member(b.entry).pin };
    }),
    assertions: rows(data.assertions, a => {
      const { namespace, entryId, kind } = parseKey(a.key);
      if (kind !== "assertion" || entryKey(namespace, entryId) !== a.owner) fail();
      return { ownerPin: member(a.owner).pin, sourcePin: member(owner(a.source)).pin, targetPin: member(owner(a.target)).pin };
    }),
  });
}

export type ReadBatch<K = string> = ProjectionSet & Readonly<{ keys: readonly K[]; signal?: AbortSignal }>;
type Index<T, K = string> = (batch: ReadBatch<K>) => Promise<readonly T[]>;
/** Stage, validate joins and activate atomically. Head reflects the live authority fence.
 * Batch in a pinned transaction. Join all applicable pins to membership in this set.
 * Cover incidents by (partition, source) and (partition, target), including owner and both pins. */
export interface ProjectionDriver {
  replace(projection: Projection): Promise<void>;
  head(scope: ProjectionScope, signal?: AbortSignal): Promise<Digest | undefined>;
  members: Index<MemberRow>; records: Index<RecordRow>;
  lexical: Index<LexicalBlockRow, BlockKey>;
  assertions: Index<AssertionRow>;
  outgoing: Index<AssertionRow>; incoming: Index<AssertionRow>;
}
export function projectionReader(driver: ProjectionDriver, set: ProjectionSet) {
  const { partition, selectionDigest, generation } = set;
  const scope = { partition, selectionDigest };
  async function current(signal?: AbortSignal) {
    if (!nonempty(partition) || !isDigest(selectionDigest) || !isDigest(generation) ||
        await driver.head(scope, signal) !== generation) fail("stale_snapshot");
  }
  const checked = <T extends ProjectionSet, K = string>(read: Index<T, K>) => async (keys: readonly K[], signal?: AbortSignal) => {
    await current(signal);
    const result = await read({ ...scope, generation, keys, signal });
    await current(signal);
    if (result.some(r => r.partition !== partition || r.selectionDigest !== selectionDigest || r.generation !== generation))
      fail("stale_snapshot");
    return result;
  };
  return {
    members: checked(b => driver.members(b)), records: checked(b => driver.records(b)),
    lexical: checked((b: ReadBatch<BlockKey>) => driver.lexical(b)),
    assertions: checked(b => driver.assertions(b)),
    outgoing: checked(b => driver.outgoing(b)), incoming: checked(b => driver.incoming(b)),
  };
}
