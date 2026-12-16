import { SCHEMA } from "./codec-names.js";
import type { CodecOptions, MessageValue } from "./codec-types.js";
import type { ContentModel } from "./grammar.js";
import type { ValueHints } from "./gen-types.js";

export interface ParsedDatatype { readonly base: string; readonly facets: ReadonlyMap<string, string> }
export interface InvalidSpec { readonly constraint: string; readonly value: MessageValue }

const INT_BOUNDS: Readonly<Record<string, readonly [number | null, number | null]>> = {
  integer: [null, null], nonNegativeInteger: [0, null], positiveInteger: [1, null],
  nonPositiveInteger: [null, 0], negativeInteger: [null, -1],
  long: [-9007199254740991, 9007199254740991], int: [-2147483648, 2147483647],
  short: [-32768, 32767], byte: [-128, 127],
  unsignedLong: [0, 9007199254740991], unsignedInt: [0, 4294967295],
  unsignedShort: [0, 65535], unsignedByte: [0, 255],
};

export function parseDatatype(datatype: string): ParsedDatatype {
  const [rawBase = "string", ...rest] = datatype.split("|");
  const prefix = `{${SCHEMA}}`;
  const base = rawBase.startsWith(prefix) ? rawBase.slice(prefix.length) : rawBase;
  const facets = new Map<string, string>();
  for (const part of rest) {
    const eq = part.indexOf("=");
    if (eq > 0) facets.set(part.slice(0, eq), part.slice(eq + 1));
  }
  return { base, facets };
}

function firstQNameUri(codec: CodecOptions): string {
  for (const ns of codec.namespaces) {
    if (ns.prefix !== "xml" && ns.prefix !== "xsi") return ns.uri;
  }
  return "";
}

export function toMsgValue(base: string, raw: string, codec: CodecOptions): MessageValue {
  if (base !== "QName") return raw;
  return raw.startsWith("{") ? { qname: raw } : { qname: `{${firstQNameUri(codec)}}${raw}` };
}

function synthNumeric(base: string, facets: ReadonlyMap<string, string>): string {
  const [bMin, bMax] = INT_BOUNDS[base] ?? [null, null];
  const minInc = facets.has("minInclusive") ? Number(facets.get("minInclusive")) : bMin;
  const maxInc = facets.has("maxInclusive") ? Number(facets.get("maxInclusive")) : bMax;
  const minExc = facets.has("minExclusive") ? Number(facets.get("minExclusive")) : null;
  const maxExc = facets.has("maxExclusive") ? Number(facets.get("maxExclusive")) : null;
  const isInt = Object.hasOwn(INT_BOUNDS, base);
  const lo = Math.max(minInc ?? -Infinity, minExc !== null ? (isInt ? Math.floor(minExc) + 1 : minExc + 0.5) : -Infinity);
  const hi = Math.min(maxInc ?? Infinity, maxExc !== null ? (isInt ? Math.ceil(maxExc) - 1 : maxExc - 0.5) : Infinity);
  if (lo <= 1 && 1 <= hi) return "1";
  if (lo <= 0 && 0 <= hi) return "0";
  if (Number.isFinite(lo)) return String(lo);
  return Number.isFinite(hi) ? String(hi) : "1";
}

function synthString(base: string, facets: ReadonlyMap<string, string>): string {
  if (base === "language") return "en";
  if (base === "anyURI") return "urn:std-a:val";
  const exact = facets.has("length") ? Number(facets.get("length")) : null;
  const minL = facets.has("minLength") ? Number(facets.get("minLength")) : 1;
  const maxL = facets.has("maxLength") ? Number(facets.get("maxLength")) : null;
  const len = exact !== null ? exact : Math.min(Math.max(minL, 1), maxL ?? Math.max(minL, 2));
  return len <= 0 ? "" : "a".repeat(len);
}

