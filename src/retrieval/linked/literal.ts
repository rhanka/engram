import { LinkedRefusal } from "./index.js";

export const LITERAL_PROFILE = "fr-literal-v1";

export interface LexicalRow {
  readonly key: string;
  readonly sourceOrdinal: number;
  readonly name: string;
  readonly kind: string;
  readonly extra: string;
}

export interface LexicalShard {
  /** The zero-based position here is the local row number. */
  readonly rows: readonly LexicalRow[];
  readonly dictionary: readonly string[];
  /** Parallel to dictionary. First row absolute, then positive gaps. */
  readonly postings: readonly (readonly number[])[];
}

export function normalizeLiteral(text: string): string {
  if (typeof text !== "string") throw new LinkedRefusal("invalid_input");
  return text.normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replaceAll("œ", "oe")
    .replace(/[^a-z0-9.]+/g, " ")
    .trim();
}

function orderedRows(input: readonly LexicalRow[]): LexicalRow[] {
  if (!Array.isArray(input)) throw new LinkedRefusal("invalid_input");
  const keys = new Set<string>();
  const rows = Array.from(input, (row: LexicalRow) => {
    if (!row) throw new LinkedRefusal("invalid_input");
    const { key, sourceOrdinal, name, kind, extra } = row;
    if (![key, name, kind].every(s => typeof s === "string" && s.trim()) ||
        typeof extra !== "string" || keys.has(key) ||
        !Number.isSafeInteger(sourceOrdinal) || sourceOrdinal < 0) {
      throw new LinkedRefusal("invalid_input");
    }
    keys.add(key);
    return { key, sourceOrdinal, name, kind, extra };
  });
  return rows.sort((a, b) => a.sourceOrdinal - b.sourceOrdinal ||
    (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

export function buildLexicalShard(input: readonly LexicalRow[]): LexicalShard {
  const rows = orderedRows(input);
  const lists = new Map<string, { last: number; gaps: number[] }>();
  rows.forEach(({ name, kind, extra }, ordinal) => {
    const text = normalizeLiteral([name, kind, extra].join(" "));
    if (!text) return;
    for (const token of text.split(" ")) {
      const list = lists.get(token);
      if (!list) {
        lists.set(token, { last: ordinal, gaps: [ordinal] });
      } else if (list.last !== ordinal) {
        list.gaps.push(ordinal - list.last);
        list.last = ordinal;
      }
    }
  });
  const dictionary = [...lists.keys()].sort();
  return { rows, dictionary, postings: dictionary.map(token => lists.get(token)!.gaps) };
}
