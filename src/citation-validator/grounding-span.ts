// CA4 fix r1 (§A5.2 extents): the text extents of a grounding, owned once and read by both the resolver and the
// precedence — the whitespace-folded locator and the raw-offset span with at most 24 code units of context each side.
// It decides no status, so a status and the cap that re-grounds it can never disagree on where a quote was found.
import type { CitationGroundingStatus, CitationLocator } from "./types.js";

export type Span = readonly [start: number, end: number];
export type Grounding = Readonly<{ groundingStatus: CitationGroundingStatus; locators: CitationLocator }>;
/** §A5.2: the at most 24 code units of context each side, omitted when empty. */
const CONTEXT = 24;
export const textHint = (groundingStatus: CitationGroundingStatus, text: string, [start, end]: Span): Grounding => {
  const prefix = text.slice(Math.max(0, start - CONTEXT), start), suffix = text.slice(end, end + CONTEXT);
  return { groundingStatus, locators: { ...(prefix ? { prefix } : {}), ...(suffix ? { suffix } : {}), textSpan: [start, end] } };
};
/** Whitespace-folded needles located through a folded-offset to source-offset map (U+00A0 is in \s). */
export const locate = (hay: string, needles: readonly string[]): Span | null => {
  let text = ""; const map: number[] = [];
  for (const m of hay.matchAll(/\s+|\S/g)) { map.push(m.index); text += /^\s/.test(m[0]) ? " " : m[0]; }
  map.push(hay.length);
  for (const n of needles.map((q) => q.replace(/\s+/g, " "))) { const i = n.trim() ? text.indexOf(n) : -1; if (i >= 0) return [map[i]!, map[i + n.length]!]; }
  return null;
};
