import { EA_FIELDS } from "./xmi-ea-inventory.js";
import { digestOfPreimage } from "../../ontology-guardian/canonical.js";
import { deepFreeze, invalid, isRecord, refuse } from "../check-internal.js";
import type { CodecDiagnostic, Refused } from "../port.js";
import { isRealDigest } from "./xmi-schema-pin.js";

export const XMI_PINNED_XMI_VERSION = "2.5.1" as const;
export const XMI_PINNED_UML_VERSION = "2.5.1" as const;
export const XMI_PINNED_XMI_NS = "http://www.omg.org/spec/XMI/20131001" as const;
export const XMI_PINNED_UML_NS = "http://www.omg.org/spec/UML/20161101" as const;
export const XML_NS = "http://www.w3.org/XML/1998/namespace" as const;
export const XSI_NS = "http://www.w3.org/2001/XMLSchema-instance" as const;

export type XmiPart = "model" | "extension";
export type XmiHandling = "project" | "extension" | "metadata";
export type XmiSubjectKind = "entity" | "relation" | "view";
export interface XmiConstructEntry {
  readonly id: string; readonly part: XmiPart; readonly element: string; readonly namespaceURI: string | null;
  readonly xmiTypes?: readonly string[]; readonly attributes: readonly string[]; readonly children: readonly string[];
  readonly handling: XmiHandling; readonly target: string; readonly allowText?: boolean;
}
export interface XmiMetadataInventoryRow { readonly id: string; readonly construct: string; readonly subjects: readonly XmiSubjectKind[]; readonly target: string; }
export interface XmiExtractionPoint { readonly element: string; readonly attribute: string; }
export interface XmiInventoryPins {
  readonly xmiVersion: string; readonly umlVersion: string; readonly xmiNamespace: string; readonly umlNamespace: string;
  /** Digests the target descriptor above. Schema-byte evidence is a separate record (xmi-schema-pin.ts), absent until acquired. */
  readonly descriptorDigest: string; readonly inventoryDigest: string;
}

const ALL_SUBJ: readonly XmiSubjectKind[] = ["entity", "relation", "view"];
const entry = (id: string, part: XmiPart, element: string, namespaceURI: string | null, attributes: readonly string[], children: readonly string[], handling: XmiHandling, target: string, xmiTypes?: readonly string[], allowText?: true): XmiConstructEntry =>
  ({ id, part, element, namespaceURI, ...(xmiTypes ? { xmiTypes } : {}), ...(allowText ? { allowText } : {}), attributes, children, handling, target });
const mrow = (id: string, construct: string, target: string): XmiMetadataInventoryRow => ({ id, construct, subjects: ALL_SUBJ, target });
const EXT_META_ATTRS = ["alias", "stereotype", "status", "version", "phase", "author", "created", "modified", "keywords", "documentation", "ea_type", "direction"];
const EXT_META_KIDS = ["properties", "notes", "documentation", "tags", "documents", "constraints"];

