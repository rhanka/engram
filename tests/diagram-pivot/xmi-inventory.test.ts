import { describe, expect, it } from "vitest";
import { openDocumentExtensions } from "../../src/diagram-pivot/sparx-ext.js";
import { admitXmi } from "../../src/diagram-pivot/xmi/xmi-admit.js";
import {
  XMI_ADMITTED_CONSTRUCTS,
  XMI_EXTRACTION_POINTS,
  XMI_INVENTORY_PINS,
  XMI_METADATA_ROWS,
  XMI_PINNED_UML_NS,
  XMI_PINNED_UML_VERSION,
  XMI_PINNED_XMI_NS,
  XMI_PINNED_XMI_VERSION,
  verifyXmiInventoryPins,
} from "../../src/diagram-pivot/xmi/xmi-inventory.js";
import {
  EXPECTED_EXTRACTION_KEYS,
  EXPECTED_METADATA_ROW_IDS,
  EXPECTED_TEXT_CONSTRUCT_IDS,
  XMI_CONSTRUCT_CASES,
} from "./xmi-inventory-cases.js";
import { namesOf, preserved, shapeOf } from "./xmi-sh3-preserve.js";

const enc = new TextEncoder();
const FULL_SUBSET_WITNESS = enc.encode(
  `<xmi:XMI xmlns:xmi="${XMI_PINNED_XMI_NS}" xmlns:uml="${XMI_PINNED_UML_NS}" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmi:version="2.5.1" xsi:schemaLocation="${XMI_PINNED_XMI_NS} XMI.xsd">` +
  `<xmi:Documentation exporter="SparxEA" exporterVersion="16.1" exporterID="ea-16"/>` +
  `<uml:Model xmi:type="uml:Model" xmi:id="M1" name="Root" visibility="public">` +
  `<packagedElement xmi:type="uml:Package" xmi:id="P1" name="Pkg">` +
  `<packagedElement xmi:type="uml:Class" xmi:id="C1" name="Order" isAbstract="false">` +
  `<ownedAttribute xmi:type="uml:Property" xmi:id="A1" name="id" isID="true" isUnique="true" isDerived="false" isReadOnly="false">` +
  `<type xmi:idref="DT1"/><lowerValue xmi:type="uml:LiteralInteger" xmi:id="L1" value="1"/>` +
  `<upperValue xmi:type="uml:LiteralUnlimitedNatural" xmi:id="U1" value="1"/>` +
  `<defaultValue xmi:type="uml:LiteralString" xmi:id="DV1" value="0"/></ownedAttribute>` +
  `<generalization xmi:type="uml:Generalization" xmi:id="G1" general="C2"/>` +
  `<ownedComment xmi:type="uml:Comment" xmi:id="CM1"><body xml:lang="en">Order note</body><annotatedElement xmi:idref="C1"/></ownedComment>` +
  `<ownedRule xmi:type="uml:Constraint" xmi:id="R1" name="NonEmpty" kind="constraint"><specification xmi:type="uml:OpaqueExpression" xmi:id="SP1"><language>OCL</language><body>self.id &lt;&gt; null</body></specification><constrainedElement xmi:idref="C1"/></ownedRule>` +
  `</packagedElement>` +
  `<packagedElement xmi:type="uml:DataType" xmi:id="DT1" name="String"/>` +
  `<packagedElement xmi:type="uml:Enumeration" xmi:id="EN1" name="Kind"><ownedLiteral xmi:type="uml:EnumerationLiteral" xmi:id="EL1" name="Primary"/></packagedElement>` +
  `<packagedElement xmi:type="uml:Component" xmi:id="C2" name="App"/>` +
  `<packagedElement xmi:type="uml:Association" xmi:id="AS1" name="owns"><memberEnd xmi:idref="AE1"/><ownedEnd xmi:type="uml:Property" xmi:id="AE1" type="C1" aggregation="none" isNavigable="true"/></packagedElement>` +
  `<packagedElement xmi:type="uml:Realization" xmi:id="REL1" client="C2" supplier="C1"><client xmi:idref="C2"/><supplier xmi:idref="C1"/></packagedElement>` +
  `</packagedElement></uml:Model>` +
  `<xmi:Extension extender="ea" extenderID="ea-1">` +
  `<elements><element xmi:idref="C1" name="Order" scope="public"><properties alias="OrderEntity" stereotype="ArchiMate_ApplicationComponent" status="active" version="1.0" phase="1" author="alice" created="2026-01-01" modified="2026-01-02" keywords="core,erd"/><notes xml:lang="en">Ext note</notes><documentation value="Doc" xml:lang="fr"/><tags><tag xmi:id="T1" name="owner" value="team-a" definitionRef="def:owner" valueKind="string" modelElement="C1" xml:lang="en"/></tags><documents><document title="Spec" reference="https://example.org/spec"/></documents><constraints><constraint kind="requirement" text="Must persist"/></constraints></element></elements>` +
  `<connectors><connector xmi:idref="AS1" name="owns"><source xmi:idref="C1"/><target xmi:idref="C2"/><properties ea_type="Association" direction="Source -&gt; Destination" alias="ownsRel"/></connector></connectors>` +
  `<diagrams><diagram xmi:id="D1" name="Main" type="Logical"><properties alias="MainView" status="approved"/><elements><element subject="C1" geometry="Left=10;Top=20;Right=110;Bottom=70;" seqno="1" style="DUID=1;"/></elements></diagram></diagrams>` +
  `</xmi:Extension></xmi:XMI>`,
);

