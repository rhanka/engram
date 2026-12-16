import { XMI_PINNED_UML_NS, XMI_PINNED_XMI_NS, type XmiPart } from "../../src/diagram-pivot/xmi/xmi-inventory.js";

const enc = new TextEncoder();
const doc = (modelBody: string, extBody = "", rootAttrs = `xmi:version="2.5.1"`): Uint8Array => enc.encode(
  `<xmi:XMI xmlns:xmi="${XMI_PINNED_XMI_NS}" xmlns:uml="${XMI_PINNED_UML_NS}" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" ${rootAttrs}>` +
  `<xmi:Documentation exporter="SparxEA" exporterVersion="16.1"/>` +
  `<uml:Model xmi:type="uml:Model" xmi:id="M1" name="Root">${modelBody}</uml:Model>${extBody}</xmi:XMI>`,
);
const ext = (body: string): Uint8Array => doc(`<packagedElement xmi:type="uml:Class" xmi:id="C1"/>`, `<xmi:Extension extender="ea">${body}</xmi:Extension>`);
const pkg = (inner: string): Uint8Array => doc(`<packagedElement xmi:type="uml:Class" xmi:id="C1">${inner}</packagedElement>`);
const attr = (inner: string): Uint8Array => pkg(`<ownedAttribute xmi:type="uml:Property" xmi:id="A1">${inner}</ownedAttribute>`);

export interface XmiConstructCase {
  readonly id: string; readonly part: XmiPart; readonly marker: string; readonly witness: Uint8Array; readonly negative: Uint8Array;
}
const c = (id: string, part: XmiPart, marker: string, witness: Uint8Array, negative: Uint8Array): XmiConstructCase =>
  ({ id, part, marker, witness, negative });