export const XMI_ADMITTED_CONSTRUCTS: readonly XmiConstructEntry[] = deepFreeze([
  entry("xmi.root", "model", "xmi:XMI", XMI_PINNED_XMI_NS, ["xmi:version", "xsi:schemaLocation"], ["xmi:Documentation", "uml:Model", "xmi:Extension"], "project", "document"),
  entry("xmi.doc", "model", "xmi:Documentation", XMI_PINNED_XMI_NS, ["exporter", "exporterVersion", "exporterID"], [], "project", "toolHeader"),
  entry("uml.model", "model", "uml:Model", XMI_PINNED_UML_NS, ["xmi:id", "xmi:type", "name", "visibility"], ["packagedElement", "ownedComment", "ownedRule"], "project", "model", ["uml:Model"]),
  entry("uml.packaged", "model", "packagedElement", null, ["xmi:id", "xmi:type", "name", "visibility", "isAbstract", "client", "supplier", "memberEnd"], ["packagedElement", "ownedAttribute", "ownedEnd", "memberEnd", "generalization", "ownedLiteral", "ownedComment", "ownedRule", "client", "supplier"], "project", "elementsAndRelations", ["uml:Package", "uml:Class", "uml:Component", "uml:Artifact", "uml:Node", "uml:Actor", "uml:Interface", "uml:DataType", "uml:Enumeration", "uml:Association", "uml:Dependency", "uml:Realization", "uml:Usage", "uml:Abstraction", "uml:Generalization", "uml:Stereotype"]),
  entry("uml.attr", "model", "ownedAttribute", null, ["xmi:id", "xmi:type", "name", "visibility", "type", "association", "aggregation", "isUnique", "isDerived", "isReadOnly", "isID"], ["type", "lowerValue", "upperValue", "defaultValue", "ownedComment", "ownedRule"], "project", "attributes", ["uml:Property"]),
  entry("uml.end", "model", "ownedEnd", null, ["xmi:id", "xmi:type", "name", "type", "association", "aggregation", "isNavigable"], ["type", "lowerValue", "upperValue", "ownedComment"], "project", "associationEnds", ["uml:Property"]),
  entry("uml.gen", "model", "generalization", null, ["xmi:id", "xmi:type", "general"], [], "project", "generalizations", ["uml:Generalization"]),
  entry("uml.lit", "model", "ownedLiteral", null, ["xmi:id", "xmi:type", "name"], [], "project", "enumerationLiterals", ["uml:EnumerationLiteral"]),
  entry("uml.low", "model", "lowerValue", null, ["xmi:id", "xmi:type", "value"], [], "project", "multiplicityLower", ["uml:LiteralInteger", "uml:LiteralUnlimitedNatural"]),
  entry("uml.up", "model", "upperValue", null, ["xmi:id", "xmi:type", "value"], [], "project", "multiplicityUpper", ["uml:LiteralInteger", "uml:LiteralUnlimitedNatural"]),
  entry("uml.def", "model", "defaultValue", null, ["xmi:id", "xmi:type", "value"], [], "project", "defaultValue", ["uml:LiteralString", "uml:LiteralInteger", "uml:LiteralBoolean"]),
  entry("uml.mend", "model", "memberEnd", null, ["xmi:idref"], [], "project", "associationMemberRef"),
  entry("uml.type", "model", "type", null, ["xmi:idref"], [], "project", "typeRef"),
  entry("uml.cli", "model", "client", null, ["xmi:idref"], [], "project", "clientRef"),
  entry("uml.sup", "model", "supplier", null, ["xmi:idref"], [], "project", "supplierRef"),
  entry("uml.ann", "model", "annotatedElement", null, ["xmi:idref"], [], "metadata", "metadata.description"),
  entry("uml.conel", "model", "constrainedElement", null, ["xmi:idref"], [], "metadata", "metadata.constraints"),
  entry("uml.cmt", "model", "ownedComment", null, ["xmi:id", "xmi:type", "body", "xml:lang"], ["body", "annotatedElement"], "metadata", "metadata.description", ["uml:Comment"]),
  entry("uml.body", "model", "body", null, ["xml:lang"], [], "metadata", "metadata.description", undefined, true),
  entry("uml.rule", "model", "ownedRule", null, ["xmi:id", "xmi:type", "name", "kind"], ["specification", "constrainedElement"], "metadata", "metadata.constraints", ["uml:Constraint"]),
  entry("uml.spec", "model", "specification", null, ["xmi:id", "xmi:type", "body", "language", "value"], ["body", "language"], "metadata", "metadata.constraints", ["uml:OpaqueExpression", "uml:LiteralString"]),
  entry("uml.lang", "model", "language", null, [], [], "metadata", "metadata.constraints", undefined, true),
  entry("ext.root", "extension", "xmi:Extension", XMI_PINNED_XMI_NS, ["extender", "extenderID"], ["elements", "connectors", "diagrams"], "extension", "documentExtensions"),
  entry("ext.elems", "extension", "elements", null, [], ["element"], "extension", "extensionElements"),
  entry("ext.elem", "extension", "element", null, ["xmi:idref", "xmi:id", "name", "scope", "subject", "geometry", "seqno", "style"], EXT_META_KIDS, "extension", "extensionElementOrOccurrence"),
  entry("ext.conns", "extension", "connectors", null, [], ["connector"], "extension", "extensionConnectors"),
  entry("ext.conn", "extension", "connector", null, ["xmi:idref", "xmi:id", "name"], ["source", "target", ...EXT_META_KIDS], "extension", "extensionConnector"),
  entry("ext.src", "extension", "source", null, ["xmi:idref"], [], "extension", "extensionConnectorEnd"),
  entry("ext.tgt", "extension", "target", null, ["xmi:idref"], [], "extension", "extensionConnectorEnd"),
  entry("ext.diags", "extension", "diagrams", null, [], ["diagram"], "extension", "extensionDiagrams"),
  entry("ext.diag", "extension", "diagram", null, ["xmi:id", "name", "type"], [...EXT_META_KIDS, "elements"], "extension", "extensionDiagram"),
  entry("ext.props", "extension", "properties", null, EXT_META_ATTRS, [], "metadata", "metadata.fields"),
  entry("ext.notes", "extension", "notes", null, ["value", "xml:lang", "lang"], [], "metadata", "metadata.description", undefined, true),
  entry("ext.docm", "extension", "documentation", null, ["value", "xml:lang", "lang"], [], "metadata", "metadata.description", undefined, true),
  entry("ext.tags", "extension", "tags", null, [], ["tag"], "metadata", "metadata.taggedValues"),
  entry("ext.tag", "extension", "tag", null, ["xmi:id", "name", "key", "value", "type", "valueKind", "definitionRef", "modelElement", "xml:lang", "lang"], [], "metadata", "metadata.taggedValues"),
  entry("ext.docs", "extension", "documents", null, [], ["document"], "metadata", "metadata.documents"),
  entry("ext.doc", "extension", "document", null, ["title", "reference"], [], "metadata", "metadata.documents"),
  entry("ext.cons", "extension", "constraints", null, [], ["constraint"], "metadata", "metadata.constraints"),
  entry("ext.con", "extension", "constraint", null, ["kind", "type", "text", "description", "name"], [], "metadata", "metadata.constraints"),
]);

