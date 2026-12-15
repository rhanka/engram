// engram.sparx-bridge/0.1 — the identifier law (lot SH2: plan section SH2 and
// section 2, erratum E1, and the frozen binding key of erratum-metadata-hover-r3 §E2).
//
// A tool identifier binding is keyed by the quadruple
// (dialect, tool, extender, sourceId) and lives only in the sealed `CodecState`
// — never in a shipped artefact. Uniqueness is on the quadruple, so two tools
// may bind the same source id string to one pivot item without collision. A
// rename changes the label only, so it changes no binding and no state byte. A
// regenerated identifier fails closed with `codec-binding-conflict`: within one
// (dialect, tool, extender) group a pivot item already bound to another source
// id is never rebound, and one quadruple is never remapped to another pivot
// item. A foreign identifier with no binding and no state is refused
// `codec-binding-missing`, because a binding has nowhere to live.
//
// A deterministically derived identifier is exempt from the binding
// requirement (plan section 0): it is recomputed from its refs on every pass,
// and only that recomputation — never a stored binding — is trusted. It is
// accepted with no state, creates no binding and stores nothing. When the
// recomputed value differs from the value presented, the exemption ends at that
// identifier and the foreign path decides, so loosening the comparison can
// never turn a foreign identifier into a stateless one.
//
// The duplicate-identifier law of plan section 2 is applied by every
// identifier, derived or not (erratum E1: derivation proves recomputability,
// not uniqueness). One diagnostic `codec-duplicate-id` carries every location of
// the identifier; only D2 binds. That code is not in the port's closed table
// (codes.ts, lot E1) and this lot does not edit that table, so the diagnostic
// carries its own shape here and an admission lot maps it when it registers it.
//
// Bindings ride in the state body's recordBindings map — the port's own
// foreign-id to record-ref map, and the only closed state field where two
// foreign ids may reach one record. The occurrence ledger cannot carry the
// two-tools case, because it pairs one live key per foreign id. SH1 narrowed
// that field to empty for its ledger profile, so openSparxState refuses a state
// sealed here: this lot opens and seals its own profile and leaves SH1 untouched.
import { sha256Hex, tryCanonicalBytes } from "../ontology-guardian/canonical.js";
import { CODEC_STATE_FORMAT } from "./codes.js";
import type { CodecDiagnostic, CodecState, Refused } from "./port.js";
import { invalid, isRecord, refuse, unknownFields } from "./check-internal.js";
import { compareCodePoints } from "./order.js";
import { openState, sealState } from "./state.js";
import type { StateExpect } from "./state.js";
import { SPARX_DESCRIPTORS } from "./sparx-descriptors.js";

/** Erratum E2: the two dialects a binding may belong to, frozen. */
export const SPARX_BINDING_DIALECTS = Object.freeze(["exchange-3.1", "xmi-2.5.1"] as const);
export type SparxBindingDialect = (typeof SPARX_BINDING_DIALECTS)[number];
/** Plan section 2: the modelling-language part and the tool extension part. */
export const SPARX_ID_PARTS = Object.freeze(["extension", "model"] as const);
export type SparxIdPart = (typeof SPARX_ID_PARTS)[number];
export type SparxDupRefusal = "D1" | "D3" | "D4" | "D6";

export interface SparxBindingRef { readonly dialect: SparxBindingDialect; readonly tool: string; readonly extender: string; readonly sourceId: string }
/** One presented identifier, under both laws of this lot. */
export interface SparxIdentifier { readonly ref: SparxBindingRef; readonly part: SparxIdPart; readonly pivotKey: string; readonly name?: string; readonly derivedFrom?: readonly string[] }
export interface SparxIdLocation { readonly part: SparxIdPart; readonly position: number }
export interface SparxDuplicate { readonly kind: "unverified"; readonly code: "codec-duplicate-id"; readonly message: string; readonly path: string; readonly locations: readonly SparxIdLocation[] }
export type SparxIdOutcome = { readonly key: string; readonly pivotKey: string; readonly binding: "created" | "reused" | "derived" };
export interface SparxIdRequest { readonly expect: StateExpect; readonly prior?: CodecState; readonly presented: readonly SparxIdentifier[] }
export type SparxIdResult = { readonly status: "ok"; readonly state: CodecState; readonly outcomes: readonly SparxIdOutcome[]; readonly created: number; readonly reused: number; readonly derived: number } | Refused;

