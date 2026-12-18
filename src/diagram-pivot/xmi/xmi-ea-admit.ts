import type { SparxIdentifier } from "../sparx-ids.js";
import type { XmlElement } from "../xml-read.js";
import { admitExtensionElement, attrKey, localNameOf, refusedDiag, type XmiAdmitDiagnostic } from "./xmi-admit-metadata.js";
import { findXmiConstruct, XMI_PINNED_UML_NS } from "./xmi-inventory.js";
import { attr, kids } from "./xmi-map-metadata-helpers.js";
import { elementKey } from "./xmi-map-shared.js";
import { nextScope } from "./xmi-admit-options.js";
import { EA_FIELDS } from "./xmi-ea-inventory.js";

export const EA_TEMPLATE = "urn:sparx:ea:17.1:xmi:2.5.1";
export const eaDiagrams = (root: XmlElement) => kids(root, "Model").flatMap(m => kids(m, "Diagram"));
export const eaApplications = (root: XmlElement, profile: string) =>
  root.children.filter((e): e is XmlElement => typeof e !== "string" && e.name.startsWith(profile + ":"));
const typeNames: Record<string, string> = {
  "uml:Model": "Model", packagedElement: "Class Component Activity Interface Association Dependency",
  edge: "ControlFlow", generalization: "Generalization", ownedEnd: "Property", ownedAttribute: "Property",
  lowerValue: "LiteralInteger LiteralUnlimitedNatural", upperValue: "LiteralInteger LiteralUnlimitedNatural",
  profileApplication: "ProfileApplication", appliedProfile: "Profile",
};
// Keep the previously supported base types and concrete fixture types explicit.
const diTypes: Record<string, readonly string[]> = {
  "umldi:Diagram": ["Diagram", "UMLDiagram", "UMLClassDiagram"],
  ownedElement: [
    "Shape", "Edge", "Label", "Compartment", "UMLShape", "UMLEdge", "UMLLabel", "UMLCompartment",
    "UMLClassifierShape", "UMLAssociationEdge", "UMLKeywordLabel", "UMLNameLabel", "UMLMultiplicityLabel",
  ],
};
const standardDcTypes: Record<string, string> = { bounds: "Bounds", waypoint: "Point" };
const dcNamespaces = [XMI_PINNED_UML_NS + "/UMLDC", "http://www.omg.org/spec/DD/20131001/DC"];
function matchesType(path: string, name: string, type: string, scope: ReadonlyMap<string, string>) {
  const colon = type.indexOf(":");
  if (colon <= 0) return false;
  const local = type.slice(colon + 1), uri = scope.get(type.slice(0, colon));
  const standard = standardDcTypes[name];
  if (standard) {
    // EA 17.1 writes the property name itself as the dc type, including case.
    return (type === "dc:" + name || local === standard) && dcNamespaces.includes(uri ?? "");
  }
  const di = diTypes[name];
  if (di) return di.includes(local) && uri === XMI_PINNED_UML_NS + "/UMLDI";
  const names = path === "uml:Model/packagedElement" ? "Package" : typeNames[name]!;
  return names.split(" ").includes(local) && uri === XMI_PINNED_UML_NS;
}
function key(el: XmlElement) {
  if (el.namespaceURI === XMI_PINNED_UML_NS + "/UMLDI") return "umldi:" + localNameOf(el.name);
  if (/^(ArchiMate3|thecustomprofile|EAUML|Data_Warehouse_Architecture):/.test(el.name)) return el.name;
  return elementKey(el);
}

// Run before the common SH2 pass. links/*/@xmi:id is a repeated reference
// on each endpoint, whereas the connector sheet defines the extension match.
export function scanEa(root: XmlElement, tool: string, strict: boolean, tags: ReadonlySet<string> | undefined,
  diags: XmiAdmitDiagnostic[], model: { pos: number; local: string; xmiId: string }[], ext: SparxIdentifier[]) {
  const reject = (path: string) => diags.push(refusedDiag("graph-codec-out-of-scope", path, "outside EA XMI 2.5.1 inventory"));
  function visit(el: XmlElement, path: string, ns: ReadonlyMap<string, string>, extender?: string) {
    const name = key(el);
    // The common XMI envelope owns version and schemaLocation.
    const allowed = el === root ? findXmiConstruct("model", name)!.attributes : EA_FIELDS[path];
    const profile = path.startsWith("xmi:Extension/profiles/");
    const scope = nextScope(ns, el);
    if (!Array.isArray(allowed) || (name === "xmi:XMI" && el !== root)) { reject(path); return; }
    for (const a of el.attributes) {
      // Embedded profiles may redeclare xmi locally. Their qualified
      // attribute names are inventoried, their IDs never bind pivot objects.
      const field = profile && a.name.startsWith("xmi:") ? a.name : attrKey(a);
      if (a.namespaceURI !== "http://www.w3.org/2000/xmlns/" && !allowed.includes(field)) reject(path + "/@" + a.name);
    }
    const id = attr(el, "xmi:id"), type = attr(el, "xmi:type");
    if (name === "xmi:Extension") {
      extender = attr(el, "extender")?.trim();
      if (!extender) { diags.push(refusedDiag("codec-metadata-binding-opaque", path, "missing EA extender")); return; }
    }
    if (extender) {
      if (name === "tag") admitExtensionElement(el, path, strict, tags, diags, true);
      const sourceId = name === "connector" || name === "element" ? attr(el, "xmi:idref") : id;
      if (sourceId && !profile && !path.includes("/links/")) ext.push({
        ref: { dialect: "xmi-2.5.1", tool, extender, sourceId }, part: "extension", pivotKey: "ext/" + ext.length,
      });
    } else {
      if (allowed.includes("xmi:type") && !matchesType(path, name, type ?? "", scope)) {
        diags.push(refusedDiag("graph-codec-out-of-scope", path + "/@xmi:type", "unsupported EA type or namespace"));
      }
      if (allowed.includes("xmi:id")) {
        if (!id?.trim()) diags.push(refusedDiag("codec-input-invalid", path, "missing EA model identifier"));
        else model.push({ pos: model.length, local: localNameOf(el.name), xmiId: id });
      }
    }
    for (const c of el.children) {
      if (typeof c === "string") { if (c.trim() && name !== "body") reject(path + "/#text"); }
      else visit(c, (el === root ? "" : path + "/") + key(c), scope, extender);
    }
  }
  visit(root, "xmi:XMI", new Map());
}
