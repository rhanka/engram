// engram.sparx-bridge/0.1 — pure XMI coverage witnesses (lot M6 helper):
// one synthetic witness file per claimed ontology row and profile, mirrored
// under tests/diagram-pivot/fixtures/xmi/<profile>/coverage/rNN/model.xmi.
import type { XmiGateProfile } from "./xmi-gate-types.js";
import { box, cls, conn, dep, diagram, ext, part, route, sheet, wrap } from "./xmi-gate-xml-builders.js";

const P = "tests/diagram-pivot/fixtures/xmi";

function archiR05(): Uint8Array {
  const model = cls("GUID-ZONE", "Zone") + cls("GUID-HOST", "Host") + cls("GUID-KERNEL", "Kernel") +
    dep("GUID-AGG", "GUID-ZONE", "GUID-HOST") + dep("GUID-COMP", "GUID-HOST", "GUID-KERNEL");
  const sheets = sheet("GUID-ZONE", "Zone", "ArchiMate_Grouping") + sheet("GUID-HOST", "Host", "ArchiMate_Node") +
    sheet("GUID-KERNEL", "Kernel", "ArchiMate_SystemSoftware");
  const conns = conn("GUID-AGG", "GUID-ZONE", "GUID-HOST", "ArchiMate_Aggregation") +
    conn("GUID-COMP", "GUID-HOST", "GUID-KERNEL", "ArchiMate_Composition");
  const items = box("GUID-ZONE", 0, 0, 240, 160) + box("GUID-HOST", 20, 20, 200, 130) +
    box("GUID-KERNEL", 40, 40, 160, 100) + route("GUID-AGG") + route("GUID-COMP");
  return wrap(model, ext(`<elements>${sheets}</elements><connectors>${conns}</connectors>` +
    `<diagrams>${diagram("GUID-D1", "Nesting View", "ArchiMate", items)}</diagrams>`));
}

function archiR06(): Uint8Array {
  const model = cls("GUID-ACTOR", "Customer") + cls("GUID-SERVICE", "Onboarding") +
    dep("GUID-REQ", "GUID-ACTOR", "GUID-SERVICE");
  const docA = `<documentation value="Primary actor label slot" xml:lang="en"/>`;
  const docS = `<documentation value="Service description slot" xml:lang="en"/>`;
  const sheets = sheet("GUID-ACTOR", "Customer", "ArchiMate_BusinessActor", docA, ` alias="Customer alias"`) +
    sheet("GUID-SERVICE", "Onboarding", "ArchiMate_BusinessService", docS);
  const relDoc = `<documentation value="Relation label note" xml:lang="en"/>`;
  const conns = conn("GUID-REQ", "GUID-ACTOR", "GUID-SERVICE", "ArchiMate_Serving", relDoc, ` alias="request alias"`);
  const items = box("GUID-ACTOR", 10, 10, 130, 60) + box("GUID-SERVICE", 180, 10, 300, 60) + route("GUID-REQ");
  return wrap(model, ext(`<elements>${sheets}</elements><connectors>${conns}</connectors>` +
    `<diagrams>${diagram("GUID-D1", "Labels View", "Business", items)}</diagrams>`));
}

function archiR11(): Uint8Array {
  const model = cls("GUID-LEDGER", "Ledger") + cls("GUID-RECORD", "Record") +
    dep("GUID-ACCESS", "GUID-LEDGER", "GUID-RECORD");
  const sheets = sheet("GUID-LEDGER", "Ledger", "ArchiMate_ApplicationComponent") +
    sheet("GUID-RECORD", "Record", "ArchiMate_BusinessObject");
  const conns = conn("GUID-ACCESS", "GUID-LEDGER", "GUID-RECORD", "ArchiMate_Access");
  const items = box("GUID-LEDGER", 10, 20, 110, 60) + box("GUID-RECORD", 160, 20, 260, 60) + route("GUID-ACCESS");
  return wrap(model, ext(`<elements>${sheets}</elements><connectors>${conns}</connectors>` +
    `<diagrams>${diagram("GUID-D1", "Identity View", "Application", items)}</diagrams>`));
}