type VerdictBase = { readonly key: string; readonly locations: readonly SparxIdLocation[] };
export type SparxDupVerdict = (VerdictBase & { readonly row: "unique" })
  | (VerdictBase & { readonly row: "D2"; readonly binding: "bound"; readonly pivotKey: string; readonly diagnostic: SparxDuplicate })
  | (VerdictBase & { readonly row: "D5"; readonly binding: "unbound"; readonly diagnostic: SparxDuplicate })
  | (VerdictBase & { readonly row: SparxDupRefusal; readonly binding: "none"; readonly diagnostic: SparxDuplicate });
export type SparxDupResult = { readonly status: "ok"; readonly verdicts: readonly SparxDupVerdict[] } | Refused;
interface Located { readonly item: SparxIdentifier; readonly index: number; readonly location: SparxIdLocation }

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
function unverified(code: "codec-binding-missing" | "codec-binding-conflict", message: string): CodecDiagnostic {
  return { kind: "unverified", code, message, path: "presented" };
}
function duplicate(message: string, path: string, locations: readonly SparxIdLocation[]): SparxDuplicate {
  return { kind: "unverified", code: "codec-duplicate-id", message, path, locations };
}
function segment(value: string): string { return `${value.length}:${value}` }

/** The canonical key of a binding: self-delimiting segments, so no part can forge another. */
export function sparxBindingKey(ref: SparxBindingRef): string { return `b1${segment(ref.dialect)}${segment(ref.tool)}${segment(ref.extender)}${segment(ref.sourceId)}` }
/** The (dialect, tool, extender) prefix every key of one tool group shares. */
function bindingGroup(ref: SparxBindingRef): string { return `b1${segment(ref.dialect)}${segment(ref.tool)}${segment(ref.extender)}` }
/** The identifier a codec derives from refs: the same refs give the same value on every pass. */
export function deriveSourceId(dialect: SparxBindingDialect, refs: readonly string[]): string {
  const canonical = tryCanonicalBytes([dialect, ...refs]);
  return canonical === null ? "" : sha256Hex(canonical).slice(0, 32);
}

function readIdentifier(value: unknown, path: string, diagnostics: CodecDiagnostic[]): SparxIdentifier | undefined {
  const before = diagnostics.length;
  const item = isRecord(value) ? value : {};
  if (!isRecord(value)) diagnostics.push(invalid(path, "an identifier is an object"));
  if (item.ref !== undefined && !isRecord(item.ref)) diagnostics.push(invalid(`${path}.ref`, "an identifier carries its binding reference"));
  const ref = isRecord(item.ref) ? item.ref : {};
  unknownFields(item, IDENTIFIER_FIELDS, path, diagnostics);
  unknownFields(ref, REF_FIELDS, `${path}.ref`, diagnostics);
  if (!(SPARX_BINDING_DIALECTS as readonly string[]).includes(String(ref.dialect))) diagnostics.push(invalid(`${path}.ref.dialect`, "dialect is xmi-2.5.1 or exchange-3.1"));
  for (const field of ["tool", "extender", "sourceId"] as const) if (!text(ref[field])) diagnostics.push(invalid(`${path}.ref.${field}`, `${field} is a non-empty string`));
  if (!(SPARX_ID_PARTS as readonly string[]).includes(String(item.part))) diagnostics.push(invalid(`${path}.part`, "part is model or extension"));
  if (!text(item.pivotKey)) diagnostics.push(invalid(`${path}.pivotKey`, "pivotKey is a non-empty string"));
  if (item.name !== undefined && typeof item.name !== "string") diagnostics.push(invalid(`${path}.name`, "name is a string when present"));
  if (item.derivedFrom !== undefined && (!Array.isArray(item.derivedFrom) || item.derivedFrom.some((one) => typeof one !== "string"))) diagnostics.push(invalid(`${path}.derivedFrom`, "derivedFrom is an array of strings when present"));
  return diagnostics.length === before ? (item as unknown as SparxIdentifier) : undefined;
}

function readIdentifiers(value: unknown, base: string): { readonly read: readonly SparxIdentifier[] } | Refused {
  if (!Array.isArray(value)) return refuse([invalid(base, `${base} is an array of identifiers`)]);
  const diagnostics: CodecDiagnostic[] = [];
  const read = value.map((item, index) => readIdentifier(item, `${base}[${index}]`, diagnostics));
  return diagnostics.length > 0 ? refuse(diagnostics) : { read: read as readonly SparxIdentifier[] };
}

/** True when a bound quadruple of another source id already reaches this pivot item. */
function regenerated(bindings: Readonly<Record<string, string>>, ref: SparxBindingRef, pivotKey: string): boolean {
  const group = bindingGroup(ref);
  return Object.entries(bindings).some(([key, bound]) => bound === pivotKey && key !== sparxBindingKey(ref) && key.startsWith(group));
}

