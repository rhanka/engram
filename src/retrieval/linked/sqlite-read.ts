import type { DatabaseSync } from "node:sqlite";
import { buildAssertionIndex, type AssertionIndex } from "./assertions.js";
import { LinkedRefusal, parseKey } from "./index.js";
import { projectionReader, type BlockKey, type Projection, type ProjectionSet, type ReadBatch } from "./projection.js";
import { sqliteProjectionDriver } from "./sqlite-stage.js";
import { validateWalkInputs, walk, type WalkOptions, type WalkSource } from "./walk.js";

type Table = Exclude<keyof Projection, "header">;

/** Bind an already authorized entry list to one immutable generation on the caller's connection. */
export function sqliteReader(db: DatabaseSync, set: ProjectionSet, entries: readonly string[], currentFence: () => string) {
  if (db.isTransaction) throw new LinkedRefusal("unavailable_data");
  const driver = sqliteProjectionDriver(db);
  const { partition, selectionDigest, generation } = set;
  const header = db.prepare(`SELECT header FROM linked_heads WHERE partition=? AND selection=? AND generation=?`)
    .get(partition, selectionDigest, generation);
  if (!header) throw new LinkedRefusal("stale_snapshot");
  const { snapshot, fence }: Projection["header"] = JSON.parse(header.header as string);
  const allowed = [...new Set(entries)];

  async function head(signal?: AbortSignal) {
    // A caller-owned transaction can keep seeing an old head after another connection commits.
    if (db.isTransaction) throw new LinkedRefusal("unavailable_data");
    const active = await driver.head({ partition, selectionDigest }, signal);
    return currentFence() === fence ? active : undefined;
  }

  // Staging canonicalizes every pin. Compare complete bindings, including revision and verification method.
  // Each statement reads membership and the requested rows in the same implicit SQLite read transaction.
  function index<T extends Table, K = string>(kind: T, column: "ref" | "source" | "target" = "ref",
    encode: (key: K) => string = key => String(key)) {
    const pins = kind === "assertions" ? ["ownerPin", "sourcePin", "targetPin"] : ["entryPin"];
    const visible = kind === "members" ? "r.ref IN (SELECT ref FROM permitted)" :
      pins.map(pin => `r.body -> '${pin}' IN (SELECT binding FROM permitted)`).join(" AND ");
    const sql = db.prepare(`WITH permitted AS MATERIALIZED (
        SELECT m.ref, m.body -> 'binding' AS binding FROM json_each($scope) s CROSS JOIN linked_rows m
        WHERE (m.partition,m.selection,m.generation)=($partition,$selection,$generation)
          AND m.kind='members' AND m.ref=s.value)
      SELECT r.body FROM json_each($keys) b CROSS JOIN linked_rows r
      WHERE (r.partition,r.selection,r.generation)=($partition,$selection,$generation)
        AND r.kind=$kind AND r.${column}=b.value AND ${visible}
      ORDER BY b.key,r.ordinal`);
    return (scope: string) => async ({ keys }: ReadBatch<K>): Promise<Projection[T][number][]> =>
      sql.all({ partition, selection: selectionDigest, generation, scope, kind, keys: JSON.stringify(keys.map(encode)) })
        .map(row => JSON.parse(row.body as string, (_, value) => Object.freeze(value)));
  }
  const members = index("members"), records = index("records"), assertions = index("assertions");
  const outgoing = index("assertions", "source"), incoming = index("assertions", "target");
  const lexical = index("lexical", "ref", ({ entry, block }: BlockKey) => JSON.stringify([entry, block]));

  function bind(entries: readonly string[]) {
    const scope = JSON.stringify(entries);
    const read = projectionReader({
      replace: driver.replace, head: (_, signal) => head(signal),
      members: members(scope), records: records(scope), assertions: assertions(scope),
      outgoing: outgoing(scope), incoming: incoming(scope), lexical: lexical(scope),
    }, { partition, selectionDigest, generation });
    async function readIncident(keys: readonly string[], direction: "out" | "in", signal?: AbortSignal) {
      if (direction !== "out" && direction !== "in") throw new LinkedRefusal("invalid_input");
      return direction === "out" ? read.outgoing(keys, signal) : read.incoming(keys, signal);
    }
    return { ...read, readIncident };
  }
  const read = bind(allowed);

  async function readLexical(entries: readonly string[], signal?: AbortSignal) {
    const directory = await read.members([...new Set(entries)], signal);
    return read.lexical(directory.flatMap(({ entry, blocks }) => blocks.map(block => ({ entry, block }))), signal);
  }

  async function scopedWalk(refs: readonly string[], options: WalkOptions = {}) {
    const { signal, direction, scope } = validateWalkInputs(refs, options, allowed);
    // The reader grant supplies the default scope.
    const members = await read.members([...scope!], signal);
    const selected = members.map(m => m.entry);
    const scoped = bind(selected);
    const pins = members.map(m => m.binding);
    const blocks = members.map(m => ({ owner: m.entry, block: "incident" }));
    async function layer(keys: readonly string[]) {
      const sides = direction === "both" ? ["out", "in"] as const : [direction];
      const rows = await Promise.all(sides.map(side => scoped.readIncident(keys, side, signal)));
      return buildAssertionIndex({ pins, stubs: [] }, rows.flat().map(a => ({
        ...a, id: parseKey(a.key).localId, source_ref: a.source, relation_type: a.predicate, target_ref: a.target,
      })));
    }
    // All owners see the same frontier. Share the two endpoint lookups, then let walk filter by owner.
    const layers = new Map<string, Promise<AssertionIndex>>();
    const source: WalkSource = {
      snapshot, blocks: () => blocks,
      read({ keys }) {
        const id = JSON.stringify(keys);
        const batch = layers.get(id) ?? layer(keys);
        layers.set(id, batch);
        return batch;
      },
    };
    const result = await walk(source, refs, { ...options, signal, direction, scope: selected });
    if (await head(signal) !== generation) throw new LinkedRefusal("stale_snapshot");
    return result;
  }
  return { ...read, readRecords: read.records, readDirectory: read.members, readLexical, walk: scopedWalk };
}
