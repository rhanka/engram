import { normalizeLiteral, type LexicalShard } from "./literal.js";

type GramIndex = Map<string, number[]>;

function trigrams(token: string): Set<string> {
  const grams = new Set<string>();
  for (let i = 0; i + 3 <= token.length; i++) grams.add(token.slice(i, i + 3));
  return grams;
}

function indexDictionary(dictionary: readonly string[]): GramIndex {
  const index: GramIndex = new Map();
  dictionary.forEach((token, id) => {
    for (const gram of trigrams(token)) {
      const list = index.get(gram);
      if (list) list.push(id);
      else index.set(gram, [id]);
    }
  });
  return index;
}

function matchingTokens(word: string, dictionary: readonly string[], index: GramIndex): number[] {
  const lists: number[][] = [];
  for (const gram of trigrams(word)) {
    const list = index.get(gram);
    if (!list) return [];
    lists.push(list);
  }
  lists.sort((a, b) => a.length - b.length);
  // All lists follow dictionary order, so each intersection needs only a forward scan.
  let candidates = lists[0]!;
  for (let i = 1; i < lists.length && candidates.length; i++) {
    const list = lists[i]!;
    let j = 0;
    candidates = candidates.filter(id => {
      while (j < list.length && list[j]! < id) j++;
      return list[j] === id;
    });
  }
  // Shared grams need not occur consecutively or in the right order.
  return candidates.filter(id => dictionary[id]!.includes(word));
}

function unionPostings(ids: readonly number[], postings: LexicalShard["postings"]): Set<number> {
  const rows = new Set<number>();
  for (const id of ids) {
    let row = 0;
    for (const gap of postings[id]!) {
      row += gap;
      rows.add(row);
    }
  }
  return rows;
}

/** Reuse per immutable shard. Results are unranked, zero-based offsets into shard.rows. */
export function createTrigramSearch(shard: LexicalShard): (text: string) => ReadonlySet<number> {
  const { dictionary, postings } = shard;
  const shortWords = new Map<string, number[]>();
  let index: GramIndex | undefined;

  function tokensFor(word: string): number[] {
    if (word.length >= 3) {
      index ??= indexDictionary(dictionary);
      return matchingTokens(word, dictionary, index);
    }
    const cached = shortWords.get(word);
    if (cached) return cached;
    const ids: number[] = [];
    dictionary.forEach((token, id) => {
      if (token.includes(word)) ids.push(id);
    });
    shortWords.set(word, ids);
    return ids;
  }

  return text => {
    const query = normalizeLiteral(text);
    if (!query) return new Set();
    const sets: Set<number>[] = [];
    for (const word of new Set(query.split(" "))) {
      const rows = unionPostings(tokensFor(word), postings);
      if (!rows.size) return rows;
      sets.push(rows);
    }
    sets.sort((a, b) => a.size - b.size);
    const matches = sets[0]!;
    for (let i = 1; i < sets.length && matches.size; i++) {
      const rows = sets[i]!;
      for (const row of matches) if (!rows.has(row)) matches.delete(row);
    }
    return matches;
  };
}
