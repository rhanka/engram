import type { DatabaseSync } from "node:sqlite";
import { isDeepStrictEqual } from "node:util";
import { canonicalBytes } from "../../ontology-guardian/canonical-core.js";
import { buildAssertionIndex } from "./assertions.js";
import { LinkedRefusal, lockPins, parseKey } from "./index.js";
import { buildLexicalShard } from "./literal.js";
import { buildProjection, type BlockKey, type Projection, type ProjectionDriver, type ReadBatch } from "./projection.js";

const tables = ["members", "records", "lexical", "assertions"] as const;
type Table = typeof tables[number];

function check(signal?: AbortSignal) {
  if (signal?.aborted) throw new LinkedRefusal("cancellation");
}

// Recompute all derived columns, including the three incident pins, before taking a write lock.
async function rebuild(p: Projection) {
  const pins = lockPins(p.members.map(({ binding }) => ({ ...binding, actualDigest: binding.pin.contentDigest })));
  const members = p.members.map(({ storeId }, i) => ({ storeId, binding: pins[i]! }));
  const lexical = p.lexical.map(b => ({ ...b, shard: buildLexicalShard(b.shard.rows) }));
  const { assertions } = await buildAssertionIndex({ pins, stubs: [] }, p.assertions.map(a => ({
    ...a, id: parseKey(a.key).localId, source_ref: a.source, target_ref: a.target, relation_type: a.predicate,
  })));
  if (p.records.some(r => typeof r.label !== "string")) throw new LinkedRefusal("integrity_failure");
  const keys = new Set([...p.members.map(m => m.entry), ...p.records.map(r => r.key), ...assertions.map(a => a.key)]);
  for (const b of lexical) for (const { key } of b.shard.rows) {
    if (parseKey(key).kind === "presentation") keys.add(key);
    if (!keys.has(key)) throw new LinkedRefusal("integrity_failure");
  }
  for (const { source, target } of assertions) {
    if (!keys.has(source) || !keys.has(target)) throw new LinkedRefusal("integrity_failure");
  }
  return buildProjection({ ...p.header, members, lexical, records: p.records, assertions });
}

/** The caller owns the connection. No transaction spans an await. */
export function sqliteProjectionDriver(db: DatabaseSync): ProjectionDriver {
  db.exec(`
    CREATE TABLE IF NOT EXISTS linked_heads(
      partition TEXT, selection TEXT, generation TEXT, header TEXT, PRIMARY KEY(partition,selection));
    CREATE TABLE IF NOT EXISTS linked_rows(
      partition TEXT, selection TEXT, generation TEXT, kind TEXT, ref TEXT, ordinal INTEGER,
      source TEXT, target TEXT, body TEXT, PRIMARY KEY(partition,selection,generation,kind,ref));
    CREATE INDEX IF NOT EXISTS linked_out ON linked_rows(partition,source,selection,generation,kind,ordinal,body)
      WHERE source IS NOT NULL;
    CREATE INDEX IF NOT EXISTS linked_in ON linked_rows(partition,target,selection,generation,kind,ordinal,body)
      WHERE target IS NOT NULL;
    CREATE TEMP TABLE IF NOT EXISTS linked_stage(kind TEXT, body TEXT);
  `);

  async function replace(input: Projection) {
    let p: Projection, expected: Projection;
    try {
      p = JSON.parse(canonicalBytes(input));
      expected = await rebuild(p);
    } catch { throw new LinkedRefusal("integrity_failure"); }
    const { partition, selectionDigest, generation } = p.header;
    try { db.exec("BEGIN IMMEDIATE"); } catch { throw new LinkedRefusal("unavailable_data"); }
    try {
      const stage = db.prepare("INSERT INTO linked_stage VALUES (?,?)");
      const staged = db.prepare("SELECT body FROM linked_stage WHERE kind=? ORDER BY rowid");
      for (const kind of tables) for (const row of p[kind]) stage.run(kind, canonicalBytes(row));
      if (!isDeepStrictEqual(p.header, expected.header)) throw new LinkedRefusal("integrity_failure");
      for (const kind of tables) {
        const rows = staged.all(kind).map(r => r.body);
        if (!isDeepStrictEqual(rows, expected[kind].map(canonicalBytes))) throw new LinkedRefusal("integrity_failure");
      }

      db.prepare("DELETE FROM linked_rows WHERE partition=? AND selection=?").run(partition, selectionDigest);
      const published = db.prepare(`INSERT INTO linked_rows SELECT ?,?,?,kind,
        CASE kind WHEN 'members' THEN body ->> 'entry'
          WHEN 'lexical' THEN json_array(body ->> 'entry',body ->> 'block')
          ELSE body ->> 'key' END, rowid, body ->> 'source', body ->> 'target', body
        FROM linked_stage`).run(partition, selectionDigest, generation);
      if (published.changes !== tables.reduce((n, k) => n + expected[k].length, 0))
        throw new LinkedRefusal("unavailable_data");
      const switched = db.prepare(`INSERT INTO linked_heads VALUES (?,?,?,?) ON CONFLICT(partition,selection)
        DO UPDATE SET generation=excluded.generation, header=excluded.header`)
        .run(partition, selectionDigest, generation, JSON.stringify(p.header));
      if (switched.changes !== 1) throw new LinkedRefusal("unavailable_data");
      db.exec("DELETE FROM linked_stage; COMMIT");
    } catch (error) {
      if (db.isTransaction) db.exec("ROLLBACK");
      throw error instanceof LinkedRefusal ? error : new LinkedRefusal("unavailable_data");
    }
  }

  function index<T, K = string>(kind: Table, column: "ref" | "source" | "target" = "ref",
    encode: (key: K) => unknown = key => key) {
    const query = db.prepare(`SELECT r.body FROM json_each(?) b CROSS JOIN linked_rows r
      WHERE r.partition=? AND r.selection=? AND r.generation=? AND r.kind=? AND r.${column}=b.value
      ORDER BY b.key,r.ordinal`);
    return async ({ partition, selectionDigest, generation, keys, signal }: ReadBatch<K>): Promise<T[]> => {
      check(signal);
      return query.all(JSON.stringify(keys.map(encode)), partition, selectionDigest, generation, kind)
        .map(r => JSON.parse(r.body as string, (_, v) => Object.freeze(v)));
    };
  }

  const selectHead = db.prepare("SELECT generation FROM linked_heads WHERE partition=? AND selection=?");
  return {
    replace,
    async head({ partition, selectionDigest }, signal) {
      check(signal);
      return selectHead.get(partition, selectionDigest)?.generation as string | undefined;
    },
    members: index("members"), records: index("records"), assertions: index("assertions"),
    lexical: index("lexical", "ref", ({ entry, block }: BlockKey) => JSON.stringify([entry, block])),
    outgoing: index("assertions", "source"), incoming: index("assertions", "target"),
  };
}
