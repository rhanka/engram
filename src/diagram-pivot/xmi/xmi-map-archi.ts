// M3 — the ArchiMate projection of an admitted XMI 2.5.1 file (plan lot M3,
// with the metadata amendment A-M3 folded in by `xmi-map-metadata.ts`). The
// projection is stateless classification only: it reads the admitted tree,
// writes no codec output and never promotes the codec, whose class stays `none`
// until M7 passes. One element drawn twice is one pivot element with two
// occurrences in `xmi-map-archi-views.ts`; nothing admitted is dropped — a
// construct without an ArchiMate stereotype refuses instead of disappearing,
// every tagged value becomes a typed facet item, and every field carries a
// `tool-file` provenance ref that names a structural path, never a tool
// identifier (the SH2 identifier stays in the bindings, never in the pivot).
// Pivot keys are the admission keys of this file: `model/<local>/<position>` in
// the walk order M2 counts, replaced by the D2 binding of a connector whose
// model and extension occurrences are one item. A stereotyped packaged element
// is a relation when its stereotype names an ArchiMate relationship, an element
// otherwise; its ends come from the client/supplier references or from the
// member ends of an association. A stereotype declaration is consumed by the
// mapping, not projected: the applied stereotype is kept verbatim in the facet.
import type { CodecDiagnostic, PivotClass, Refused } from "../port.js";
import type { XmlElement } from "../xml-read.js";
import type { PivotElement, PivotRelation, PivotView } from "../contract-fields.js";
import type { PivotMetadataEntry } from "../metadata-fields.js";
import type { SparxViewPlacements } from "../sparx-geom.js";
import { deepFreeze, invalid, refuse } from "../check-internal.js";
import { sortDiagnostics } from "../order.js";
import { ARCHIMATE_CATALOGUE, RELATION_KEY } from "../../ontology-guardian/diagram-matrix-data.js";
import { XMI_PINNED_UML_NS, XMI_PINNED_XMI_NS } from "./xmi-inventory.js";
import type { XmiAdmitResult } from "./xmi-admit.js";
import { attrKey, localNameOf, refusedDiag } from "./xmi-admit-metadata.js";
import { projectXmiMetadata, type XmiMetadataPart, type XmiMetadataSource } from "./xmi-map-metadata.js";
import { projectXmiViews, type XmiViewRelationFact } from "./xmi-map-archi-views.js";

export const XMI_ARCHI_PROFILE = "archimate@2" as const;
/** XMI stays `none` until the tool-written promotion gate M7 passes (§3.2). */
export const XMI_ARCHI_FIDELITY: PivotClass = "none";
export interface XmiArchiProjection {
  readonly status: "ok"; readonly profile: typeof XMI_ARCHI_PROFILE; readonly fidelity: "none";
  readonly elements: readonly PivotElement[]; readonly relations: readonly PivotRelation[];
  readonly views: readonly PivotView[]; readonly placements: readonly SparxViewPlacements[];
  readonly metadata: readonly PivotMetadataEntry[];
}
export type XmiArchiResult = XmiArchiProjection | Refused;
export interface XmiArchiOptions { readonly strict?: boolean; readonly mappedTagKeys?: readonly string[] }

interface Sheet { readonly element: XmlElement; readonly ref: string }
interface Fact {
  readonly element: XmlElement; readonly sourceId: string; readonly position: number;
  readonly kind: "entity" | "relation"; readonly type: string; readonly name: string; key: string;
}

