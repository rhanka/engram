// Lot E4b: snapshot integrity, direct capture provenance and data-side text/JSON-LD grounding (§3.1 items 1 and 3, §6.3 row E4b); zero DOM offsets.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { extractionCitationKey } from "../citations.js";
import { relativizeToRoots, type ConvertedOrigin } from "../converted-provenance.js";
import { projectHtmlSnapshot, projectionUtf8Bytes, searchHtmlSnapshotPrefix, type HtmlSnapshotProjection } from "../scrap/html-snapshot.js";
import { decodeHtmlEntitiesOnce, quoteMatchesPredecoded } from "../scrap/quote-match.js";
import type { CitationConfidence, CitationGroundingStatus, CitationLocator, CitationRecord, FrozenSourcePayload, Sha256Hex, SourceProvenanceChain, ValidationEntityItem, ValidationMode } from "./types.js";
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
const verifySha256 = (raw: Uint8Array, sha256: Sha256Hex): Uint8Array => {
  if (createHash("sha256").update(raw).digest("hex") !== sha256) throw new SnapshotIntegrityError(`citation-validator: snapshot ${sha256} digest mismatch`);
  return raw;
};
/** Untouched capture bytes once sha256Hex(rawBytes) matches the referenced digest; null when the file is missing. */
export function readFrozenSnapshot(captureDir: string, sha256: Sha256Hex, readSnapshot: SnapshotReader = readFileSync): Uint8Array | null {
  assertSha256(sha256);
  let raw: Uint8Array;
  try { raw = readSnapshot(join(captureDir, snapshotFile(sha256))); } catch (e) { if ((e as NodeJS.ErrnoException).code === "ENOENT") return null; throw e; }
  return verifySha256(raw, sha256);
}
type Span = readonly [start: number, end: number]; export type Grounding = Readonly<{ groundingStatus: CitationGroundingStatus; locators: CitationLocator }>;
const CONTEXT = 24, ELISION = /\s*(?:\[(?:…|\.\.\.)\]|…|\.\.\.)\s*/, UNVERIFIED: Grounding = { groundingStatus: "unverified", locators: {} };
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
const elidedSpans = (plainText: string, quote: string): Span[] | null => {
  if (!ELISION.test(quote)) return null;
  const spans = quote.split(ELISION).filter((part) => part.trim()).map((part) => groundQuote({ plainText, jsonLdBlocks: [] }, part.trim()).locators.textSpan);
  return spans.length > 0 && spans.every((s): s is Span => Boolean(s)) ? spans : null;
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
  const spans = elidedSpans(plainText, quote);
  return spans ? textHint("elided", plainText, spans[0]!) : UNVERIFIED;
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
export const MIN_SNAPSHOT_BYTES = 131_072;
export type RawSnapshotAccessor = (sha256: Sha256Hex) => Uint8Array | null;
const sameValue = (a: unknown, b: unknown): boolean => a === b || (Boolean(a && b && typeof a === "object" && typeof b === "object") &&
  (Array.isArray(a) ? Array.isArray(b) && a.length === b.length && a.every((v, i) => sameValue(v, b[i]))
    : !Array.isArray(b) && [a, b].every((x) => Object.keys(x as object).every((k) => (x as Record<string, unknown>)[k] === undefined || sameValue((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k])))));
/** §3.1 item 4 (E4c2b): source-wide best-effort HTML tail cap with verified raw custody and 4-condition evidence proof. */
export function capFrozenSources(sources: Readonly<Record<string, FrozenSourcePayload>>, entities: readonly ValidationEntityItem[], maxSnapshotBytes: number, readVerifiedRawSnapshot: RawSnapshotAccessor, mode: ValidationMode = "review-proposed"): { sources: Record<string, FrozenSourcePayload>; entities: ValidationEntityItem[] } {
  if (mode !== "review-proposed") throw new SnapshotIntegrityError(`citation-validator: maxSnapshotBytes is forbidden in ${mode} mode`);
  if (!Number.isInteger(maxSnapshotBytes) || maxSnapshotBytes < MIN_SNAPSHOT_BYTES) throw new SnapshotIntegrityError(`citation-validator: maxSnapshotBytes must be an integer >= ${MIN_SNAPSHOT_BYTES}`);
  for (const p of Object.values(sources)) if (p.kind === "html" && p.sha256 != null) assertSha256(p.sha256);
  const bySource = new Map<string, CitationRecord[]>();
  for (const e of entities) for (const s of e.slots) for (const c of s.citations) if (c.sourceId !== null && c.groundingStatus !== "unverified" && c.groundingStatus !== "missing-snapshot") (bySource.get(c.sourceId) ?? bySource.set(c.sourceId, []).get(c.sourceId)!).push(c);
  const nextSources: Record<string, FrozenSourcePayload> = {}, cappedIds = new Set<string>();
  for (const [id, p] of Object.entries(sources)) {
    nextSources[id] = p;
    if (p.kind !== "html" || p.sha256 == null || typeof p.sanitizedHtml !== "string" || typeof p.plainText !== "string") continue;
    const full = { sanitizedHtml: p.sanitizedHtml, plainText: p.plainText, jsonLdBlocks: [...(p.jsonLdBlocks ?? [])] };
    if (projectionUtf8Bytes(full) <= maxSnapshotBytes) continue;
    const raw = readVerifiedRawSnapshot(p.sha256);
    if (raw === null) continue;
    const cand = searchHtmlSnapshotPrefix(verifySha256(raw, p.sha256), maxSnapshotBytes), citations = bySource.get(id) ?? [];
    if (!cand || !cand.truncated) continue;
    let minEnd = 0, valid = true;
    for (const c of citations) {
      if (c.quote === null) { valid = false; break; }
      if (c.groundingStatus === "jsonld") continue;
      if (c.locators.textSpan) minEnd = Math.max(minEnd, c.locators.textSpan[1] + (c.locators.suffix?.length ?? 0));
      if (c.groundingStatus === "elided") { const spans = elidedSpans(full.plainText, c.quote); if (!spans) { valid = false; break; } for (const [, end] of spans) minEnd = Math.max(minEnd, end); }
    }
    if (!valid || projectionUtf8Bytes(cand) > maxSnapshotBytes || cand.plainText.length < minEnd || !full.plainText.startsWith(cand.plainText)) continue;
    if (!citations.every((c) => { const g = groundQuote(cand, c.quote!); return g.groundingStatus === c.groundingStatus && sameValue(g.locators, c.locators); })) continue;
    cappedIds.add(id);
    nextSources[id] = { kind: "html", sourceId: p.sourceId, sha256: p.sha256, ...(p.resolvedDisplayLabel !== undefined && { resolvedDisplayLabel: p.resolvedDisplayLabel }), sanitizedHtml: cand.sanitizedHtml, plainText: cand.plainText, jsonLdBlocks: cand.jsonLdBlocks };
  }
  return { sources: nextSources, entities: entities.map((e) => ({ ...e, sources: e.sources.map((s) => (s.modality === "html" || nextSources[s.sourceId]?.kind === "html" ? { ...s, truncated: cappedIds.has(s.sourceId) } : s)) })) };
}
