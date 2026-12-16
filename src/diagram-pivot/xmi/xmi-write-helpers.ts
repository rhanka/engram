// Shared builders for the XMI 2.5.1 writer (lot M5): namespace-resolved
// element construction for the shared writer, bound-GUID indexing, number
// formatting, multiplicity parsing and ArchiMate stereotype derivation.
import type { CodecDiagnostic } from "../port.js";
import { invalid } from "../check-internal.js";
import { compareCodePoints } from "../order.js";
import type { XmlAttribute, XmlElement } from "../xml-read.js";
import { writeXml } from "../xml-write.js";
import type { PivotMetadataEntry } from "../metadata-fields.js";
import type { PivotElement, PivotRelation } from "../contract-fields.js";
import { metadataBindingId, type MetadataBindings } from "../metadata-bind.js";
import { ARCHIMATE_CATALOGUE, RELATION_KEY } from "../../ontology-guardian/diagram-matrix-data.js";
import { ERD_PROFILE_ID } from "../erd-profile.js";
import { XMI_PINNED_UML_NS, XMI_PINNED_XMI_NS, XML_NS } from "./xmi-inventory.js";

export { XMI_PINNED_UML_NS, XMI_PINNED_XMI_NS, XML_NS };
export const XMLNS_NS = "http://www.w3.org/2000/xmlns/" as const;
export type XmiAttr = readonly [string, string, string | null];
export const at = (name: string, value: string, ns: string | null = null): XmiAttr => [name, value, ns];
export const xat = (local: string, value: string): XmiAttr => [`xmi:${local}`, value, XMI_PINNED_XMI_NS];
export function elem(name: string, ns: string | null, attrs: readonly XmiAttr[] = [], children: readonly XmlElement[] = []): XmlElement {
  return { name, namespaceURI: ns, attributes: attrs.map(([n, v, u]): XmlAttribute => ({ name: n, value: v, namespaceURI: u })), children }; }
export const kid = (name: string, attrs: readonly XmiAttr[] = [], children: readonly XmlElement[] = []): XmlElement => elem(name, null, attrs, children);
export const xmiKid = (local: string, attrs: readonly XmiAttr[] = [], children: readonly XmlElement[] = []): XmlElement => elem(`xmi:${local}`, XMI_PINNED_XMI_NS, attrs, children);

/** pivotKey -> bound sourceId for this dialect and tool; a remap inside one
 * (extender, pivotKey) group is a binding conflict, reported by name. */
export function indexBindings(bindings: MetadataBindings | undefined, tool: string): { byKey: ReadonlyMap<string, string>; conflicts: readonly string[] } {
  const scoped = (bindings ?? []).filter((b) => b.dialect === "xmi-2.5.1" && b.tool === tool)
    .sort((a, b) => (a.extender === b.extender ? 0 : a.extender === "xmi" ? -1 : b.extender === "xmi" ? 1 : 0) || compareCodePoints(metadataBindingId(a), metadataBindingId(b)));
  const byKey = new Map<string, string>(), groups = new Map<string, string>(), conflicts: string[] = [];
  for (const b of scoped) {
    const group = `${b.extender}\u0000${b.pivotKey}`, prev = groups.get(group);
    if (prev !== undefined && prev !== b.sourceId) conflicts.push(b.pivotKey);
    else groups.set(group, b.sourceId);
    if (!byKey.has(b.pivotKey)) byKey.set(b.pivotKey, b.sourceId);
  }
  return { byKey, conflicts };
}

const NUM_RE = /^-?\d+(?:\.\d+)?$/;
/** A tool coordinate is representable only when its decimal form round-trips
 * through the geometry grammar; anything else is refused, never rounded. */
export function fmtNum(n: number, path: string, diags: CodecDiagnostic[]): string | undefined {
  if (typeof n !== "number" || !Number.isFinite(n) || !NUM_RE.test(String(n))) { diags.push(invalid(path, `coordinate is not representable in XMI geometry: ${String(n)}`)); return undefined; }
  return String(n);
}

export interface MultParts { readonly lower: string; readonly upper: string }
export function parseMultiplicity(text: unknown): MultParts | undefined {
  if (typeof text !== "string") return undefined;
  const m = /^(\d+)(?:\.\.(\d+|\*))?$/.exec(text.trim());
  return m ? { lower: m[1]!, upper: m[2] ?? m[1]! } : undefined;
}

