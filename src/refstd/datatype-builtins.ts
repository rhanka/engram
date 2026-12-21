import { hasUnpairedSurrogate } from "./record-path.js";
import type { WhiteSpaceMode } from "./datatype-types.js";

export type DatatypeFamily = "string" | "boolean" | "decimal" | "qname" | "datetime";

export interface BuiltinMeta {
  readonly family: DatatypeFamily;
  readonly whiteSpace: WhiteSpaceMode;
  readonly isInteger?: boolean;
  readonly minInclusive?: string;
  readonly maxInclusive?: string;
  readonly pattern?: string;
}

export const BUILTIN_META = new Map<string, BuiltinMeta>([
  ["string", { family: "string", whiteSpace: "preserve" }],
  ["normalizedString", { family: "string", whiteSpace: "replace" }],
  ["token", { family: "string", whiteSpace: "collapse" }],
  ["language", { family: "string", whiteSpace: "collapse", pattern: "[a-zA-Z]{1,8}(-[a-zA-Z0-9]{1,8})*" }],
  ["NMTOKEN", { family: "string", whiteSpace: "collapse" }],
  ["Name", { family: "string", whiteSpace: "collapse" }],
  ["NCName", { family: "string", whiteSpace: "collapse" }],
  ["anyURI", { family: "string", whiteSpace: "collapse" }],
  ["boolean", { family: "boolean", whiteSpace: "collapse" }],
  ["decimal", { family: "decimal", whiteSpace: "collapse" }],
  ["integer", { family: "decimal", whiteSpace: "collapse", isInteger: true }],
  ["nonPositiveInteger", { family: "decimal", whiteSpace: "collapse", isInteger: true, maxInclusive: "0" }],
  ["negativeInteger", { family: "decimal", whiteSpace: "collapse", isInteger: true, maxInclusive: "-1" }],
  ["long", { family: "decimal", whiteSpace: "collapse", isInteger: true, minInclusive: "-9223372036854775808", maxInclusive: "9223372036854775807" }],
  ["int", { family: "decimal", whiteSpace: "collapse", isInteger: true, minInclusive: "-2147483648", maxInclusive: "2147483647" }],
  ["short", { family: "decimal", whiteSpace: "collapse", isInteger: true, minInclusive: "-32768", maxInclusive: "32767" }],
  ["byte", { family: "decimal", whiteSpace: "collapse", isInteger: true, minInclusive: "-128", maxInclusive: "127" }],
  ["nonNegativeInteger", { family: "decimal", whiteSpace: "collapse", isInteger: true, minInclusive: "0" }],
  ["unsignedLong", { family: "decimal", whiteSpace: "collapse", isInteger: true, minInclusive: "0", maxInclusive: "18446744073709551615" }],
  ["unsignedInt", { family: "decimal", whiteSpace: "collapse", isInteger: true, minInclusive: "0", maxInclusive: "4294967295" }],
  ["unsignedShort", { family: "decimal", whiteSpace: "collapse", isInteger: true, minInclusive: "0", maxInclusive: "65535" }],
  ["unsignedByte", { family: "decimal", whiteSpace: "collapse", isInteger: true, minInclusive: "0", maxInclusive: "255" }],
  ["positiveInteger", { family: "decimal", whiteSpace: "collapse", isInteger: true, minInclusive: "1" }],
  ["QName", { family: "qname", whiteSpace: "collapse" }],
  ["date", { family: "datetime", whiteSpace: "collapse" }],
  ["time", { family: "datetime", whiteSpace: "collapse" }],
  ["dateTime", { family: "datetime", whiteSpace: "collapse" }],
]);

export const FACET_NAMES = new Set<string>([
  "pattern", "length", "minLength", "maxLength", "fractionDigits", "totalDigits",
  "whiteSpace", "enumeration", "minInclusive", "minExclusive", "maxInclusive", "maxExclusive",
]);

export const CARRIED_FACETS: Readonly<Record<DatatypeFamily, ReadonlySet<string>>> = {
  string: new Set(["length", "minLength", "maxLength", "pattern", "enumeration", "whiteSpace"]),
  decimal: new Set(["totalDigits", "fractionDigits", "pattern", "enumeration", "minInclusive", "minExclusive", "maxInclusive", "maxExclusive", "whiteSpace"]),
  boolean: new Set(["pattern", "whiteSpace"]),
  datetime: new Set(["pattern", "whiteSpace"]),
  qname: new Set(["enumeration", "whiteSpace"]),
};

export const WS_STRENGTH: Readonly<Record<WhiteSpaceMode, number>> = { preserve: 0, replace: 1, collapse: 2 };

export function normalizeBuiltin(name: string): string {
  const xsPrefix = "{http://www.w3.org/2001/XMLSchema}";
  return name.startsWith(xsPrefix) ? name.slice(xsPrefix.length) : name;
}

export function applyWhiteSpace(value: string, mode: WhiteSpaceMode): string {
  if (mode === "preserve") return value;
  const replaced = value.replace(/[\t\r\n]/g, " ");
  if (mode === "replace") return replaced;
  return replaced.replace(/ +/g, " ").replace(/^ | $/g, "");
}

export { canonDecimal, compareDecimal, decimalDigitStats, splitDecimal } from "../authoring/index.js";

export const isCleanStr = (v: unknown): v is string => typeof v === "string" && !hasUnpairedSurrogate(v);

export function readArr(v: unknown): unknown[] | null {
  if (!Array.isArray(v) || Object.getOwnPropertySymbols(v).length > 0) return null;
  const len = v.length;
  if (Object.getOwnPropertyNames(v).length !== len + 1) return null;
  const out: unknown[] = [];
  for (let i = 0; i < len; i++) {
    const d = Object.getOwnPropertyDescriptor(v, String(i));
    if (!d || !d.enumerable) return null;
    out.push("value" in d ? d.value : d.get ? d.get.call(v) : undefined);
  }
  return out;
}

export function readStrArr(v: unknown): string[] | null {
  const arr = readArr(v);
  if (!arr) return null;
  for (const el of arr) if (!isCleanStr(el)) return null;
  return arr as string[];
}

export function readClosedObj(v: unknown, allowed?: ReadonlySet<string>): { ok: true; value: Record<string, unknown> } | { ok: false; unknownKey?: string } {
  if (v === null || typeof v !== "object" || Array.isArray(v) || Object.getOwnPropertySymbols(v).length > 0) return { ok: false };
  const out: Record<string, unknown> = Object.create(null);
  for (const k of Object.getOwnPropertyNames(v)) {
    const d = Object.getOwnPropertyDescriptor(v, k);
    if (!d || !d.enumerable) return { ok: false };
    if (allowed && !allowed.has(k)) return { ok: false, unknownKey: k };
    out[k] = "value" in d ? d.value : d.get ? d.get.call(v) : undefined;
  }
  return { ok: true, value: out };
}

export function readNsBindings(v: unknown): Record<string, string> | null {
  const obj = readClosedObj(v);
  if (!obj.ok) return null;
  const out: Record<string, string> = Object.create(null);
  for (const k of Object.keys(obj.value)) {
    if (!isCleanStr(k) || !isCleanStr(obj.value[k])) return null;
    out[k] = obj.value[k] as string;
  }
  return out;
}