/**
 * Resolves presented identifiers against the bindings of `prior` and seals the
 * merged bindings. A derived identifier that recomputes byte-identically is
 * exempt and writes nothing; every other one needs the prior state, and is then
 * bound, reused, or refused.
 */
export function resolveSparxIds(request: SparxIdRequest): SparxIdResult {
  if (!isRecord(request)) return refuse([invalid("request", "an identifier request is an object")]);
  const presented = readIdentifiers(request.presented, "presented");
  if ("status" in presented) return presented;
  const expect = request.expect;
  if (!isRecord(expect) || !SPARX_DESCRIPTORS.some(({ id }) => id === expect.codec)) return refuse([invalid("expect.codec", "expect.codec is oef or xmi")]);
  const prior = request.prior;
  const opened = prior === undefined ? undefined : openState(prior, expect);
  if (opened !== undefined && opened.status !== "ok") return opened;
  const body = opened?.body;
  const bindings: Record<string, string> = { ...(body?.recordBindings ?? {}) };
  const outcomes: SparxIdOutcome[] = [];
  const diagnostics: CodecDiagnostic[] = [];
  let created = 0, reused = 0, derived = 0;
  for (const item of presented.read) {
    const key = sparxBindingKey(item.ref);
    const sourceId = item.ref.sourceId;
    const record = (binding: SparxIdOutcome["binding"]): void => { outcomes.push({ key, pivotKey: item.pivotKey, binding }) };
    const fail = (code: "codec-binding-missing" | "codec-binding-conflict", message: string): void => { diagnostics.push(unverified(code, message)) };
    if (item.derivedFrom !== undefined && deriveSourceId(item.ref.dialect, item.derivedFrom) === sourceId) { record("derived"); derived += 1; continue }
    if (prior === undefined) { fail("codec-binding-missing", `identifier ${sourceId} has no binding and no state`); continue }
    const bound = bindings[key];
    if (bound === item.pivotKey) { record("reused"); reused += 1; continue }
    if (bound !== undefined) { fail("codec-binding-conflict", `identifier ${sourceId} is already bound to another pivot item`); continue }
    if (regenerated(bindings, item.ref, item.pivotKey)) { fail("codec-binding-conflict", `identifier ${sourceId} was regenerated outside the binding lineage`); continue }
    bindings[key] = item.pivotKey;
    record("created");
    created += 1;
  }
  if (diagnostics.length > 0) return refuse(diagnostics);
  const sealed = sealState({ codec: expect.codec, version: expect.version, body: {
    format: CODEC_STATE_FORMAT, keys: body?.keys ?? [], recordBindings: bindings,
    bindings: body?.bindings ?? [], baselines: body?.baselines ?? [],
  } });
  if (sealed.status !== "ok") return sealed;
  return { status: "ok", state: sealed.state, outcomes, created, reused, derived };
}

function verdictOf(key: string, group: readonly Located[]): SparxDupVerdict {
  const locations = group.map(({ location }) => location);
  const path = `identifiers[${(group[0] as Located).index}]`;
  const model = group.filter(({ location }) => location.part === "model");
  const extension = group.length - model.length;
  const refused = (row: SparxDupRefusal): SparxDupVerdict => ({ key, locations, row, binding: "none", diagnostic: duplicate(REFUSAL_MESSAGES[row], path, locations) });
  if (model.length === 1 && extension === 0) return { key, locations, row: "unique" };
  if (model.length === 0 && extension === 1) return { key, locations, row: "D5", binding: "unbound", diagnostic: duplicate(EXTENSION_ONLY, path, locations) };
  if (model.length === 1 && extension === 1) return { key, locations, row: "D2", binding: "bound", pivotKey: (model[0] as Located).item.pivotKey, diagnostic: duplicate(RECORDED, path, locations) };
  if (model.length >= 2) return refused(extension >= 2 ? "D6" : "D1");
  return refused(model.length === 1 ? "D4" : "D3");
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
  const counts: Record<SparxIdPart, number> = { extension: 0, model: 0 };
  const groups = new Map<string, Located[]>();
  presented.read.forEach((item, index) => {
    const key = sparxBindingKey(item.ref);
    const location = Object.freeze({ part: item.part, position: counts[item.part]++ });
    groups.set(key, [...(groups.get(key) ?? []), { item, index, location }]);
  });
  const verdicts = [...groups.entries()].map(([key, group]) => verdictOf(key, group));
  return { status: "ok", verdicts: verdicts.sort((left, right) => compareCodePoints(left.key, right.key)) };
}
