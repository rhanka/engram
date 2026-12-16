// M3 — the ArchiMate projection of an admitted XMI 2.5.1 file (plan lot M3,
// with metadata amendment A-M3). Stateless classification only; fidelity stays
// `none` until M7 passes.
import type { CodecDiagnostic, PivotClass, Refused } from "../port.js";
import type { XmlElement } from "../xml-read.js";
import { PIVOT_FORMAT_0_2_0, type PivotDocument, type PivotElement, type PivotRelation, type PivotView } from "../contract-fields.js";
import type { PivotMetadataEntry } from "../metadata-fields.js";
import type { SparxViewPlacements } from "../sparx-geom.js";
import { deepFreeze, invalid, isRecord, refuse } from "../check-internal.js";
import { checkNesting } from "../nesting-check.js";
import { sortDiagnostics } from "../order.js";
import { ARCHIMATE_CATALOGUE, RELATION_KEY } from "../../ontology-guardian/diagram-matrix-data.js";
import { XMI_PINNED_UML_NS, XMI_PINNED_XMI_NS } from "./xmi-inventory.js";
import type { XmiAdmitResult } from "./xmi-admit.js";
import { attrKey, localNameOf, refusedDiag } from "./xmi-admit-metadata.js";
import { projectXmiMetadata, type XmiMetadataPart, type XmiMetadataSource } from "./xmi-map-metadata.js";
import { projectXmiViews, type XmiViewRelationFact } from "./xmi-map-archi-views.js";

export const XMI_ARCHI_PROFILE = "archimate@2" as const;
export const XMI_ARCHI_FIDELITY: PivotClass = "none";
export interface XmiArchiProjection {
  readonly status: "ok"; readonly profile: typeof XMI_ARCHI_PROFILE; readonly fidelity: "none";
  readonly elements: readonly PivotElement[]; readonly relations: readonly PivotRelation[];
  readonly views: readonly PivotView[]; readonly placements: readonly SparxViewPlacements[];
  readonly routing: Readonly<Record<string, string>>;
  readonly metadata: readonly PivotMetadataEntry[]; readonly diagnostics: readonly CodecDiagnostic[];
}
export type XmiArchiResult = XmiArchiProjection | Refused;
export interface XmiArchiOptions { readonly strict?: boolean; readonly mappedTagKeys?: readonly string[] }

interface Sheet { readonly element: XmlElement; readonly ref: string; readonly kind: "element" | "connector" | "diagram" }
interface Fact {
  readonly element: XmlElement; readonly sourceId: string; readonly position: number;
  readonly kind: "entity" | "relation"; readonly type: string; readonly name: string; key: string;
}

const attr = (el: XmlElement | undefined, key: string): string | undefined => el?.attributes.find((one) => attrKey(one) === key)?.value;
const kids = (el: XmlElement, local: string): XmlElement[] => el.children.filter((one): one is XmlElement => typeof one !== "string" && localNameOf(one.name) === local);
const elementKey = (el: XmlElement): string => el.namespaceURI === XMI_PINNED_XMI_NS ? `xmi:${localNameOf(el.name)}` : el.namespaceURI === XMI_PINNED_UML_NS ? `uml:${localNameOf(el.name)}` : el.namespaceURI === null ? localNameOf(el.name) : `${el.namespaceURI}:${localNameOf(el.name)}`;
const stem = (stereotype: string | undefined): string => (stereotype ?? "").trim().replace(/^archimate[_-]/i, "");
const kebab = (name: string): string => name.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();
const entityType = (stereotype: string | undefined): string | undefined => ARCHIMATE_CATALOGUE.find((row) => row.name.toLowerCase() === stem(stereotype).toLowerCase())?.id;
const RELATIONSHIP_IDS: readonly string[] = Object.freeze(Object.values(RELATION_KEY));
const relationType = (stereotype: string | undefined): string | undefined => { const id = kebab(stem(stereotype)); return RELATIONSHIP_IDS.find((one) => one === id) };
const encSeg = (id: string): string => id.replaceAll("%", "%25").replaceAll("/", "%2F");
const subjectOf = (kind: string, key: string): string => `${kind}/${encSeg(key)}`;
const stereotypesOf = (sheets: readonly Sheet[]): string[] => sheets.map((s) => attr(kids(s.element, "properties")[0], "stereotype")?.trim() ?? "").filter(Boolean);

