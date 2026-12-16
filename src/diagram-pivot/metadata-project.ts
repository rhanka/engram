// Metadata projection (NOTE §1/§3, erratum E1/E4/E6, lot MH2): candidates from every source merge together per item identity, never in arrival order; a registry-declared tagged value promotes into attributes with its provenance; a declared scalar description coexists with the facet list it projects from.
import { canonicalBytes, digestOfPreimage } from "../ontology-guardian/canonical.js";
import type { CodecDiagnostic, Refused } from "./port.js";
import type { PivotDocument } from "./contract-fields.js";
import { compareCodePoints, sortDiagnostics } from "./order.js";
import { invalid, isRecord, refuse } from "./check-internal.js";
import { checkMetadataProvenance } from "./metadata-check.js";
import { constraintProvenanceKey, descriptionProvenanceKey, documentProvenanceKey, keywordProvenanceKey, readMetadata, taggedValueProvenanceKey, type MetadataKind, type PivotDescriptionEntry, type PivotMetadataDescriptionSync, type PivotMetadataEntry, type PivotMetadataFields, type PivotMetadataProvenance, type PivotTaggedValue } from "./metadata-fields.js";
export type { PivotMetadataEntry, PivotMetadataFields, PivotMetadataProvenance };
export interface MetadataAttributeDeclaration { readonly name: string; readonly kind: string; readonly values?: readonly string[]; readonly maxLength?: number; }
export interface MetadataTypeDeclaration { readonly profile: string; readonly type: string; readonly attributes: readonly MetadataAttributeDeclaration[]; }
export interface MetadataProjectionOptions { readonly strict?: boolean; }
export type MetadataProjectionResult = { readonly status: "ok"; readonly pivot: PivotDocument; readonly diagnostics: readonly CodecDiagnostic[] } | Refused;
type Prov = PivotMetadataProvenance; type RegistryMap = ReadonlyMap<string, readonly MetadataAttributeDeclaration[]>;
interface Cand { readonly value: any; readonly canonical: string; readonly prov: Prov; readonly label: string; readonly seq: number; }
interface Buckets { scalars: Map<string, Cand[]>; description: Map<string, Cand[]>; keywords: Map<string, Cand[]>; tagged: Map<string, Cand[]>; documents: Map<string, Cand[]>; constraints: Map<string, Cand[]>; }
interface SubjectInfo { readonly subject: string; readonly kind: MetadataKind; readonly profile: string; readonly type: string; readonly attributes: Record<string, unknown>; }
const SCALARS = Object.freeze(["alias", "stereotype", "status", "version", "phase", "author", "created", "modified"] as const); const SEP = "\u0000";
const originRank = (origin: string): number => origin === "manual" ? 3 : origin === "web-export" ? 2 : 1;
const instantOf = (at?: string): number | undefined => { if (typeof at !== "string" || at === "") return undefined; const t = Date.parse(at); return Number.isNaN(t) ? undefined : t; };
function uniqDiags(diags: readonly CodecDiagnostic[]): CodecDiagnostic[] { const map = new Map<string, CodecDiagnostic>(); for (const d of diags) map.set(`${d.code}\u0000${d.path ?? ""}\u0000${d.message}`, d); return [...map.values()]; }
const encSeg = (id: string): string => id.replaceAll("%", "%25").replaceAll("/", "%2F");
const freezeProv = (prov: Prov): Prov => Object.freeze({ ...prov });
const candOf = (value: unknown, prov: Prov, label: string, seq = 0): Cand => ({ value, canonical: canonicalBytes(value), prov, label, seq });
function pushTo(map: Map<string, Cand[]>, key: string, cand: Cand): void { const list = map.get(key) ?? []; list.push(cand); map.set(key, list); }
// §3 precedence and E4 equal-value survivor share one order: origin rank, present at, later instant, ref, origin; at representation, then canonical, break last ties.
function provCmp(x: Prov, y: Prov): number { if (originRank(x.origin) !== originRank(y.origin)) return originRank(y.origin) - originRank(x.origin); if (Boolean(x.at) !== Boolean(y.at)) return y.at ? 1 : -1; const xi = instantOf(x.at); const yi = instantOf(y.at); if (xi !== undefined && yi !== undefined && xi !== yi) return yi - xi; const ref = compareCodePoints(x.ref ?? "", y.ref ?? ""); return ref !== 0 ? ref : compareCodePoints(x.origin, y.origin); }
function betterFirst(a: Cand, b: Cand): number { const p = provCmp(a.prov, b.prov); if (p !== 0) return p; const rep = compareCodePoints(a.prov.at ?? "", b.prov.at ?? ""); return rep !== 0 ? rep : compareCodePoints(a.canonical, b.canonical); }
function conflictDiagnostic(subject: string, candidates: readonly Cand[]): CodecDiagnostic { const parts = [...candidates].sort((a, b) => betterFirst(a, b) || compareCodePoints(digestOfPreimage(a.value), digestOfPreimage(b.value))).map((c) => `${c.prov.origin}${c.prov.ref ? ` ref ${c.prov.ref}` : ""}${c.prov.at ? ` at ${c.prov.at}` : ""} value sha256:${digestOfPreimage(c.value)}`);
  const label = candidates[0]!.label; return { kind: "unverified", code: "codec-metadata-conflict", message: `metadata conflict at ${subject} ${label}: ${parts.join("; ")}`, path: `metadata{${subject}}.${label}` }; }