const attr = (el: XmlElement | undefined, key: string): string | undefined => el?.attributes.find((one) => attrKey(one) === key)?.value;
const kids = (el: XmlElement, local: string): XmlElement[] => el.children.filter((one): one is XmlElement => typeof one !== "string" && localNameOf(one.name) === local);
const elementKey = (el: XmlElement): string => {
  const local = localNameOf(el.name);
  if (el.namespaceURI === XMI_PINNED_XMI_NS) return `xmi:${local}`;
  if (el.namespaceURI === XMI_PINNED_UML_NS) return `uml:${local}`;
  return el.namespaceURI === null ? local : `${el.namespaceURI}:${local}`;
};
const stem = (stereotype: string | undefined): string => (stereotype ?? "").trim().replace(/^archimate[_-]/i, "");
const kebab = (name: string): string => name.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();
const entityType = (stereotype: string | undefined): string | undefined => ARCHIMATE_CATALOGUE.find((row) => row.name.toLowerCase() === stem(stereotype).toLowerCase())?.id;
const RELATIONSHIP_IDS: readonly string[] = Object.freeze(Object.values(RELATION_KEY));
const relationType = (stereotype: string | undefined): string | undefined => { const id = kebab(stem(stereotype)); return RELATIONSHIP_IDS.find((one) => one === id) };
const encSeg = (id: string): string => id.replaceAll("%", "%25").replaceAll("/", "%2F");
const subjectOf = (kind: string, key: string): string => `${kind}/${encSeg(key)}`;
/** The applied stereotype lives on the sheet's `properties` row, not on the sheet element. */
const stereotypeOf = (sheet: Sheet | undefined): string | undefined => sheet === undefined ? undefined : attr(kids(sheet.element, "properties")[0], "stereotype");

/** Tool extension sheets of this file, indexed by construct and identified id. */
function indexSheets(root: XmlElement): Map<string, Sheet> {
  const sheets = new Map<string, Sheet>();
  kids(root, "Extension").forEach((extension, x) => {
    for (const [container, local] of [["elements", "element"], ["connectors", "connector"], ["diagrams", "diagram"]] as const) {
      kids(extension, container).forEach((holder) => kids(holder, local).forEach((el, position) => {
        const id = attr(el, "xmi:idref") ?? attr(el, "xmi:id");
        if (id !== undefined && id.trim() !== "") sheets.set(`${local}:${id}`, { element: el, ref: `extension[${x}]/${container}/${local}[${position}]` });
      }));
    }
  });
  return sheets;
}

/** Model facts in the admission walk order, with every model id still readable for ends. */
function collect(root: XmlElement, sheets: ReadonlyMap<string, Sheet>, diagnostics: CodecDiagnostic[]): { facts: Fact[]; models: Map<string, XmlElement> } {
  const facts: Fact[] = [], models = new Map<string, XmlElement>();
  let counted = 0;
  const walk = (el: XmlElement, declared: boolean): void => {
    const key = elementKey(el), id = attr(el, "xmi:id");
    let position: number | undefined;
    if (id !== undefined && id.trim() !== "") { position = counted++; models.set(id, el) }
    if (key === "xmi:Extension") return;
    const declaration = declared || attr(el, "xmi:type") === "uml:Stereotype";
    if (key === "packagedElement" && position !== undefined && !declaration) {
      const stereotype = stereotypeOf(sheets.get(`element:${id}`)) ?? stereotypeOf(sheets.get(`connector:${id}`));
      const relation = relationType(stereotype), type = relation ?? entityType(stereotype);
      const fact = { element: el, sourceId: id as string, position, kind: relation === undefined ? "entity" : "relation", type: type as string, name: attr(el, "name") ?? "", key: `model/${localNameOf(el.name)}/${position}` } as Fact;
      if (type === undefined) diagnostics.push(refusedDiag("graph-codec-out-of-scope", `model[${position}]`, `packaged element carries no ArchiMate stereotype: ${stereotype ?? "(none)"}`));
      else facts.push(fact);
    }
    el.children.forEach((child) => { if (typeof child !== "string") walk(child, declaration) });
  };
  walk(root, false);
  return { facts, models };
}

/** The two ends of a relation: client/supplier first, else the member ends' types. */
function endsOf(el: XmlElement, models: ReadonlyMap<string, XmlElement>): readonly [string, string] | undefined {
  const direct = [attr(kids(el, "client")[0], "xmi:idref"), attr(kids(el, "supplier")[0], "xmi:idref")];
  if (direct[0] !== undefined && direct[1] !== undefined) return [direct[0], direct[1]];
  const refs: string[] = [];
  for (const member of kids(el, "memberEnd")) {
    const ref = attr(member, "xmi:idref"); if (ref === undefined) continue;
    const end = models.get(ref);
    const type = end === undefined || elementKey(end) !== "ownedEnd" ? ref : attr(kids(end, "type")[0], "xmi:idref");
    if (type !== undefined) refs.push(type);
  }
  return refs.length >= 2 ? [refs[0] as string, refs[1] as string] : undefined;
}

