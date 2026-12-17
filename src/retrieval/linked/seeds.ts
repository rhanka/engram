import { queryTerms } from "../../search.js";
import { buildBm25Index, scoreBm25, type Bm25Doc } from "../bm25.js";
import type { FusedSeed } from "../query.js";
import { reciprocalRankFusion } from "../rrf.js";
import { LinkedRefusal, validateLimits, WALK_DEFAULTS, type Digest } from "./index.js";
import { normalizeLiteral, type LexicalRow } from "./literal.js";
import { classifyLiteral, literalClasses, type SearchBinding, type SearchBlock } from "./ranking.js";
import { createTrigramSearch } from "./trigrams.js";

export const CANDIDATES = 128;
const RRF_K = 60;
export interface LinkedSeedOptions {
  subqueries?: readonly string[];
  seeds?: number;
  signal?: AbortSignal;
}
export interface LinkedSeed extends FusedSeed { destinationKeys: string[] }

type Hit = { row: LexicalRow; count: number; bucket: number; id: string; destinationKey: string };
function compare(a: string, b: string) { return a < b ? -1 : a > b ? 1 : 0; }
function order(a: Hit, b: Hit) {
  return b.count - a.count || a.bucket - b.bucket || a.row.sourceOrdinal - b.row.sourceOrdinal ||
    compare(a.row.key, b.row.key) || compare(a.id, b.id);
}

/** Bind immutable, already scoped blocks and approved subject fields for one snapshot. */
export function createLinkedSeeds(snapshot: Digest, blocks: readonly SearchBlock[],
  binding: (resultKey: string) => SearchBinding, document: (subject: string) => Partial<Bm25Doc>) {
  const sources = blocks.map(({ shard }) => shard && { shard, find: createTrigramSearch(shard) });
  return async function select(question: string, options: LinkedSeedOptions = {}) {
    if (typeof question !== "string") throw new LinkedRefusal("invalid_input");
    validateLimits(options);
    validateLimits({ text: question });
    const { subqueries = [], seeds: limit = WALK_DEFAULTS.seeds, signal } = options;
    if (signal !== undefined && !(signal instanceof AbortSignal)) throw new LinkedRefusal("invalid_input");
    const check = () => { if (signal?.aborted) throw new LinkedRefusal("cancellation"); };
    check();
    const queries = [question, ...subqueries];
    const reasons = new Set<string>();
    async function scan(terms: Set<string>, visit: (row: LexicalRow, count: number) => void) {
      for (const [i, source] of sources.entries()) {
        if (i) {
          await new Promise<void>(resolve => setTimeout(resolve, 0));
          check();
        }
        if (!source) {
          reasons.add("missing_optional_block");
          continue;
        }
        const counts = new Map<number, number>();
        for (const term of terms) {
          for (const id of source.find(term)) counts.set(id, (counts.get(id) ?? 0) + 1);
        }
        for (const [id, count] of counts) visit(source.shard.rows[id]!, count);
      }
    }

    // Keep only the best occurrence per subject, bounded even between shards.
    function admit(list: Hit[], hit: Hit) {
      const old = list.findIndex(h => h.id === hit.id);
      if (old >= 0) {
        if (order(list[old]!, hit) <= 0) return;
        list.splice(old, 1);
      }
      if (list.length === CANDIDATES) {
        reasons.add("candidates");
        if (order(list.at(-1)!, hit) <= 0) return;
        list.pop();
      }
      list.push(hit);
      list.sort(order);
    }
    const lexical: Hit[][] = [], direct = new Set<string>(), allTerms = new Set<string>();
    for (const text of queries) {
      const query = normalizeLiteral(text);
      if (!query) { lexical.push([]); continue; }
      const terms = new Set(query.split(" "));
      for (const term of terms) allTerms.add(term);
      const subjects: Hit[] = [], pages: Hit[] = [];
      await scan(terms, (row, count) => {
        const { subjectRefs, destinationKey } = binding(row.key);
        const bucket = literalClasses.indexOf(classifyLiteral(normalizeLiteral(row.name), query));
        const hit = { row, count, bucket, destinationKey };
        if (!subjectRefs.length) admit(pages, { ...hit, id: destinationKey });
        for (const id of subjectRefs) admit(subjects, { ...hit, id });
      });
      lexical.push(subjects);
      for (const hit of pages) direct.add(hit.id);
    }

    const first = new Map(lexical.flat().reverse().map(h => [h.id, h.destinationKey]));
    const ids = [...first.keys()].sort();
    const index = buildBm25Index(ids.map(id => ({ label: "", ...document(id) })));
    const primary = new Map<string, number>();
    const lists = queries.flatMap((text, i) => {
      const ranked = scoreBm25(index, queryTerms(text)).map(({ doc, score }) => {
        const id = ids[doc]!;
        if (!i) primary.set(id, score);
        return id;
      });
      return [lexical[i]!.map(h => h.id), ranked];
    });
    const fused = reciprocalRankFusion(lists, { k: RRF_K }).slice(0, limit);
    // Revisit postings for alternate destinations, even for aliases displaced before a later win.
    const evidence = new Map(fused.map(({ id }) => [id, new Set<string>()]));
    if (fused.length) await scan(allTerms, row => {
      const { subjectRefs, destinationKey } = binding(row.key);
      for (const id of subjectRefs) evidence.get(id)?.add(destinationKey);
    });
    const seeds: LinkedSeed[] = fused.map(({ id, score, rank }) => ({
      nodeId: id, fusedScore: score, fusedRank: rank, bm25Score: primary.get(id),
      destinationKeys: [...new Set([first.get(id)!, ...[...evidence.get(id)!].sort()])],
    }));
    check();
    return { snapshot, seeds, direct: [...direct], complete: !reasons.size, reasons: [...reasons].sort(),
      reason: seeds.length ? undefined : "no_seed", candidateCount: ids.length, k: RRF_K };
  };
}