function resolveGroup(subject: string, candidates: Cand[], diagnostics: CodecDiagnostic[]): Cand | undefined { const distinct = new Map<string, Cand[]>(); for (const cand of candidates) pushTo(distinct, cand.canonical, cand);
  if (distinct.size === 1) return [...distinct.values()][0]!.sort(betterFirst)[0];
  const sorted = [...candidates].sort(betterFirst); const keyOf = (c: Cand): string => { const t = instantOf(c.prov.at); return `${originRank(c.prov.origin)}${SEP}${c.prov.at ? 1 : 0}${SEP}${t === undefined ? c.prov.at ?? "" : t}`; };
  const top = sorted.filter((c) => keyOf(c) === keyOf(sorted[0]!)); if (new Set(top.map((c) => c.canonical)).size === 1) return [...top].sort(betterFirst)[0];
  diagnostics.push(conflictDiagnostic(subject, candidates)); return undefined; }
function resolveAll(map: Map<string, Cand[]>, subject: string, diagnostics: CodecDiagnostic[]): Cand[] { const out: Cand[] = []; for (const group of map.values()) { const win = resolveGroup(subject, group, diagnostics); if (win) out.push(win); } return out; }
function collect(entry: PivotMetadataEntry, buckets: Buckets): void { const fields = entry.fields; const prov = entry.provenance;
  for (const field of SCALARS) { const value = fields[field]; if (value !== undefined) pushTo(buckets.scalars, field, candOf(value, prov[field]!, field)); }
  if (fields.description !== undefined) { const seq = new Map<string, number>(); for (const item of fields.description) { const lang = item.lang ?? ""; const n = seq.get(lang) ?? 0; seq.set(lang, n + 1); const value = item.lang === undefined ? { text: item.text } : { lang: item.lang, text: item.text }; const label = descriptionProvenanceKey(item.lang, n); pushTo(buckets.description, `${lang}${SEP}${n}`, candOf(value, prov[label]!, label, n)); } }
  if (fields.keywords !== undefined) for (const value of fields.keywords) pushTo(buckets.keywords, value, candOf(value, prov[keywordProvenanceKey(value)]!, keywordProvenanceKey(value)));
  if (fields.taggedValues !== undefined) { const seq = new Map<string, number>(); for (const item of fields.taggedValues) { const group = `${item.definitionRef ?? item.key}${SEP}${item.lang ?? ""}`; const n = seq.get(group) ?? 0; seq.set(group, n + 1); const label = taggedValueProvenanceKey(item, n); pushTo(buckets.tagged, `${group}${SEP}${n}`, candOf(item, prov[label]!, label, n)); } }
  if (fields.documents !== undefined) for (const item of fields.documents) { const label = documentProvenanceKey(item); pushTo(buckets.documents, `${item.title}${SEP}${item.reference}`, candOf(item, prov[label]!, label)); }
  if (fields.constraints !== undefined) for (const item of fields.constraints) { const label = constraintProvenanceKey(item); pushTo(buckets.constraints, `${item.kind}${SEP}${item.text}`, candOf(item, prov[label]!, label)); } }