export const XMI_CONSTRUCT_CASES: readonly XmiConstructCase[] = [
  c("xmi.root", "model", "xmi:XMI", doc(""), doc("", "", `xmi:version="2.5.1" rogue="1"`)),
  c("xmi.doc", "model", "xmi:Documentation", doc(""), enc.encode(`<xmi:XMI xmlns:xmi="${XMI_PINNED_XMI_NS}" xmlns:uml="${XMI_PINNED_UML_NS}"><xmi:Documentation rogue="1"/><uml:Model xmi:id="M1"/></xmi:XMI>`)),
  c("uml.model", "model", "uml:Model", doc(""), enc.encode(`<xmi:XMI xmlns:xmi="${XMI_PINNED_XMI_NS}" xmlns:uml="${XMI_PINNED_UML_NS}"><uml:Model xmi:id="M1" rogue="1"/></xmi:XMI>`)),
  c("uml.packaged", "model", "packagedElement", pkg(""), doc(`<packagedElement xmi:type="uml:Class" xmi:id="C1">bad</packagedElement>`)),
  c("uml.attr", "model", "ownedAttribute", attr(""), pkg(`<ownedAttribute xmi:type="uml:Property" xmi:id="A1">bad</ownedAttribute>`)),
  c("uml.end", "model", "ownedEnd", doc(`<packagedElement xmi:type="uml:Association" xmi:id="AS1"><ownedEnd xmi:type="uml:Property" xmi:id="E1"/></packagedElement>`), doc(`<packagedElement xmi:type="uml:Association" xmi:id="AS1"><ownedEnd xmi:type="uml:Property" xmi:id="E1" rogue="1"/></packagedElement>`)),
  c("uml.gen", "model", "generalization", pkg(`<generalization xmi:type="uml:Generalization" xmi:id="G1" general="C1"/>`), pkg(`<generalization xmi:type="uml:Generalization" xmi:id="G1" rogue="1"/>`)),
  c("uml.lit", "model", "ownedLiteral", doc(`<packagedElement xmi:type="uml:Enumeration" xmi:id="E1"><ownedLiteral xmi:type="uml:EnumerationLiteral" xmi:id="L1" name="V"/></packagedElement>`), doc(`<packagedElement xmi:type="uml:Enumeration" xmi:id="E1"><ownedLiteral xmi:type="uml:EnumerationLiteral" xmi:id="L1" rogue="1"/></packagedElement>`)),
  c("uml.low", "model", "lowerValue", attr(`<lowerValue xmi:type="uml:LiteralInteger" xmi:id="L1" value="1"/>`), attr(`<lowerValue xmi:type="uml:LiteralInteger" xmi:id="L1" rogue="1"/>`)),
  c("uml.up", "model", "upperValue", attr(`<upperValue xmi:type="uml:LiteralUnlimitedNatural" xmi:id="U1" value="1"/>`), attr(`<upperValue xmi:type="uml:LiteralUnlimitedNatural" xmi:id="U1" rogue="1"/>`)),
  c("uml.def", "model", "defaultValue", attr(`<defaultValue xmi:type="uml:LiteralString" xmi:id="D1" value="x"/>`), attr(`<defaultValue xmi:type="uml:LiteralString" xmi:id="D1" rogue="1"/>`)),
  c("uml.mend", "model", "memberEnd", doc(`<packagedElement xmi:type="uml:Association" xmi:id="AS1"><memberEnd xmi:idref="A1"/></packagedElement>`), doc(`<packagedElement xmi:type="uml:Association" xmi:id="AS1"><memberEnd xmi:idref="A1" rogue="1"/></packagedElement>`)),
  c("uml.type", "model", "type", attr(`<type xmi:idref="C1"/>`), attr(`<type xmi:idref="C1" rogue="1"/>`)),
  c("uml.cli", "model", "client", doc(`<packagedElement xmi:type="uml:Realization" xmi:id="R1"><client xmi:idref="C1"/></packagedElement>`), doc(`<packagedElement xmi:type="uml:Realization" xmi:id="R1"><client xmi:idref="C1" rogue="1"/></packagedElement>`)),
  c("uml.sup", "model", "supplier", doc(`<packagedElement xmi:type="uml:Realization" xmi:id="R1"><supplier xmi:idref="C1"/></packagedElement>`), doc(`<packagedElement xmi:type="uml:Realization" xmi:id="R1"><supplier xmi:idref="C1" rogue="1"/></packagedElement>`)),
  c("uml.ann", "model", "annotatedElement", pkg(`<ownedComment xmi:type="uml:Comment" xmi:id="CM1"><annotatedElement xmi:idref="C1"/></ownedComment>`), pkg(`<ownedComment xmi:type="uml:Comment" xmi:id="CM1"><annotatedElement xmi:idref="C1" rogue="1"/></ownedComment>`)),
  c("uml.conel", "model", "constrainedElement", pkg(`<ownedRule xmi:type="uml:Constraint" xmi:id="R1"><constrainedElement xmi:idref="C1"/></ownedRule>`), pkg(`<ownedRule xmi:type="uml:Constraint" xmi:id="R1"><constrainedElement xmi:idref="C1" rogue="1"/></ownedRule>`)),
  c("uml.cmt", "model", "ownedComment", pkg(`<ownedComment xmi:type="uml:Comment" xmi:id="CM1"/>`), pkg(`<ownedComment xmi:type="uml:Comment" xmi:id="CM1">bad</ownedComment>`)),
  c("uml.body", "model", "body", pkg(`<ownedComment xmi:type="uml:Comment" xmi:id="CM1"><body xml:lang="en">Note</body></ownedComment>`), pkg(`<ownedComment xmi:type="uml:Comment" xmi:id="CM1"><body rogue="1">Note</body></ownedComment>`)),
  c("uml.rule", "model", "ownedRule", pkg(`<ownedRule xmi:type="uml:Constraint" xmi:id="R1" name="Rule"/>`), pkg(`<ownedRule xmi:type="uml:Constraint" xmi:id="R1">bad</ownedRule>`)),
  c("uml.spec", "model", "specification", pkg(`<ownedRule xmi:type="uml:Constraint" xmi:id="R1"><specification xmi:type="uml:OpaqueExpression" xmi:id="SP1"/></ownedRule>`), pkg(`<ownedRule xmi:type="uml:Constraint" xmi:id="R1"><specification xmi:type="uml:OpaqueExpression" xmi:id="SP1">bad</specification></ownedRule>`)),
  c("uml.lang", "model", "language", pkg(`<ownedRule xmi:type="uml:Constraint" xmi:id="R1"><specification xmi:type="uml:OpaqueExpression" xmi:id="SP1"><language>OCL</language></specification></ownedRule>`), pkg(`<ownedRule xmi:type="uml:Constraint" xmi:id="R1"><specification xmi:type="uml:OpaqueExpression" xmi:id="SP1"><language rogue="1">OCL</language></specification></ownedRule>`)),
  c("ext.root", "extension", "xmi:Extension", ext(""), doc(`<packagedElement xmi:type="uml:Class" xmi:id="C1"/>`, `<xmi:Extension extender="ea">bad</xmi:Extension>`)),
  c("ext.elems", "extension", "<elements", ext(`<elements/>`), ext(`<elements>bad</elements>`)),
  c("ext.elem", "extension", "<element", ext(`<elements><element xmi:idref="C1"/></elements>`), ext(`<elements><element xmi:idref="C1">bad</element></elements>`)),
  c("ext.conns", "extension", "<connectors", ext(`<connectors/>`), ext(`<connectors>bad</connectors>`)),
  c("ext.conn", "extension", "<connector", ext(`<connectors><connector xmi:idref="AS1"/></connectors>`), ext(`<connectors><connector xmi:idref="AS1">bad</connector></connectors>`)),
  c("ext.src", "extension", "<source", ext(`<connectors><connector xmi:idref="AS1"><source xmi:idref="C1"/></connector></connectors>`), ext(`<connectors><connector xmi:idref="AS1"><source xmi:idref="C1" rogue="1"/></connector></connectors>`)),
  c("ext.tgt", "extension", "<target", ext(`<connectors><connector xmi:idref="AS1"><target xmi:idref="C1"/></connector></connectors>`), ext(`<connectors><connector xmi:idref="AS1"><target xmi:idref="C1" rogue="1"/></connector></connectors>`)),
  c("ext.diags", "extension", "<diagrams", ext(`<diagrams/>`), ext(`<diagrams>bad</diagrams>`)),
  c("ext.diag", "extension", "<diagram", ext(`<diagrams><diagram xmi:id="D1" name="V"/></diagrams>`), ext(`<diagrams><diagram xmi:id="D1">bad</diagram></diagrams>`)),
  c("ext.props", "extension", "<properties", ext(`<elements><element xmi:idref="C1"><properties alias="A"/></element></elements>`), ext(`<elements><element xmi:idref="C1"><properties alias="A">bad</properties></element></elements>`)),
  c("ext.notes", "extension", "<notes", ext(`<elements><element xmi:idref="C1"><notes xml:lang="en">Note</notes></element></elements>`), ext(`<elements><element xmi:idref="C1"><notes rogue="1">Note</notes></element></elements>`)),
  c("ext.docm", "extension", "<documentation", ext(`<elements><element xmi:idref="C1"><documentation xml:lang="en">Doc</documentation></element></elements>`), ext(`<elements><element xmi:idref="C1"><documentation rogue="1">Doc</documentation></element></elements>`)),
  c("ext.tags", "extension", "<tags", ext(`<elements><element xmi:idref="C1"><tags/></element></elements>`), ext(`<elements><element xmi:idref="C1"><tags>bad</tags></element></elements>`)),
  c("ext.tag", "extension", "<tag", ext(`<elements><element xmi:idref="C1"><tags><tag xmi:id="T1" name="k" value="v"/></tags></element></elements>`), ext(`<elements><element xmi:idref="C1"><tags><tag xmi:id="T1" name="k" value="v">bad</tag></tags></element></elements>`)),
  c("ext.docs", "extension", "<documents", ext(`<elements><element xmi:idref="C1"><documents/></element></elements>`), ext(`<elements><element xmi:idref="C1"><documents>bad</documents></element></elements>`)),
  c("ext.doc", "extension", "<document", ext(`<elements><element xmi:idref="C1"><documents><document title="T" reference="https://example.org/d"/></documents></element></elements>`), ext(`<elements><element xmi:idref="C1"><documents><document title="T" reference="https://example.org/d">bad</document></documents></element></elements>`)),
  c("ext.cons", "extension", "<constraints", ext(`<elements><element xmi:idref="C1"><constraints/></element></elements>`), ext(`<elements><element xmi:idref="C1"><constraints>bad</constraints></element></elements>`)),
  c("ext.con", "extension", "<constraint", ext(`<elements><element xmi:idref="C1"><constraints><constraint kind="requirement" text="Ok"/></constraints></element></elements>`), ext(`<elements><element xmi:idref="C1"><constraints><constraint kind="requirement" text="Ok">bad</constraint></constraints></element></elements>`)),
];

export const EXPECTED_METADATA_ROW_IDS: readonly string[] = [
  "notes", "alias", "stereotype", "status", "lifecycle", "keywords",
  "definition-typed-property", "untyped-property", "document", "constraint", "extension-identifiers", "unknown-metadata",
];
export const EXPECTED_TEXT_CONSTRUCT_IDS: readonly string[] = ["uml.body", "uml.lang", "ext.notes", "ext.docm"];
export const EXPECTED_EXTRACTION_KEYS: readonly string[] = [
  "element@xmi:idref", "element@xmi:id", "element@subject",
  "connector@xmi:idref", "connector@xmi:id", "source@xmi:idref", "target@xmi:idref",
  "diagram@xmi:id", "tag@xmi:id", "tag@modelElement",
];
