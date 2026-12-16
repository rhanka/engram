// Metadata provenance correspondence and the bound-identifier leak gate (MH2).
// Provenance is per item (erratum E4): one record per scalar field and per list
// item, plus `attributes.<key>` records for promoted values. The leak gate
// scans shipped artifacts for every bound sourceId and quadruple, any shape.
import { digestOfPreimage } from "../ontology-guardian/canonical.js";
import type { CodecDiagnostic } from "./port.js";
import { invalid, isRecord } from "./check-internal.js";
import { compareCodePoints, sortDiagnostics } from "./order.js";
import {
  constraintProvenanceKey, descriptionProvenanceKey, documentProvenanceKey, keywordProvenanceKey,
  taggedValueProvenanceKey, type PivotMetadataEntry,
} from "./metadata-fields.js";
import { metadataBindingId, type MetadataBindings } from "./metadata-bind.js";
export type MetadataLeakArtifact = Readonly<Record<string, unknown>>;
const SCALAR_FIELDS = Object.freeze(["alias", "stereotype", "status", "version", "phase", "author", "created", "modified"] as const);
const IDENT_CHAR = /[\p{L}\p{N}_\-:\/]/u;
const missing = (path: string, message: string): CodecDiagnostic => ({ kind: "refused", code: "codec-metadata-provenance-missing", message, path });
/** The provenance keys a present entry must carry, per MH1 key encoding (E4). Malformed shapes yield the keys readable from them, never a throw. */
export function expectedMetadataProvenanceKeys(entry: PivotMetadataEntry): Set<string> {
  const out = new Set<string>(); if (!isRecord(entry) || !isRecord(entry.fields)) return out; const fields: Record<string, unknown> = entry.fields;
  for (const field of SCALAR_FIELDS) if (fields[field] !== undefined) out.add(field);
  if (Array.isArray(fields.description)) { const seq = new Map<string, number>(); for (const item of fields.description) { if (!isRecord(item)) continue; const lang = typeof item.lang === "string" ? item.lang : ""; const n = seq.get(lang) ?? 0; seq.set(lang, n + 1); out.add(descriptionProvenanceKey(typeof item.lang === "string" ? item.lang : undefined, n)); } }
  if (Array.isArray(fields.keywords)) for (const value of fields.keywords) if (typeof value === "string") out.add(keywordProvenanceKey(value));
  if (Array.isArray(fields.taggedValues)) { const seq = new Map<string, number>(); for (const item of fields.taggedValues) { if (!isRecord(item)) continue; const head = typeof item.definitionRef === "string" ? item.definitionRef : typeof item.key === "string" ? item.key : undefined; if (head === undefined) continue; const lang = typeof item.lang === "string" ? item.lang : ""; const group = `${head}\u0000${lang}`; const n = seq.get(group) ?? 0; seq.set(group, n + 1); out.add(taggedValueProvenanceKey({ key: typeof item.key === "string" ? item.key : head, ...(typeof item.definitionRef === "string" ? { definitionRef: item.definitionRef } : {}), ...(lang === "" ? {} : { lang }) }, n)); } }
  if (Array.isArray(fields.documents)) for (const item of fields.documents) if (isRecord(item) && typeof item.title === "string" && typeof item.reference === "string") out.add(documentProvenanceKey({ title: item.title, reference: item.reference }));
  if (Array.isArray(fields.constraints)) for (const item of fields.constraints) if (isRecord(item) && typeof item.kind === "string" && typeof item.text === "string") out.add(constraintProvenanceKey({ kind: item.kind, text: item.text }));
  return out;
}
/** Every present field/item has a record; every record has its field, item or promoted attribute. When `promotedKeys` is tracked explicitly, a promoted attribute without its record refuses too. */
export function checkMetadataProvenance(entry: PivotMetadataEntry, attributes?: Readonly<Record<string, unknown>>, promotedKeys?: ReadonlySet<string>): CodecDiagnostic[] {
  const subject = isRecord(entry) && typeof entry.subject === "string" ? entry.subject : "?"; const base = `metadata{${subject}}.provenance`;
  if (!isRecord(entry)) return [missing(base, "present field or item without provenance")];
  const diagnostics: CodecDiagnostic[] = []; const expected = expectedMetadataProvenanceKeys(entry);
  const provenance: Record<string, unknown> = isRecord(entry.provenance) ? entry.provenance : {}; const attrs = isRecord(attributes) ? attributes : undefined;
  for (const key of expected) if (!Object.hasOwn(provenance, key)) diagnostics.push(missing(`${base}.${key}`, "present field or item without provenance"));
  for (const key of Object.keys(provenance)) {
    if (key.startsWith("attributes.")) {
      const attribute = key.slice("attributes.".length);
      if (attrs === undefined || !Object.hasOwn(attrs, attribute)) diagnostics.push(missing(`${base}.${key}`, "provenance for a promoted attribute that holds no value"));
    } else if (!expected.has(key)) diagnostics.push(missing(`${base}.${key}`, "provenance record without its field or item"));
  }
  if (promotedKeys !== undefined && attrs !== undefined) for (const key of promotedKeys) if (Object.hasOwn(attrs, key) && !Object.hasOwn(provenance, `attributes.${key}`)) diagnostics.push(missing(`${base}.attributes.${key}`, "promoted attribute without provenance"));
  return diagnostics.sort((a, b) => compareCodePoints(a.path ?? "", b.path ?? ""));
}
function tokenIn(text: string, form: string): boolean {
  let at = text.indexOf(form); while (at >= 0) { if ((at === 0 || !IDENT_CHAR.test(text[at - 1]!)) && (at + form.length >= text.length || !IDENT_CHAR.test(text[at + form.length]!))) return true; at = text.indexOf(form, at + 1); } return false;
}
/** Scans each named artifact for bound sourceIds and quadruples as exact identifier tokens; messages and paths carry digests and redactions only. */
export function checkMetadataLeaks(bindings: MetadataBindings, artifacts: MetadataLeakArtifact): CodecDiagnostic[] {
  if (!Array.isArray(bindings)) return [invalid("bindings", "bindings is an array")];
  if (!isRecord(artifacts)) return [invalid("artifacts", "artifacts is an object")];
  const diagnostics: CodecDiagnostic[] = []; const forms = new Map<string, string>();
  for (const binding of bindings) { if (!isRecord(binding) || typeof binding.sourceId !== "string" || binding.sourceId === "") continue; forms.set(binding.sourceId, binding.sourceId); if (typeof binding.dialect === "string" && typeof binding.tool === "string" && typeof binding.extender === "string") forms.set(metadataBindingId(binding as never), binding.sourceId); }
  const sanitize = (segment: string): string => [...forms.keys()].some((form) => segment.includes(form)) ? "[redacted]" : segment;
  const visit = (value: unknown, path: string): void => {
    if (typeof value === "string") { const matched = new Set<string>(); for (const [form, sourceId] of forms) if (tokenIn(value, form)) matched.add(sourceId); for (const sourceId of matched) diagnostics.push({ kind: "refused", code: "codec-metadata-guid-leaked", message: `a bound tool identifier (sha256 ${digestOfPreimage(sourceId)}) appears in shipped bytes`, path }); return; }
    if (Array.isArray(value)) { value.forEach((item, index) => visit(item, `${path}[${index}]`)); return; }
    if (isRecord(value)) for (const [key, item] of Object.entries(value)) { const child = `${path}.${sanitize(key)}`; visit(key, child); visit(item, child); }
  };
  for (const [name, artifact] of Object.entries(artifacts)) visit(artifact, sanitize(name));
  return sortDiagnostics(diagnostics);
}