function langSeqAt(items: readonly PivotDescriptionEntry[], index: number): number { const lang = items[index]!.lang ?? ""; let n = 0; for (let i = 0; i < index; i += 1) if ((items[i]!.lang ?? "") === lang) n += 1; return n; }
// E7 chain without a locale: the untagged entry first, else the first in E4 order.
function selectDescriptionIndex(items: readonly PivotDescriptionEntry[]): number { const seqs = items.map((_, index) => langSeqAt(items, index)); const untagged = items.map((item, index) => index).filter((index) => items[index]!.lang === undefined);
  if (untagged.length > 0) return untagged[0]!; return items.map((item, index) => index).sort((a, b) => compareCodePoints(items[a]!.lang ?? "", items[b]!.lang ?? "") || seqs[a]! - seqs[b]!)[0]!; }
function convertValue(decl: MetadataAttributeDeclaration, value: string): { readonly ok: true; readonly value: unknown } | { readonly ok: false } { switch (decl.kind) {
    case "text": return decl.maxLength === undefined || value.length <= decl.maxLength ? { ok: true, value } : { ok: false };
    case "enum": return decl.values?.includes(value) ? { ok: true, value } : { ok: false };
    case "date": return /^\d{4}-\d{2}-\d{2}/.test(value) && !Number.isNaN(Date.parse(value)) ? { ok: true, value } : { ok: false };
    case "boolean": return value === "true" ? { ok: true, value: true } : value === "false" ? { ok: true, value: false } : { ok: false }; case "quantity": { const n = Number(value); return value.trim() !== "" && Number.isFinite(n) ? { ok: true, value: n } : { ok: false }; }
    default: return { ok: false }; } }
function subjectIndexOf(pivot: PivotDocument): Map<string, SubjectInfo> { const map = new Map<string, SubjectInfo>();
  for (const el of Array.isArray(pivot?.elements) ? pivot.elements : []) { if (!isRecord(el) || typeof el.entity !== "string" || el.entity === "") continue; const subject = `entity/${encSeg(el.entity)}`; map.set(subject, { subject, kind: "entity", profile: el.profile as string, type: el.type as string, attributes: isRecord(el.attributes) ? { ...el.attributes } : {} }); }
  for (const rel of Array.isArray(pivot?.relations) ? pivot.relations : []) { if (!isRecord(rel) || typeof rel.relation !== "string" || rel.relation === "") continue; const subject = `relation/${encSeg(rel.relation)}`; map.set(subject, { subject, kind: "relation", profile: rel.profile as string, type: rel.type as string, attributes: isRecord(rel.attributes) ? { ...rel.attributes } : {} }); }
  for (const view of Array.isArray(pivot?.views) ? pivot.views : []) { if (!isRecord(view) || typeof view.view !== "string" || view.view === "") continue; const subject = `view/${encSeg(view.view)}`; map.set(subject, { subject, kind: "view", profile: "", type: "", attributes: {} }); } return map; }
