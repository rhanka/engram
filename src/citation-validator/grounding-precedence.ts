// CA4 (§A5.2): the total precedence of a grounding status. The status is a pure function of the row (quote, place) and
// the snapshot (§A0), computed by the first step that holds: missing-snapshot, exact, normalized, jsonld, elided,
// partial, unverified. Steps 3 (JSON-LD) and rule 2's decoded needle exist for an `html` capture; a record carrying a
// `sourceKind` (§A0) never takes them, so it never decodes an entity reference of its quote or of its unit text.
// Steps 0, 1, 2, 4 and 6 reproduce today's `groundQuote` on a capture, step 5 is the new status (§A2.2: grounded, never
// evidence, so it carries no span). Text extents are `grounding-span.ts`, which the resolver reads too.
// CA4 fix r1: this module is the one precedence. `groundQuote` delegates here with `partial` off, and the resolver's
// tail cap reads `elidedSpans` here, so neither keeps a copy of a step or of their order.
import { decodeHtmlEntitiesOnce, foldSpace, quoteMatchesPredecoded } from "../scrap/quote-match.js";
import { normalizeForMatch } from "../source-grounding.js";
import { locate, textHint, type Grounding, type Span } from "./grounding-span.js";
import type { CitationLocator } from "./types.js";

/** What one step reads: the quote, the unit text it is grounded against, and the two capture-only extras. */
type Row = Readonly<{ quote: string; text: string; blocks: readonly string[]; decodes: boolean }>;

/** The row and the snapshot. `unitText` is null when the locator names no unit; a document row passes no `blocks`. */
export type PrecedenceInput = Readonly<{
  quote: string | null;
  unitText: string | null;
  /** Step 0: bytes hashing to the record digest are at hand. False short-circuits every text test. */
  snapshot: boolean;
  /** Step 3, `html` captures only: the JSON-LD blocks of the capture. Empty or absent, the step cannot hold. */
  jsonLdBlocks?: readonly string[];
  /** Step 2's second needle, `html` captures only: a document row leaves it false and decodes nothing. */
  decodeEntities?: boolean;
  /** Step 5 belongs to a record carrying a `sourceKind` (§A2.2 counts `partial` as grounded); a legacy capture passes
   *  false and keeps today's six statuses. Absent, the step holds. */
  partial?: boolean;
}>;

const MISSING: Grounding = { groundingStatus: "missing-snapshot", locators: {} }, UNVERIFIED: Grounding = { groundingStatus: "unverified", locators: {} };
/** Step 4's elision marks, as the resolver reads them. */
const ELISION = /\s*(?:\[(?:…|\.\.\.)\]|…|\.\.\.)\s*/;
/** Step 5's token: one character class of a letter or a digit, maximal and repeated. */
const TOKEN = /[\p{L}\p{N}]+/gu;

/** Step 1: a raw substring of the unit text, first occurrence; a blank quote matches nothing. */
const exactSpan = (text: string, quote: string): Span | null => {
  const at = quote.trim() ? text.indexOf(quote) : -1;
  return at < 0 ? null : [at, at + quote.length];
};

/** Step 2: the needle after `foldSpace`, found by `locate` so the hit maps back to raw offsets. The decoded second needle
 *  belongs to the `html` capture alone: a document row folds its quote and its unit text and decodes neither. */
const foldedSpan = (row: Row, quote: string): Span | null => {
  if (!row.decodes) return foldSpace(row.text).includes(foldSpace(quote)) ? locate(row.text, [quote]) : null;
  return quoteMatchesPredecoded(row.text, quote) ? locate(row.text, [quote, decodeHtmlEntitiesOnce(quote)]) : null;
};

/** Step 4: every non-blank part is found by step 1 or step 2, so nothing is elided silently. Null when the quote carries
 *  no elision mark or one part is missing. The resolver's tail cap reads the same spans, so a capped capture re-grounds
 *  exactly as the whole one did. */
export const elidedSpans = (text: string, quote: string, decodes: boolean): Span[] | null => {
  if (!ELISION.test(quote)) return null;
  const row: Row = { quote, text, blocks: [], decodes }, spans = quote.split(ELISION).map((part) => part.trim()).filter(Boolean)
    .map((part) => exactSpan(text, part) ?? foldedSpan(row, part));
  return spans.length > 0 && spans.every((span): span is Span => span !== null) ? spans : null;
};

/** Step 3: a block holding the quote verbatim, else the first block `locate` finds; no block is given on a document row. */
const jsonLdLocator = (blocks: readonly string[], quote: string): CitationLocator | null => {
  const block = quote.trim() ? blocks.findIndex((candidate) => candidate.includes(quote)) : -1;
  if (block >= 0) { const start = blocks[block]!.indexOf(quote); return { jsonLd: { blockIndex: block, start, end: start + quote.length } }; }
  for (const [blockIndex, candidate] of blocks.entries()) { const span = locate(candidate, [quote]); if (span) return { jsonLd: { blockIndex, start: span[0], end: span[1] } }; }
  return null;
};

/** Step 5: the distinct tokens of a text, taken after `normalizeForMatch`, of two code units or more. */
const tokens = (text: string): Set<string> => new Set(((normalizeForMatch(text).match(TOKEN) as string[] | null) ?? []).filter((token) => token.length >= 2));

/** Step 5: |Q| ≥ 1 and twice the shared tokens reach |Q| — a share of one half holds, so the edge itself is included. */
const sharesHalf = (quote: string, text: string): boolean => {
  const q = tokens(quote), u = tokens(text);
  return q.size > 0 && 2 * [...q].filter((token) => u.has(token)).length >= q.size;
};

/** §A5.2: the status of a row against its snapshot, by the first step that holds; no step reads anything outside them. */
export function groundPrecedence(input: PrecedenceInput): Grounding {
  const { quote, unitText } = input;
  if (!input.snapshot) return MISSING;
  if (quote === null || unitText === null) return UNVERIFIED;
  const row: Row = { quote, text: unitText, blocks: input.jsonLdBlocks ?? [], decodes: input.decodeEntities === true };
  const exact = exactSpan(row.text, quote);
  if (exact) return textHint("exact", row.text, exact);
  const normalized = foldedSpan(row, quote);
  if (normalized) return textHint("normalized", row.text, normalized);
  const jsonLd = jsonLdLocator(row.blocks, quote);
  if (jsonLd) return { groundingStatus: "jsonld", locators: jsonLd };
  const elided = elidedSpans(row.text, quote, row.decodes);
  if (elided) return textHint("elided", row.text, elided[0]!);
  return input.partial !== false && sharesHalf(quote, row.text) ? { groundingStatus: "partial", locators: {} } : UNVERIFIED;
}