function indexSheets(root: XmlElement, diagnostics: CodecDiagnostic[]): { byKey: Map<string, Sheet[]>; all: Sheet[] } {
  const byKey = new Map<string, Sheet[]>(), all: Sheet[] = [];
  kids(root, "Extension").forEach((extension, x) => {
    for (const [container, local] of [["elements", "element"], ["connectors", "connector"], ["diagrams", "diagram"]] as const) {
      kids(extension, container).forEach((holder) => kids(holder, local).forEach((el, position) => {
        const ref = `extension[${x}]/${container}/${local}[${position}]`, id = (attr(el, "xmi:idref") ?? attr(el, "xmi:id") ?? "").trim();
        if (id === "") { diagnostics.push(invalid(ref, `${local} sheet requires non-blank xmi:idref or xmi:id`)); return }
        const sheet: Sheet = { element: el, ref, kind: local }, k = `${local}:${id}`, list = byKey.get(k) ?? [];
        list.push(sheet); byKey.set(k, list); all.push(sheet);
      }));
    }
  });
  return { byKey, all };
}
function collect(root: XmlElement, sheets: ReadonlyMap<string, readonly Sheet[]>, diagnostics: CodecDiagnostic[]): { facts: Fact[]; models: Map<string, XmlElement> } {
  const facts: Fact[] = [], models = new Map<string, XmlElement>();
  let counted = 0;
  const walk = (el: XmlElement, declared: boolean): void => {
    const key = elementKey(el), id = attr(el, "xmi:id");
    let position: number | undefined;
    if (id !== undefined && id.trim() !== "") { position = counted++; models.set(id, el) }
    if (key === "xmi:Extension") return;
    const declaration = declared || attr(el, "xmi:type") === "uml:Stereotype";
    if (key === "packagedElement" && position !== undefined && !declaration) {
      const sts = [...new Set([...stereotypesOf(sheets.get(`element:${id}`) ?? []), ...stereotypesOf(sheets.get(`connector:${id}`) ?? [])])];
      if (sts.length > 1) diagnostics.push(invalid(`model[${position}]`, `conflicting stereotypes on ${id}: ${sts.join(", ")}`));
      const stereotype = sts[0], relation = relationType(stereotype), type = relation ?? entityType(stereotype);
      if (type === undefined) diagnostics.push(refusedDiag("graph-codec-out-of-scope", `model[${position}]`, `packaged element carries no ArchiMate stereotype: ${stereotype ?? "(none)"}`));
      else facts.push({ element: el, sourceId: id as string, position, kind: relation === undefined ? "entity" : "relation", type, name: attr(el, "name") ?? "", key: `model/${localNameOf(el.name)}/${position}` });
    }
    el.children.forEach((child) => { if (typeof child !== "string") walk(child, declaration) });
  };
  walk(root, false);
  return { facts, models };
}
function refList(el: XmlElement, name: string): readonly string[] | undefined {
  const ch = kids(el, name), av = attr(el, name);
  if (ch.length > 0 && av !== undefined) return undefined;
  if (ch.length > 0) { const out = ch.map((c) => (attr(c, "xmi:idref") ?? "").trim()); return out.some((r) => r === "") ? undefined : out }
  if (av === undefined) return [];
  return av.trim() === "" ? undefined : av.trim().split(/\s+/);
}
function resolvePropType(el: XmlElement, end: XmlElement, expectedKey: "ownedEnd" | "ownedAttribute"): string | undefined {
  if (elementKey(end) !== expectedKey) return undefined;
  const assoc = attr(end, "association")?.trim(), elId = attr(el, "xmi:id")?.trim();
  if (assoc !== undefined && elId !== undefined && assoc !== elId) return undefined;
  const typeKids = kids(end, "type"), attrType = attr(end, "type")?.trim();
  if (typeKids.length > 1 || (attr(end, "type") !== undefined && !attrType)) return undefined;
  const kidRef = typeKids.length === 1 ? (attr(typeKids[0], "xmi:idref") ?? "").trim() : undefined;
  if (typeKids.length === 1 && !kidRef) return undefined;
  if (kidRef !== undefined && attrType !== undefined && kidRef !== attrType) return undefined;
  return kidRef ?? attrType;
}
function endsOf(el: XmlElement, models: ReadonlyMap<string, XmlElement>): readonly [string, string] | undefined {
  const clients = refList(el, "client"), suppliers = refList(el, "supplier"), memberRefs = refList(el, "memberEnd"), ownedEnds = kids(el, "ownedEnd");
  if (!clients || !suppliers || !memberRefs) return undefined;
  if (clients.length > 0 || suppliers.length > 0) return clients.length === 1 && suppliers.length === 1 && memberRefs.length === 0 && ownedEnds.length === 0 ? [clients[0]!, suppliers[0]!] : undefined;
  if (memberRefs.length !== 2 || new Set(memberRefs).size !== 2) return undefined;
  if (!ownedEnds.every((oe) => memberRefs.includes((attr(oe, "xmi:id") ?? "").trim()))) return undefined;
  const resolved: string[] = [];
  for (const ref of memberRefs) {
    const end = models.get(ref);
    if (!end) return undefined;
    const kind = ownedEnds.includes(end) ? "ownedEnd" : "ownedAttribute";
    if (kind === "ownedAttribute" && attr(end, "association") === undefined) return undefined;
    const t = resolvePropType(el, end, kind);
    if (t === undefined) return undefined;
    resolved.push(t);
  }
  return [resolved[0]!, resolved[1]!];
}

