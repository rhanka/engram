// Dialect-qualified tool-identifier bindings (NOTE §2, erratum E2, lot MH2).
// The key is the quadruple (dialect, tool, extender, sourceId) -> pivotKey,
// sealed only in a CodecState recordBindings slot: never in the pivot, the
// facet, a carrier or a report. Substitution replaces bound sourceIds by pivot
// keys before an extension payload is pinned; restore reverses it per extender.
import { canonicalBytes } from "../ontology-guardian/canonical.js";
import { CODEC_STATE_FORMAT } from "./codes.js";
import type { CodecDiagnostic, CodecState, Refused } from "./port.js";
import { invalid, isRecord, refuse } from "./check-internal.js";
import { compareCodePoints } from "./order.js";
import { openState, sealState, type CodecStateBody } from "./state.js";
export const METADATA_DIALECTS = Object.freeze(["xmi-2.5.1", "exchange-3.1"] as const);
export type MetadataDialect = (typeof METADATA_DIALECTS)[number];
export interface MetadataBindingKey { readonly dialect: MetadataDialect; readonly tool: string; readonly extender: string; readonly sourceId: string; }
export interface MetadataBinding extends MetadataBindingKey { readonly pivotKey: string; }
export type MetadataBindings = readonly MetadataBinding[];
export interface MetadataBindingContext { readonly dialect: MetadataDialect; readonly tool: string; readonly derived?: readonly string[]; }
export interface MetadataExtensionFragment { readonly extender: string; readonly text: string; readonly identifiers: readonly string[]; }
export type MetadataBindingResult = { readonly status: "ok"; readonly bindings: MetadataBindings } | Refused; export type MetadataPivotResult = { readonly status: "ok"; readonly pivotKey: string } | Refused;
export type MetadataFragmentsResult = { readonly status: "ok"; readonly fragments: readonly MetadataExtensionFragment[] } | Refused; export type MetadataSealResult = { readonly status: "ok"; readonly state: CodecState } | Refused;
export type MetadataOpenResult = { readonly status: "ok"; readonly bindings: MetadataBindings } | Refused;
const conflict = (message: string): CodecDiagnostic => ({ kind: "unverified", code: "codec-binding-conflict", message, path: "bindings" });
export function metadataBindingId(key: MetadataBindingKey): string { return canonicalBytes([key.dialect, key.tool, key.extender, key.sourceId]); }
function keyDiagnostics(key: MetadataBindingKey, path: string): CodecDiagnostic[] {
  const diagnostics: CodecDiagnostic[] = []; if (!(METADATA_DIALECTS as readonly string[]).includes(key?.dialect)) diagnostics.push(invalid(`${path}.dialect`, "dialect is xmi-2.5.1 or exchange-3.1"));
  for (const field of ["tool", "extender", "sourceId"] as const) if (typeof key?.[field] !== "string" || key[field].trim() === "") diagnostics.push(invalid(`${path}.${field}`, `${field} is a non-empty string`));
  return diagnostics;
}
function contextDiagnostics(context: MetadataBindingContext): CodecDiagnostic[] {
  const diagnostics: CodecDiagnostic[] = []; if (!(METADATA_DIALECTS as readonly string[]).includes(context?.dialect)) diagnostics.push(invalid("context.dialect", "dialect is xmi-2.5.1 or exchange-3.1"));
  if (typeof context?.tool !== "string" || context.tool.trim() === "") diagnostics.push(invalid("context.tool", "tool is a non-empty string from the file header")); return diagnostics;
}
/** Binds one quadruple; two extenders may bind one sourceId, even to one pivot key. */
export function bindMetadataIdentifier(bindings: MetadataBindings, key: MetadataBindingKey, pivotKey: string): MetadataBindingResult {
  const diagnostics = keyDiagnostics(key, "key");
  if (typeof pivotKey !== "string" || pivotKey.trim() === "") diagnostics.push(invalid("pivotKey", "pivotKey is a non-empty string"));
  if (diagnostics.length > 0) return refuse(diagnostics);
  if (!Array.isArray(bindings)) return refuse([invalid("bindings", "bindings is an array")]);
  const id = metadataBindingId(key); const existing = bindings.find((binding) => metadataBindingId(binding) === id);
  if (existing && existing.pivotKey !== pivotKey) return refuse([conflict(`identifier already bound to ${existing.pivotKey}; remapping it conflicts`)]);
  if (existing) return { status: "ok", bindings };
  const next = [...bindings, Object.freeze({ ...key, pivotKey })].sort((a, b) => compareCodePoints(metadataBindingId(a), metadataBindingId(b)));
  return { status: "ok", bindings: Object.freeze(next.map((binding) => Object.freeze({ ...binding }))) };
}
export function lookupMetadataBinding(bindings: MetadataBindings, key: MetadataBindingKey): MetadataPivotResult {
  const diagnostics = keyDiagnostics(key, "key");
  if (diagnostics.length > 0 || !Array.isArray(bindings)) return refuse([...diagnostics, ...(Array.isArray(bindings) ? [] : [invalid("bindings", "bindings is an array")])]);
  const found = bindings.find((binding) => metadataBindingId(binding) === metadataBindingId(key));
  if (!found) return refuse([{ kind: "unverified", code: "codec-binding-missing", message: "no binding for this dialect, tool, extender and source identifier", path: "bindings" }]);
  return { status: "ok", pivotKey: found.pivotKey };
}
function swap(fragments: readonly MetadataExtensionFragment[], bindings: MetadataBindings, context: MetadataBindingContext, forward: boolean): MetadataFragmentsResult {
  const diagnostics: CodecDiagnostic[] = [...contextDiagnostics(context)];
  if (!Array.isArray(fragments)) diagnostics.push(invalid("fragments", "fragments is an array"));
  if (!Array.isArray(bindings)) diagnostics.push(invalid("bindings", "bindings is an array"));
  if (diagnostics.length > 0) return refuse(diagnostics);
  const derived = new Set(context.derived ?? []); const out: MetadataExtensionFragment[] = [];
  fragments.forEach((fragment, index) => {
    const path = `fragments[${index}]`;
    if (!isRecord(fragment) || typeof fragment.extender !== "string" || fragment.extender.trim() === "" || typeof fragment.text !== "string" || !Array.isArray(fragment.identifiers)) {
      diagnostics.push(invalid(path, "a fragment holds a non-empty extender, its text and its extraction-point identifiers")); return;
    }
    const pairs: [string, string][] = []; const identifiers: string[] = [];
    for (const id of fragment.identifiers) {
      if (typeof id !== "string" || id === "") { diagnostics.push(invalid(`${path}.identifiers`, "identifiers are non-empty strings")); continue; }
      if (derived.has(id)) { identifiers.push(id); continue; }
      if (forward) {
        const found = bindings.find((b) => b.dialect === context.dialect && b.tool === context.tool && b.extender === fragment.extender && b.sourceId === id);
        if (!found) diagnostics.push({ kind: "refused", code: "codec-metadata-binding-opaque", message: "an extension payload holds an identifier that cannot be extracted and substituted before pinning", path });
        else { pairs.push([id, found.pivotKey]); identifiers.push(found.pivotKey); }
      } else {
        const found = bindings.filter((b) => b.dialect === context.dialect && b.tool === context.tool && b.extender === fragment.extender && b.pivotKey === id).sort((a, b) => compareCodePoints(a.sourceId, b.sourceId))[0];
        if (!found) diagnostics.push({ kind: "unverified", code: "codec-binding-missing", message: "no binding restores this identifier for export", path });
        else { pairs.push([id, found.sourceId]); identifiers.push(found.sourceId); }
      }
    }
    pairs.sort((a, b) => b[0].length - a[0].length || compareCodePoints(a[0], b[0]));
    let text = fragment.text; for (const [from, to] of pairs) text = text.replaceAll(from, to);
    out.push(Object.freeze({ extender: fragment.extender, text, identifiers: Object.freeze(identifiers) }));
  });
  return diagnostics.length > 0 ? refuse(diagnostics) : { status: "ok", fragments: Object.freeze(out) };
}
/** Replaces every extraction-point sourceId by its pivot key, per extender. Unbound: opaque. */
export function substituteMetadataIdentifiers(fragments: readonly MetadataExtensionFragment[], bindings: MetadataBindings, context: MetadataBindingContext): MetadataFragmentsResult { return swap(fragments, bindings, context, true); }
/** Reverses substitution by exact quadruple lookup. Absent: `codec-binding-missing`. */
export function restoreMetadataIdentifiers(fragments: readonly MetadataExtensionFragment[], bindings: MetadataBindings, context: MetadataBindingContext): MetadataFragmentsResult { return swap(fragments, bindings, context, false); }
/** Seals bindings into `recordBindings` of a CodecState, preserving any prior body. */
export function sealMetadataBindings(prior: CodecState | undefined, codec: string, version: string, bindings: MetadataBindings): MetadataSealResult {
  const diagnostics: CodecDiagnostic[] = [];
  if (typeof codec !== "string" || codec.trim() === "") diagnostics.push(invalid("codec", "codec is a non-empty string"));
  if (!Array.isArray(bindings)) diagnostics.push(invalid("bindings", "bindings is an array"));
  else bindings.forEach((binding, index) => diagnostics.push(...keyDiagnostics(binding, `bindings[${index}]`), ...(typeof binding?.pivotKey === "string" && binding.pivotKey.trim() !== "" ? [] : [invalid(`bindings[${index}].pivotKey`, "pivotKey is a non-empty string")])));
  if (diagnostics.length > 0) return refuse(diagnostics);
  let body: CodecStateBody | undefined;
  if (prior !== undefined) { const opened = openState(prior, { codec, version }); if (opened.status === "refused") return opened; body = opened.body; }
  const recordBindings: Record<string, string> = { ...(body?.recordBindings ?? {}) };
  for (const binding of bindings) {
    const id = metadataBindingId(binding); const previous = recordBindings[id];
    if (previous !== undefined && previous !== binding.pivotKey) return refuse([conflict("a sealed binding remaps this identifier to another pivot key")]);
    recordBindings[id] = binding.pivotKey;
  }
  const next: CodecStateBody = { format: CODEC_STATE_FORMAT, ...(body?.run === undefined ? {} : { run: body.run }), keys: body?.keys ?? [], recordBindings, bindings: body?.bindings ?? [], baselines: body?.baselines ?? [] };
  return sealState({ codec, version, body: next });
}
/** Reads sealed quadruples back; non-metadata record bindings are left alone. */
export function openMetadataBindings(state: CodecState, expect: { readonly codec: string; readonly version: string }): MetadataOpenResult {
  const opened = openState(state, expect); if (opened.status === "refused") return opened;
  const bindings: MetadataBinding[] = []; const diagnostics: CodecDiagnostic[] = [];
  for (const [id, pivotKey] of Object.entries(opened.body.recordBindings)) {
    if (!id.startsWith("[")) continue;
    let parsed: unknown; try { parsed = JSON.parse(id); } catch { diagnostics.push(invalid("state.recordBindings", "a metadata binding key is not a readable quadruple")); continue; }
    if (!Array.isArray(parsed) || parsed.length !== 4 || parsed.some((part) => typeof part !== "string") || !(METADATA_DIALECTS as readonly string[]).includes(parsed[0] as string)) {
      diagnostics.push(invalid("state.recordBindings", "a metadata binding key is a dialect, tool, extender and source identifier quadruple")); continue;
    }
    const [dialect, tool, extender, sourceId] = parsed as [string, string, string, string];
    bindings.push(Object.freeze({ dialect: dialect as MetadataDialect, tool, extender, sourceId, pivotKey }));
  }
  if (diagnostics.length > 0) return refuse(diagnostics);
  bindings.sort((a, b) => compareCodePoints(metadataBindingId(a), metadataBindingId(b)));
  return { status: "ok", bindings: Object.freeze(bindings) };
}