describe("Sparx XMI admitted-subset inventory (M2 / §3.2)", () => {
  it("freezes real pinned versions and non-placeholder digests with zero uncovered constructs", () => {
    expect(XMI_INVENTORY_PINS.xmiVersion).toBe(XMI_PINNED_XMI_VERSION);
    expect(XMI_INVENTORY_PINS.umlVersion).toBe(XMI_PINNED_UML_VERSION);
    expect(XMI_INVENTORY_PINS.xmiNamespace).toBe(XMI_PINNED_XMI_NS);
    expect(XMI_INVENTORY_PINS.umlNamespace).toBe(XMI_PINNED_UML_NS);
    expect(XMI_INVENTORY_PINS.descriptorDigest).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(XMI_INVENTORY_PINS.inventoryDigest).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(verifyXmiInventoryPins()).toEqual({ status: "ok" });
    const uncovered = XMI_ADMITTED_CONSTRUCTS.filter((c) => !["project", "extension", "metadata"].includes(c.handling) || c.target.trim() === "");
    expect(uncovered).toHaveLength(0);
    expect(XMI_ADMITTED_CONSTRUCTS.length).toBeGreaterThanOrEqual(25);
    expect(XMI_METADATA_ROWS.length).toBeGreaterThanOrEqual(12);
    expect(XMI_EXTRACTION_POINTS.length).toBeGreaterThanOrEqual(8);
  });

  it("admits a witness covering every construct in the admitted subset with zero refused", () => {
    const res = admitXmi(FULL_SUBSET_WITNESS);
    expect(res.status).toBe("ok");
  });

  it("fails on empty, placeholder, wrong-version, or mismatched/stale pins", () => {
    const badPins = [
      { ...XMI_INVENTORY_PINS, xmiVersion: "" },
      { ...XMI_INVENTORY_PINS, umlVersion: "" },
      { ...XMI_INVENTORY_PINS, xmiVersion: "2.1" },
      { ...XMI_INVENTORY_PINS, umlVersion: "2.4.1" },
      { ...XMI_INVENTORY_PINS, descriptorDigest: "" },
      { ...XMI_INVENTORY_PINS, inventoryDigest: "" },
      { ...XMI_INVENTORY_PINS, descriptorDigest: "placeholder" },
      { ...XMI_INVENTORY_PINS, inventoryDigest: "TBD" },
      { ...XMI_INVENTORY_PINS, descriptorDigest: `sha256:${"0".repeat(64)}` },
      { ...XMI_INVENTORY_PINS, inventoryDigest: `sha256:${"a".repeat(64)}` },
      { ...XMI_INVENTORY_PINS, descriptorDigest: `sha256:${"f".repeat(63)}0` },
      { ...XMI_INVENTORY_PINS, inventoryDigest: `sha256:${"f".repeat(63)}0` },
    ];
    for (const pins of badPins) {
      expect(verifyXmiInventoryPins(pins).status).toBe("refused");
      expect(admitXmi(FULL_SUBSET_WITNESS, { pins }).status).toBe("refused");
    }
    const mutated = XMI_ADMITTED_CONSTRUCTS.slice(0, -1);
    expect(verifyXmiInventoryPins(XMI_INVENTORY_PINS, mutated).status).toBe("refused");
  });

  it("r1_proves exact 1-to-1 per-construct coverage, negative discrimination, and SH3 preservation", () => {
    expect(XMI_CONSTRUCT_CASES.map((c) => c.id)).toEqual(XMI_ADMITTED_CONSTRUCTS.map((c) => c.id));
    expect(XMI_METADATA_ROWS.map((r) => r.id)).toEqual(EXPECTED_METADATA_ROW_IDS);
    expect(XMI_EXTRACTION_POINTS.map((p) => `${p.element}@${p.attribute}`)).toEqual(EXPECTED_EXTRACTION_KEYS);
    expect(XMI_ADMITTED_CONSTRUCTS.filter((c) => c.allowText === true).map((c) => c.id)).toEqual(EXPECTED_TEXT_CONSTRUCT_IDS);

    for (const item of XMI_CONSTRUCT_CASES) {
      const ok = admitXmi(item.witness);
      expect(ok.status, `${item.id} positive`).toBe("ok");
      if (ok.status === "ok" && item.part === "extension") {
        const opened = openDocumentExtensions(ok.holder);
        expect(opened.status, `${item.id} SH3 open`).toBe("ok");
        if (opened.status === "ok") {
          expect(opened.extensions, `${item.id} SH3 single extension`).toHaveLength(1);
          const bytes = opened.extensions[0]!.bytes;
          expect(preserved(bytes, item.witness), `${item.id} SH3 exact preservation`).toBe(true);
          expect(namesOf(shapeOf(bytes)!), `${item.id} SH3 exact element name`).toContain(item.element);
        }
      }
      expect(admitXmi(item.negative).status, `${item.id} negative`).toBe("refused");
      expect(verifyXmiInventoryPins(XMI_INVENTORY_PINS, XMI_ADMITTED_CONSTRUCTS.filter((e) => e.id !== item.id)).status, `${item.id} omit`).toBe("refused");
    }
  });
});
