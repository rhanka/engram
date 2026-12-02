// Corpus byte evidence: exact UTF-8 spans (plan/11 P06).
import { createHash } from "node:crypto";
export class SpanError extends Error {
  constructor(readonly code: string, detail: string) { super(`${detail} [${code}]`); this.name = "SpanError"; }
}
export interface ByteSpan { startUtf8: number; endUtf8: number; slice: Buffer; sliceSha256: string; }
export interface LineOnlyEvidence { start: null; end: null; sliceSha256: null; preimage: unknown[]; }
export type LocatorKind = "syntax-node" | "exact-anchor" | "line" | "page-box" | "first-match";
export interface LocatorPromotion { kind: LocatorKind; unique: boolean; renditionSpecific: boolean; }
const sha256Hex = (data: Buffer): string => createHash("sha256").update(data).digest("hex");
const LEAD_LO = 0xd800; const LEAD_HI = 0xdbff; const TRAIL_LO = 0xdc00; const TRAIL_HI = 0xdfff;
const isLead = (unit: number): boolean => unit >= LEAD_LO && unit <= LEAD_HI;
const isTrail = (unit: number): boolean => unit >= TRAIL_LO && unit <= TRAIL_HI;
// Decode with the BOM kept as U+FEFF: TextDecoder strips it, which would shift every offset.
function decodeKeptBom(bytes: Buffer): string {
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new SpanError("corpus-span-not-utf8", "source bytes are not valid UTF-8");
  }
  return bytes.toString("utf8");
}
function splitsPair(text: string, index: number): boolean {
  if (index <= 0 || index >= text.length) return false;
  const prev = text.charCodeAt(index - 1) as number;
  const next = text.charCodeAt(index) as number;
  return isLead(prev) && isTrail(next);
}
// Byte offset where each UTF-16 unit begins; a trail unit maps to its pair start.
function utf16ToByteTable(text: string): number[] {
  const table: number[] = [];
  let bytes = 0;
  for (const point of text) {
    const units = point.length;
    const len = Buffer.byteLength(point, "utf8");
    for (let k = 0; k < units; k++) table.push(bytes);
    bytes += len;
  }
  table.push(bytes);
  return table;
}
function checkedRange(textLength: number, startUtf16: number, endUtf16: number): void {
  for (const [name, v] of [["start", startUtf16], ["end", endUtf16]] as const) {
    if (!Number.isInteger(v) || v < 0 || v > textLength) throw new SpanError("corpus-span-range", `UTF-16 ${name} ${String(v)} is outside [0,${textLength}]`);
  }
  if (startUtf16 > endUtf16) throw new SpanError("corpus-span-range", `UTF-16 start ${startUtf16} is after end ${endUtf16}`);
}
export function utf16RangeToUtf8(bytes: Buffer, startUtf16: number, endUtf16: number): { startUtf8: number; endUtf8: number } {
  const text = decodeKeptBom(bytes);
  checkedRange(text.length, startUtf16, endUtf16);
  for (const edge of [startUtf16, endUtf16]) {
    if (splitsPair(text, edge)) throw new SpanError("corpus-span-surrogate-boundary", `UTF-16 index ${edge} splits a surrogate pair`);
  }
  const table = utf16ToByteTable(text);
  return { startUtf8: table[startUtf16] as number, endUtf8: table[endUtf16] as number };
}
export function exactByteSpan(bytes: Buffer, startUtf8: number, endUtf8: number): ByteSpan {
  decodeKeptBom(bytes);
  for (const [name, v] of [["start", startUtf8], ["end", endUtf8]] as const) {
    if (!Number.isInteger(v) || v < 0 || v > bytes.length) throw new SpanError("corpus-span-range", `UTF-8 ${name} ${String(v)} is outside [0,${bytes.length}]`);
  }
  if (startUtf8 > endUtf8) throw new SpanError("corpus-span-range", `UTF-8 start ${startUtf8} is after end ${endUtf8}`);
  if (startUtf8 === endUtf8) throw new SpanError("corpus-span-empty", "exact evidence is a nonempty UTF-8 slice");
  const slice = bytes.subarray(startUtf8, endUtf8);
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(slice);
  } catch {
    throw new SpanError("corpus-span-utf8-boundary", `UTF-8 range [${startUtf8},${endUtf8}) cuts a multibyte character`);
  }
  const kept = Buffer.from(slice);
  return { startUtf8, endUtf8, slice: kept, sliceSha256: `sha256:${sha256Hex(kept)}` };
}
export function exactSpanFromUtf16(bytes: Buffer, startUtf16: number, endUtf16: number, expectedSliceSha256?: string): ByteSpan {
  const range = utf16RangeToUtf8(bytes, startUtf16, endUtf16);
  const span = exactByteSpan(bytes, range.startUtf8, range.endUtf8);
  if (expectedSliceSha256 !== undefined && span.sliceSha256 !== expectedSliceSha256) {
    throw new SpanError("corpus-span-digest-mismatch", `slice digest ${span.sliceSha256} differs from the declared digest`);
  }
  return span;
}
// Both evidence preimage inputs of GC:138; the exact row reuses identity.evidencePreimage.
export function unanchoredEvidencePreimage(sourceRef: string, sourceSha256: string, textSha256: string, conversion: unknown, locator: unknown, role: string, citation: string): unknown[] {
  return ["unanchored", sourceRef, sourceSha256, textSha256, conversion, locator, role, citation];
}
export function lineOnlyEvidence(sourceRef: string, sourceSha256: string, textSha256: string, conversion: unknown, locator: unknown, role: string, citation: string): LineOnlyEvidence {
  return { start: null, end: null, sliceSha256: null, preimage: unanchoredEvidencePreimage(sourceRef, sourceSha256, textSha256, conversion, locator, role, citation) };
}
// With duplicate names a line, a page box or a first text match never promotes.
export function mayPromoteLocator(locator: LocatorPromotion): boolean {
  if (locator.kind === "syntax-node") return locator.unique;
  if (locator.kind === "exact-anchor") return locator.renditionSpecific;
  return false;
}
