// Helpers for the O4 round-1 regression tests: synthetic exchange files,
// projection shortcuts and an emitted-bytes discriminator walk. The walk
// reads back through the shared XML reader; nothing here is production code.
import { projectOef, oefConnectionRefs, oefDiagramRefs, oefElementRefs, oefModelRefs, oefNodeRefs, oefRelationshipRefs } from "../../src/diagram-pivot/oef/oef-map.js";
import { readXml, type XmlElement } from "../../src/diagram-pivot/xml-read.js";
import { deriveSourceId, resolveSparxIds } from "../../src/diagram-pivot/sparx-ids.js";
import type { CodecState } from "../../src/diagram-pivot/port.js";
import type { PivotDocument } from "../../src/diagram-pivot/contract-fields.js";

export const NS = "http://www.opengroup.org/xsd/archimate/3.0/", XSI = "http://www.w3.org/2001/XMLSchema-instance", EXT = "urn:sparx:ext:sheet", D = "exchange-3.1";
export const enc = new TextEncoder(), dec = (b: Uint8Array): string => new TextDecoder().decode(b);
export const emptyState = (): CodecState => { const r = resolveSparxIds({ expect: { codec: "oef", version: "0.1.0" }, presented: [] }); if (r.status !== "ok") throw new Error("empty state refused"); return r.state; };
export const clonePivot = (p: PivotDocument): PivotDocument => JSON.parse(JSON.stringify(p)) as PivotDocument;
const derived = (refs: readonly string[]): string => deriveSourceId(D, refs);
export const DEFS = `<propertyDefinitions><propertyDefinition identifier="p1" type="string"><name>owner</name></propertyDefinition><propertyDefinition identifier="p-unused" type="number"><name xml:lang="en">budget</name></propertyDefinition></propertyDefinitions>`;
export const TYPED = `<property propertyDefinitionRef="p1"><value xml:lang="fr">a</value><value xml:lang="fr">b</value></property>`;
export const NOTES = `<documentation xml:lang="fr">Une</documentation><documentation xml:lang="fr">Deux</documentation><documentation xml:lang="en">A note</documentation>`;
export function derivedFile(): Uint8Array {
  const mR = oefModelRefs(), e1R = oefElementRefs("BusinessActor", 0), e2R = oefElementRefs("BusinessObject", 0), rR = oefRelationshipRefs("Serving", e1R, e2R, 0), dR = oefDiagramRefs("Application", 0), n1R = oefNodeRefs(dR, e1R, 0), n2R = oefNodeRefs(dR, e2R, 0), cR = oefConnectionRefs(dR, rR, n1R, n2R, 0); const body = `<name>Model</name>${DEFS}`
    + `<element identifier="${derived(e1R)}" xsi:type="BusinessActor"><name xml:lang="fr">Acteur</name>${NOTES}<properties>${TYPED}<property key="vendor" value="acme"/><property key="alias" value="Short"/><property key="keyword" value="alpha"/><property key="keyword" value="beta"/></properties></element>` + `<element identifier="${derived(e2R)}" xsi:type="BusinessObject"><name>Object</name></element>`
    + `<relationship identifier="${derived(rR)}" xsi:type="Serving" source="${derived(e1R)}" target="${derived(e2R)}"><documentation xml:lang="en">Rel note</documentation><properties><property key="status" value="active"/><property key="stereotype" value="review"/><property key="version" value="1.0"/><property key="phase" value="p1"/><property key="author" value="Ada"/><property key="created" value="2024-01-02T03:04:05Z"/><property key="modified" value="2024-01-03T03:04:05Z"/><property key="document" value="https://example.invalid/doc"/><property key="constraint" value="must"/><property key="requirement" value="shall"/></properties></relationship>` + `<diagram identifier="${derived(dR)}" viewpoint="Application"><name>Main</name><documentation xml:lang="en">View note</documentation><properties>${TYPED}</properties>`
    + `<node identifier="${derived(n1R)}" elementRef="${derived(e1R)}"><bounds x="0" y="0" width="10" height="10"/><style fillColor="#111"/></node><node identifier="${derived(n2R)}" elementRef="${derived(e2R)}"><bounds x="20" y="0" width="30" height="40"/></node>` + `<connection identifier="${derived(cR)}" relationshipRef="${derived(rR)}" source="${derived(n1R)}" target="${derived(n2R)}"><bendpoint x="5" y="5"/><bendpoint x="6" y="6"/><style fillColor="#222"/></connection></diagram>`;
  return enc.encode(`<model xmlns="${NS}" xmlns:xsi="${XSI}" identifier="${derived(mR)}" version="1">${body}</model>`);
}
export function foreignFile(): Uint8Array {
  const body = `<name>Shop</name>`
    + `<element identifier="foreign-host" xsi:type="Node"><name>Host</name></element><element identifier="foreign-os" xsi:type="SystemSoftware"><name>OS</name></element>` + `<element identifier="foreign-app" xsi:type="ApplicationComponent"><name>App</name></element><element identifier="foreign-data" xsi:type="DataObject"><name>Data</name></element>`
    + `<relationship identifier="foreign-comp" xsi:type="Composition" source="foreign-host" target="foreign-os"/><relationship identifier="foreign-serve" xsi:type="Serving" source="foreign-app" target="foreign-host"/>` + `<relationship identifier="foreign-access" xsi:type="Access" source="foreign-app" target="foreign-data" accessType="Read"/><ext:sheet ext:owner="foreign-host"><ext:cell>a</ext:cell></ext:sheet>`
    + `<diagram identifier="foreign-dia" viewpoint="Technology"><name>Main</name>` + `<node identifier="foreign-nhost" elementRef="foreign-host"><bounds x="0" y="0" width="100" height="80"/><node identifier="foreign-nos" elementRef="foreign-os"><bounds x="10" y="10" width="20" height="20"/></node></node>`
    + `<node identifier="foreign-napp" elementRef="foreign-app"><bounds x="120" y="0" width="30" height="30"/></node><node identifier="foreign-ndata" elementRef="foreign-data"><bounds x="120" y="50" width="30" height="30"/></node>` + `<node identifier="foreign-nos2" elementRef="foreign-os"><bounds x="200" y="0" width="20" height="20"/></node>`
    + `<connection identifier="foreign-comp-c" relationshipRef="foreign-comp" source="foreign-nhost" target="foreign-nos"><bendpoint x="15" y="15"/></connection>` + `<connection identifier="foreign-serve-c" relationshipRef="foreign-serve" source="foreign-napp" target="foreign-nhost"><bendpoint x="110" y="15"/><bendpoint x="105" y="20"/></connection></diagram>`;
  return enc.encode(`<model xmlns="${NS}" xmlns:xsi="${XSI}" xmlns:ext="${EXT}" identifier="foreign-model" version="2">${body}</model>`);
}
export function megaFile(elementTypes: readonly string[], relationshipTypes: readonly string[]): Uint8Array {
  const props = `<properties><property key="alias" value="A"/><property key="stereotype" value="S"/><property key="status" value="active"/><property key="version" value="1"/><property key="phase" value="P"/><property key="author" value="Ada"/><property key="created" value="2024-01-02T03:04:05Z"/><property key="modified" value="2024-01-03T03:04:05Z"/><property key="keyword" value="k"/><property key="document" value="https://example.invalid/d"/><property key="constraint" value="c"/><property key="requirement" value="r"/><property key="vendor" value="v"/>${TYPED}</properties>`;
  const els = elementTypes.map((t, i) => `<element identifier="mega-e${i}" xsi:type="${t}"><name>E${i}</name>${i === 0 ? NOTES + props : ""}</element>`);
  const rels = relationshipTypes.map((t, i) => `<relationship identifier="mega-r${i}" xsi:type="${t}" source="mega-e0" target="mega-e1"${t === "Access" ? ` accessType="Read"` : ""}/>`);
  return enc.encode(`<model xmlns="${NS}" xmlns:xsi="${XSI}" xmlns:ext="${EXT}" identifier="mega-m" version="1"><name xml:lang="fr">Mega</name>${DEFS}<elements>${els[0]}</elements>${els.slice(1).join("")}<relationships>${rels[0]}</relationships>${rels.slice(1).join("")}<ext:sheet ext:row="1"/>`
    + `<diagrams><diagram identifier="mega-d0" viewpoint="Application"><name>D0</name><node identifier="mega-o0" elementRef="mega-e0"><bounds x="0" y="0" width="1" height="1"/><style fillColor="#000"/></node></diagram></diagrams>`
    + `<diagram identifier="mega-d1" viewpoint="Technology"><name>D1</name><node identifier="mega-o1" elementRef="mega-e1"/><connection identifier="mega-c1" relationshipRef="mega-r0" source="mega-o1" target="mega-o1"><bendpoint x="1" y="2"/></connection></diagram></model>`);
}
type ProjOk = Extract<ReturnType<typeof projectOef>, { status: "ok" }>;
export const okProj = (bytes: Uint8Array, options: Parameters<typeof projectOef>[1] = {}): ProjOk => { const r = projectOef(bytes, options); if (r.status !== "ok") throw new Error(JSON.stringify(r.diagnostics)); return r; };
export const localOf = (name: string): string => name.slice(name.indexOf(":") + 1);
export const attrOf = (node: XmlElement, name: string): string | undefined => node.attributes.find((a) => localOf(a.name) === name)?.value;
export const textOf = (node: XmlElement): string => node.children.filter((c): c is string => typeof c === "string").join("");
export const kidsOf = (node: XmlElement, name: string): XmlElement[] => node.children.filter((c): c is XmlElement => typeof c !== "string" && localOf(c.name) === name);
export function walk(node: XmlElement, out: XmlElement[] = []): XmlElement[] { out.push(node); for (const c of node.children) if (typeof c !== "string") walk(c, out); return out; }
export const nameInfoOf = (node: XmlElement): { readonly text: string | null; readonly lang: string | null } => { const n = kidsOf(node, "name")[0]; return n === undefined ? { text: null, lang: null } : { text: textOf(n), lang: n.attributes.find((a) => a.namespaceURI === "http://www.w3.org/XML/1998/namespace")?.value ?? null }; };
/** Per-subject emitted facts of an export, bound to structural context: identifier -> expected value pairs for every inventory entry the mega corpus carries, wrapper membership for every subject, and each node's diagram and element binding. */
export function discriminatorMap(bytes: Uint8Array): Record<string, unknown> {
  const read = readXml(bytes); if (read.status !== "ok") throw new Error("emitted bytes unreadable"); const root = read.root, all = walk(root);
  const byId = (tag: string): Map<string, XmlElement> => new Map(all.filter((n) => localOf(n.name) === tag).map((n) => [attrOf(n, "identifier") ?? "", n] as const));
  const elements = byId("element"), relationships = byId("relationship"), defs = byId("propertyDefinition"), diagrams = byId("diagram");
  const e0 = elements.get("mega-e0")!, plain: Record<string, string[]> = {}, typed: [string, string, string | null][] = [], docs: [string | null, string][] = [];
  for (const p of kidsOf(kidsOf(e0, "properties")[0] ?? e0, "property")) { const ref = attrOf(p, "propertyDefinitionRef"); if (ref !== undefined) for (const v of kidsOf(p, "value")) typed.push([ref, textOf(v), v.attributes.find((a) => a.namespaceURI === "http://www.w3.org/XML/1998/namespace")?.value ?? null]); else (plain[attrOf(p, "key") ?? ""] ??= []).push(attrOf(p, "value") ?? ""); }
  for (const d of kidsOf(e0, "documentation")) docs.push([d.attributes.find((a) => a.namespaceURI === "http://www.w3.org/XML/1998/namespace")?.value ?? null, textOf(d)]);
  const node0 = byId("node").get("mega-o0")!, bounds = kidsOf(node0, "bounds")[0]!, style0 = kidsOf(node0, "style")[0]!;
  const conn = byId("connection").get("mega-c1")!, d0 = diagrams.get("mega-d0")!, d1 = diagrams.get("mega-d1")!;
  const sheet = all.find((n) => localOf(n.name) === "sheet");
  const parentOf = new Map<XmlElement, XmlElement>();
  for (const n of all) for (const c of n.children) if (typeof c !== "string") parentOf.set(c, n);
  const wrappedIds = (wrap: string, tag: string): string[] => all.filter((n) => localOf(n.name) === wrap).flatMap((w) => kidsOf(w, tag).map((k) => attrOf(k, "identifier") ?? ""));
  const directIds = (tag: string): string[] => all.filter((n) => localOf(n.name) === tag && localOf(parentOf.get(n)?.name ?? "") === "model").map((n) => attrOf(n, "identifier") ?? "");
  const node1 = byId("node").get("mega-o1");
  const diagramOf = (id: string): string => { let cur = byId("node").get(id); while (cur !== undefined && localOf(cur.name) !== "diagram") cur = parentOf.get(cur); return cur === undefined ? "" : attrOf(cur, "identifier") ?? ""; };
  const nodeContext: Record<string, unknown> = { "mega-o0": [diagramOf("mega-o0"), attrOf(node0, "elementRef")], "mega-o1": [diagramOf("mega-o1"), node1 === undefined ? null : attrOf(node1, "elementRef")] };
  return {
    model: [attrOf(root, "identifier"), attrOf(root, "version"), nameInfoOf(root).text, nameInfoOf(root).lang],
    elements: Object.fromEntries([...elements].map(([id, n]) => [id, [attrOf(n, "type"), nameInfoOf(n).text]])),
    relationships: Object.fromEntries([...relationships].map(([id, n]) => [id, [attrOf(n, "type"), attrOf(n, "source"), attrOf(n, "target"), attrOf(n, "accessType") ?? null]])),
    defs: Object.fromEntries([...defs].map(([id, n]) => [id, [attrOf(n, "type"), nameInfoOf(n).text, nameInfoOf(n).lang]])),
    plain, typed, docs,
    d0: [attrOf(d0, "identifier"), attrOf(d0, "viewpoint"), nameInfoOf(d0).text], d1: [attrOf(d1, "identifier"), attrOf(d1, "viewpoint"), nameInfoOf(d1).text],
    node0: [attrOf(node0, "identifier"), attrOf(node0, "elementRef"), ["x", "y", "width", "height"].map((a) => attrOf(bounds, a)), attrOf(style0, "fillColor")],
    conn: [attrOf(conn, "identifier"), attrOf(conn, "relationshipRef"), attrOf(conn, "source"), attrOf(conn, "target"), kidsOf(conn, "bendpoint").map((b) => [attrOf(b, "x"), attrOf(b, "y")])],
    extRow: sheet === undefined ? null : attrOf(sheet, "row"),
    node1: node1 === undefined ? null : [attrOf(node1, "identifier"), attrOf(node1, "elementRef")],
    nodeContext,
    wrappers: { elements: wrappedIds("elements", "element"), relationships: wrappedIds("relationships", "relationship"), diagrams: wrappedIds("diagrams", "diagram"), directDiagrams: directIds("diagram") },
  };
}
