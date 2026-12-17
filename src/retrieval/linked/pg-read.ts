import { isDeepStrictEqual } from "node:util";
import { isDigest } from "../../ontology-guardian/types.js";
import { LinkedRefusal } from "./index.js";
import { pgStage, pgTables, type PgStageClient } from "./pg-stage.js";
import { projectionReader, type ProjectionDriver, type ProjectionScope, type ProjectionSet } from "./projection.js";

/** Live grant for this partition and selection. Erasures are fully qualified logical keys. */
export interface PgAuthority {
  readonly fence: string;
  readonly storeIds: readonly string[];
  readonly erased: readonly string[];
}

type Indexes = Omit<ProjectionDriver, "replace" | "head">;
function indexes(client: PgStageClient, set: ProjectionSet, access: PgAuthority): Indexes {
  const { partition, selectionDigest, generation } = set;
  const tables = pgTables(generation);
  const params = [partition, selectionDigest, generation, access.storeIds, access.erased];
  const scope = "t.partition=$1 AND t.data->>'selectionDigest'=$2 AND t.data->>'generation'=$3";
  const members = `WITH m AS (SELECT key, data, data->'binding' AS pin FROM ${tables.members}
WHERE partition=$1 AND data->>'selectionDigest'=$2 AND data->>'generation'=$3
AND data->>'storeId'=ANY($4::text[]) AND NOT (key=ANY($5::text[])))`;
  const edges = `${members}, a AS NOT MATERIALIZED (
SELECT t.* FROM ${tables.assertions} t
JOIN m o ON o.key=t.owner AND o.pin=t.owner_pin
JOIN m s ON s.pin=t.source_pin JOIN m d ON d.pin=t.target_pin
WHERE ${scope}
AND NOT (ARRAY[t.key,t.source,t.target] && $5::text[]))`;
  const select = "SELECT t.data, k.ord::int AS ord FROM";
  const keys = "JOIN unnest($6::text[]) WITH ORDINALITY k(id,ord) ON";
  const directory = `${members}
${select} m t ${keys} t.key=k.id`;
  const records = `${members}
${select} ${tables.records} t ${keys} t.key=k.id
JOIN m ON m.pin=t.data->'entryPin'
WHERE ${scope}
AND NOT (t.key=ANY($5::text[]))`;
  // A shard is indivisible. Never expose postings or terms for a hidden row.
  const lexical = `${edges}
${select} ${tables.lexical} t
JOIN unnest($6::text[],$7::text[]) WITH ORDINALITY k(id,block,ord) ON t.key=k.id AND t.block=k.block
JOIN m ON m.key=t.key AND m.pin=t.data->'entryPin' AND m.data->'blocks' ? t.block
WHERE ${scope}
AND NOT EXISTS (SELECT FROM jsonb_array_elements(t.data->'shard'->'rows') j
WHERE j->>'key'=ANY($5::text[]) OR (split_part(j->>'key','/',3)='assertion'
AND NOT EXISTS (SELECT FROM a WHERE a.key=j->>'key')))`;

  async function batch<T>(sql: string, ...values: unknown[]): Promise<T[]> {
    const { rows } = await client.query(sql, [...params, ...values]);
    // Preserve input order and multiplicity. Incident ties use UTF-16 key order.
    const ordered = rows as { ord: number; data: T & { key?: string } }[];
    return ordered.sort((a, b) => a.ord - b.ord || compare(a.data.key, b.data.key)).map(r => r.data);
  }
  const incident = (side: "key" | "source" | "target"): Indexes["assertions"] =>
    b => batch(`${edges}
${select} a t ${keys} t.${side}=k.id`, b.keys);
  return {
    members: b => batch(directory, b.keys),
    records: b => batch(records, b.keys),
    lexical: b => batch(lexical, b.keys.map(k => k.entry), b.keys.map(k => k.block)),
    assertions: incident("key"), outgoing: incident("source"), incoming: incident("target"),
  };
}
function compare(a = "", b = "") { return a < b ? -1 : a > b ? 1 : 0; }

/** Use an exclusive client. Await all reads inside work and publish only the resolved result.
 * The host supplies current principal grants and normalized tombstones on each authorization. */
export async function pgRead<T>(
  client: PgStageClient, set: ProjectionSet, authorize: (scope: ProjectionScope) => Promise<PgAuthority>,
  work: (read: ReturnType<typeof projectionReader>) => Promise<T>,
): Promise<T> {
  const { partition, selectionDigest, generation } = set;
  if (typeof partition !== "string" || !partition || !isDigest(selectionDigest) || !isDigest(generation))
    throw new LinkedRefusal("stale_snapshot");
  const scope = Object.freeze({ partition, selectionDigest });
  const pinned = { ...scope, generation };
  let transaction = false;
  try {
    const access = structuredClone(await authorize(scope));
    async function head() {
      const result = await client.query(
        "SELECT generation FROM linked_heads WHERE partition=$1 AND selection=$2 AND header->>'fence'=$3",
        [partition, selectionDigest, access.fence]).catch(error => {
          if (error?.code === "42P01") throw new LinkedRefusal("stale_snapshot");
          throw error;
        });
      return result.rows[0]?.generation as string | undefined;
    }
    transaction = true;
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ");
    let open = true;
    const read = projectionReader({
      ...pgStage(client), ...indexes(client, pinned, access),
      async head(_, signal) {
        if (!open) throw new LinkedRefusal("closed_session");
        if (signal?.aborted) throw new LinkedRefusal("cancellation");
        const current = await head();
        if (signal?.aborted) throw new LinkedRefusal("cancellation");
        return current;
      },
    }, pinned);
    let result: T;
    try { result = await work(read); }
    finally { open = false; }
    await client.query("COMMIT");
    transaction = false;
    // Repeatable read cannot see a switch committed during the callback.
    if (await head() !== generation || !isDeepStrictEqual(access, await authorize(scope)))
      throw new LinkedRefusal("stale_snapshot");
    return result;
  } catch (error) {
    if (transaction) await client.query("ROLLBACK").catch(() => { throw new LinkedRefusal("unavailable_data"); });
    throw error instanceof LinkedRefusal ? error : new LinkedRefusal("unavailable_data");
  }
}
