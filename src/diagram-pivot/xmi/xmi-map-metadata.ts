// A-M3 — element, relation and view metadata from the XMI 2.5.1 dialect to the
// metadata facet (NOTE-metadata-hover-r2 §1/§5 row A-M3, erratum r3 E1/E3/E4).
// One entry per model subject, one `tool-file` provenance record per present
// field and per list item, keyed by the erratum E4 identity: a note keeps its
// language and its per-language rank, a tagged value keeps `definitionRef`,
// `valueKind`, `lang` and its per-definition rank, so nothing collapses. A
// status outside the closed enum falls to `taggedValues` under its original
// key, never into the enum; a creation or modification value that is not an
// ISO date does the same, so no field is silently dropped. Strict mode names
// every tagged key that has no declared route (`codec-metadata-tagged-unmapped`)
// exactly as admission does, and loose mode keeps it typed.
import type { CodecDiagnostic, Refused } from "../port.js";
import type { XmlElement } from "../xml-read.js";
import { invalid, refuse } from "../check-internal.js";
import { sortDiagnostics } from "../order.js";
import {
  constraintProvenanceKey, descriptionProvenanceKey, documentProvenanceKey, keywordProvenanceKey, taggedValueProvenanceKey,
  type MetadataKind, type PivotDescriptionEntry, type PivotMetadataConstraint, type PivotMetadataDocument, type PivotMetadataEntry,
  type PivotMetadataFields, type PivotMetadataProvenance, type PivotMetadataStatus, type PivotTaggedValue,
} from "../metadata-fields.js";
import { attrKey, localNameOf } from "./xmi-admit-metadata.js";

/** One source element and the structural path its provenance ref names. */
export interface XmiMetadataPart { readonly element: XmlElement; readonly ref: string }
export interface XmiMetadataSource { readonly subject: string; readonly kind: MetadataKind; readonly parts: readonly XmiMetadataPart[] }
export interface XmiMetadataOptions { readonly strict?: boolean; readonly mappedTagKeys?: readonly string[] }
export type XmiMetadataResult = { readonly status: "ok"; readonly entries: readonly PivotMetadataEntry[] } | Refused;

const STATUSES: ReadonlySet<string> = new Set(["draft", "proposed", "approved", "active", "deprecated", "retired"]);
const LIFECYCLE = Object.freeze(["version", "phase", "author", "created", "modified"] as const);
const STRING_FIELDS = Object.freeze(["alias", "stereotype"] as const);
const ISO_DATE = /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;
interface Acc {
  description: PivotDescriptionEntry[]; scalars: Record<string, string>; keywords: string[]; tagged: PivotTaggedValue[];
  documents: PivotMetadataDocument[]; constraints: PivotMetadataConstraint[]; provenance: Record<string, PivotMetadataProvenance>;
  descSeq: Map<string, number>; tagSeq: Map<string, number>;
}
const newAcc = (): Acc => ({ description: [], scalars: {}, keywords: [], tagged: [], documents: [], constraints: [], provenance: {}, descSeq: new Map(), tagSeq: new Map() });
const attr = (el: XmlElement | undefined, key: string): string | undefined => el?.attributes.find((one) => attrKey(one) === key)?.value;
const kids = (el: XmlElement, local: string): XmlElement[] => el.children.filter((one): one is XmlElement => typeof one !== "string" && localNameOf(one.name) === local);
const textOf = (el: XmlElement): string => el.children.filter((one): one is string => typeof one === "string").join("");
const langOf = (el: XmlElement): string | undefined => { const lang = (attr(el, "xml:lang") ?? attr(el, "lang") ?? "").trim(); return lang === "" ? undefined : lang };
const bodyOf = (el: XmlElement): string | undefined => { const value = attr(el, "body") ?? attr(el, "value"); if (value !== undefined) return value; const body = kids(el, "body")[0], text = body === undefined ? textOf(el) : textOf(body); return text.trim() === "" ? undefined : text };
const prov = (ref: string): PivotMetadataProvenance => ({ origin: "tool-file", ref });