/** Projects the admitted ArchiMate content: elements, relations, views, placements, metadata. */
export function projectXmiArchi(admitted: XmiAdmitResult, options: XmiArchiOptions = {}): XmiArchiResult {
  // A duplicate-identifier refusal carries the `codec-duplicate-id` shape SH2
  // owns, which the closed port table does not name yet: it passes through
  // unchanged, never re-coded.
  if (admitted.status !== "ok") return refuse([...admitted.diagnostics] as CodecDiagnostic[]);
  const root = admitted.root, sheets = indexSheets(root), diagnostics: CodecDiagnostic[] = [];
  const { facts, models } = collect(root, sheets, diagnostics);
  const bound = new Map(admitted.bound.map((one) => [one.sourceId, one.pivotKey] as const));
  for (const fact of facts) fact.key = bound.get(fact.sourceId) ?? fact.key;
  const keyOf = new Map(facts.map((one) => [one.sourceId, one.key] as const));
  const elements: PivotElement[] = [], relations: PivotRelation[] = [], viewRelations: XmiViewRelationFact[] = [], sources: XmiMetadataSource[] = [];
  for (const fact of facts) {
    const elementSheet = sheets.get(`element:${fact.sourceId}`), connectorSheet = sheets.get(`connector:${fact.sourceId}`);
    const parts: XmiMetadataPart[] = [{ element: fact.element, ref: `model[${fact.position}]` }, ...[elementSheet, connectorSheet].filter((one): one is Sheet => one !== undefined).map((one) => ({ element: one.element, ref: one.ref }))];
    if (fact.kind === "entity") {
      elements.push({ entity: fact.key, profile: XMI_ARCHI_PROFILE, type: fact.type, name: fact.name, attributes: {}, parts: [] });
      sources.push({ subject: subjectOf("entity", fact.key), kind: "entity", parts });
      continue;
    }
    const ends = endsOf(fact.element, models);
    const source = ends === undefined ? undefined : keyOf.get(ends[0]), target = ends === undefined ? undefined : keyOf.get(ends[1]);
    if (source === undefined || target === undefined) { diagnostics.push(invalid(`model[${fact.position}]`, "relation end names no projected element")); continue }
    relations.push({ relation: fact.key, profile: XMI_ARCHI_PROFILE, type: fact.type, attributes: {}, ...(fact.name === "" ? {} : { name: fact.name }), ends: [{ role: "source", entity: source }, { role: "target", entity: target }] });
    viewRelations.push({ key: fact.key, type: fact.type, ends: [source, target] });
    sources.push({ subject: subjectOf("relation", fact.key), kind: "relation", parts });
  }
  const entityOf = new Map(facts.filter((one) => one.kind === "entity").map((one) => [one.sourceId, one.key] as const));
  const relationOf = new Map(facts.filter((one) => one.kind === "relation").map((one) => [one.sourceId, one.key] as const));
  const views = projectXmiViews({ root, entityOf, relationOf, relations: viewRelations }, diagnostics);
  for (const diagram of views.diagrams) sources.push({ subject: subjectOf("view", diagram.view), kind: "view", parts: [{ element: diagram.element, ref: diagram.ref }] });
  const metadata = projectXmiMetadata(sources, options);
  if (metadata.status !== "ok") diagnostics.push(...metadata.diagnostics);
  if (diagnostics.length > 0) return refuse(sortDiagnostics(diagnostics));
  const entries = metadata.status === "ok" ? metadata.entries : [];
  return deepFreeze({ status: "ok", profile: XMI_ARCHI_PROFILE, fidelity: XMI_ARCHI_FIDELITY as "none", elements, relations, views: views.views, placements: views.placements, metadata: entries });
}