const newBuckets = (): Buckets => ({ scalars: new Map(), description: new Map(), keywords: new Map(), tagged: new Map(), documents: new Map(), constraints: new Map() });
const langOrder = (a: string | undefined, b: string | undefined): number => (a === undefined ? 0 : 1) - (b === undefined ? 0 : 1) || compareCodePoints(a ?? "", b ?? "");
function poolFromExisting(pivot: PivotDocument, infos: ReadonlyMap<string, SubjectInfo>, registry: RegistryMap, synthesized: Map<string, Set<string>>, promoted: Map<string, Set<string>>, diagnostics: CodecDiagnostic[]): PivotMetadataEntry[] { const pooled: PivotMetadataEntry[] = [];
  for (const existing of pivot.metadata ?? []) { const info = infos.get(existing.subject);
    const fields: Record<string, any> = { ...existing.fields }; const provenance: Record<string, Prov> = { ...existing.provenance };
    const declared = info ? registry.get(`${info.profile}${SEP}${info.type}`) ?? [] : [];
    const tracked = new Set<string>(existing.promotedKeys ?? Object.keys(provenance).filter((k) => k.startsWith("attributes.") && k.length > "attributes.".length).map((k) => k.slice("attributes.".length))); if (tracked.size > 0) promoted.set(existing.subject, tracked);
    const mark = (key: string): void => { const set = synthesized.get(existing.subject) ?? new Set<string>(); set.add(key); synthesized.set(existing.subject, set); };
    if (info && declared.some((a) => a.name === "description") && typeof info.attributes.description === "string") { const attrProv = provenance["attributes.description"];
      if (attrProv) { const desc = [...(fields.description ?? [])]; const text = info.attributes.description;
        if (desc.length > 0) { const sel = selectDescriptionIndex(desc); const item = desc[sel]!; const selKey = descriptionProvenanceKey(item.lang, langSeqAt(desc, sel)); const sync = existing.descriptionSync; const facetMoved = sync !== undefined && digestOfPreimage(item.text) !== sync.digest; const attrMoved = sync !== undefined && digestOfPreimage(text) !== sync.digest;
          if (sync !== undefined && sync.identity === selKey && attrMoved && !facetMoved && text !== item.text) { desc[sel] = item.lang === undefined ? { text } : { lang: item.lang, text }; provenance[selKey] = attrProv; }
          else if (sync !== undefined && facetMoved && attrMoved && text !== item.text) diagnostics.push({ kind: "unverified", code: "codec-metadata-conflict", message: `metadata conflict at ${existing.subject} description: facet sha256:${digestOfPreimage(item.text)} attribute sha256:${digestOfPreimage(text)}`, path: `metadata{${existing.subject}}.description` }); }
        else { desc.push({ text }); provenance["description#,0"] = attrProv; }
        delete provenance["attributes.description"]; fields.description = desc; mark("description"); } }
    for (const key of Object.keys(existing.provenance).filter((k) => k.startsWith("attributes.") && k !== "attributes.description").map((k) => k.slice("attributes.".length))) { if (!info) break;
      const value = info.attributes[key]; const attrProv = existing.provenance[`attributes.${key}`]!;
      if (value === undefined || value === null || typeof value === "object") continue;
      const item: PivotTaggedValue = { key, value: String(value) }; const tagged = [...(fields.taggedValues ?? [])];
      const seq = tagged.filter((t) => (t.definitionRef ?? t.key) === key && (t.lang ?? "") === "").length;
      tagged.push(item); fields.taggedValues = tagged;
      provenance[taggedValueProvenanceKey(item, seq)] = attrProv; delete provenance[`attributes.${key}`]; mark(key); }
    pooled.push({ subject: existing.subject, kind: existing.kind, fields: fields as PivotMetadataFields, provenance }); }
  return pooled; }
function registryInvalid(registry: readonly unknown[]): boolean { const seen = new Set<string>(); for (const decl of registry) { if (!isRecord(decl) || typeof decl.profile !== "string" || decl.profile.trim() === "" || typeof decl.type !== "string" || decl.type.trim() === "") return true; const pair = `${decl.profile}${SEP}${decl.type}`; if (seen.has(pair)) return true; seen.add(pair);
    const attrs: unknown = decl.attributes ?? []; if (!Array.isArray(attrs)) return true; const names = new Set<string>();
    for (const attr of attrs) { if (!isRecord(attr) || typeof attr.name !== "string" || attr.name.trim() === "" || names.has(attr.name) || typeof attr.kind !== "string" || attr.kind.trim() === "") return true; names.add(attr.name);
      if (attr.kind === "enum" ? !Array.isArray(attr.values) || attr.values.length === 0 || attr.values.some((v) => typeof v !== "string" || v === "") : attr.values !== undefined) return true;
      if (attr.kind === "text" && attr.maxLength !== undefined && (!Number.isInteger(attr.maxLength) || (attr.maxLength as number) <= 0)) return true; } }
  return false; }
