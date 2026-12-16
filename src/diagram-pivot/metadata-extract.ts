// Extraction-point spans and dialect decoding (NOTE-MH2-r3 C1), shared by the
// binding substitution and the leak gate so the two gates cannot drift. Span
// offsets are UTF-16 code-unit indices into the fragment text; `raw` is the
// verbatim slice and `value` its single-pass decoded form.
import { isRecord } from "./check-internal.js";
import { compareCodePoints } from "./order.js";
export interface MetadataSpan { readonly start: number; readonly end: number; readonly point: string; readonly raw: string; readonly value: string; }
export const IDENT_CHAR = /[\p{L}\p{N}_\-:\/]/u;
const XML_ENTITIES: Readonly<Record<string, string>> = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'" };
const JSON_ESCAPES: Readonly<Record<string, string>> = { "\"": "\"", "\\": "\\", "/": "/", b: "\b", f: "\f", n: "\n", r: "\r", t: "\t" };
/** Decodes XML numeric references and the five predefined entities in one left-to-right pass (never recursive). */
export function decodeXmlText(text: string): string {
  return text.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|amp|lt|gt|quot|apos);/g, (whole, body: string) => {
    if (XML_ENTITIES[body] !== undefined) return XML_ENTITIES[body]!;
    const code = body.startsWith("#x") ? Number.parseInt(body.slice(2), 16) : Number.parseInt(body.slice(1), 10);
    return Number.isInteger(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });
}
/** Decodes JSON `\\uXXXX` and short escapes in one left-to-right pass (never recursive). */
export function decodeJsonText(text: string): string {
  return text.replace(/\\u[0-9a-fA-F]{4}|\\(?:["\\\/bfnrt])/g, (whole) => whole.startsWith("\\u") ? String.fromCharCode(Number.parseInt(whole.slice(2), 16)) : JSON_ESCAPES[whole.slice(1)] ?? whole);
}
/** The decoded value of a span raw for its dialect; serialized JSON string spans may carry their quotes. */
export function decodeSpanValue(dialect: string, raw: string): string {
  if (dialect !== "exchange-3.1") return decodeXmlText(raw);
  const inner = raw.length >= 2 && raw.startsWith("\"") && raw.endsWith("\"") ? raw.slice(1, -1) : raw;
  return decodeJsonText(inner);
}
/** Every form a shipped string must be examined in: itself, XML-decoded and JSON-decoded. */
export function decodedForms(text: string): readonly string[] { return [...new Set([text, decodeXmlText(text), decodeJsonText(text)])]; }
/** True when `form` occurs in `text` flanked by identifier-character boundaries (so `A` never matches `Alpha`). */
export function hasToken(text: string, form: string): boolean {
  let at = text.indexOf(form); while (at >= 0) { if ((at === 0 || !IDENT_CHAR.test(text[at - 1]!)) && (at + form.length >= text.length || !IDENT_CHAR.test(text[at + form.length]!))) return true; at = text.indexOf(form, at + 1); } return false;
}
export function tokenRanges(text: string, needle: string): [number, number][] { const out: [number, number][] = []; if (needle === "") return out; let at = text.indexOf(needle); while (at >= 0) { if ((at === 0 || !IDENT_CHAR.test(text[at - 1]!)) && (at + needle.length >= text.length || !IDENT_CHAR.test(text[at + needle.length]!))) out.push([at, at + needle.length]); at = text.indexOf(needle, at + 1); } return out; }
/** Parses a text as an exact four-element string array (a binding quadruple), else null. */
export function quadrupleParts(text: string): readonly string[] | null {
  let parsed: unknown; try { parsed = JSON.parse(text); } catch { return null; }
  return Array.isArray(parsed) && parsed.length === 4 && parsed.every((part) => typeof part === "string") ? parsed as string[] : null;
}
/** A span list is well-formed when every span is in range, verbatim and non-overlapping in offset order. */
export function spansWellFormed(text: string, spans: unknown): spans is readonly MetadataSpan[] {
  if (!Array.isArray(spans)) return false;
  const ordered = [...spans].sort((a, b) => (isRecord(a) ? (a.start as number) : 0) - (isRecord(b) ? (b.start as number) : 0));
  let prevEnd = 0;
  for (const span of ordered) {
    if (!isRecord(span) || !Number.isInteger(span.start) || !Number.isInteger(span.end) || typeof span.point !== "string" || typeof span.raw !== "string" || typeof span.value !== "string") return false;
    const { start, end } = span as { start: number; end: number };
    if (start < prevEnd || start < 0 || end < start || end > text.length || span.raw !== text.slice(start, end)) return false;
    prevEnd = end;
  }
  return true;
}
/** Replaces exactly the span slices, in offset order, and recomputes the output spans. Replacements are never rescanned. */
export function applySpans(text: string, spans: readonly MetadataSpan[], replacements: readonly string[]): { readonly text: string; readonly spans: readonly MetadataSpan[] } {
  const ordered = spans.map((span, index) => ({ span, replacement: replacements[index]! })).sort((a, b) => a.span.start - b.span.start);
  let out = ""; let cursor = 0; const outSpans: MetadataSpan[] = [];
  for (const { span, replacement } of ordered) { out += text.slice(cursor, span.start) + replacement; const start = out.length - replacement.length; outSpans.push({ start, end: start + replacement.length, point: span.point, raw: replacement, value: replacement }); cursor = span.end; }
  return { text: out + text.slice(cursor), spans: outSpans };
}
/** Legacy token engine for pre-span fragments: one pass, longest token first, replacements never rescanned. */
export function replaceTokenSpans(text: string, pairs: ReadonlyMap<string, string>): { readonly text: string; readonly hits: readonly { readonly from: string; readonly start: number; readonly end: number }[] } {
  const needles = [...pairs.entries()].sort((a, b) => b[0].length - a[0].length || compareCodePoints(a[0], b[0]));
  const hits: { from: string; start: number; end: number }[] = []; let out = ""; let i = 0;
  while (i < text.length) { let hit: readonly [string, string] | undefined; if (i === 0 || !IDENT_CHAR.test(text[i - 1]!)) for (const [from, to] of needles) if (text.startsWith(from, i) && (i + from.length >= text.length || !IDENT_CHAR.test(text[i + from.length]!))) { hit = [from, to]; break; } if (hit) { hits.push({ from: hit[0], start: i, end: i + hit[0].length }); out += hit[1]; i += hit[0].length; } else { out += text[i]; i += 1; } }
  return { text: out, hits };
}
