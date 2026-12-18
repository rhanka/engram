import { expect, it } from "vitest";
import { pgRead } from "../src/retrieval/linked/pg-read.js";

const partition = "orchard", selectionDigest = "1".repeat(64);
const generation = "dbcf27c27b4204f99737a89cb9db76132bd3b0463ca87e282cd8e251618c14dd";
const set = { partition, selectionDigest, generation };
const suffix = "288nwntCBPmXN6icudt2EyvTsEY8qH4oLNjiUWGMFN0";
const alpha = "engram:example-catalog/ALPHA/entry/", beta = "engram:example-catalog/BETA/entry/";
const x = "engram:example-catalog/ALPHA/record/x", y = "engram:example-catalog/BETA/record/y";
const claim = "engram:example-catalog/GAMMA/assertion/growth";
const access = { fence: "season", storeIds: ["a", "b", "g"], erased: [x + "x"] };
const params = [partition, selectionDigest, generation, ["a", "b", "g"], [x + "x"]];
const head = ["SELECT generation FROM linked_heads WHERE partition=$1 AND selection=$2 AND header->>'fence'=$3",
  [partition, selectionDigest, "season"]];
const members = `WITH m AS (SELECT key, data, data->'binding' AS pin FROM "linked_members_${suffix}"
WHERE partition=$1 AND data->>'selectionDigest'=$2 AND data->>'generation'=$3
AND data->>'storeId'=ANY($4::text[]) AND NOT (key=ANY($5::text[])))`;
const edges = `${members}, a AS NOT MATERIALIZED (
SELECT t.* FROM "linked_assertions_${suffix}" t
JOIN m o ON o.key=t.owner AND o.pin=t.owner_pin
JOIN m s ON s.pin=t.source_pin JOIN m d ON d.pin=t.target_pin
WHERE t.partition=$1 AND t.data->>'selectionDigest'=$2 AND t.data->>'generation'=$3
AND NOT (ARRAY[t.key,t.source,t.target] && $5::text[]))`;
const keys = "JOIN unnest($6::text[]) WITH ORDINALITY k(id,ord) ON ";
const directory = `${members}
SELECT t.data, k.ord::int AS ord FROM m t ${keys}t.key=k.id`;
const records = `${members}
SELECT t.data, k.ord::int AS ord FROM "linked_records_${suffix}" t ${keys}t.key=k.id
JOIN m ON m.pin=t.data->'entryPin'
WHERE t.partition=$1 AND t.data->>'selectionDigest'=$2 AND t.data->>'generation'=$3
AND NOT (t.key=ANY($5::text[]))`;
const lexical = `${edges}
SELECT t.data, k.ord::int AS ord FROM "linked_lexical_${suffix}" t
JOIN unnest($6::text[],$7::text[]) WITH ORDINALITY k(id,block,ord) ON t.key=k.id AND t.block=k.block
JOIN m ON m.key=t.key AND m.pin=t.data->'entryPin' AND m.data->'blocks' ? t.block
WHERE t.partition=$1 AND t.data->>'selectionDigest'=$2 AND t.data->>'generation'=$3
AND NOT EXISTS (SELECT FROM jsonb_array_elements(t.data->'shard'->'rows') j
WHERE j->>'key'=ANY($5::text[]) OR (split_part(j->>'key','/',3)='assertion'
AND NOT EXISTS (SELECT FROM a WHERE a.key=j->>'key')))`;
const incident = `${edges}
SELECT t.data, k.ord::int AS ord FROM a t ${keys}`;

it("linked-pg-read runs all six indexes in one snapshot and verifies the live head after commit", async () => {
  const calls: unknown[] = [];
  const result = await pgRead({ async query(sql, values) {
    calls.push([sql, values]);
    if (sql.startsWith("SELECT generation")) return { rows: [{ generation }] };
    if (sql === directory) return { rows: [
      { ord: 2, data: { ...set, entry: beta, blocks: ["b"] } },
      { ord: 1, data: { ...set, entry: alpha, blocks: ["a", "z"] } },
    ] };
    if (sql === records) return { rows: [{ ord: 2, data: { ...set, key: x } }, { ord: 1, data: { ...set, key: y } }] };
    if (sql === lexical) return { rows: [{ ord: 3, data: { ...set, entry: beta, block: "b" } }] };
    if (sql.startsWith(incident)) return { rows: ["z", "a", "m"].map(id => ({
      ord: 1, data: { ...set, key: claim + id, source: x, target: y },
    })) };
    return { rows: [] };
  } }, set, async () => access, async read => {
    const entries = await read.members([alpha, beta]);
    const blocks = entries.flatMap(({ entry, blocks }) => blocks.map(block => ({ entry, block })));
    const rows = await read.records([y, x]);
    const hits = await read.lexical(blocks);
    const claims = await read.assertions([claim]);
    const outgoing = await read.outgoing([x, y]);
    const incoming = await read.incoming([y, x]);
    return { rows, hits, claims, outgoing, incoming };
  });
  const expected = ["a", "m", "z"].map(id => ({ ...set, key: claim + id, source: x, target: y }));
  expect(result).toStrictEqual({
    rows: [{ ...set, key: y }, { ...set, key: x }], hits: [{ ...set, entry: beta, block: "b" }],
    claims: expected, outgoing: expected, incoming: expected,
  });
  expect(calls).toStrictEqual([
    ["BEGIN ISOLATION LEVEL REPEATABLE READ", undefined],
    head, [directory, [...params, [alpha, beta]]], head,
    head, [records, [...params, [y, x]]], head,
    head, [lexical, [...params, [alpha, alpha, beta], ["a", "z", "b"]]], head,
    head, [incident + "t.key=k.id", [...params, [claim]]], head,
    head, [incident + "t.source=k.id", [...params, [x, y]]], head,
    head, [incident + "t.target=k.id", [...params, [y, x]]], head,
    ["COMMIT", undefined], head,
  ]);
});