export function decodeSubject(subject: string): { kind: string; key: string } | undefined {
  const slash = subject.indexOf("/");
  if (slash < 0) return undefined;
  const seg = subject.slice(slash + 1);
  let key = "";
  for (let i = 0; i < seg.length; i += 1) {
    if (seg[i] !== "%") { key += seg[i]; continue; }
    const e = seg.slice(i + 1, i + 3);
    if (e === "25") key += "%"; else if (e === "2F") key += "/"; else return undefined;
    i += 2;
  }
  return key === "" ? undefined : { kind: subject.slice(0, slash), key };
}

const pascal = (id: string): string => id.split("-").map((p) => p === "" ? p : p[0]!.toUpperCase() + p.slice(1)).join("");
const ENTITY_STEREOTYPE = new Map(ARCHIMATE_CATALOGUE.map((row) => [row.id, `ArchiMate_${row.name}`] as const));
const RELATION_IDS: ReadonlySet<string> = new Set(Object.values(RELATION_KEY));
export const isArchiEntityType = (type: string): boolean => ENTITY_STEREOTYPE.has(type);
export const isArchiRelationType = (type: string): boolean => RELATION_IDS.has(type);
export const entityStereotype = (type: string): string => ENTITY_STEREOTYPE.get(type) ?? `ArchiMate_${pascal(type)}`;
export const relationStereotype = (type: string): string => `ArchiMate_${pascal(type)}`;

const IDENT_CHAR = /[\p{L}\p{N}_\-:\/]/u;
/** True when `needle` occurs in `text` as a whole identifier token. */
export function hasToken(text: string, needle: string): boolean {
  if (needle === "" || needle.length > text.length) return false;
  let atIndex = text.indexOf(needle);
  while (atIndex >= 0) {
    const end = atIndex + needle.length;
    if ((atIndex === 0 || !IDENT_CHAR.test(text[atIndex - 1]!)) && (end >= text.length || !IDENT_CHAR.test(text[end]!))) return true;
    atIndex = text.indexOf(needle, atIndex + 1);
  }
  return false;
}
export const strOf = (v: unknown): string | undefined => typeof v === "string" ? v : undefined;
export const boolOf = (v: unknown): boolean | undefined => typeof v === "boolean" ? v : undefined;
export type MetaOf = (kind: string, key: string) => PivotMetadataEntry | undefined;
const isRelation = (item: PivotElement | PivotRelation): item is PivotRelation => "relation" in item && !("entity" in item);
/** Stereotype to force on a sheet when the facet carries none of its own. */
export function forcedStereotype(metaOf: MetaOf, item: PivotElement | PivotRelation): string | undefined {
  const rel = isRelation(item);
  if (metaOf(rel ? "relation" : "entity", rel ? item.relation : item.entity)?.fields.stereotype !== undefined) return undefined;
  if (!rel) return isArchiEntityType(item.type) ? entityStereotype(item.type) : undefined;
  if (item.profile === ERD_PROFILE_ID) return item.type === "foreign-key" && !Array.isArray((item.attributes as Record<string, unknown>).pairs) ? "FK" : undefined;
  return isArchiRelationType(item.type) ? relationStereotype(item.type) : undefined;
}
/** FK rule name: the first facet constraint text when present (it then rides
 * on the rule instead of the sheet), else the relation name. */
export function fkRuleName(metaOf: MetaOf, rel: PivotRelation): { name: string; skipText?: string } | undefined {
  if (rel.type !== "foreign-key") return undefined;
  const pairs = (rel.attributes as Record<string, unknown>).pairs;
  if (!Array.isArray(pairs) || pairs.length === 0) return undefined;
  const first = metaOf("relation", rel.relation)?.fields.constraints?.[0];
  return first !== undefined ? { name: first.text, skipText: first.text } : { name: rel.name !== undefined && rel.name !== "" ? rel.name : "foreign-key" };
}
export const extenderOf = (el: XmlElement): string => (el.attributes.find((a) => a.name === "extender")?.value ?? "").trim();
export function sameXml(a: XmlElement, b: XmlElement): boolean {
  const wa = writeXml(a), wb = writeXml(b);
  return wa.status === "ok" && wb.status === "ok" && wa.bytes.length === wb.bytes.length && wa.bytes.every((v, i) => v === wb.bytes[i]);
}
