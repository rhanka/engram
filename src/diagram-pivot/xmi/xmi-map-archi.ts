import { eaApplications, eaDiagrams } from "./xmi-ea-admit.js";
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
import type { XmiAdmitResult } from "./xmi-admit.js";
import { localNameOf, refusedDiag } from "./xmi-admit-metadata.js";
import { attr, kids } from "./xmi-map-metadata-helpers.js";
import { projectXmiMetadata, type XmiMetadataPart, type XmiMetadataSource } from "./xmi-map-metadata.js";
import { projectXmiViews, type XmiViewRelationFact } from "./xmi-map-archi-views.js";
import { connectorSubject, elementKey, indexSheets, resolveEnds, subjectOf, type XmiSheet } from "./xmi-map-shared.js";
import { extractXmiCarrier, stripXmiCarrierTags } from "../sparx-carrier-xmi.js";
import type { SparxCarrierEnvelope } from "../sparx-carrier.js";

export const XMI_ARCHI_PROFILE = "archimate@2" as const;
export const XMI_ARCHI_FIDELITY: PivotClass = "none";
export interface XmiArchiProjection {
  readonly status: "ok"; readonly profile: typeof XMI_ARCHI_PROFILE; readonly fidelity: "none";
  readonly elements: readonly PivotElement[]; readonly relations: readonly PivotRelation[];
  readonly views: readonly PivotView[]; readonly placements: readonly SparxViewPlacements[];
  readonly routing: Readonly<Record<string, string>>;
  readonly metadata: readonly PivotMetadataEntry[]; readonly diagnostics: readonly CodecDiagnostic[];
  readonly carrier?: SparxCarrierEnvelope;
}
export type XmiArchiResult = XmiArchiProjection | Refused;
export interface XmiArchiOptions { readonly strict?: boolean; readonly mappedTagKeys?: readonly string[] }

interface Fact {
  readonly element: XmlElement; readonly sourceId: string; readonly position: number;
  readonly kind: "entity" | "relation"; readonly type: string; readonly name: string; key: string;
}

const stem = (stereotype: string | undefined): string => (stereotype ?? "").trim().replace(/^archimate[_-]/i, "");
const kebab = (name: string): string => name.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();
const entityType = (stereotype: string | undefined): string | undefined => ARCHIMATE_CATALOGUE.find((row) => row.name.toLowerCase() === stem(stereotype).toLowerCase())?.id;
const RELATIONSHIP_IDS: readonly string[] = Object.freeze(Object.values(RELATION_KEY));
const relationType = (stereotype: string | undefined): string | undefined => { const id = kebab(stem(stereotype)); return RELATIONSHIP_IDS.find((one) => one === id); };
const stereotypesOf = (sheets: readonly XmiSheet[]): string[] => sheets.map((s) => attr(kids(s.element, "properties")[0], "stereotype")?.trim() ?? "").filter(Boolean);

function collect(root: XmlElement, sheets: ReadonlyMap<string, readonly XmiSheet[]>, diagnostics: CodecDiagnostic[], carrierIds: ReadonlySet<string> = new Set()): { facts: Fact[]; models: Map<string, XmlElement> } {
  const facts: Fact[] = [], models = new Map<string, XmlElement>();
  const ea = eaDiagrams(root).length > 0, applications = new Map<string, string[]>();
  for (const app of eaApplications(root, "ArchiMate3")) {
    const ref = app.attributes.find(a => a.name.startsWith("base_"))?.value ?? "";
    applications.set(ref, [...(applications.get(ref) ?? []), localNameOf(app.name)]);
  }
  let counted = 0;
  const walk = (el: XmlElement, declared: boolean, parent?: string): void => {
    const key = elementKey(el), id = attr(el, "xmi:id");
    if (id !== undefined && carrierIds.has(id)) return;
    let position: number | undefined;
    if (id !== undefined && id.trim() !== "") { position = counted++; models.set(id, el); }
    if (key === "xmi:Extension") return;
    const declaration = declared || attr(el, "xmi:type") === "uml:Stereotype";
    const candidate = ea ? (key === "packagedElement" && attr(el, "xmi:type") !== "uml:Package") || key === "edge" || key === "generalization" : key === "packagedElement";
    if (candidate && position !== undefined && !declaration) {
      const sts = ea ? applications.get(id!) ?? [] : [...new Set([...stereotypesOf(sheets.get(`element:${id}`) ?? []), ...stereotypesOf(sheets.get(`connector:${id}`) ?? [])])];
      if (sts.length > 1) diagnostics.push(invalid(`model[${position}]`, `conflicting stereotypes on ${id}: ${sts.join(", ")}`));
      const stereotype = sts[0], relation = relationType(stereotype), type = relation ?? entityType(stereotype);
      if (type === undefined) diagnostics.push(refusedDiag("graph-codec-out-of-scope", `model[${position}]`, `packaged element carries no ArchiMate stereotype: ${stereotype ?? "(none)"}`));
      else {
        const client = key === "edge" ? attr(el, "source") : parent;
        const supplier = key === "edge" ? attr(el, "target") : attr(el, "general");
        const element = key === "packagedElement" ? el : { ...el, attributes: [...el.attributes,
          { name: "client", value: client ?? "", namespaceURI: null }, { name: "supplier", value: supplier ?? "", namespaceURI: null }] };
        facts.push({ element, sourceId: id as string, position, kind: relation === undefined ? "entity" : "relation", type, name: attr(el, "name") ?? "", key: `model/${localNameOf(el.name)}/${position}` });
      }
    }
    el.children.forEach((child) => { if (typeof child !== "string") walk(child, declaration, id); });
  };
  walk(root, false);
  for (const app of eaApplications(root, "ArchiMate3")) {
    const base = app.attributes.find(a => a.name.startsWith("base_"));
    if (attr(models.get(base?.value ?? ""), "xmi:type") !== "uml:" + base?.name.slice(5)) diagnostics.push(invalid("ArchiMate3", "unresolved or mistyped stereotype base"));
  }
  return { facts, models };
}

