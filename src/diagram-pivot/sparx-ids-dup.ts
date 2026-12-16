// engram.sparx-bridge/0.1 — identifier syntax and the duplicate-identifier law
// of plan section 2, as erratum E1 binds it: derivation proves recomputability,
// not uniqueness, so every identifier goes through D1–D6 however it was
// obtained — declared, derived from refs, or tool-assigned. The syntax lives
// here beside the law because both readers (`checkDuplicateIds` and
// `resolveSparxIds`) must read an identifier the same way; nothing here reads
// or writes state.
//
// One diagnostic `codec-duplicate-id` carries every location of the identifier:
// its part and its position in that part, counted in presented order. Only D2
// binds, and it binds the single model occurrence. That code is not in the
// port's closed table (codes.ts, lot E1) and this lot does not edit that table,
// so the diagnostic carries its own shape here and an admission lot maps it
// when it registers it.
import type { CodecDiagnostic, Refused } from "./port.js";
import { invalid, isRecord, refuse, unknownFields } from "./check-internal.js";
import { compareCodePoints } from "./order.js";

/** Erratum E2: the two dialects a binding may belong to, frozen. */
export const SPARX_BINDING_DIALECTS = Object.freeze(["exchange-3.1", "xmi-2.5.1"] as const);
export type SparxBindingDialect = (typeof SPARX_BINDING_DIALECTS)[number];
/** Erratum r2.1 E2: the one dialect each sparx codec binds — the resolver and the state read this table. */
export const SPARX_DIALECT_OF_CODEC: Readonly<Record<string, SparxBindingDialect>> = Object.freeze({ oef: "exchange-3.1", xmi: "xmi-2.5.1" });
/** Plan section 2: the modelling-language part and the tool extension part. */
export const SPARX_ID_PARTS = Object.freeze(["extension", "model"] as const);
export type SparxIdPart = (typeof SPARX_ID_PARTS)[number];
export type SparxDupRefusal = "D1" | "D3" | "D4" | "D6";

export interface SparxBindingRef { readonly dialect: SparxBindingDialect; readonly tool: string; readonly extender: string; readonly sourceId: string }
/** One presented identifier, under both laws of this lot. */
export interface SparxIdentifier { readonly ref: SparxBindingRef; readonly part: SparxIdPart; readonly pivotKey: string; readonly name?: string; readonly derivedFrom?: readonly string[] }
export interface SparxIdLocation { readonly part: SparxIdPart; readonly position: number }
export interface SparxDuplicate { readonly kind: "unverified"; readonly code: "codec-duplicate-id"; readonly message: string; readonly path: string; readonly locations: readonly SparxIdLocation[] }
export interface Located { readonly item: SparxIdentifier; readonly index: number; readonly location: SparxIdLocation }
type VerdictBase = { readonly key: string; readonly locations: readonly SparxIdLocation[] };
export type SparxRefusalVerdict = VerdictBase & { readonly row: SparxDupRefusal; readonly binding: "none"; readonly diagnostic: SparxDuplicate };
export type SparxDupVerdict = (VerdictBase & { readonly row: "unique" })
  | (VerdictBase & { readonly row: "D2"; readonly binding: "bound"; readonly pivotKey: string; readonly diagnostic: SparxDuplicate })
  | (VerdictBase & { readonly row: "D5"; readonly binding: "unbound"; readonly diagnostic: SparxDuplicate })
  | SparxRefusalVerdict;
export type SparxDupResult = { readonly status: "ok"; readonly verdicts: readonly SparxDupVerdict[] } | Refused;

const IDENTIFIER_FIELDS = Object.freeze(["derivedFrom", "name", "part", "pivotKey", "ref"] as const);
const REF_FIELDS = Object.freeze(["dialect", "extender", "sourceId", "tool"] as const);
const RECORDED = "the identifier occurs once in each part: bound as one pivot item";
const EXTENSION_ONLY = "the identifier occurs only in the extension part: kept as a document extension, unbound";
const REFUSAL_MESSAGES: Readonly<Record<SparxDupRefusal, string>> = Object.freeze({
  D1: "the identifier occurs more than once in the modelling-language part",
  D3: "the identifier occurs more than once in the extension part",
  D4: "the identifier is ambiguous: one model occurrence and more than one extension match",
  D6: "the identifier occurs more than once in both parts",
});

function text(value: unknown): value is string { return typeof value === "string" && value.trim().length > 0 }
/** A discriminant is a primitive string before it is a member of its table. */
function oneOf<T extends string>(value: unknown, allowed: readonly T[]): value is T {
  return typeof value === "string" && (allowed as readonly string[]).includes(value);
}
function segment(value: string): string { return `${value.length}:${value}` }
function duplicate(message: string, path: string, locations: readonly SparxIdLocation[]): SparxDuplicate {
  return { kind: "unverified", code: "codec-duplicate-id", message, path, locations };
}

/** The canonical key of a binding: self-delimiting segments, so no part can forge another. */
export function sparxBindingKey(ref: SparxBindingRef): string { return `b1${segment(ref.dialect)}${segment(ref.tool)}${segment(ref.extender)}${segment(ref.sourceId)}` }
/** The (dialect, tool, extender) prefix every key of one tool group shares. */
export function bindingGroup(ref: SparxBindingRef): string { return `b1${segment(ref.dialect)}${segment(ref.tool)}${segment(ref.extender)}` }

