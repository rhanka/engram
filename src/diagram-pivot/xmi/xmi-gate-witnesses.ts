// engram.sparx-bridge/0.1 — pure XMI synthetic gate corpora (lot M6 helper):
// one source file per profile for the G1-G3 gate. The bound ERD variant
// omits datatype-typed parts (see syntheticXmiErdXml). Pure, no I/O.
import { box, cls, conn, dep, diagram, ext, part, route, sheet, wrap } from "./xmi-gate-xml-builders.js";

/** ArchiMate gate corpus: stereotyped elements, tagged values, repeated placement, routed and plain edges. */
export function syntheticXmiArchiXml(): Uint8Array {
  const model = cls("GUID-C1", "Payments") + cls("GUID-C2", "Ledger") + dep("GUID-R1", "GUID-C1", "GUID-C2");
  const c1Inner = `<documentation value="Composant de paiement" xml:lang="fr"/>` +
    `<tags><tag name="owner" value="Core team"/><tag name="revenue" value="12" definitionRef="prop-revenue" valueKind="quantity" xml:lang="fr"/>` +
    `<tag name="revenue" value="13" definitionRef="prop-revenue" valueKind="quantity" xml:lang="fr"/>` +
    `<tag name="revenue" value="14" definitionRef="prop-revenue" valueKind="quantity" xml:lang="en"/></tags>` +
    `<documents><document title="Runbook" reference="https://example.org/runbook"/></documents>` +
    `<constraints><constraint kind="requirement" text="p95 under 50 ms"/></constraints>`;
  const c1Props = ` alias="Payment hub" status="active" version="2.1" phase="build" author="ada" created="2024-01-02" modified="2024-03-04T05:06:07Z" keywords="core,payments"`;
  const d1Items = box("GUID-C1", 10, 20, 110, 70) + box("GUID-C1", 10, 100, 110, 150) + box("GUID-C2", 200, 20, 300, 70) +
    route("GUID-R1", "110:45$160:45$200:45");
  const d1Sheet = `<properties alias="Layer"/><tags><tag name="status" value="landscape"/><tag name="sheet" value="drawn"/></tags>`;
  const d2Items = box("GUID-C1", 0, 0, 50, 30) + box("GUID-C2", 60, 0, 110, 30) + route("GUID-R1");
  const body = `<elements>${sheet("GUID-C1", "Payments", "ArchiMate_ApplicationComponent", c1Inner, c1Props)}` +
    sheet("GUID-C2", "Ledger", "ArchiMate_BusinessObject") + `</elements>` +
    `<connectors>${conn("GUID-R1", "GUID-C1", "GUID-C2", "ArchiMate_Flow", "", ` alias="payment flow"`)}</connectors>` +
    `<diagrams>${diagram("GUID-D1", "Landscape", "ArchiMate", d1Items, d1Sheet)}${diagram("GUID-D2", "Flow View", "ArchiMate", d2Items)}</diagrams>`;
  return wrap(model, ext(body));
}

/** ERD gate corpus: datatypes first, package with two keyed classes, composite FK, repeated placement, routed edge.
 * The bound variant omits datatype-typed parts: the merged writer derives
 * datatype element ids from names and ignores bindings for them, so a bound
 * re-read would see regenerated datatype ids and refuse. */
export function syntheticXmiErdXml(withDatatypes = true): Uint8Array {
  const dtI = withDatatypes ? "GUID-INT" : "", dtS = withDatatypes ? "GUID-STR" : "";
  const cust = cls("GUID-CUST", "Customer",
    part("GUID-C-TENANT", "tenant_id", dtI, "1", "1", "M1", ` isID="true"`) +
    part("GUID-C-ID", "customer_id", dtI, "1", "1", "M2", ` isID="true"`) +
    part("GUID-C-EMAIL", "email", dtS, "0", "1", "M3", ` isUnique="true"`));
  const ord = cls("GUID-ORD", "Order",
    part("GUID-O-ID", "order_id", dtI, "1", "1", "M4", ` isID="true"`) +
    part("GUID-O-TENANT", "tenant_id", dtI, "1", "1", "M5") +
    part("GUID-O-CUST", "customer_id", dtI, "1", "1", "M6"));
  const ends = `<ownedEnd xmi:type="uml:Property" xmi:id="GUID-E1" name="orders" type="GUID-ORD" association="GUID-FK"/>` +
    `<ownedEnd xmi:type="uml:Property" xmi:id="GUID-E2" name="customer" type="GUID-CUST" association="GUID-FK"/>`;
  const rule = `<ownedRule xmi:type="uml:Constraint" xmi:id="GUID-RULE" name="placed_by" kind="foreign-key">` +
    `<constrainedElement xmi:idref="GUID-O-TENANT"/><constrainedElement xmi:idref="GUID-C-TENANT"/>` +
    `<constrainedElement xmi:idref="GUID-O-CUST"/><constrainedElement xmi:idref="GUID-C-ID"/></ownedRule>`;
  const assoc = `<packagedElement xmi:type="uml:Association" xmi:id="GUID-FK" name="placed_by">` +
    `<memberEnd xmi:idref="GUID-E1"/><memberEnd xmi:idref="GUID-E2"/>${ends}${rule}</packagedElement>`;
  const dts = withDatatypes ? `<packagedElement xmi:type="uml:DataType" xmi:id="GUID-INT" name="integer"/>` +
    `<packagedElement xmi:type="uml:DataType" xmi:id="GUID-STR" name="varchar(120)"/>` : "";
  const model = dts + `<packagedElement xmi:type="uml:Package" xmi:id="GUID-PKG" name="Sales">${cust}${ord}${assoc}</packagedElement>`;
  const custSheet = sheet("GUID-CUST", "Customer", "", `<documentation value="Customer master record" xml:lang="en"/>` +
    `<tags><tag name="owner" value="billing"/></tags>`, ` alias="Client"`);
  const ordSheet = sheet("GUID-ORD", "Order", "", "", ` alias="Orders"`);
  const fkConn = conn("GUID-FK", "GUID-ORD", "GUID-CUST", "FK", "", ` alias="order customer"`, "placed_by");
  const items = box("GUID-CUST", 10, 20, 130, 90) + box("GUID-CUST", 10, 140, 130, 210) +
    box("GUID-ORD", 240, 20, 360, 90) + route("GUID-FK", "240:55$185:55$130:55");
  const pkgSheet = `<element xmi:idref="GUID-PKG" name="Sales"/>`;
  const body = `<elements>${pkgSheet}${custSheet}${ordSheet}</elements><connectors>${fkConn}</connectors>` +
    `<diagrams>${diagram("GUID-D1", "Logical Model", "Logical", items)}</diagrams>`;
  return wrap(model, ext(body));
}