export const XMI_METADATA_ROWS: readonly XmiMetadataInventoryRow[] = deepFreeze([
  mrow("notes", "ownedComment / notes / documentation (xml:lang)", "description[{lang,text}]"),
  mrow("alias", "properties/@alias", "alias"),
  mrow("stereotype", "properties/@stereotype / uml:Stereotype", "stereotype"),
  mrow("status", "properties/@status", "status | taggedValues"),
  mrow("lifecycle", "properties/@version|@phase|@author|@created|@modified", "version|phase|author|created|modified"),
  mrow("keywords", "properties/@keywords", "keywords"),
  mrow("definition-typed-property", "tags/tag[@definitionRef,@valueKind,@xml:lang]", "taggedValues[{key,definitionRef,valueKind,lang,value}]"),
  mrow("untyped-property", "tags/tag", "taggedValues"),
  mrow("document", "documents/document[@title,@reference]", "documents[{title,reference}]"),
  mrow("constraint", "ownedRule / constraints/constraint", "constraints[{kind,text}]"),
  mrow("extension-identifiers", "xmi:Extension extraction points", "holder.substituted | codec-metadata-binding-opaque"),
  mrow("unknown-metadata", "unadmitted metadata construct / strict unmapped tag", "codec-metadata-unknown-field | codec-metadata-tagged-unmapped"),
]);

