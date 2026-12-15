// Metadata provenance correspondence and the bound-identifier leak gate (MH2).
// Provenance is per item (erratum E4): one record per scalar field and per list
// item, plus `attributes.<key>` records for promoted values. The leak gate
// scans shipped artifacts for every bound sourceId and quadruple, any shape.
import { digestOfPreimage } from "../ontology-guardian/canonical.js";
import type { CodecDiagnostic } from "./port.js";
import { isRecord } from "./check-internal.js";
import { compareCodePoints, sortDiagnostics } from "./order.js";
import {
  constraintProvenanceKey, descriptionProvenanceKey, documentProvenanceKey, keywordProvenanceKey,
  taggedValueProvenanceKey, type PivotMetadataEntry,
} from "./metadata-fields.js";
import { metadataBindingId, type MetadataBindings } from "./metadata-bind.js";
export type MetadataLeakArtifact = Readonly<Record<string, unknown>>;
const SCALAR_FIELDS = Object.freeze(["alias", "stereotype", "status", "version", "phase", "author", "created", "modified"] as const);
const missing = (path: string, message: string): CodecDiagnostic => ({ kind: "refused", code: "codec-metadata-provenance-missing", message, path });
/** The provenance keys a present entry must carry, per MH1 key encoding (E4). */
export function expectedMetadataProvenanceKeys(entry: PivotMetadataEntry): Set<string> {
  const out = new Set<string>(); const fields = entry.fields;
  for (const field of SCALAR_FIELDS) if (fields[field] !== undefined) out.add(field);
  if (fields.description !== undefined) { const seq = new Map<string, number>(); for (const item of fields.description) { const lang = item.lang ?? ""; const n = seq.get(lang) ?? 0; seq.set(lang, n + 1); out.add(descriptionProvenanceKey(item.lang, n)); } }
  if (fields.keywords !== undefined) for (const value of fields.keywords) out.add(keywordProvenanceKey(value));
  if (fields.taggedValues !== undefined) { const seq = new Map<string, number>(); for (const item of fields.taggedValues) { const group = `${item.definitionRef ?? item.key}\u0000${item.lang ?? ""}`; const n = seq.get(group) ?? 0; seq.set(group, n + 1); out.add(taggedValueProvenanceKey(item, n)); } }
  if (fields.documents !== undefined) for (const item of fields.documents) out.add(documentProvenanceKey(item));
  if (fields.constraints !== undefined) for (const item of fields.constraints) out.add(constraintProvenanceKey(item));
  return out;
}
/** Every present field/item has a record; every record has its field, item or promoted attribute. */
export function checkMetadataProvenance(entry: PivotMetadataEntry, attributes?: Readonly<Record<string, unknown>>): CodecDiagnostic[] {
  const diagnostics: CodecDiagnostic[] = []; const base = `metadata{${entry.subject}}.provenance`; const expected = expectedMetadataProvenanceKeys(entry);
  for (const key of expected) if (!Object.hasOwn(entry.provenance, key)) diagnostics.push(missing(`${base}.${key}`, "present field or item without provenance"));
  for (const key of Object.keys(entry.provenance)) {
    if (key.startsWith("attributes.")) {
      const attribute = key.slice("attributes.".length);
      if (attributes === undefined || !Object.hasOwn(attributes, attribute)) diagnostics.push(missing(`${base}.${key}`, "provenance for a promoted attribute that holds no value"));
    } else if (!expected.has(key)) diagnostics.push(missing(`${base}.${key}`, "provenance record without its field or item"));
  }
  return diagnostics.sort((a, b) => compareCodePoints(a.path ?? "", b.path ?? ""));
}
/** Scans each named artifact for bound sourceIds and quadruples; messages carry digests only. */
export function checkMetadataLeaks(bindings: MetadataBindings, artifacts: MetadataLeakArtifact): CodecDiagnostic[] {
  const diagnostics: CodecDiagnostic[] = []; const forms = new Map<string, string>();
  for (const binding of bindings ?? []) { if (typeof binding?.sourceId === "string" && binding.sourceId !== "") forms.set(binding.sourceId, binding.sourceId); forms.set(metadataBindingId(binding), binding.sourceId); }
  const visit = (value: unknown, path: string): void => {
    if (typeof value === "string") {
      for (const [form, sourceId] of forms) if (value.includes(form)) diagnostics.push({ kind: "refused", code: "codec-metadata-guid-leaked", message: `a bound tool identifier (sha256 ${digestOfPreimage(sourceId)}) appears in shipped bytes`, path });
      return;
    }
    if (Array.isArray(value)) { value.forEach((item, index) => visit(item, `${path}[${index}]`)); return; }
    if (isRecord(value)) for (const [key, item] of Object.entries(value)) { visit(key, `${path}.${key}`); visit(item, `${path}.${key}`); }
  };
  if (isRecord(artifacts)) for (const [name, artifact] of Object.entries(artifacts)) visit(artifact, name);
  return sortDiagnostics(diagnostics);
}