function addDescription(acc: Acc, lang: string | undefined, text: string | undefined, ref: string): void {
  if (text === undefined || text.trim() === "") return;
  const group = lang ?? "", seq = acc.descSeq.get(group) ?? 0; acc.descSeq.set(group, seq + 1);
  acc.description.push(lang === undefined ? { text } : { lang, text }); acc.provenance[descriptionProvenanceKey(lang, seq)] = prov(ref);
}
function addScalar(acc: Acc, field: string, value: string | undefined, ref: string): void {
  if (value !== undefined && value.trim() !== "") { acc.scalars[field] = value; acc.provenance[field] = prov(ref) }
}
function addTagged(acc: Acc, item: PivotTaggedValue, ref: string): void {
  const group = `${item.definitionRef ?? item.key}\u0000${item.lang ?? ""}`, seq = acc.tagSeq.get(group) ?? 0; acc.tagSeq.set(group, seq + 1); acc.tagged.push(item); acc.provenance[taggedValueProvenanceKey(item, seq)] = prov(ref);
}
function readProperties(acc: Acc, el: XmlElement, ref: string): void {
  for (const field of STRING_FIELDS) addScalar(acc, field, attr(el, field), `${ref}/${field}`);
  const status = attr(el, "status"), documentation = attr(el, "documentation");
  if (status !== undefined) { if (STATUSES.has(status.trim())) addScalar(acc, "status", status.trim() as PivotMetadataStatus, `${ref}/status`); else addTagged(acc, { key: "status", value: status }, `${ref}/status`) }
  if (documentation !== undefined) addDescription(acc, langOf(el), documentation, `${ref}/documentation`);
  for (const field of LIFECYCLE) { const value = attr(el, field); if (value === undefined) continue;
    if ((field === "created" || field === "modified") && !(ISO_DATE.test(value) && !Number.isNaN(Date.parse(value)))) addTagged(acc, { key: field, value }, `${ref}/${field}`); else addScalar(acc, field, value, `${ref}/${field}`); }
  for (const raw of (attr(el, "keywords") ?? "").split(",")) { const value = raw.trim(); if (value === "" || acc.keywords.includes(value)) continue; acc.keywords.push(value); acc.provenance[keywordProvenanceKey(value)] = prov(`${ref}/keywords`) }
}
function readTag(acc: Acc, el: XmlElement, ref: string, options: XmiMetadataOptions, diagnostics: CodecDiagnostic[]): void {
  const key = (attr(el, "name") ?? attr(el, "key") ?? "").trim(); if (key === "") return;
  if (options.strict === true && options.mappedTagKeys !== undefined && !options.mappedTagKeys.includes(key)) {
    diagnostics.push({ kind: "refused", code: "codec-metadata-tagged-unmapped", path: `${ref}/${key}`, message: `unmapped tagged value in strict mode: ${key}` }); return;
  }
  const definitionRef = attr(el, "definitionRef"), valueKind = attr(el, "valueKind"), lang = langOf(el);
  addTagged(acc, { key, value: attr(el, "value") ?? "", ...(definitionRef === undefined ? {} : { definitionRef }), ...(valueKind === undefined ? {} : { valueKind }), ...(lang === undefined ? {} : { lang }) }, ref);
}
function readConstraint(acc: Acc, el: XmlElement, ref: string): void {
  const kind = attr(el, "kind") ?? attr(el, "type"), text = attr(el, "text") ?? attr(el, "description") ?? attr(el, "name") ?? bodyOf(el);
  if (text === undefined || text.trim() === "") return;
  const item: PivotMetadataConstraint = { kind: kind === "requirement" ? "requirement" : "constraint", text };
  acc.constraints.push(item); acc.provenance[constraintProvenanceKey(item)] = prov(ref);
}
function readDocument(acc: Acc, el: XmlElement, ref: string): void {
  const title = attr(el, "title") ?? "", reference = attr(el, "reference") ?? "";
  if (title.trim() === "" || reference.trim() === "") return;
  const item: PivotMetadataDocument = { title, reference };
  acc.documents.push(item); acc.provenance[documentProvenanceKey(item)] = prov(ref);
}
function readPart(acc: Acc, part: XmiMetadataPart, options: XmiMetadataOptions, diagnostics: CodecDiagnostic[]): void {
  part.element.children.forEach((child, index) => {
    if (typeof child === "string") return;
    const local = localNameOf(child.name), path = `${part.ref}/${local}[${index}]`;
    if (local === "properties") readProperties(acc, child, path);
    else if (local === "notes" || local === "documentation" || local === "ownedComment") addDescription(acc, langOf(child), bodyOf(child), path);
    else if (local === "ownedRule" || local === "constraint") readConstraint(acc, child, path);
    else if (local === "tag") readTag(acc, child, path, options, diagnostics);
    else if (local === "document") readDocument(acc, child, path);
    else if (local === "tags" || local === "documents" || local === "constraints") readPart(acc, { element: child, ref: path }, options, diagnostics);
  });
}
function fieldsOf(acc: Acc): PivotMetadataFields {
  return { ...(acc.description.length === 0 ? {} : { description: Object.freeze(acc.description) }), ...acc.scalars, ...(acc.keywords.length === 0 ? {} : { keywords: Object.freeze(acc.keywords) }),
    ...(acc.tagged.length === 0 ? {} : { taggedValues: Object.freeze(acc.tagged) }), ...(acc.documents.length === 0 ? {} : { documents: Object.freeze(acc.documents) }), ...(acc.constraints.length === 0 ? {} : { constraints: Object.freeze(acc.constraints) }) } as PivotMetadataFields;
}

/** Projects one facet entry per subject that carries at least one field. */
export function projectXmiMetadata(sources: readonly XmiMetadataSource[], options: XmiMetadataOptions = {}): XmiMetadataResult {
  if (!Array.isArray(sources)) return refuse([invalid("sources", "metadata sources is an array")]);
  const diagnostics: CodecDiagnostic[] = [], entries: PivotMetadataEntry[] = [];
  for (const source of sources) {
    const acc = newAcc(), before = diagnostics.length;
    source.parts.forEach((part) => readPart(acc, part, options, diagnostics));
    if (diagnostics.length > before) return refuse(sortDiagnostics(diagnostics));
    const fields = fieldsOf(acc);
    if (Object.keys(fields).length === 0) continue;
    entries.push(Object.freeze({ subject: source.subject, kind: source.kind, fields, provenance: Object.freeze(acc.provenance) }));
  }
  return { status: "ok", entries };
}