export function validValueFor(
  model: ContentModel,
  decl: { readonly fixed?: string | null; readonly default?: string | null },
  codec: CodecOptions,
  hints: ValueHints,
  enumPick?: string,
): MessageValue {
  const { base, facets } = parseDatatype(model.datatype || "string");
  if (decl.fixed != null) return toMsgValue(base, decl.fixed, codec);
  if (enumPick !== undefined) return toMsgValue(base, enumPick, codec);
  if (model.enumValues.length > 0) return toMsgValue(base, model.enumValues[0]!, codec);
  if (hints.valid) {
    try {
      const custom = hints.valid(model.datatype, { typePath: model.typePath, enumValues: [...model.enumValues] });
      if (typeof custom === "string") return toMsgValue(base, custom, codec);
    } catch { /* fall through */ }
  }
  if (base === "boolean") return "true";
  if (base === "QName") return { qname: `{${firstQNameUri(codec)}}k` };
  if (base === "date") return "2026-01-15";
  if (base === "time") return "12:00:00";
  if (base === "dateTime") return "2026-01-15T12:00:00Z";
  return base === "decimal" || Object.hasOwn(INT_BOUNDS, base) ? synthNumeric(base, facets) : synthString(base, facets);
}

function lexicalInvalid(base: string): string | null {
  if (base === "boolean") return "maybe";
  if (base === "decimal" || Object.hasOwn(INT_BOUNDS, base)) return "not-a-number";
  if (base === "QName") return "__unbound_ns:local";
  if (base === "date") return "not-a-date";
  if (base === "time") return "not-a-time";
  if (base === "dateTime") return "not-a-datetime";
  if (base === "NCName" || base === "Name" || base === "NMTOKEN" || base === "language") return "1 bad:val";
  return null;
}

export function invalidSpecsFor(
  model: ContentModel,
  decl: { readonly fixed?: string | null },
  codec: CodecOptions,
  hints: ValueHints,
  includeFixed: boolean,
): InvalidSpec[] {
  const { base, facets } = parseDatatype(model.datatype || "string");
  const out: InvalidSpec[] = [];
  if (includeFixed && decl.fixed != null) {
    const wrong = base === "boolean" ? (decl.fixed === "true" ? "false" : "true") : `${decl.fixed}_wrong`;
    return [{ constraint: "fixed-value", value: toMsgValue(base, wrong, codec) }];
  }
  if (model.enumValues.length > 0) {
    let bad = "__not_in_enum";
    while (model.enumValues.includes(bad)) bad += "_x";
    out.push({ constraint: "enumeration", value: toMsgValue(base, bad, codec) });
  }
  const num = (k: string) => (facets.has(k) ? Number(facets.get(k)) : null);
  const minL = num("minLength");
  if (minL !== null && minL > 0) out.push({ constraint: "minLength", value: "a".repeat(minL - 1) });
  const maxL = num("maxLength");
  if (maxL !== null) out.push({ constraint: "maxLength", value: "a".repeat(maxL + 1) });
  const len = num("length");
  if (len !== null) out.push({ constraint: "length", value: "a".repeat(len + 1) });
  if (facets.has("minInclusive")) out.push({ constraint: "minInclusive", value: String(Number(facets.get("minInclusive")) - 1) });
  if (facets.has("minExclusive")) out.push({ constraint: "minExclusive", value: facets.get("minExclusive")! });
  if (facets.has("maxInclusive")) out.push({ constraint: "maxInclusive", value: String(Number(facets.get("maxInclusive")) + 1) });
  if (facets.has("maxExclusive")) out.push({ constraint: "maxExclusive", value: facets.get("maxExclusive")! });
  if (facets.has("totalDigits")) out.push({ constraint: "totalDigits", value: "9".repeat(Number(facets.get("totalDigits")) + 1) });
  if (facets.has("fractionDigits")) out.push({ constraint: "fractionDigits", value: `0.${"1".repeat(Number(facets.get("fractionDigits")) + 1)}` });
  if (facets.has("pattern")) {
    let custom: string | undefined;
    try { custom = hints.invalid?.(model.datatype, { typePath: model.typePath, enumValues: [...model.enumValues] }); } catch { custom = undefined; }
    out.push({ constraint: "pattern", value: typeof custom === "string" ? custom : "!!pattern_mismatch!!" });
  }
  const lex = lexicalInvalid(base);
  if (lex !== null) out.push({ constraint: "datatype-lexical", value: lex });
  return out;
}