export function projectXmiArchi(admitted: XmiAdmitResult, options: XmiArchiOptions = {}): XmiArchiResult {
  if (!isRecord(admitted)) return refuse([invalid("admitted", "admitted XMI input is required")]);
  if (admitted.status !== "ok") return refuse([...(admitted.diagnostics ?? [])] as CodecDiagnostic[]);
  const root = admitted.root, diagnostics: CodecDiagnostic[] = [], { byKey: sheets, all: allSheets } = indexSheets(root, diagnostics);
  const ea = eaDiagrams(root).length > 0;
  const carrier = extractXmiCarrier(root); diagnostics.push(...carrier.diagnostics);
  const { facts, models } = collect(root, sheets, diagnostics, carrier.carrierIds), bound = new Map(admitted.bound.map((one) => [one.sourceId, one.pivotKey] as const));
  for (const fact of facts) fact.key = bound.get(fact.sourceId) ?? fact.key;
  const entityOf = new Map(facts.filter((o) => o.kind === "entity").map((o) => [o.sourceId, o.key] as const));
  const relationOf = new Map(facts.filter((o) => o.kind === "relation").map((o) => [o.sourceId, o.key] as const));
  const elements: PivotElement[] = [], relations: PivotRelation[] = [], viewRelations: XmiViewRelationFact[] = [], sources: XmiMetadataSource[] = [], consumed = new Set<XmiSheet>();
  for (const fact of facts) {
    const matched = sheets.get(`${fact.kind === "entity" ? "element" : "connector"}:${fact.sourceId}`) ?? [];
    matched.forEach((s) => consumed.add(s));
    const parts: XmiMetadataPart[] = [{ element: fact.element, ref: `model[${fact.position}]` }, ...matched.map((s) => ({ element: ea ? s.element : stripXmiCarrierTags(s.element), ref: s.ref }))];
    if (fact.kind === "entity") { elements.push({ entity: fact.key, profile: XMI_ARCHI_PROFILE, type: fact.type, name: fact.name, attributes: {}, parts: [] }); sources.push({ subject: subjectOf("entity", fact.key), kind: "entity", parts }); continue; }
    let ends = resolveEnds(fact.element, models);
    const sheet = matched[0]?.element;
    if (sheet && ends && ea) {
      const from = connectorSubject(kids(sheet, "source")[0], models), to = connectorSubject(kids(sheet, "target")[0], models);
      if (from === ends[1].targetId && to === ends[0].targetId) ends = [ends[1], ends[0]];
      else if (from !== ends[0].targetId || to !== ends[1].targetId) diagnostics.push(invalid(`model[${fact.position}]`, "EA connector disagrees with UML endpoints"));
    }
    const source = ends ? entityOf.get(ends[0].targetId) : undefined, target = ends ? entityOf.get(ends[1].targetId) : undefined;
    if (!source || !target) { diagnostics.push(invalid(`model[${fact.position}]`, "relation end names no projected element")); continue; }
    relations.push({ relation: fact.key, profile: XMI_ARCHI_PROFILE, type: fact.type, attributes: {}, ...(fact.name === "" ? {} : { name: fact.name }), ends: [{ role: "source", entity: source }, { role: "target", entity: target }] });
    viewRelations.push({ key: fact.key, type: fact.type, ends: [source, target] });
    sources.push({ subject: subjectOf("relation", fact.key), kind: "relation", parts });
  }
  const views = projectXmiViews({ root, entityOf, relationOf, relations: viewRelations }, diagnostics);
  for (const d of views.diagrams) { allSheets.filter((s) => s.element === d.element).forEach((s) => consumed.add(s)); sources.push({ subject: subjectOf("view", d.view), kind: "view", parts: [{ element: d.element, ref: d.ref }] }); }
  for (const sheet of allSheets) if (carrier.sheetElements.has(sheet.element) || (ea && attr(models.get(attr(sheet.element, "xmi:idref")!), "xmi:type") === "uml:Package")) consumed.add(sheet);
  for (const sheet of allSheets) if (!consumed.has(sheet)) diagnostics.push(invalid(sheet.ref, `unconsumed extension sheet: ${sheet.ref}`));
  const metadata = projectXmiMetadata(sources, options);
  if (metadata.status !== "ok") diagnostics.push(...metadata.diagnostics);
  if (diagnostics.length === 0) {
    const nest = checkNesting({ format: PIVOT_FORMAT_0_2_0, elements, relations, views: views.views } as unknown as PivotDocument);
    if (nest.status === "refused") diagnostics.push(...nest.diagnostics);
  }
  if (diagnostics.length > 0) return refuse(sortDiagnostics(diagnostics));
  const outDiags = metadata.status === "ok" ? metadata.diagnostics : [];
  return deepFreeze({ status: "ok", profile: XMI_ARCHI_PROFILE, fidelity: XMI_ARCHI_FIDELITY as "none", elements, relations, views: views.views, placements: views.placements, routing: views.routing, metadata: metadata.status === "ok" ? metadata.entries : [], diagnostics: outDiags, ...(carrier.envelope ? { carrier: carrier.envelope } : {}) });
}