function archiR14(): Uint8Array {
  const model = cls("GUID-OPERATOR", "Operator") + cls("GUID-PORTAL", "Portal") + cls("GUID-CLUSTER", "Cluster") +
    dep("GUID-S1", "GUID-PORTAL", "GUID-OPERATOR") + dep("GUID-S2", "GUID-CLUSTER", "GUID-PORTAL");
  const sheets = sheet("GUID-OPERATOR", "Operator", "ArchiMate_BusinessActor") +
    sheet("GUID-PORTAL", "Portal", "ArchiMate_ApplicationComponent") + sheet("GUID-CLUSTER", "Cluster", "ArchiMate_Node");
  const conns = conn("GUID-S1", "GUID-PORTAL", "GUID-OPERATOR", "ArchiMate_Serving") +
    conn("GUID-S2", "GUID-CLUSTER", "GUID-PORTAL", "ArchiMate_Serving");
  const dA = diagram("GUID-DA", "Application View", "Application",
    box("GUID-OPERATOR", 10, 10, 110, 50) + box("GUID-PORTAL", 150, 10, 250, 50) + route("GUID-S1"));
  const dT = diagram("GUID-DT", "Technology View", "Technology",
    box("GUID-PORTAL", 10, 10, 110, 50) + box("GUID-CLUSTER", 150, 10, 250, 50) + route("GUID-S2"));
  return wrap(model, ext(`<elements>${sheets}</elements><connectors>${conns}</connectors><diagrams>${dA}${dT}</diagrams>`));
}

function archiR27(): Uint8Array {
  const model = cls("GUID-AUTHOR", "Author") + cls("GUID-ARTIFACT", "Artifact") +
    dep("GUID-ASSOC", "GUID-AUTHOR", "GUID-ARTIFACT");
  const sheets = sheet("GUID-AUTHOR", "Author", "ArchiMate_BusinessActor") +
    sheet("GUID-ARTIFACT", "Artifact", "ArchiMate_BusinessObject");
  const conns = conn("GUID-ASSOC", "GUID-AUTHOR", "GUID-ARTIFACT", "ArchiMate_Association");
  const items = box("GUID-AUTHOR", 10, 10, 110, 50) + box("GUID-ARTIFACT", 160, 10, 260, 50) + route("GUID-ASSOC");
  return wrap(model, ext(`<elements>${sheets}</elements><connectors>${conns}</connectors>` +
    `<diagrams>${diagram("GUID-D1", "Canonical View", "Business", items)}</diagrams>`));
}

// ERD witnesses declare their datatypes first, as the writer emits them, so a
// stateless re-read keeps the same positional pivot keys; the R11 witness
// carries datatype-typed parts, which round-trip through datatypeRef and its
// bindings.
const plainAssoc = (id: string, e1: string, e2: string, srcType: string, tgtType: string, name: string): string =>
  `<packagedElement xmi:type="uml:Association" xmi:id="${id}" name="${name}">` +
  `<memberEnd xmi:idref="${e1}"/><memberEnd xmi:idref="${e2}"/>` +
  `<ownedEnd xmi:type="uml:Property" xmi:id="${e1}" name="orders" type="${srcType}" association="${id}"/>` +
  `<ownedEnd xmi:type="uml:Property" xmi:id="${e2}" name="customer" type="${tgtType}" association="${id}"/></packagedElement>`;

function erdR06(): Uint8Array {
  const cust = cls("GUID-CUST", "Customer", part("GUID-C-ID", "customer_id", "", "1", "1", "M1", ` isID="true"`));
  const ord = cls("GUID-ORD", "Order", part("GUID-O-ID", "order_id", "", "1", "1", "M2", ` isID="true"`));
  const model = cust + ord + plainAssoc("GUID-ASSOC", "GUID-E1", "GUID-E2", "GUID-ORD", "GUID-CUST", "places");
  const docC = `<documentation value="Customer master record" xml:lang="en"/><tags><tag name="owner" value="billing"/></tags>`;
  const sheets = sheet("GUID-CUST", "Customer", "", docC, ` alias="Client"`) + sheet("GUID-ORD", "Order", "", "", ` alias="Orders"`);
  const relDoc = `<documentation value="Places relation note" xml:lang="en"/>`;
  const conns = conn("GUID-ASSOC", "GUID-ORD", "GUID-CUST", "", relDoc, ` alias="order customer"`, "places");
  const items = box("GUID-CUST", 10, 20, 130, 90) + box("GUID-ORD", 240, 20, 360, 90) + route("GUID-ASSOC");
  return wrap(model, ext(`<elements>${sheets}</elements><connectors>${conns}</connectors>` +
    `<diagrams>${diagram("GUID-D1", "Logical Model", "Logical", items)}</diagrams>`));
}

