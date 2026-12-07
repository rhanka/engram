// Lot E4b: snapshot integrity, direct capture provenance and data-side text/JSON-LD grounding (§3.1 items 1 and 3, §6.3 row E4b); zero DOM offsets.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { extractionCitationKey } from "../citations.js";
import { relativizeToRoots, type ConvertedOrigin } from "../converted-provenance.js";
import { projectHtmlSnapshot, type HtmlSnapshotProjection } from "../scrap/html-snapshot.js";
import { decodeHtmlEntitiesOnce, quoteMatchesPredecoded } from "../scrap/quote-match.js";
import type { CitationConfidence, CitationGroundingStatus, CitationLocator, CitationRecord, Sha256Hex, SourceProvenanceChain } from "./types.js";
/** Fail-closed corrupt or unaddressable capture; the CLI maps it to exit 2. */
export class SnapshotIntegrityError extends Error { readonly exitCode = 2 as const; constructor(message: string) { super(message); this.name = "SnapshotIntegrityError"; } }
export const snapshotFile = (sha256: Sha256Hex): string => `snapshots/${sha256}.html`;
export const directCaptureProvenance = (sha256: Sha256Hex): SourceProvenanceChain => ({ sourceFile: snapshotFile(sha256), docSha: sha256 });
/** §3.1 item 4 (E4c1): converted provenance (e.g. PDF → markdown); originalRef only as a bundle-relative locator, never a host filesystem path. */
export function convertedProvenance(sourceFile: string, origin: ConvertedOrigin | null, bundleRoots: string[]): SourceProvenanceChain {
  const originalRef = origin ? relativizeToRoots(origin.original, bundleRoots) : null;
  return { sourceFile, ...(originalRef && !isAbsolute(originalRef) ? { originalRef } : {}), ...(origin?.conversion ? { convertedVia: origin.conversion } : {}) };
}
/** Reads one capture file by path, throwing an ENOENT-coded error when absent (injectable so tests can count reads). */
export type SnapshotReader = (path: string) => Uint8Array;
/** R2-09: string type checked before the regex so no ToString coercion, Symbol TypeError or traversal reaches a lookup, path or read; never echoes the ref. */
function assertSha256(ref: unknown): asserts ref is Sha256Hex {
  if (typeof ref !== "string" || !/^[0-9a-f]{64}$/.test(ref)) throw new SnapshotIntegrityError(`citation-validator: snapshot reference is not a lowercase sha256`);
}
/** Untouched capture bytes once sha256Hex(rawBytes) matches the referenced digest; null when the file is missing. */
export function readFrozenSnapshot(captureDir: string, sha256: Sha256Hex, readSnapshot: SnapshotReader = readFileSync): Uint8Array | null {
  assertSha256(sha256);
  let raw: Uint8Array;
  try { raw = readSnapshot(join(captureDir, snapshotFile(sha256))); } catch (e) { if ((e as NodeJS.ErrnoException).code === "ENOENT") return null; throw e; }
  if (createHash("sha256").update(raw).digest("hex") !== sha256) throw new SnapshotIntegrityError(`citation-validator: snapshot ${sha256} digest mismatch`);
  return raw;
}
type Span = readonly [start: number, end: number]; export type Grounding = Readonly<{ groundingStatus: CitationGroundingStatus; locators: CitationLocator }>;
const CONTEXT = 24, ELISION = /\s*(?:\[(?:…|\.\.\.)\]|…|\.\.\.)\s*/, UNVERIFIED: Grounding = { groundingStatus: "unverified", locators: {} };
const textHint = (groundingStatus: CitationGroundingStatus, text: string, [start, end]: Span): Grounding => {
  const prefix = text.slice(Math.max(0, start - CONTEXT), start), suffix = text.slice(end, end + CONTEXT);
  return { groundingStatus, locators: { ...(prefix ? { prefix } : {}), ...(suffix ? { suffix } : {}), textSpan: [start, end] } };
};
/** Whitespace-folded needles located through a folded-offset to source-offset map (U+00A0 is in \s). */
const locate = (hay: string, needles: readonly string[]): Span | null => {
  let text = ""; const map: number[] = [];
  for (const m of hay.matchAll(/\s+|\S/g)) { map.push(m.index); text += /^\s/.test(m[0]) ? " " : m[0]; }
  map.push(hay.length);
  for (const n of needles.map((q) => q.replace(/\s+/g, " "))) { const i = n.trim() ? text.indexOf(n) : -1; if (i >= 0) return [map[i]!, map[i + n.length]!]; }
  return null;
};
/** §3.1 item 3 Passes 1–5 over the E4a projection (plainText, then jsonLdBlocks[]). */
export function groundQuote(projection: Pick<HtmlSnapshotProjection, "plainText" | "jsonLdBlocks">, quote: string): Grounding {
  const { plainText } = projection, at = quote.trim() ? plainText.indexOf(quote) : -1;
  if (at >= 0) return textHint("exact", plainText, [at, at + quote.length]);
  const normalized = quoteMatchesPredecoded(plainText, quote) ? locate(plainText, [quote, decodeHtmlEntitiesOnce(quote)]) : null;
  if (normalized) return textHint("normalized", plainText, normalized);
  const blocks = projection.jsonLdBlocks, jsonLd = (blockIndex: number, [start, end]: Span): Grounding => ({ groundingStatus: "jsonld", locators: { jsonLd: { blockIndex, start, end } } });
  const exactBlock = quote.trim() ? blocks.findIndex((b) => b.includes(quote)) : -1;
  if (exactBlock >= 0) { const k = blocks[exactBlock]!.indexOf(quote); return jsonLd(exactBlock, [k, k + quote.length]); }
  for (const [blockIndex, block] of blocks.entries()) { const span = locate(block, [quote]); if (span) return jsonLd(blockIndex, span); }
  if (!ELISION.test(quote)) return UNVERIFIED;
  const spans = quote.split(ELISION).filter((part) => part.trim()).map((part) => groundQuote({ plainText, jsonLdBlocks: [] }, part.trim()).locators.textSpan);
  if (spans.length > 0 && spans.every(Boolean)) return textHint("elided", plainText, spans[0]!);
  return UNVERIFIED;
}
export type CitationInput = Readonly<{ sha256: Sha256Hex | null; quote: string | null; confidence?: CitationConfidence }>;
/** Resolves citations against one capture directory, verifying and projecting each referenced snapshot once. */
export function createCitationResolver(captureDir: string, { readSnapshot }: Readonly<{ readSnapshot?: SnapshotReader }> = {}): (input: CitationInput) => CitationRecord {
  const cache = new Map<string, HtmlSnapshotProjection | null>();
  return ({ sha256, quote, confidence }) => {
    if (sha256 !== null) assertSha256(sha256);
    if (sha256 !== null && !cache.has(sha256)) { const raw = readFrozenSnapshot(captureDir, sha256, readSnapshot); cache.set(sha256, raw && projectHtmlSnapshot(raw)); }
    const projection = sha256 === null ? undefined : cache.get(sha256);
    const g: Grounding = projection === null ? { groundingStatus: "missing-snapshot", locators: {} } : projection && quote !== null ? groundQuote(projection, quote) : UNVERIFIED;
    const source = g.groundingStatus === "unverified" || g.groundingStatus === "missing-snapshot" ? null : sha256, span = g.groundingStatus === "exact" || g.groundingStatus === "normalized" ? g.locators.textSpan : undefined;
    const citationId = extractionCitationKey({ source_file: "", docSha: sha256 ?? undefined, quote: quote ?? undefined, quoteSpan: span && [span[0], span[1]] });
    return { citationId, sourceId: source, sourceSha256: source, quote, locators: g.locators, groundingStatus: g.groundingStatus, ...(confidence ? { confidence } : {}),
      ontologyCitation: source === null ? null : { source_file: snapshotFile(source), docSha: source, modality: "html", ...(quote !== null ? { quote } : {}), ...(span ? { quoteSpan: span } : {}), ...(confidence ? { confidence } : {}) } };
  };
}
/** EN-L2: annotators citing the same (docSha, quoteSpan|excerpt) collapse onto the first record carrying that citationId. */
export function dedupeCitations(records: readonly CitationRecord[]): CitationRecord[] {
  const seen = new Set<string>();
  return records.filter((r) => !seen.has(r.citationId) && Boolean(seen.add(r.citationId)));
}
