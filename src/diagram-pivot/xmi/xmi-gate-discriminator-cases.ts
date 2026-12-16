// engram.sparx-bridge/0.1 — minimal per-construct XMI discriminator
// documents (lot M6 helper). One targeted admitted document per closed
// inventory entry of xmi-inventory.ts; each executes individually in
// xmi-gate-discriminators.ts and succeeds only on its own observation.
import { XMI_PINNED_UML_NS, XMI_PINNED_XMI_NS } from "./xmi-inventory.js";

const enc = new TextEncoder();
const doc = (modelBody: string, extBody = ""): Uint8Array => enc.encode(
  `<xmi:XMI xmlns:xmi="${XMI_PINNED_XMI_NS}" xmlns:uml="${XMI_PINNED_UML_NS}" xmi:version="2.5.1">` +
  `<xmi:Documentation exporter="SparxEA" exporterVersion="16.1"/>` +
  `<uml:Model xmi:type="uml:Model" xmi:id="M1" name="Root">${modelBody}</uml:Model>${extBody}</xmi:XMI>`);
const xns = `<xmi:Extension extender="ea">`;
const ext = (body: string): Uint8Array => doc(`<packagedElement xmi:type="uml:Class" xmi:id="C1"/>`, `${xns}${body}</xmi:Extension>`);
const extEl = (inner: string): Uint8Array => ext(`<elements><element xmi:idref="C1">${inner}</element></elements>`);
const pkg = (inner: string): Uint8Array => doc(`<packagedElement xmi:type="uml:Class" xmi:id="C1">${inner}</packagedElement>`);
const attr = (inner: string): Uint8Array => pkg(`<ownedAttribute xmi:type="uml:Property" xmi:id="A1">${inner}</ownedAttribute>`);
const assoc = (inner: string): Uint8Array => doc(`<packagedElement xmi:type="uml:Association" xmi:id="AS1">${inner}</packagedElement>`);
const clsE = (id: string, name: string): string => `<packagedElement xmi:type="uml:Class" xmi:id="${id}" name="${name}"/>`;
const completeAssoc = `<packagedElement xmi:type="uml:Association" xmi:id="AS1">` +
  `<memberEnd xmi:idref="E1"/><memberEnd xmi:idref="E2"/>` +
  `<ownedEnd xmi:type="uml:Property" xmi:id="E1" type="C2"/><ownedEnd xmi:type="uml:Property" xmi:id="E2" type="C1"/></packagedElement>`;
const erdHost = (extBody = ""): Uint8Array => doc(`${clsE("C1", "One")}${clsE("C2", "Two")}${completeAssoc}`, extBody);
const archiHost = (): Uint8Array => doc(
  `${clsE("A", "Alpha")}${clsE("B", "Beta")}<packagedElement xmi:type="uml:Dependency" xmi:id="R1"><client xmi:idref="A"/><supplier xmi:idref="B"/></packagedElement>`,
  `${xns}<elements><element xmi:idref="A"><properties stereotype="ArchiMate_ApplicationComponent"/></element>` +
  `<element xmi:idref="B"><properties stereotype="ArchiMate_BusinessObject"/></element></elements>` +
  `<connectors><connector xmi:idref="R1"><source xmi:idref="A"/><target xmi:idref="B"/><properties stereotype="ArchiMate_Flow"/></connector></connectors></xmi:Extension>`);

export interface XmiDiscriminatorCase { readonly id: string; readonly xml: Uint8Array }