/** Projects candidates over a pivot: merge (§3/E4), promotion (§1), description coexistence (E6). */
export function projectMetadata(pivot: PivotDocument, candidates: readonly PivotMetadataEntry[], registry: readonly MetadataTypeDeclaration[], options: MetadataProjectionOptions = {}): MetadataProjectionResult {
  if (!isRecord(pivot)) return refuse([invalid("pivot", "pivot is an object")]); if (!Array.isArray(candidates)) return refuse([invalid("candidates", "candidates is an array")]);
  if (!Array.isArray(registry) || registryInvalid(registry as readonly unknown[])) return refuse([invalid("registry", "each declaration holds a profile, a type and valid attribute declarations")]);
  const shapeDiags: CodecDiagnostic[] = []; const docRecord = pivot as unknown as Record<string, unknown>;
  readMetadata(pivot.metadata ?? [], "metadata", shapeDiags, docRecord); for (const cand of candidates) readMetadata([cand], "metadata", shapeDiags, docRecord);
  if (shapeDiags.length > 0) return refuse(uniqDiags(shapeDiags));
  const diagnostics: CodecDiagnostic[] = []; const refused: CodecDiagnostic[] = []; const infos = subjectIndexOf(pivot);
  const registryMap: RegistryMap = new Map((registry ?? []).map((d) => [`${d.profile}${SEP}${d.type}`, d.attributes ?? []]));
  const synthesized = new Map<string, Set<string>>(); const promoted = new Map<string, Set<string>>();
  const pool = [...poolFromExisting(pivot, infos, registryMap, synthesized, promoted, diagnostics), ...candidates];
  for (const entry of pool) { const info = infos.get(entry.subject);
    if (!info) refused.push({ kind: "refused", code: "codec-metadata-subject-unresolved", message: `subject names no element, relation or view: ${entry.subject}`, path: `metadata{${entry.subject}}.subject` });
    else if (entry.kind !== info.kind) refused.push({ kind: "refused", code: "codec-metadata-kind-mismatch", message: `kind ${entry.kind} disagrees with subject ${entry.subject}`, path: `metadata{${entry.subject}}.kind` });
    refused.push(...checkMetadataProvenance(entry, info?.attributes)); }
  for (const existing of pivot.metadata ?? []) refused.push(...checkMetadataProvenance(existing, infos.get(existing.subject)?.attributes, promoted.get(existing.subject)));
  if (refused.length > 0) return refuse(uniqDiags(refused));
  const bySubject = new Map<string, PivotMetadataEntry[]>();
  for (const entry of pool) { const list = bySubject.get(entry.subject) ?? []; list.push(entry); bySubject.set(entry.subject, list); }
  const outEntries: PivotMetadataEntry[] = []; const strictDiags: CodecDiagnostic[] = [];
  for (const subject of [...bySubject.keys()].sort(compareCodePoints)) { const info = infos.get(subject)!; const buckets = newBuckets(); const conflictDiags: CodecDiagnostic[] = [];
    for (const entry of bySubject.get(subject)!) collect(entry, buckets);
    const fields: Record<string, unknown> = {}; const provenance: Record<string, Prov> = {};
    for (const field of SCALARS) { const group = buckets.scalars.get(field); if (group?.length) { const win = resolveGroup(subject, group, conflictDiags); if (win) { fields[field] = win.value; provenance[field] = freezeProv(win.prov); } } }
    const descProvKeys: string[] = [];
    const descCands = resolveAll(buckets.description, subject, conflictDiags).sort((a, b) => langOrder(a.value.lang, b.value.lang) || a.seq - b.seq);
    if (descCands.length > 0) { const seq = new Map<string, number>(); fields.description = descCands.map((c) => { const lang = c.value.lang ?? ""; const n = seq.get(lang) ?? 0; seq.set(lang, n + 1); const key = descriptionProvenanceKey(c.value.lang, n); provenance[key] = freezeProv(c.prov); descProvKeys.push(key); return c.value; }); }
    const kwCands = resolveAll(buckets.keywords, subject, conflictDiags).sort((a, b) => compareCodePoints(a.value, b.value));
    if (kwCands.length > 0) { fields.keywords = kwCands.map((c) => c.value); for (const c of kwCands) provenance[keywordProvenanceKey(c.value)] = freezeProv(c.prov); }
    const taggedCands = resolveAll(buckets.tagged, subject, conflictDiags).sort((a, b) => compareCodePoints(a.value.definitionRef ?? a.value.key, b.value.definitionRef ?? b.value.key) || langOrder(a.value.lang, b.value.lang) || a.seq - b.seq);
    const taggedItems: { item: PivotTaggedValue; provKey: string }[] = [];
    if (taggedCands.length > 0) { const seq = new Map<string, number>(); for (const c of taggedCands) { const group = `${c.value.definitionRef ?? c.value.key}${SEP}${c.value.lang ?? ""}`; const n = seq.get(group) ?? 0; seq.set(group, n + 1); const provKey = taggedValueProvenanceKey(c.value, n); provenance[provKey] = freezeProv(c.prov); taggedItems.push({ item: c.value, provKey }); } fields.taggedValues = taggedItems.map((t) => t.item); }
    const docCands = resolveAll(buckets.documents, subject, conflictDiags).sort((a, b) => compareCodePoints(a.value.title, b.value.title) || compareCodePoints(a.value.reference, b.value.reference));
    if (docCands.length > 0) { fields.documents = docCands.map((c) => c.value); for (const c of docCands) provenance[documentProvenanceKey(c.value)] = freezeProv(c.prov); }
    const constraintCands = resolveAll(buckets.constraints, subject, conflictDiags).sort((a, b) => compareCodePoints(a.value.kind, b.value.kind) || compareCodePoints(a.value.text, b.value.text));
    if (constraintCands.length > 0) { fields.constraints = constraintCands.map((c) => c.value); for (const c of constraintCands) provenance[constraintProvenanceKey(c.value)] = freezeProv(c.prov); }
    diagnostics.push(...conflictDiags); let descSync: PivotMetadataDescriptionSync | undefined;
    if (info.kind !== "view") { const declared = registryMap.get(`${info.profile}${SEP}${info.type}`) ?? [];
      const eligible = new Map<string, number>();
      for (const t of taggedItems) if (t.item.lang === undefined && t.item.definitionRef === undefined && t.item.valueKind === undefined) eligible.set(t.item.key, (eligible.get(t.item.key) ?? 0) + 1);
      const kept: typeof taggedItems = [];
      for (const t of taggedItems) { const decl = t.item.lang === undefined && t.item.definitionRef === undefined && t.item.valueKind === undefined && t.item.key !== "description" && eligible.get(t.item.key) === 1 ? declared.find((a) => a.name === t.item.key) : undefined;
        const converted = decl ? convertValue(decl, t.item.value) : undefined;
        if (decl && converted?.ok) { info.attributes[t.item.key] = converted.value; provenance[`attributes.${t.item.key}`] = freezeProv(provenance[t.provKey]!); delete provenance[t.provKey]; }
        else kept.push(t); }
      if (kept.length > 0) fields.taggedValues = kept.map((t) => t.item); else delete fields.taggedValues;
      if (options?.strict) for (const t of kept) if (t.item.definitionRef === undefined && !declared.some((a) => a.name === t.item.key)) strictDiags.push({ kind: "refused", code: "codec-metadata-tagged-unmapped", message: `tagged value ${t.item.key} for ${subject} has no registry promotion and no typed-property route`, path: `metadata{${subject}}.taggedValues.${t.item.key}` });
      if (declared.some((a) => a.name === "description") && Array.isArray(fields.description) && fields.description.length > 0) { const items = fields.description as PivotDescriptionEntry[]; const sel = selectDescriptionIndex(items); const decl = declared.find((a) => a.name === "description")!; const converted = convertValue(decl, items[sel]!.text);
        if (converted.ok) { info.attributes.description = converted.value; provenance["attributes.description"] = freezeProv(provenance[descProvKeys[sel]!]!); } descSync = { identity: descriptionProvenanceKey(items[sel]!.lang, langSeqAt(items, sel)), digest: digestOfPreimage(items[sel]!.text) }; } }
    for (const key of synthesized.get(subject) ?? []) if (!Object.hasOwn(provenance, `attributes.${key}`)) delete info.attributes[key];
    if (Object.keys(fields).length > 0 || Object.keys(provenance).length > 0) outEntries.push(Object.freeze({ subject, kind: info.kind, fields: Object.freeze(fields) as unknown as PivotMetadataFields, provenance: Object.freeze(provenance), promotedKeys: Object.keys(provenance).filter((k) => k.startsWith("attributes.")).map((k) => k.slice("attributes.".length)).sort(compareCodePoints), ...(descSync === undefined ? {} : { descriptionSync: descSync }) })); }
  if (strictDiags.length > 0) return refuse(strictDiags);
  const touched = new Set([...bySubject.keys(), ...synthesized.keys()]);
  const elements = (pivot.elements ?? []).map((el) => { const subject = `entity/${encSeg(el.entity)}`; return touched.has(subject) ? { ...el, attributes: Object.freeze({ ...infos.get(subject)!.attributes }) } : el; });
  const relations = (pivot.relations ?? []).map((rel) => { const subject = `relation/${encSeg(rel.relation)}`; return touched.has(subject) ? { ...rel, attributes: Object.freeze({ ...infos.get(subject)!.attributes }) } : rel; });
  const outPivot = Object.freeze({ ...pivot, elements, relations, metadata: outEntries }); const mergedDiags: CodecDiagnostic[] = [];
  readMetadata(outEntries, "metadata", mergedDiags, outPivot as unknown as Record<string, unknown>); if (mergedDiags.length > 0) return refuse(uniqDiags(mergedDiags));
  return { status: "ok", pivot: outPivot, diagnostics: sortDiagnostics(diagnostics) };
}
