import type { CodecOptions, MessageElement, MessageValue } from "./codec-types.js";
import { modelOf, type GrammarAnalysis } from "./gen-grammar.js";
import type { BuildOverride } from "./gen-overrides.js";
import { parseDatatype } from "./gen-values.js";
import type { ContentModel } from "./grammar.js";
import { collectElements, elementRecordOf } from "./mutation-denominator.js";
import type { DeclarationRecord } from "./record.js";

export const LEXICAL_CONSTRAINTS: ReadonlySet<string> = new Set([
  "enumeration", "fixed-value", "length", "minLength", "maxLength", "minInclusive", "minExclusive", "maxInclusive", "maxExclusive", "totalDigits", "fractionDigits", "pattern", "datatype-lexical",
]);

const INTEGER_BASES: ReadonlySet<string> = new Set([
  "integer", "nonNegativeInteger", "positiveInteger", "nonPositiveInteger", "negativeInteger", "long", "int", "short", "byte", "unsignedLong", "unsignedInt", "unsignedShort", "unsignedByte",
]);

type AttributeRecordOf = Extract<DeclarationRecord, { kind: "attribute" }>;

function rawOf(value: MessageValue): string {
  return typeof value === "string" ? value : value.qname;
}

function facetNumber(facets: ReadonlyMap<string, string>, name: string): number | null {
  const raw = facets.get(name);
  if (raw === undefined) return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}

function validLexical(base: string, raw: string): boolean {
  if (base === "boolean") return raw === "true" || raw === "false" || raw === "1" || raw === "0";
  if (base === "decimal") return /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(raw);
  if (INTEGER_BASES.has(base)) return /^[+-]?\d+$/.test(raw);
  if (base === "QName") {
    const m = /^\{[^{}]*\}([^\s:{}]+)$/.exec(raw);
    return m !== null && /^[\p{L}_][\p{L}\p{N}_.-]*$/u.test(m[1]!);
  }
  if (base === "date") return /^-?\d{4,}-\d{2}-\d{2}(?:Z|[+-]\d{2}:\d{2})?$/.test(raw);
  if (base === "time") return /^\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})?$/.test(raw);
  if (base === "dateTime") return /^-?\d{4,}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})?$/.test(raw);
  if (base === "NCName") return /^[\p{L}_][\p{L}\p{N}_.-]*$/u.test(raw);
  if (base === "Name") return /^[\p{L}_:][\p{L}\p{N}_.:-]*$/u.test(raw);
  if (base === "NMTOKEN") return raw.length > 0 && !/\s/.test(raw);
  if (base === "language") return /^[A-Za-z]{1,8}(?:-[A-Za-z0-9]{1,8})*$/.test(raw);
  return true;
}

function violates(constraint: string, model: ContentModel, fixed: string | null | undefined, raw: string): boolean {
  const { base, facets } = parseDatatype(model.datatype || "string");
  if (constraint === "enumeration") return model.enumValues.length > 0 && !model.enumValues.includes(raw);
  if (constraint === "fixed-value") return fixed != null && raw !== fixed;
  if (constraint === "datatype-lexical") return !validLexical(base, raw);
  if (constraint === "pattern") {
    const pattern = facets.get("pattern");
    if (pattern === undefined) return false;
    try { return !new RegExp(pattern).test(raw); } catch { return false; }
  }
  if (constraint === "length" || constraint === "minLength" || constraint === "maxLength") {
    const limit = facetNumber(facets, constraint);
    if (limit === null) return false;
    const length = [...raw].length;
    return constraint === "length" ? length !== limit : constraint === "minLength" ? length < limit : length > limit;
  }
  if (constraint === "totalDigits" || constraint === "fractionDigits") {
    const limit = facetNumber(facets, constraint);
    if (limit === null) return false;
    const digits = constraint === "totalDigits"
      ? (raw.match(/\d/g) ?? []).length
      : ((raw.split(".")[1] ?? "").match(/\d/g) ?? []).length;
    return digits > limit;
  }
  const limit = facetNumber(facets, constraint);
  if (limit === null || raw.trim() === "") return false;
  const value = Number(raw);
  if (!Number.isFinite(value)) return false;
  if (constraint === "minInclusive") return value < limit;
  if (constraint === "minExclusive") return value <= limit;
  if (constraint === "maxInclusive") return value > limit;
  if (constraint === "maxExclusive") return value >= limit;
  return false;
}

export function verifyLexical(
  g: GrammarAnalysis, codec: CodecOptions,
  target: { readonly constraint: string }, override: BuildOverride, tree: MessageElement,
): boolean {
  try {
    const byPath = new Map(codec.records.map((r) => [r.path, r]));
    const elements = collectElements(tree);
    let model: ContentModel;
    let fixed: string | null | undefined;
    let raw: string | undefined;
    if (override.kind === "attr" && override.mode === "value") {
      const attrRec = byPath.get(override.attrPath ?? "") as AttributeRecordOf | undefined;
      if (attrRec?.kind !== "attribute") return false;
      model = modelOf(g.models, attrRec.type);
      fixed = attrRec.fixed;
      const owner = elements.find((el) => elementRecordOf(byPath, el)?.type === override.typePath);
      const attr = owner?.attributes.find((a) => a.name === attrRec.name);
      if (!attr) return false;
      raw = rawOf(attr.value);
    } else if (override.kind === "elem-value") {
      const el = elements.find((e) => e.path === override.elemPath);
      const rec = el ? elementRecordOf(byPath, el) : undefined;
      if (!el || !rec) return false;
      model = modelOf(g.models, rec.type);
      fixed = rec.fixed;
      const child = el.children[0];
      if (child === undefined) raw = "";
      else if (typeof child === "string" || "qname" in child) raw = rawOf(child);
      else return false;
    } else return false;
    return violates(target.constraint, model, fixed, raw);
  } catch {
    return false;
  }
}