/** One minimal targeted discriminator document per admitted inventory entry (40 entries). */
export const XMI_DISCRIMINATOR_CASES: readonly XmiDiscriminatorCase[] = Object.freeze([
  { id: "xmi.root", xml: doc("") },
  { id: "xmi.doc", xml: doc("") },
  { id: "uml.model", xml: doc("") },
  { id: "uml.packaged", xml: pkg("") },
  { id: "uml.attr", xml: attr("") },
  { id: "uml.end", xml: erdHost() },
  { id: "uml.gen", xml: pkg(`<generalization xmi:type="uml:Generalization" xmi:id="G1" general="C1"/>`) },
  { id: "uml.lit", xml: doc(`<packagedElement xmi:type="uml:Enumeration" xmi:id="EN1"><ownedLiteral xmi:type="uml:EnumerationLiteral" xmi:id="L1" name="V"/></packagedElement>`) },
  { id: "uml.low", xml: attr(`<lowerValue xmi:type="uml:LiteralInteger" xmi:id="L1" value="1"/><upperValue xmi:type="uml:LiteralUnlimitedNatural" xmi:id="U1" value="2"/>`) },
  { id: "uml.up", xml: attr(`<lowerValue xmi:type="uml:LiteralInteger" xmi:id="L1" value="0"/><upperValue xmi:type="uml:LiteralUnlimitedNatural" xmi:id="U1" value="1"/>`) },
  { id: "uml.def", xml: attr(`<defaultValue xmi:type="uml:LiteralString" xmi:id="D1" value="x"/>`) },
  { id: "uml.mend", xml: erdHost() },
  { id: "uml.type", xml: doc(`<packagedElement xmi:type="uml:DataType" xmi:id="DT1" name="integer"/><packagedElement xmi:type="uml:Class" xmi:id="C1"><ownedAttribute xmi:type="uml:Property" xmi:id="A1" name="a"><type xmi:idref="DT1"/></ownedAttribute></packagedElement>`) },
  { id: "uml.cli", xml: archiHost() },
  { id: "uml.sup", xml: archiHost() },
  { id: "uml.ann", xml: pkg(`<ownedComment xmi:type="uml:Comment" xmi:id="CM1"><body>Note</body><annotatedElement xmi:idref="C1"/></ownedComment>`) },
  { id: "uml.conel", xml: pkg(`<ownedRule xmi:type="uml:Constraint" xmi:id="R1" name="Rule"><constrainedElement xmi:idref="C1"/></ownedRule>`) },
  { id: "uml.cmt", xml: pkg(`<ownedComment xmi:type="uml:Comment" xmi:id="CM1"><body>Note</body></ownedComment>`) },
  { id: "uml.body", xml: pkg(`<ownedComment xmi:type="uml:Comment" xmi:id="CM1"><body xml:lang="en">Note</body></ownedComment>`) },
  { id: "uml.rule", xml: pkg(`<ownedRule xmi:type="uml:Constraint" xmi:id="R1" name="Rule"><specification xmi:type="uml:OpaqueExpression" xmi:id="SP1"><body>self.ok</body></specification></ownedRule>`) },
  { id: "uml.spec", xml: pkg(`<ownedRule xmi:type="uml:Constraint" xmi:id="R1" name="Rule"><specification xmi:type="uml:OpaqueExpression" xmi:id="SP1"><body>self.ok</body></specification></ownedRule>`) },
  { id: "uml.lang", xml: pkg(`<ownedRule xmi:type="uml:Constraint" xmi:id="R1" name="Rule"><specification xmi:type="uml:OpaqueExpression" xmi:id="SP1"><language>OCL</language><body>self.ok</body></specification></ownedRule>`) },
  { id: "ext.root", xml: ext("") },
  { id: "ext.elems", xml: ext(`<elements/>`) },
  { id: "ext.elem", xml: ext(`<elements><element xmi:idref="C1"/></elements>`) },
  { id: "ext.conns", xml: erdHost(`${xns}<connectors><connector xmi:idref="AS1"><source xmi:idref="C2"/><target xmi:idref="C1"/></connector></connectors></xmi:Extension>`) },
  { id: "ext.conn", xml: erdHost(`${xns}<connectors><connector xmi:idref="AS1"><source xmi:idref="C2"/><target xmi:idref="C1"/></connector></connectors></xmi:Extension>`) },
  { id: "ext.src", xml: erdHost(`${xns}<connectors><connector xmi:idref="AS1"><source xmi:idref="C2"/><target xmi:idref="C1"/></connector></connectors></xmi:Extension>`) },
  { id: "ext.tgt", xml: erdHost(`${xns}<connectors><connector xmi:idref="AS1"><source xmi:idref="C2"/><target xmi:idref="C1"/></connector></connectors></xmi:Extension>`) },
  { id: "ext.diags", xml: erdHost(`${xns}<diagrams><diagram xmi:id="D1" name="V" type="Logical"><elements><element subject="C1" geometry="Left=0;Top=0;Right=10;Bottom=10"/></elements></diagram></diagrams></xmi:Extension>`) },
  { id: "ext.diag", xml: ext(`<diagrams><diagram xmi:id="D1" name="V"/></diagrams>`) },
  { id: "ext.props", xml: extEl(`<properties alias="A"/>`) },
  { id: "ext.notes", xml: extEl(`<notes xml:lang="en">Note</notes>`) },
  { id: "ext.docm", xml: extEl(`<documentation xml:lang="en">Doc</documentation>`) },
  { id: "ext.tags", xml: extEl(`<tags><tag name="k" value="v"/></tags>`) },
  { id: "ext.tag", xml: extEl(`<tags><tag name="k" value="v"/></tags>`) },
  { id: "ext.docs", xml: extEl(`<documents><document title="T" reference="https://example.org/d"/></documents>`) },
  { id: "ext.doc", xml: extEl(`<documents><document title="T" reference="https://example.org/d"/></documents>`) },
  { id: "ext.cons", xml: extEl(`<constraints><constraint kind="requirement" text="Ok"/></constraints>`) },
  { id: "ext.con", xml: extEl(`<constraints><constraint kind="requirement" text="Ok"/></constraints>`) },
]);
