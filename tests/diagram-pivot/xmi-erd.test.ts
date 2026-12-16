// M4 RED — ERD projection of an admitted XMI 2.5.1 file (plan lot M4):
// packages, classes, attributes, primary/foreign keys, associations, and
// multiplicities at both ends reach the pivot without dropping facts or leaking GUIDs.
import { describe, expect, it } from "vitest";
import { erdKeyId } from "../../src/diagram-pivot/erd-profile.js";
import { admitXmi } from "../../src/diagram-pivot/xmi/xmi-admit.js";
import { projectXmiErd, type XmiErdResult } from "../../src/diagram-pivot/xmi/xmi-map-erd.js";

const XMI = "http://www.omg.org/spec/XMI/20131001";
const UML = "http://www.omg.org/spec/UML/20161101";
const enc = new TextEncoder();

const wrap = (modelBody: string, extBody = ""): Uint8Array => enc.encode(
  `<xmi:XMI xmlns:xmi="${XMI}" xmlns:uml="${UML}" xmi:version="2.5.1">` +
  `<xmi:Documentation exporter="SparxEA" exporterVersion="16.1"/>` +
  `<uml:Model xmi:type="uml:Model" xmi:id="GUID-MODEL" name="Root">${modelBody}</uml:Model>` +
  `${extBody ? `<xmi:Extension extender="ea">${extBody}</xmi:Extension>` : ""}</xmi:XMI>`,
);

const ok = (r: XmiErdResult) => { if (r.status !== "ok") throw new Error(`refused: ${JSON.stringify(r.diagnostics)}`); return r; };
const mult = (low: string, up: string, id: string) =>
  `<lowerValue xmi:type="uml:LiteralInteger" xmi:id="${id}L" value="${low}"/>` +
  `<upperValue xmi:type="uml:LiteralUnlimitedNatural" xmi:id="${id}U" value="${up}"/>`;

const MODEL =
  `<packagedElement xmi:type="uml:DataType" xmi:id="GUID-INT" name="integer"/>` +
  `<packagedElement xmi:type="uml:DataType" xmi:id="GUID-STR" name="varchar(120)"/>` +
  `<packagedElement xmi:type="uml:Package" xmi:id="GUID-PKG" name="Sales">` +
  `<packagedElement xmi:type="uml:Class" xmi:id="GUID-CUST" name="Customer">` +
  `<ownedAttribute xmi:type="uml:Property" xmi:id="GUID-C-TENANT" name="tenant_id" isID="true"><type xmi:idref="GUID-INT"/>${mult("1", "1", "M1")}</ownedAttribute>` +
  `<ownedAttribute xmi:type="uml:Property" xmi:id="GUID-C-ID" name="customer_id" isID="true"><type xmi:idref="GUID-INT"/>${mult("1", "1", "M2")}</ownedAttribute>` +
  `<ownedAttribute xmi:type="uml:Property" xmi:id="GUID-C-EMAIL" name="email" isUnique="true"><type xmi:idref="GUID-STR"/>${mult("0", "1", "M3")}</ownedAttribute>` +
  `</packagedElement>` +
  `<packagedElement xmi:type="uml:Class" xmi:id="GUID-ORD" name="Order">` +
  `<ownedAttribute xmi:type="uml:Property" xmi:id="GUID-O-ID" name="order_id" isID="true"><type xmi:idref="GUID-INT"/>${mult("1", "1", "M4")}</ownedAttribute>` +
  `<ownedAttribute xmi:type="uml:Property" xmi:id="GUID-O-TENANT" name="tenant_id"><type xmi:idref="GUID-INT"/>${mult("1", "1", "M5")}</ownedAttribute>` +
  `<ownedAttribute xmi:type="uml:Property" xmi:id="GUID-O-CUST" name="customer_id"><type xmi:idref="GUID-INT"/>${mult("1", "1", "M6")}</ownedAttribute>` +
  `</packagedElement>` +
  `<packagedElement xmi:type="uml:Association" xmi:id="GUID-FK" name="placed_by">` +
  `<memberEnd xmi:idref="GUID-END-ORD"/><memberEnd xmi:idref="GUID-END-CUST"/>` +
  `<ownedEnd xmi:type="uml:Property" xmi:id="GUID-END-ORD" name="orders" type="GUID-ORD" association="GUID-FK">${mult("0", "*", "M7")}</ownedEnd>` +
  `<ownedEnd xmi:type="uml:Property" xmi:id="GUID-END-CUST" name="customer" type="GUID-CUST" association="GUID-FK">${mult("1", "1", "M8")}</ownedEnd>` +
  `<ownedRule xmi:type="uml:Constraint" xmi:id="GUID-FK-RULE" name="fk_order_customer" kind="foreign-key">` +
  `<specification xmi:type="uml:OpaqueExpression" xmi:id="GUID-FK-SPEC"><body>tenant_id,customer_id -> tenant_id,customer_id</body></specification>` +
  `<constrainedElement xmi:idref="GUID-O-TENANT"/><constrainedElement xmi:idref="GUID-C-TENANT"/>` +
  `<constrainedElement xmi:idref="GUID-O-CUST"/><constrainedElement xmi:idref="GUID-C-ID"/>` +
  `</ownedRule></packagedElement></packagedElement>`;