function readIdentifier(value: unknown, path: string, diagnostics: CodecDiagnostic[]): SparxIdentifier | undefined {
  const before = diagnostics.length;
  const item = isRecord(value) ? value : {};
  if (!isRecord(value)) diagnostics.push(invalid(path, "an identifier is an object"));
  if (item.ref !== undefined && !isRecord(item.ref)) diagnostics.push(invalid(`${path}.ref`, "an identifier carries its binding reference"));
  const ref = isRecord(item.ref) ? item.ref : {};
  unknownFields(item, IDENTIFIER_FIELDS, path, diagnostics);
  unknownFields(ref, REF_FIELDS, `${path}.ref`, diagnostics);
  if (!oneOf(ref.dialect, SPARX_BINDING_DIALECTS)) diagnostics.push(invalid(`${path}.ref.dialect`, "dialect is xmi-2.5.1 or exchange-3.1"));
  for (const field of ["tool", "extender", "sourceId"] as const) if (!text(ref[field])) diagnostics.push(invalid(`${path}.ref.${field}`, `${field} is a non-empty string`));
  if (!oneOf(item.part, SPARX_ID_PARTS)) diagnostics.push(invalid(`${path}.part`, "part is model or extension"));
  if (!text(item.pivotKey)) diagnostics.push(invalid(`${path}.pivotKey`, "pivotKey is a non-empty string"));
  if (item.name !== undefined && typeof item.name !== "string") diagnostics.push(invalid(`${path}.name`, "name is a string when present"));
  if (item.derivedFrom !== undefined && (!Array.isArray(item.derivedFrom) || item.derivedFrom.some((one) => typeof one !== "string"))) diagnostics.push(invalid(`${path}.derivedFrom`, "derivedFrom is an array of strings when present"));
  return diagnostics.length === before ? (item as unknown as SparxIdentifier) : undefined;
}

export function readIdentifiers(value: unknown, base: string): { readonly read: readonly SparxIdentifier[] } | Refused {
  if (!Array.isArray(value)) return refuse([invalid(base, `${base} is an array of identifiers`)]);
  const diagnostics: CodecDiagnostic[] = [];
  const read = value.map((item, index) => readIdentifier(item, `${base}[${index}]`, diagnostics));
  return diagnostics.length > 0 ? refuse(diagnostics) : { read: read as readonly SparxIdentifier[] };
}

/** Groups read identifiers by binding key, in first-appearance order: one group is one identifier. */
export function groupByIdentifiers(read: readonly SparxIdentifier[]): ReadonlyMap<string, readonly Located[]> {
  const counts: Record<SparxIdPart, number> = { extension: 0, model: 0 };
  const groups = new Map<string, Located[]>();
  read.forEach((item, index) => {
    const key = sparxBindingKey(item.ref);
    const location = Object.freeze({ part: item.part, position: counts[item.part]++ });
    groups.set(key, [...(groups.get(key) ?? []), { item, index, location }]);
  });
  return groups;
}

/** The section 2 row of one identifier; `base` names the presented path prefix. */
export function verdictOf(key: string, group: readonly Located[], base = "identifiers"): SparxDupVerdict {
  const locations = group.map(({ location }) => location);
  const path = `${base}[${(group[0] as Located).index}]`;
  const model = group.filter(({ location }) => location.part === "model");
  const extension = group.length - model.length;
  const refused = (row: SparxDupRefusal): SparxDupVerdict => ({ key, locations, row, binding: "none", diagnostic: duplicate(REFUSAL_MESSAGES[row], path, locations) });
  if (model.length === 1 && extension === 0) return { key, locations, row: "unique" };
  if (model.length === 0 && extension === 1) return { key, locations, row: "D5", binding: "unbound", diagnostic: duplicate(EXTENSION_ONLY, path, locations) };
  if (model.length === 1 && extension === 1) return { key, locations, row: "D2", binding: "bound", pivotKey: (model[0] as Located).item.pivotKey, diagnostic: duplicate(RECORDED, path, locations) };
  if (model.length >= 2) return refused(extension >= 2 ? "D6" : "D1");
  return refused(model.length === 1 ? "D4" : "D3");
}

/** True for the rows that refuse: D1, D3, D4 and D6. */
export function isRefusal(verdict: SparxDupVerdict): verdict is SparxRefusalVerdict {
  return verdict.row === "D1" || verdict.row === "D3" || verdict.row === "D4" || verdict.row === "D6";
}

/**
 * Applies the duplicate-identifier law of plan section 2 to every presented
 * identifier, however it was obtained: positions are counted per part, in
 * presented order. Verdicts are ordered by binding key, so the report never
 * depends on arrival order.
 */
export function checkDuplicateIds(identifiers: readonly SparxIdentifier[]): SparxDupResult {
  const presented = readIdentifiers(identifiers, "identifiers");
  if ("status" in presented) return presented;
  const verdicts = [...groupByIdentifiers(presented.read)].map(([key, group]) => verdictOf(key, group));
  return { status: "ok", verdicts: verdicts.sort((left, right) => compareCodePoints(left.key, right.key)) };
}
