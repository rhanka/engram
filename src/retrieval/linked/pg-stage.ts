import { isDeepStrictEqual } from "node:util";
import { isDigest } from "../../ontology-guardian/types.js";
import { LinkedRefusal, type Digest } from "./index.js";
import { buildProjection, type Projection, type ProjectionDriver } from "./projection.js";

/** One exclusively checked-out pg.Client or PoolClient, with a trusted, fixed search_path. */
export interface PgStageClient {
  query(sql: string, values?: unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
}

// Encode all digest bits within PostgreSQL's identifier limit. Only the encoded suffix enters SQL.
export function pgTables(generation: Digest) {
  if (!isDigest(generation)) throw new LinkedRefusal("invalid_input");
  const suffix = Buffer.from(generation, "hex").toString("base64url");
  const name = (kind: string) => `"linked_${kind}_${suffix}"`;
  return { members: name("members"), records: name("records"), lexical: name("lexical"),
    assertions: name("assertions"), source: name("source"), target: name("target") };
}
type Tables = ReturnType<typeof pgTables>;
const heads = 'CREATE TABLE IF NOT EXISTS linked_heads (partition text COLLATE "C", selection text COLLATE "C", ' +
  'generation text NOT NULL, header jsonb NOT NULL, PRIMARY KEY(partition, selection))';
const activate = `INSERT INTO linked_heads VALUES ($1, $2, $3, $4)
ON CONFLICT (partition, selection) DO UPDATE SET generation=excluded.generation, header=excluded.header
RETURNING generation`;

async function stage(client: PgStageClient, p: Projection, tables: Tables) {
  const { members, records, lexical, assertions } = tables;
  const columns = 'partition text COLLATE "C", key text COLLATE "C", data jsonb NOT NULL';
  const create = (table: string, extra = "", keys = "") =>
    client.query(`CREATE TABLE IF NOT EXISTS ${table} (${columns}${extra}, PRIMARY KEY(partition, key${keys}))`);
  await client.query(heads);
  await create(members);
  await create(records);
  await create(lexical, ', block text COLLATE "C"', ", block");
  await create(assertions, ', source text COLLATE "C", target text COLLATE "C", owner text COLLATE "C", ' +
    'owner_pin jsonb, source_pin jsonb, target_pin jsonb');
  for (const side of ["source", "target"] as const) {
    await client.query(`CREATE INDEX IF NOT EXISTS ${tables[side]} ON ${assertions} (partition, ${side}) ` +
      "INCLUDE (key, owner, owner_pin, source_pin, target_pin)");
  }
  // Idempotent replay skips exact rows only. Different data for an existing key must fail.
  const insert = (table: string, fields: string, rows: readonly unknown[]) =>
    client.query(`INSERT INTO ${table} SELECT $1, ${fields} FROM jsonb_array_elements($2::jsonb) j ` +
      `EXCEPT SELECT * FROM ${table} WHERE partition=$1`,
      [p.header.partition, JSON.stringify(rows)]);
  await insert(members, "j->>'entry', j", p.members);
  await insert(records, "j->>'key', j", p.records);
  await insert(lexical, "j->>'entry', j, j->>'block'", p.lexical);
  await insert(assertions, "j->>'key', j, j->>'source', j->>'target', j->>'owner', " +
    "j->'ownerPin', j->'sourcePin', j->'targetPin'", p.assertions);
}

// Count only joined rows. Presentation keys live in lexical shards, entry keys in membership.
function validation({ members, records, lexical, assertions }: Tables) {
  return `WITH m AS (SELECT key, data->'binding' AS pin, data->'blocks' AS blocks FROM ${members} WHERE partition=$1),
r AS (SELECT t.key, m.pin FROM ${records} t JOIN m ON m.pin=t.data->'entryPin' WHERE t.partition=$1),
l AS (SELECT t.data, m.pin FROM ${lexical} t JOIN m ON m.key=t.key AND m.pin=t.data->'entryPin'
  AND m.blocks ? t.block WHERE t.partition=$1),
a AS (SELECT t.* FROM ${assertions} t JOIN m ON m.key=t.owner AND m.pin=t.owner_pin WHERE t.partition=$1),
vertices AS (SELECT key, pin FROM m UNION ALL SELECT key, pin FROM r UNION ALL SELECT key, owner_pin FROM a
  UNION ALL SELECT j->>'key', pin FROM l, jsonb_array_elements(data->'shard'->'rows') j
  WHERE split_part(j->>'key','/',3)='presentation')
SELECT (SELECT count(*) FROM m)=$2 AND (SELECT count(*) FROM r)=$3 AND (SELECT count(*) FROM l)=$4
  AND (SELECT count(*) FROM a WHERE EXISTS (SELECT FROM vertices WHERE key=a.source AND pin=a.source_pin)
    AND EXISTS (SELECT FROM vertices WHERE key=a.target AND pin=a.target_pin))=$5
  AND NOT EXISTS (SELECT FROM l, jsonb_array_elements(data->'shard'->'rows') j
    WHERE NOT EXISTS (SELECT FROM vertices WHERE key=j->>'key' AND pin=l.pin)) AS valid`;
}

/** Publication side of ProjectionDriver. The caller owns the connection and live authority fence. */
export function pgStage(client: PgStageClient): Pick<ProjectionDriver, "replace" | "head"> {
  return {
    async replace(projection) {
      const p = await buildProjection({ ...projection, ...projection.header });
      if (!isDeepStrictEqual(p, projection)) throw new LinkedRefusal("integrity_failure");
      const { partition, selectionDigest, generation } = p.header;
      const tables = pgTables(generation);
      try {
        await client.query("BEGIN");
        await stage(client, p, tables);
        const check = await client.query(validation(tables),
          [partition, p.members.length, p.records.length, p.lexical.length, p.assertions.length]);
        if (check.rows[0]?.valid !== true) throw new LinkedRefusal("integrity_failure");
        const result = await client.query(activate, [partition, selectionDigest, generation, JSON.stringify(p.header)]);
        if (result.rows[0]?.generation !== generation) throw new LinkedRefusal("integrity_failure");
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK").catch(() => { throw new LinkedRefusal("unavailable_data"); });
        if ((error as { code?: string })?.code === "23505") throw new LinkedRefusal("integrity_failure");
        throw error instanceof LinkedRefusal ? error : new LinkedRefusal("unavailable_data");
      }
    },
    async head({ partition, selectionDigest }, signal) {
      if (signal?.aborted) throw new LinkedRefusal("cancellation");
      const result = await client.query("SELECT generation FROM linked_heads WHERE partition=$1 AND selection=$2",
        [partition, selectionDigest]).catch(error => {
          if (error?.code === "42P01") return { rows: [] };
          throw new LinkedRefusal("unavailable_data");
        });
      if (signal?.aborted) throw new LinkedRefusal("cancellation");
      const row = result.rows[0];
      if (row && !isDigest(row.generation)) throw new LinkedRefusal("integrity_failure");
      return row?.generation as Digest | undefined;
    },
  };
}
