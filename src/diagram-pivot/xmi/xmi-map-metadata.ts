// A-M3 — element, relation and view metadata from the XMI 2.5.1 dialect to the
// metadata facet (NOTE-metadata-hover-r2 §1/§5 row A-M3, erratum r3 E1/E3/E4).
import type { CodecDiagnostic, Refused } from "../port.js";
import type { XmlElement } from "../xml-read.js";
import { invalid, isRecord, refuse } from "../check-internal.js";
import { sortDiagnostics } from "../order.js";
import {
  descriptionProvenanceKey, keywordProvenanceKey, type MetadataKind, type PivotDescriptionEntry,
  type PivotMetadataConstraint, type PivotMetadataDocument, type PivotMetadataEntry,
  type PivotMetadataFields, type PivotMetadataProvenance, type PivotTaggedValue,
} from "../metadata-fields.js";
import { localNameOf } from "./xmi-admit-metadata.js";
import {
  attr, bodyOf, langOf, prov, readConstraintItem, readDocumentItem, readTagItem,
  resolveScalarsAndTags, type RawTag, type ScalarCand,
} from "./xmi-map-metadata-helpers.js";

export interface XmiMetadataPart { readonly element: XmlElement; readonly ref: string }
export interface XmiMetadataSource { readonly subject: string; readonly kind: MetadataKind; readonly parts: readonly XmiMetadataPart[] }
export interface XmiMetadataOptions { readonly strict?: boolean; readonly mappedTagKeys?: readonly string[] }
export type XmiMetadataResult =
  | { readonly status: "ok"; readonly entries: readonly PivotMetadataEntry[]; readonly diagnostics: readonly CodecDiagnostic[] }
  | Refused;

const LIFECYCLE = Object.freeze(["version", "phase", "author", "created", "modified"] as const);
const STRING_FIELDS = Object.freeze(["alias", "stereotype", "status"] as const);

interface Acc {
  description: PivotDescriptionEntry[]; scalarCands: Map<string, ScalarCand[]>; keywords: string[];
  rawTags: RawTag[]; documents: PivotMetadataDocument[]; constraints: PivotMetadataConstraint[];
  provenance: Record<string, PivotMetadataProvenance>; descSeq: Map<string, number>; seq: number;
}
const newAcc = (): Acc => ({
  description: [], scalarCands: new Map(), keywords: [], rawTags: [], documents: [], constraints: [],
  provenance: {}, descSeq: new Map(), seq: 0,
});

function addDescription(acc: Acc, lang: string | undefined, text: string | undefined, ref: string): void {
  if (text === undefined || text.trim() === "") return;
  const group = lang ?? "", seq = acc.descSeq.get(group) ?? 0; acc.descSeq.set(group, seq + 1);
  acc.description.push(lang === undefined ? { text } : { lang, text });
  acc.provenance[descriptionProvenanceKey(lang, seq)] = prov(ref);
}
function addScalarCand(acc: Acc, field: string, value: string | undefined, ref: string): void {
  if (value === undefined || value.trim() === "") return;
  const list = acc.scalarCands.get(field) ?? [];
  list.push({ value, ref, at: acc.seq++ });
  acc.scalarCands.set(field, list);
}
function readProperties(acc: Acc, el: XmlElement, ref: string): void {
  for (const field of STRING_FIELDS) addScalarCand(acc, field, attr(el, field), `${ref}/${field}`);
  const documentation = attr(el, "documentation");
  if (documentation !== undefined) addDescription(acc, langOf(el), documentation, `${ref}/documentation`);
  for (const field of LIFECYCLE) addScalarCand(acc, field, attr(el, field), `${ref}/${field}`);
  for (const raw of (attr(el, "keywords") ?? "").split(",")) {
    const value = raw.trim();
    if (value === "" || acc.keywords.includes(value)) continue;
    acc.keywords.push(value); acc.provenance[keywordProvenanceKey(value)] = prov(`${ref}/keywords`);
  }
}
function readPart(acc: Acc, part: XmiMetadataPart, options: XmiMetadataOptions, refused: CodecDiagnostic[]): void {
  part.element.children.forEach((child, index) => {
    if (typeof child === "string") return;
    const local = localNameOf(child.name), path = `${part.ref}/${local}[${index}]`;
    if (local === "properties") readProperties(acc, child, path);
    else if (local === "notes" || local === "documentation" || local === "ownedComment") addDescription(acc, langOf(child), bodyOf(child), path);
    else if (local === "ownedRule" || local === "constraint") readConstraintItem(child, path, acc.constraints, acc.provenance, refused);
    else if (local === "tag") { const item = readTagItem(child, path, options.strict === true, options.mappedTagKeys, refused); if (item) acc.rawTags.push({ item, ref: path, at: acc.seq++ }) }
    else if (local === "document") readDocumentItem(child, path, acc.documents, acc.provenance, refused);
    else if (local === "tags" || local === "documents" || local === "constraints") readPart(acc, { element: child, ref: path }, options, refused);
  });
}
function fieldsOf(acc: Acc, scalars: Record<string, string>, tagged: readonly PivotTaggedValue[]): PivotMetadataFields {
  return {
    ...(acc.description.length === 0 ? {} : { description: Object.freeze(acc.description) }), ...scalars,
    ...(acc.keywords.length === 0 ? {} : { keywords: Object.freeze(acc.keywords) }),
    ...(tagged.length === 0 ? {} : { taggedValues: Object.freeze(tagged) }),
    ...(acc.documents.length === 0 ? {} : { documents: Object.freeze(acc.documents) }),
    ...(acc.constraints.length === 0 ? {} : { constraints: Object.freeze(acc.constraints) }),
  } as PivotMetadataFields;
}

/** Projects one facet entry per subject that carries at least one field. */
export function projectXmiMetadata(sources: readonly XmiMetadataSource[], options: XmiMetadataOptions = {}): XmiMetadataResult {
  if (!Array.isArray(sources)) return refuse([invalid("sources", "metadata sources is an array")]);
  const refused: CodecDiagnostic[] = [], diagnostics: CodecDiagnostic[] = [], entries: PivotMetadataEntry[] = [];
  for (const source of sources) {
    if (!isRecord(source) || typeof source.subject !== "string" || (source.kind !== "entity" && source.kind !== "relation" && source.kind !== "view") || !Array.isArray(source.parts)) {
      return refuse([invalid("sources", "metadata source carries subject, kind and parts")]);
    }
    const acc = newAcc();
    source.parts.forEach((part) => readPart(acc, part, options, refused));
    if (refused.length > 0) return refuse(sortDiagnostics(refused));
    const scalars: Record<string, string> = {};
    const tagged = resolveScalarsAndTags(source.subject, acc.scalarCands, acc.rawTags, scalars, acc.provenance, diagnostics);
    const fields = fieldsOf(acc, scalars, tagged);
    if (Object.keys(fields).length === 0) continue;
    entries.push(Object.freeze({ subject: source.subject, kind: source.kind, fields, provenance: Object.freeze(acc.provenance) }));
  }
  return { status: "ok", entries, diagnostics: sortDiagnostics(diagnostics) };
}