const plainSheets = `<elements><element xmi:idref="GUID-CUST" name="Customer"/><element xmi:idref="GUID-ORD" name="Order"/></elements>` +
  `<connectors><connector xmi:idref="GUID-ASSOC" name="places"><source xmi:idref="GUID-ORD"/><target xmi:idref="GUID-CUST"/></connector></connectors>`;

function erdR11(): Uint8Array {
  const dts = `<packagedElement xmi:type="uml:DataType" xmi:id="GUID-INT" name="integer"/>` +
    `<packagedElement xmi:type="uml:DataType" xmi:id="GUID-STR" name="varchar(120)"/>`;
  const cust = cls("GUID-CUST", "Customer",
    part("GUID-C-ID", "customer_id", "GUID-INT", "1", "1", "M1", ` isID="true"`) +
    part("GUID-C-EMAIL", "email", "GUID-STR", "0", "1", "M2", ` isUnique="true"`));
  const ord = cls("GUID-ORD", "Order", part("GUID-O-ID", "order_id", "GUID-INT", "1", "1", "M3", ` isID="true"`));
  const model = dts + cust + ord + plainAssoc("GUID-ASSOC", "GUID-E1", "GUID-E2", "GUID-ORD", "GUID-CUST", "places");
  const items = box("GUID-CUST", 10, 20, 130, 90) + box("GUID-ORD", 240, 20, 360, 90) + route("GUID-ASSOC");
  return wrap(model, ext(`${plainSheets}<diagrams>${diagram("GUID-D1", "Identity Model", "Logical", items)}</diagrams>`));
}

function erdR14(): Uint8Array {
  const cust = cls("GUID-CUST", "Customer", part("GUID-C-ID", "customer_id", "", "1", "1", "M1", ` isID="true"`));
  const ord = cls("GUID-ORD", "Order", part("GUID-O-ID", "order_id", "", "1", "1", "M2", ` isID="true"`));
  const model = cust + ord + plainAssoc("GUID-ASSOC", "GUID-E1", "GUID-E2", "GUID-ORD", "GUID-CUST", "places");
  const d1 = diagram("GUID-D1", "Logical Model", "Logical",
    box("GUID-CUST", 10, 20, 130, 90) + box("GUID-ORD", 240, 20, 360, 90) + route("GUID-ASSOC"));
  const d2 = diagram("GUID-D2", "Physical Model", "ERD", box("GUID-CUST", 0, 0, 120, 70));
  return wrap(model, ext(`${plainSheets}<diagrams>${d1}${d2}</diagrams>`));
}

function erdR27(): Uint8Array {
  const cust = cls("GUID-CUST", "Customer", part("GUID-C-ID", "customer_id", "", "1", "1", "M1", ` isID="true"`));
  const ord = cls("GUID-ORD", "Order", part("GUID-O-ID", "order_id", "", "1", "1", "M2", ` isID="true"`));
  const model = cust + ord + plainAssoc("GUID-ASSOC", "GUID-E1", "GUID-E2", "GUID-ORD", "GUID-CUST", "places");
  const items = box("GUID-CUST", 10, 20, 130, 90) + box("GUID-ORD", 240, 20, 360, 90) + route("GUID-ASSOC");
  return wrap(model, ext(`${plainSheets}<diagrams>${diagram("GUID-D1", "Data View", "Logical", items)}</diagrams>`));
}

/** Pure synthetic coverage witnesses matching the fixture files on disk, per profile. */
export function defaultXmiWitnesses(profile: XmiGateProfile): Readonly<Record<string, Uint8Array>> {
  const a = `${P}/archimate/coverage/`, e = `${P}/erd/coverage/`;
  return profile === "archimate" ? Object.freeze({
    [`${a}r05/model.xmi`]: archiR05(), [`${a}r06/model.xmi`]: archiR06(), [`${a}r11/model.xmi`]: archiR11(),
    [`${a}r14/model.xmi`]: archiR14(), [`${a}r27/model.xmi`]: archiR27(),
  }) : Object.freeze({
    [`${e}r06/model.xmi`]: erdR06(), [`${e}r11/model.xmi`]: erdR11(),
    [`${e}r14/model.xmi`]: erdR14(), [`${e}r27/model.xmi`]: erdR27(),
  });
}