const EXT =
  `<elements><element xmi:idref="GUID-CUST" name="Customer"><properties alias="Client"/><tags><tag name="owner" value="billing"/></tags></element></elements>` +
  `<connectors><connector xmi:idref="GUID-FK" name="placed_by"><properties stereotype="FK" alias="order customer"/></connector></connectors>`;

describe("Sparx XMI ERD projection (M4)", () => {
  it("projects packages, classes, and attributes with resolved datatypes and nullability", () => {
    const res = ok(projectXmiErd(admitXmi(wrap(MODEL, EXT))));
    expect(res.profile).toBe("erd-ie@1");
    expect(res.fidelity).toBe("none");
    const pkg = res.elements.find((e) => e.type === "package");
    const cust = res.elements.find((e) => e.name === "Customer");
    const ord = res.elements.find((e) => e.name === "Order");
    expect(pkg?.name).toBe("Sales");
    expect(cust?.type).toBe("entity");
    expect(cust?.owner).toBe(pkg?.entity);
    expect(ord?.owner).toBe(pkg?.entity);
    expect(cust?.parts.map((p) => [p.name, p.attributes.datatype, p.attributes.nullable])).toEqual([
      ["tenant_id", "integer", false],
      ["customer_id", "integer", false],
      ["email", "varchar(120)", true],
    ]);
    expect(JSON.stringify(res)).not.toContain("GUID-");
  });

  it("projects primary, unique, and composite foreign keys and multiplicities at both ends", () => {
    const admit = admitXmi(wrap(MODEL, EXT));
    expect(admit.status).toBe("ok");
    const res = ok(projectXmiErd(admit));
    const cust = res.elements.find((e) => e.name === "Customer")!;
    const ord = res.elements.find((e) => e.name === "Order")!;
    const [cTenant, cId, cEmail] = cust.parts;
    const [, oTenant, oCust] = ord.parts;
    const custKeys = cust.attributes.keys as { id: string; columns: string[]; primary: boolean }[];
    expect(custKeys).toEqual([
      { id: erdKeyId(cust.entity, [cTenant!.id, cId!.id]), key: "pk", columns: [cTenant!.id, cId!.id], primary: true },
      { id: erdKeyId(cust.entity, [cEmail!.id]), key: `uk-${cEmail!.id}`, columns: [cEmail!.id], primary: false },
    ]);
    expect(res.relations).toHaveLength(1);
    const fk = res.relations[0]!;
    expect(fk.type).toBe("foreign-key");
    expect(fk.owner).toBe(cust.owner);
    expect(fk.attributes.targetKey).toBe(custKeys[0]!.id);
    expect(fk.attributes.pairs).toEqual([[oTenant!.id, cTenant!.id], [oCust!.id, cId!.id]]);
    expect(fk.ends).toEqual([
      { role: "source", entity: ord.entity, multiplicity: "0..*", roleName: "orders" },
      { role: "target", entity: cust.entity, multiplicity: "1", roleName: "customer" },
    ]);
    if (admit.status === "ok") {
      expect(fk.relation).toBe(admit.bound.find((b) => b.sourceId === "GUID-FK")?.pivotKey);
    }
  });

  it("supports plain associations with memberEnd ownedAttributes and metadata strict mode", () => {
    const bytes = wrap(
      `<packagedElement xmi:type="uml:DataType" xmi:id="GUID-INT" name="integer"/>` +
      `<packagedElement xmi:type="uml:Class" xmi:id="GUID-A" name="Author">` +
      `<ownedAttribute xmi:type="uml:Property" xmi:id="GUID-A-ID" name="id" isID="true"><type xmi:idref="GUID-INT"/></ownedAttribute>` +
      `<ownedAttribute xmi:type="uml:Property" xmi:id="GUID-A-BOOKS" name="books" type="GUID-B" association="GUID-AS">${mult("1", "*", "M1")}</ownedAttribute></packagedElement>` +
      `<packagedElement xmi:type="uml:Class" xmi:id="GUID-B" name="Book">` +
      `<ownedAttribute xmi:type="uml:Property" xmi:id="GUID-B-ID" name="id" isID="true"><type xmi:idref="GUID-INT"/></ownedAttribute></packagedElement>` +
      `<packagedElement xmi:type="uml:Association" xmi:id="GUID-AS" name="writes"><memberEnd xmi:idref="GUID-A-BOOKS"/><memberEnd xmi:idref="GUID-AS-A"/>` +
      `<ownedEnd xmi:type="uml:Property" xmi:id="GUID-AS-A" name="author" type="GUID-A" association="GUID-AS">${mult("1", "2", "M2")}</ownedEnd></packagedElement>`,
      `<elements><element xmi:idref="GUID-A"><tags><tag name="secret" value="x"/></tags></element></elements>`,
    );
    const res = ok(projectXmiErd(admitXmi(bytes)));
    expect(res.elements[0]!.parts.map((p) => p.name)).toEqual(["id"]);
    expect(res.relations[0]?.type).toBe("association");
    expect(res.relations[0]?.ends.map((e) => [e.multiplicity, e.roleName])).toEqual([["1..*", "books"], ["1..2", "author"]]);
    const strict = projectXmiErd(admitXmi(bytes), { strict: true, mappedTagKeys: [] });
    expect(strict.status).toBe("refused");
  });

  it("refuses malformed inputs, reversed multiplicities, dangling refs, and wrong FK arity without throwing", () => {
    expect(projectXmiErd(null as never).status).toBe("refused");
    expect(projectXmiErd({ status: "ok", root: null } as never).status).toBe("refused");
    const badMult = wrap(
      `<packagedElement xmi:type="uml:Class" xmi:id="A" name="A"/><packagedElement xmi:type="uml:Class" xmi:id="B" name="B"/>` +
      `<packagedElement xmi:type="uml:Association" xmi:id="R"><memberEnd xmi:idref="E1"/><memberEnd xmi:idref="E2"/>` +
      `<ownedEnd xmi:type="uml:Property" xmi:id="E1" type="A">${mult("3", "1", "M1")}</ownedEnd>` +
      `<ownedEnd xmi:type="uml:Property" xmi:id="E2" type="B">${mult("1", "1", "M2")}</ownedEnd></packagedElement>`,
    );
    expect(projectXmiErd(admitXmi(badMult)).status).toBe("refused");
    const badType = wrap(`<packagedElement xmi:type="uml:Class" xmi:id="A" name="A"><ownedAttribute xmi:type="uml:Property" xmi:id="P1" name="x"><type xmi:idref="MISSING"/></ownedAttribute></packagedElement>`);
    expect(projectXmiErd(admitXmi(badType)).status).toBe("refused");
    const nonErd = wrap(`<packagedElement xmi:type="uml:Actor" xmi:id="AC1" name="User"/>`);
    const nonErdRes = projectXmiErd(admitXmi(nonErd));
    expect(nonErdRes.status).toBe("refused");
    if (nonErdRes.status === "refused") expect(nonErdRes.diagnostics[0]?.code).toBe("graph-codec-out-of-scope");
    const badArity = wrap(
      `<packagedElement xmi:type="uml:Class" xmi:id="A" name="A"><ownedAttribute xmi:type="uml:Property" xmi:id="A1" name="k1" isID="true"/><ownedAttribute xmi:type="uml:Property" xmi:id="A2" name="k2" isID="true"/></packagedElement>` +
      `<packagedElement xmi:type="uml:Class" xmi:id="B" name="B"><ownedAttribute xmi:type="uml:Property" xmi:id="B1" name="fk1"/></packagedElement>` +
      `<packagedElement xmi:type="uml:Association" xmi:id="R"><memberEnd xmi:idref="E1"/><memberEnd xmi:idref="E2"/>` +
      `<ownedEnd xmi:type="uml:Property" xmi:id="E1" type="B"/><ownedEnd xmi:type="uml:Property" xmi:id="E2" type="A"/>` +
      `<ownedRule xmi:type="uml:Constraint" xmi:id="K1" kind="foreign-key"><constrainedElement xmi:idref="B1"/><constrainedElement xmi:idref="A1"/></ownedRule></packagedElement>`,
    );
    expect(projectXmiErd(admitXmi(badArity)).status).toBe("refused");
  });
});
