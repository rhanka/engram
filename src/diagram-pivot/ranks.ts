// engram.codec-port/0.1 — the rank facts the canonical view layer owns (r5 §2.3).
// A rank is read back, never recomputed: per (view, record) the live ranks and a
// high-water mark, -1 before the first draw; a rank up to the mark that is not
// live is retired and never reused within the incarnation. The request carries
// these facts per section and the entry is omitted for the default (live [0],
// high-water 0). Owner decision 12/12: only rank 0 is built, so a rank above 0 is
// refused with `codec-occurrence-repeated`.
import type { CodecDiagnostic, Rank, Refused } from "./port.js";
import { invalid, isRecord, refuse, unknownFields } from "./check-internal.js";
import { occurrenceKey } from "./keys.js";
import type { Keyed, OccurrenceAddress } from "./keys.js";
import { RANK_FIELDS } from "./request-schema.js";

export interface RankFacts {
  readonly recordRef: string;
  readonly live: readonly number[];
  readonly highWater: number;
  readonly retired: readonly number[];
}

export type RankTable = ReadonlyMap<string, RankFacts>;
type RankRow = Omit<RankFacts, "retired">;

const DEFAULT_LIVE: readonly number[] = Object.freeze([0]);
const NO_RETIRED: readonly number[] = Object.freeze([]);

function repeated(path: string): CodecDiagnostic {
  return {
    kind: "refused",
    code: "codec-occurrence-repeated",
    message: "a rank above 0 is designed, not built: only rank 0 exists in engram.codec-port/0.1",
    path,
  };
}

function readFacts(value: unknown, path: string, diagnostics: CodecDiagnostic[], allowRanks: boolean): RankRow | undefined {
  if (!isRecord(value)) {
    diagnostics.push(invalid(path, "a rank is an object"));
    return undefined;
  }
  unknownFields(value, RANK_FIELDS, path, diagnostics);
  const recordRef = value.recordRef;
  if (typeof recordRef !== "string" || recordRef.trim().length === 0) {
    diagnostics.push(invalid(`${path}.recordRef`, "recordRef is a non-empty string"));
    return undefined;
  }
  const live = value.live;
  if (!Array.isArray(live) || ![...live].every((rank) => Number.isInteger(rank) && rank >= 0)) {
    diagnostics.push(invalid(`${path}.live`, "live is an array of ranks from 0"));
    return undefined;
  }
  const highWater = value.highWater;
  if (typeof highWater !== "number" || !Number.isInteger(highWater) || highWater < -1) {
    diagnostics.push(invalid(`${path}.highWater`, "highWater is an integer from -1"));
    return undefined;
  }
  if (!allowRanks && live.some((rank) => rank > 0)) {
    diagnostics.push(repeated(`${path}.live`));
    return undefined;
  }
  if (!allowRanks && highWater > 0) {
    diagnostics.push(repeated(`${path}.highWater`));
    return undefined;
  }
  if (new Set(live).size !== live.length || live.some((rank) => rank > highWater)) {
    diagnostics.push(invalid(`${path}.live`, "live ranks are unique and at most highWater"));
    return undefined;
  }
  if (highWater === 0 && live.length === 1) {
    diagnostics.push(invalid(`${path}.live`, "omit the default rank entry"));
    return undefined;
  }
  return Object.freeze({
    recordRef,
    live: Object.freeze([...live]),
    highWater,
  });
}

export function readRankRows(ranks: unknown, allowRanks = false):
  { readonly status: "ok"; readonly table: ReadonlyMap<string, RankRow> } | Refused {
  if (!Array.isArray(ranks)) return refuse([invalid("ranks", "ranks is an array")]);
  const diagnostics: CodecDiagnostic[] = [];
  const table = new Map<string, RankRow>();
  ranks.forEach((rank, index) => {
    const path = `ranks[${index}]`;
    const facts = readFacts(rank, path, diagnostics, allowRanks);
    if (!facts) return;
    if (table.has(facts.recordRef)) {
      diagnostics.push(invalid(`${path}.recordRef`, `record ${facts.recordRef} carries one rank entry`));
      return;
    }
    table.set(facts.recordRef, facts);
  });
  return diagnostics.length === 0 ? { status: "ok", table } : refuse(diagnostics);
}

/** Reads a section's rank-zero table and its retired rank facts. */
export function rankTable(ranks: readonly Rank[]): { readonly status: "ok"; readonly table: RankTable } | Refused {
  const rows = readRankRows(ranks);
  if (rows.status !== "ok") return rows;
  const table = new Map<string, RankFacts>();
  for (const [ref, row] of rows.table) {
    table.set(ref, Object.freeze({ ...row, retired: row.highWater === 0 ? DEFAULT_LIVE : NO_RETIRED }));
  }
  return { status: "ok", table };
}

/** The facts of one record; an absent entry is the default (live [0], mark 0). */
export function rankFacts(table: RankTable, recordRef: string): RankFacts {
  const found = table.get(recordRef);
  if (found) return found;
  return Object.freeze({ recordRef, live: DEFAULT_LIVE, highWater: 0, retired: NO_RETIRED });
}

/** The occurrenceKey of a live rank; a retired rank never resolves again. */
export function rankedOccurrence(table: RankTable, address: OccurrenceAddress): Keyed | Refused {
  const rank = address.n ?? 0;
  if (!Number.isInteger(rank) || rank < 0) return refuse([invalid("n", "n is an integer from 0")]);
  if (rank > 0) return refuse([repeated("n")]);
  const facts = rankFacts(table, address.recordRef);
  if (!facts.live.includes(rank)) {
    return refuse([{
      kind: "refused",
      code: "codec-occurrence-unresolved",
      message: `rank ${rank} of ${address.recordRef} is not live`,
      path: `ranks[${address.recordRef}]`,
    }]);
  }
  return occurrenceKey({ ...address, n: rank });
}
