// engram.codec-port/0.1 — the rank facts the canonical view layer owns (r5 §2.3).
// A rank is read back, never recomputed: per (view, record) the live ranks and a
// high-water mark, -1 before the first draw; a rank up to the mark that is not
// live is retired and never reused within the incarnation. The request carries
// these facts per section and the entry is omitted for the default (live [0],
// high-water 0). Owner decision 12/12: only rank 0 is built, so a rank above 0 is
// refused with `codec-occurrence-repeated`.
import type { CodecDiagnostic, Rank, Refused } from "./port.js";
import { invalid, isRecord, refuse } from "./check-internal.js";
import { occurrenceKey } from "./keys.js";
import type { Keyed, OccurrenceAddress } from "./keys.js";

export interface RankFacts {
  readonly recordRef: string;
  readonly live: readonly number[];
  readonly highWater: number;
  readonly retired: readonly number[];
}

export type RankTable = ReadonlyMap<string, RankFacts>;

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

function readFacts(value: unknown, path: string, diagnostics: CodecDiagnostic[]): RankFacts | undefined {
  if (!isRecord(value)) {
    diagnostics.push(invalid(path, "a rank is an object"));
    return undefined;
  }
  const recordRef = value.recordRef;
  if (typeof recordRef !== "string" || recordRef.trim().length === 0) {
    diagnostics.push(invalid(`${path}.recordRef`, "recordRef is a non-empty string"));
    return undefined;
  }
  const live = value.live;
  if (!Array.isArray(live) || !live.every((rank) => Number.isInteger(rank) && rank >= 0)) {
    diagnostics.push(invalid(`${path}.live`, "live is an array of ranks from 0"));
    return undefined;
  }
  const highWater = value.highWater;
  if (!Number.isInteger(highWater) || (highWater as number) < 0) {
    diagnostics.push(invalid(`${path}.highWater`, "highWater is an integer from 0"));
    return undefined;
  }
  const above = live.find((rank) => rank > 0);
  if (above !== undefined) {
    diagnostics.push(repeated(`${path}.live`));
    return undefined;
  }
  if ((highWater as number) > 0) {
    diagnostics.push(repeated(`${path}.highWater`));
    return undefined;
  }
  const retired: number[] = [];
  for (let rank = 0; rank <= (highWater as number); rank += 1) {
    if (!live.includes(rank)) retired.push(rank);
  }
  return Object.freeze({
    recordRef,
    live: Object.freeze([...live]),
    highWater: highWater as number,
    retired: Object.freeze(retired),
  });
}

/** Reads a section's `ranks` array into the facts an occurrence address needs. */
export function rankTable(ranks: readonly Rank[]): { readonly status: "ok"; readonly table: RankTable } | Refused {
  if (!Array.isArray(ranks)) return refuse([invalid("ranks", "ranks is an array")]);
  const diagnostics: CodecDiagnostic[] = [];
  const table = new Map<string, RankFacts>();
  ranks.forEach((rank, index) => {
    const path = `ranks[${index}]`;
    const facts = readFacts(rank, path, diagnostics);
    if (!facts) return;
    if (table.has(facts.recordRef)) {
      diagnostics.push(invalid(`${path}.recordRef`, `record ${facts.recordRef} carries one rank entry`));
      return;
    }
    table.set(facts.recordRef, facts);
  });
  return diagnostics.length === 0 ? { status: "ok", table } : refuse(diagnostics);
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
      message: `rank ${rank} of ${address.recordRef} is retired and never reused`,
      path: `ranks[${address.recordRef}]`,
    }]);
  }
  return occurrenceKey({ ...address, n: rank });
}
