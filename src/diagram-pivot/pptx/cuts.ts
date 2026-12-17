import type { Run, Runs } from "./typography.js";

/** Half-open UTF-16 offsets in the concatenated source, before line wrapping. */
export type SourceRange = readonly [number, number];

function boundary(source: string, offset: number): boolean {
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > source.length) return false;
  if (offset === 0 || offset === source.length) return true;
  const pair = source.slice(offset - 1, offset + 1);
  return pair !== "\r\n" && !/[\uD800-\uDBFF][\uDC00-\uDFFF]/.test(pair);
}

export function validRange(source: string, [start, end]: SourceRange): boolean {
  return start <= end && boundary(source, start) && boundary(source, end);
}

/** A wrap supplies only the upper bound. A page cut must come from the caller. */
export function lastLegalCut(source: string, limit: number, legalOffsets: readonly number[]): number | null {
  let last = 0;
  for (const offset of legalOffsets) {
    if (offset > last && offset <= limit && offset < source.length && boundary(source, offset)) last = offset;
  }
  return last || null;
}

export function sourceText(runs: Runs): string {
  return runs.map(run => run.text).join("");
}

/** Preserve styles when the fragment begins or ends inside a run. */
export function sliceRuns(runs: Runs, [start, end]: SourceRange): Runs {
  const result: Run[] = [];
  let position = 0;
  for (const run of runs) {
    if (position >= end) break;
    const next = position + run.text.length;
    if (next > start && run.text.length) {
      result.push({ ...run, text: run.text.slice(Math.max(0, start - position), end - position) });
    }
    position = next;
  }
  return result;
}