export function projectXmiArchi(admitted: XmiAdmitResult, options: XmiArchiOptions = {}): XmiArchiResult {
  if (!isRecord(admitted)) return refuse([invalid("admitted", "admitted XMI input is required")]);
  if (admitted.status !== "ok") return refuse([...(admitted.diagnostics ?? [])] as CodecDiagnostic[]);
  const root = admitted.root, diagnostics: CodecDiagnostic[] = [], { byKey: sheets, all: allSheets } = indexSheets(root, diagnostics);
  const { facts, models } = collect(root, sheets, diagnostics), bound = new Map(admitted.bound.map((one) => [one.sourceId, one.pivotKey] as const));
  for (const fact of facts) fact.key = bound.get(fact.sourceId) ?? fact.key;
  const entityOf = new Map(facts.filter((o) => o.kind === "entity").map((o) => [o.sourceId, o.key] as const));
  const relationOf = new Map(facts.filter((o) => o.kind === "relation").map((o) => [o.sourceId, o.key] as const));
  const elements: PivotElement[] = [], relations: PivotRelation[] = [], viewRelations: XmiViewRelationFact[] = [], sources: XmiMetadataSource[] = [], consumed = new Set<Sheet>();
  for (const fact of facts) {
    const matched = sheets.get(`${fact.kind === "entity" ? "element" : "connector"}:${fact.sourceId}`) ?? [];
    matched.forEach((s) => consumed.add(s));
    const parts: XmiMetadataPart[] = [{ element: fact.element, ref: `model[${fact.position}]` }, ...matched.map((s) => ({ element: s.element, ref: s.ref }))];
    if (fact.kind === "entity") { elements.push({ entity: fact.key, profile: XMI_ARCHI_PROFILE, type: fact.type, name: fact.name, attributes: {}, parts: [] }); sources.push({ subject: subjectOf("entity", fact.key), kind: "entity", parts }); continue }
    const ends = endsOf(fact.element, models), source = ends ? entityOf.get(ends[0]) : undefined, target = ends ? entityOf.get(ends[1]) : undefined;
    if (!source || !target) { diagnostics.push(invalid(`model[${fact.position}]`, "relation end names no projected element")); continue }
    relations.push({ relation: fact.key, profile: XMI_ARCHI_PROFILE, type: fact.type, attributes: {}, ...(fact.name === "" ? {} : { name: fact.name }), ends: [{ role: "source", entity: source }, { role: "target", entity: target }] });
    viewRelations.push({ key: fact.key, type: fact.type, ends: [source, target] });
    sources.push({ subject: subjectOf("relation", fact.key), kind: "relation", parts });
  }
  const views = projectXmiViews({ root, entityOf, relationOf, relations: viewRelations }, diagnostics);
  for (const d of views.diagrams) { allSheets.filter((s) => s.element === d.element).forEach((s) => consumed.add(s)); sources.push({ subject: subjectOf("view", d.view), kind: "view", parts: [{ element: d.element, ref: d.ref }] }) }
  for (const sheet of allSheets) if (!consumed.has(sheet)) diagnostics.push(invalid(sheet.ref, `unconsumed extension sheet: ${sheet.ref}`));
  const metadata = projectXmiMetadata(sources, options);
  if (metadata.status !== "ok") diagnostics.push(...metadata.diagnostics);
  if (diagnostics.length === 0) {
    const nest = checkNesting({ format: PIVOT_FORMAT_0_2_0, elements, relations, views: views.views } as unknown as PivotDocument);
    if (nest.status === "refused") diagnostics.push(...nest.diagnostics);
  }
  if (diagnostics.length > 0) return refuse(sortDiagnostics(diagnostics));
  const outDiags = metadata.status === "ok" ? metadata.diagnostics : [];
  return deepFreeze({ status: "ok", profile: XMI_ARCHI_PROFILE, fidelity: XMI_ARCHI_FIDELITY as "none", elements, relations, views: views.views, placements: views.placements, routing: views.routing, metadata: metadata.status === "ok" ? metadata.entries : [], diagnostics: outDiags });
}