export const XMI_EXTRACTION_POINTS: readonly XmiExtractionPoint[] = deepFreeze([
  { element: "element", attribute: "xmi:idref" }, { element: "element", attribute: "xmi:id" }, { element: "element", attribute: "subject" },
  { element: "connector", attribute: "xmi:idref" }, { element: "connector", attribute: "xmi:id" },
  { element: "source", attribute: "xmi:idref" }, { element: "target", attribute: "xmi:idref" },
  { element: "diagram", attribute: "xmi:id" }, { element: "tag", attribute: "xmi:id" }, { element: "tag", attribute: "modelElement" },
]);

const SCHEMA_TARGET_SPEC = deepFreeze({
  format: "xmi-2.5.1/uml-2.5.1", xmiVersion: XMI_PINNED_XMI_VERSION, umlVersion: XMI_PINNED_UML_VERSION,
  xmiNamespace: XMI_PINNED_XMI_NS, umlNamespace: XMI_PINNED_UML_NS, profiles: ["archimate", "erd"],
});
export const XMI_INVENTORY_PINS: XmiInventoryPins = deepFreeze({
  xmiVersion: XMI_PINNED_XMI_VERSION, umlVersion: XMI_PINNED_UML_VERSION, xmiNamespace: XMI_PINNED_XMI_NS, umlNamespace: XMI_PINNED_UML_NS,
  descriptorDigest: "sha256:865b52a7dc409a61b4e7518c900b87fb5fa8e9d3bf112f22be91866bd27a5950",
  inventoryDigest: "sha256:7e40fdf90383482ca40ae8a8de3906d3025b998f09d0a9e3af7507f8eb30377a",
});

export function findXmiConstruct(part: XmiPart, elementKey: string): XmiConstructEntry | undefined {
  return XMI_ADMITTED_CONSTRUCTS.find((item) => item.part === part && item.element === elementKey);
}

export function verifyXmiInventoryPins(
  pins: XmiInventoryPins = XMI_INVENTORY_PINS, constructs: readonly XmiConstructEntry[] = XMI_ADMITTED_CONSTRUCTS, metadataRows: readonly XmiMetadataInventoryRow[] = XMI_METADATA_ROWS,
): { readonly status: "ok" } | Refused {
  if (!isRecord(pins)) return refuse([invalid("pins", "pins must be an object")]);
  const out: CodecDiagnostic[] = [];
  if (pins.xmiVersion !== XMI_PINNED_XMI_VERSION) out.push(invalid("pins.xmiVersion", `expected ${XMI_PINNED_XMI_VERSION}`)); if (pins.umlVersion !== XMI_PINNED_UML_VERSION) out.push(invalid("pins.umlVersion", `expected ${XMI_PINNED_UML_VERSION}`));
  if (pins.xmiNamespace !== XMI_PINNED_XMI_NS || pins.umlNamespace !== XMI_PINNED_UML_NS) out.push(invalid("pins.namespace", "unpinned XMI/UML namespace"));
  const expectedSchema = `sha256:${digestOfPreimage(SCHEMA_TARGET_SPEC)}`;
  const expectedInventory = `sha256:${digestOfPreimage({ constructs, metadataRows, ea: EA_FIELDS, extractionPoints: XMI_EXTRACTION_POINTS })}`;
  if (!isRealDigest(pins.descriptorDigest) || pins.descriptorDigest !== expectedSchema) out.push(invalid("pins.descriptorDigest", "descriptorDigest is empty, placeholder, or mismatched"));
  if (!isRealDigest(pins.inventoryDigest) || pins.inventoryDigest !== expectedInventory) out.push(invalid("pins.inventoryDigest", "inventoryDigest is empty, placeholder, or mismatched"));
  if (constructs.some((c) => !["project", "extension", "metadata"].includes(c.handling) || c.target.trim() === "")) out.push(invalid("inventory.constructs", "uncovered construct in inventory"));
  if (metadataRows.some((r) => r.subjects.length !== 3)) out.push(invalid("inventory.metadataRows", "metadata row must cover entity, relation, and view"));
  return out.length > 0 ? refuse(out) : { status: "ok" };
}
