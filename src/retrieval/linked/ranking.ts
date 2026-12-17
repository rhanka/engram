import { LinkedRefusal, QUERY_LIMITS, validateLimits, type Digest } from "./index.js";
import { normalizeLiteral, type LexicalRow, type LexicalShard } from "./literal.js";
import { createTrigramSearch } from "./trigrams.js";

export interface SearchBlock {
  readonly entryKey: string;
  /** Only an unavailable optional block may be represented by null. */
  readonly shard: LexicalShard | null;
}
export interface SearchOptions {
  entries?: readonly string[];
  kinds?: readonly string[];
  limit?: number;
  cursor?: string;
  signal?: AbortSignal;
}
export interface SearchBinding {
  destinationKey: string;
  subjectRefs: readonly string[];
}

const classes = ["exact", "prefix", "substring", "other"] as const;
type MatchClass = typeof classes[number];
type Candidate = { row: LexicalRow; entryKey: string; matchClass: MatchClass };

function classify(title: string, query: string): MatchClass {
  if (title === query) return "exact";
  if (title.startsWith(query)) return "prefix";
  return title.includes(query) ? "substring" : "other";
}

function invalid(): never { throw new LinkedRefusal("invalid_input"); }
const validFilter = (values: unknown) =>
  Array.isArray(values) && Array.from(values).every(v => typeof v === "string" && v.trim());
function filterSet(values?: readonly string[]) {
  if (values === undefined) return undefined;
  if (!validFilter(values)) invalid();
  return [...new Set(values)].sort();
}

function cursorKey(cursor: string, snapshot: Digest): string {
  if (typeof cursor !== "string") invalid();
  let parts: unknown;
  try { parts = JSON.parse(cursor); } catch { return invalid(); }
  if (!Array.isArray(parts) || parts.length !== 7 || typeof parts[0] !== "string") invalid();
  if (typeof parts[1] !== "string") invalid();
  if (![parts[2], parts[3]].every(v => v === null || validFilter(v))) invalid();
  if (!classes.includes(parts[4]) || !Number.isSafeInteger(parts[5]) || parts[5] < 0 ||
      typeof parts[6] !== "string" || !parts[6]) invalid();
  if (parts[0] !== snapshot) throw new LinkedRefusal("stale_snapshot");
  return parts[6];
}

/** Bind once per immutable snapshot. Resolve reviewed bindings only for the returned page. */
export function createLinkedSearch(snapshot: Digest, blocks: readonly SearchBlock[],
  binding: (key: string) => SearchBinding) {
  const sources = blocks.map(({ entryKey, shard }) => shard === null
    ? { entryKey, shard }
    : { entryKey, shard, find: createTrigramSearch(shard) });
  return async function search(text: string, options: SearchOptions = {}) {
    if (!options || typeof options !== "object" || Array.isArray(options)) invalid();
    const { limit = QUERY_LIMITS.searchDefault, cursor, signal } = options;
    if (signal !== undefined && typeof signal?.aborted !== "boolean") invalid();
    const check = () => { if (signal?.aborted) throw new LinkedRefusal("cancellation"); };
    check();
    validateLimits({ text, limit });
    if (!limit) invalid();
    const query = normalizeLiteral(text);
    const entries = filterSet(options.entries), kinds = filterSet(options.kinds);
    const lastKey = cursor === undefined ? undefined : cursorKey(cursor, snapshot);
    const encode = ({ matchClass, row }: Candidate) =>
      JSON.stringify([snapshot, query, entries, kinds, matchClass, row.sourceOrdinal, row.key]);

    const buckets: Record<MatchClass, Candidate[]> = { exact: [], prefix: [], substring: [], other: [] };
    const reasons = new Set<string>();
    let started = false;
    for (const { entryKey, shard, find } of sources) {
      if (!query) break;
      if (entries && !entries.includes(entryKey)) continue;
      if (started) await new Promise<void>(resolve => setTimeout(resolve, 0));
      started = true;
      check();
      if (!shard) {
        reasons.add("missing_optional_block");
        continue;
      }
      for (const id of find(query)) {
        const row = shard.rows[id]!;
        if (kinds && !kinds.includes(row.kind)) continue;
        const matchClass = classify(normalizeLiteral(row.name), query);
        buckets[matchClass].push({ row, entryKey, matchClass });
      }
    }
    check();
    const ranked = classes.flatMap(c => buckets[c].sort((a, b) =>
      a.row.sourceOrdinal - b.row.sourceOrdinal || (a.row.key < b.row.key ? -1 : a.row.key > b.row.key ? 1 : 0)));
    let start = 0;
    if (cursor !== undefined) {
      const last = ranked.findIndex(hit => hit.row.key === lastKey);
      // Round-trip the actual match to validate the full scope and rank, including canonical encoding.
      if (last < 0 || encode(ranked[last]!) !== cursor) invalid();
      start = last + 1;
    }
    const page = ranked.slice(start, start + limit);
    const complete = !reasons.size;
    const nextCursor = complete && start + limit < ranked.length ? encode(page.at(-1)!) : undefined;
    const hits = page.map(({ row, entryKey, matchClass }) => {
      const { destinationKey, subjectRefs } = binding(row.key);
      return { entryKey, key: row.key, label: row.name, kind: row.kind, matchClass,
        destinationKey, subjectRefs: [...subjectRefs] };
    });
    check();
    return { snapshot, complete, reasons: [...reasons], hits, total: ranked.length, nextCursor };
  };
}

export { classes as literalClasses, classify as classifyLiteral };
