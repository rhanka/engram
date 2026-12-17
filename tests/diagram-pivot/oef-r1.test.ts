// RED r1 (review round 1): independent witnesses for every O2 finding that
// the frozen design lets this lot fix. Expected handling, target and
// preserved value below are literals of this file, never read back from the
// inventory, so a consistently wrong route fails here. Schema-digest
// acquisition and the off-repository reconciliation record stay design
// §3.1 rows (draft standing), asserted only through the pin comparisons.
import { rows, hint } from "./sparx-o6b-witnesses.js";
import { describe, expect, it } from "vitest";
import { admitOef } from "../../src/diagram-pivot/oef/oef-admit.js";
import { OEF_INVENTORY, OEF_INVENTORY_PINS, coverageFaults, inventoryDigestOf, inventoryStanding } from "../../src/diagram-pivot/oef/oef-inventory.js";
import type { OefInventoryPins } from "../../src/diagram-pivot/oef/oef-inventory.js";
import { openDocumentExtensions } from "../../src/diagram-pivot/sparx-ext.js";
import { readXml } from "../../src/diagram-pivot/xml-read.js";

const NS = "http://www.opengroup.org/xsd/archimate/3.0/", XSI = "http://www.w3.org/2001/XMLSchema-instance", EXT = "urn:sparx:ext:sheet", ENC = new TextEncoder();
const doc = (body: string): string => `<model xmlns="${NS}" xmlns:xsi="${XSI}" xmlns:ext="${EXT}" identifier="m1" version="1" xsi:schemaLocation="${hint}">${body}</model>`;
const admit = (body: string, strict = false) => admitOef(ENC.encode(doc(body)), { strict });
const codesOf = (r: { status: string; diagnostics?: readonly { code: string; path?: string }[] }) => r.status === "refused" ? (r.diagnostics ?? []).map((d) => [d.code, d.path ?? ""]) : [];
const ACTOR = `<element identifier="e1" xsi:type="BusinessActor"/>`, SERVING = `<relationship identifier="r1" xsi:type="Serving" source="e1" target="e2"/>`;
const NODE = `<node identifier="o1" elementRef="e1"/>`, CONN = `<connection identifier="c1" relationshipRef="r1" source="o1" target="o2"/>`;
const DEFS = `<propertyDefinitions><propertyDefinition identifier="p1" type="string"><name>alias</name></propertyDefinition></propertyDefinitions>`;
const prop = (key: string) => `<element identifier="e1" xsi:type="BusinessActor"><properties><property key="${key}" value="v"/></properties></element>`;
const DIAGRAM = `<diagram identifier="d1" viewpoint="Application">${NODE}${CONN}</diagram>`;
type Row = readonly [id: string, handling: string, target: string, preserved: string, body: string];
const BASE_ROWS: readonly Row[] = [
  ["oef-model", "projected", "document", "", ""], ["oef-model-identifier", "projected", "document.id", "m1", ""], ["oef-model-version", "typed-property", "document.version", "1", ""], ["oef-name", "projected", "name", "Actor", `<name xml:lang="en">Actor</name>`],
  ["oef-lang", "projected", "text.lang", "en", `<name xml:lang="en">Actor</name>`], ["oef-documentation", "projected", "description", "Note", `<documentation xml:lang="fr">Note</documentation>`], ["oef-properties", "typed-property", "properties", "", `<element identifier="e1" xsi:type="BusinessActor"><properties/></element>`], ["oef-property", "typed-property", "taggedValues", "v", prop("owner")],
  ["oef-property-key", "typed-property", "taggedValues#key", "owner", prop("owner")], ["oef-property-inline", "typed-property", "taggedValues#value", "v", prop("owner")], ["oef-property-ref", "typed-property", "taggedValues#definitionRef", "p1", `${DEFS}<element identifier="e1" xsi:type="BusinessActor"><properties><property propertyDefinitionRef="p1"><value>v</value></property></properties></element>`], ["oef-value", "typed-property", "taggedValues#value", "v", `<element identifier="e1" xsi:type="BusinessActor"><properties><property key="owner"><value>v</value></property></properties></element>`],
  ["oef-property-definitions", "typed-property", "propertyDefinitions", "", DEFS], ["oef-property-definition", "typed-property", "propertyDefinitions", "", DEFS], ["oef-property-definition-id", "typed-property", "taggedValues#definitionRef", "p1", DEFS], ["oef-property-definition-type", "typed-property", "taggedValues#valueKind", "string", DEFS],
  ["oef-element", "projected", "elements", "", ACTOR], ["oef-element-identifier", "projected", "elements#id", "e1", ACTOR], ["oef-element-type", "projected", "elements#type", "BusinessActor", ACTOR], ["oef-relationship", "projected", "relations", "", SERVING],
  ["oef-relationship-identifier", "projected", "relations#id", "r1", SERVING], ["oef-relationship-type", "projected", "relations#type", "Serving", SERVING], ["oef-relationship-source", "projected", "relations#from", "e1", SERVING], ["oef-relationship-target", "projected", "relations#to", "e2", SERVING],
  ["oef-relationship-access", "projected", "relations#accessType", "Read", `<relationship identifier="r2" xsi:type="Access" source="e1" target="e2" accessType="Read"/>`], ["oef-extension", "extension", "document.extensions", EXT, `<ext:sheet ext:row="1"><ext:cell>a</ext:cell></ext:sheet>`], ["oef-elements", "projected", "elements", "", `<elements>${ACTOR}</elements>`], ["oef-relationships", "projected", "relations", "", `<relationships>${SERVING}</relationships>`],
  ["oef-diagrams", "projected", "views", "", `<diagrams><diagram identifier="d1"/></diagrams>`], ["oef-diagram", "projected", "views", "", DIAGRAM], ["oef-diagram-identifier", "projected", "views#id", "d1", DIAGRAM], ["oef-diagram-viewpoint", "projected", "views#viewpoint", "Application", DIAGRAM],
  ["oef-node", "projected", "occurrences", "", `<diagram identifier="d1">${NODE}</diagram>`], ["oef-node-identifier", "projected", "occurrences#occurrence", "o1", `<diagram identifier="d1">${NODE}</diagram>`], ["oef-node-ref", "projected", "occurrences#entity", "e1", `<diagram identifier="d1">${NODE}</diagram>`], ["oef-connection", "projected", "edges", "", `<diagram identifier="d1">${CONN}</diagram>`],
  ["oef-connection-identifier", "projected", "edges#occurrence", "c1", `<diagram identifier="d1">${CONN}</diagram>`], ["oef-connection-ref", "projected", "edges#relation", "r1", `<diagram identifier="d1">${CONN}</diagram>`], ["oef-connection-source", "projected", "edges#from", "o1", `<diagram identifier="d1">${CONN}</diagram>`], ["oef-connection-target", "projected", "edges#to", "o2", `<diagram identifier="d1">${CONN}</diagram>`],
  ["oef-style", "typed-property", "geometry.style", "", `<diagram identifier="d1"><node identifier="o1" elementRef="e1"><style fillColor="#fff"/></node></diagram>`], ["oef-style-fill", "typed-property", "geometry.style.fillColor", "#fff", `<diagram identifier="d1"><node identifier="o1" elementRef="e1"><style fillColor="#fff"/></node></diagram>`], ["oef-bounds", "projected", "placement.box", "", `<diagram identifier="d1"><node identifier="o1" elementRef="e1"><bounds x="1" y="2" width="3" height="4"/></node></diagram>`], ["oef-bounds-x", "projected", "placement.box.x", "1", `<diagram identifier="d1"><node identifier="o1" elementRef="e1"><bounds x="1" y="2" width="3" height="4"/></node></diagram>`],
  ["oef-bounds-y", "projected", "placement.box.y", "2", `<diagram identifier="d1"><node identifier="o1" elementRef="e1"><bounds x="1" y="2" width="3" height="4"/></node></diagram>`], ["oef-bounds-width", "projected", "placement.box.width", "3", `<diagram identifier="d1"><node identifier="o1" elementRef="e1"><bounds x="1" y="2" width="3" height="4"/></node></diagram>`], ["oef-bounds-height", "projected", "placement.box.height", "4", `<diagram identifier="d1"><node identifier="o1" elementRef="e1"><bounds x="1" y="2" width="3" height="4"/></node></diagram>`], ["oef-bendpoint", "projected", "placement.waypoints", "", `<diagram identifier="d1"><connection identifier="c1" relationshipRef="r1" source="o1" target="o2"><bendpoint x="5" y="6"/></connection></diagram>`],
  ["oef-bendpoint-x", "projected", "placement.waypoints.x", "5", `<diagram identifier="d1"><connection identifier="c1" relationshipRef="r1" source="o1" target="o2"><bendpoint x="5" y="6"/></connection></diagram>`], ["oef-bendpoint-y", "projected", "placement.waypoints.y", "6", `<diagram identifier="d1"><connection identifier="c1" relationshipRef="r1" source="o1" target="o2"><bendpoint x="5" y="6"/></connection></diagram>`], ["oef-alias", "projected", "alias", "v", prop("alias")], ["oef-stereotype", "projected", "stereotype", "v", prop("stereotype")],
  ["oef-status", "projected", "status", "active", `<element identifier="e1" xsi:type="BusinessActor"><properties><property key="status" value="active"/></properties></element>`], ["oef-version", "projected", "version", "v", prop("version")], ["oef-phase", "projected", "phase", "v", prop("phase")], ["oef-author", "projected", "author", "v", prop("author")],
  ["oef-created", "projected", "created", "v", prop("created")], ["oef-modified", "projected", "modified", "v", prop("modified")], ["oef-keywords", "projected", "keywords", "v", prop("keyword")], ["oef-documents", "projected", "documents", "v", prop("document")],
  ["oef-constraints", "projected", "constraints", "v", prop("constraint")], ["oef-requirements", "projected", "constraints", "v", prop("requirement")],
];
const ELEMENT_TYPES = ("ApplicationCollaboration ApplicationComponent ApplicationEvent ApplicationFunction ApplicationInteraction ApplicationInterface ApplicationProcess ApplicationService Artifact Assessment BusinessActor BusinessCollaboration BusinessEvent BusinessFunction BusinessInteraction BusinessInterface BusinessObject BusinessProcess BusinessRole BusinessService Capability CommunicationNetwork Constraint Contract CourseOfAction DataObject Deliverable Device DistributionNetwork Driver Equipment Facility Gap Goal Grouping ImplementationEvent Junction Location Material Meaning Node Outcome Path Plateau Principle Product Representation Requirement Resource Stakeholder SystemSoftware TechnologyCollaboration TechnologyEvent TechnologyFunction TechnologyInteraction TechnologyInterface TechnologyProcess TechnologyService Value ValueStream WorkPackage").split(" ");
const RELATIONSHIP_TYPES = "Access Aggregation Assignment Association Composition Flow Influence Realization Serving Specialization Triggering".split(" ");
const TYPE_ROWS: readonly Row[] = [
  ...ELEMENT_TYPES.map((name): Row => [`oef-element-type-${name}`, "projected", "elements#type", name, `<element identifier="e1" xsi:type="${name}"/>`]),
  ...RELATIONSHIP_TYPES.map((name): Row => [`oef-relationship-type-${name}`, "projected", "relations#type", name, `<relationship identifier="r1" xsi:type="${name}" source="e1" target="e2"/>`]),
];
const ROWS: readonly Row[] = [...BASE_ROWS, ...rows, ...TYPE_ROWS];

describe("oef review round 1 (r1_)", () => {
  it("r1_independent witness records carry expected handling, target and preserved value, and mutate by name", () => {
    expect(ROWS.map((row) => row[0]).sort()).toEqual(OEF_INVENTORY.map((entry) => entry.id).sort());
    expect(coverageFaults(OEF_INVENTORY, ROWS.map((row) => row[0]))).toEqual([]);
    for (const [id, handling, target, preserved, body] of ROWS) {
      const admitted = admit(body);
      expect(admitted.status, id).toBe("ok");
      if (admitted.status !== "ok") continue;
      const seen = admitted.observations.find((one) => one.entry === id);
      expect([seen?.handling, seen?.target, seen?.text ?? ""], id).toEqual([handling, target, preserved]);
    }
    const dropped = ROWS[10]![0];
    expect(coverageFaults(OEF_INVENTORY, ROWS.map((row) => row[0]).filter((id) => id !== dropped))).toEqual([`uncovered:${dropped}`]);
  });

  it("r1_admits the wrapped model vocabulary and refuses invented or unqualified types", () => {
    expect(admit(`<elements>${ACTOR}</elements><relationships>${SERVING}</relationships><diagrams><diagram identifier="d1"/></diagrams>`).status).toBe("ok");
    expect(codesOf(admit(`<element identifier="e1" xsi:type="Invented"/>`))).toEqual([["codec-input-invalid", "element/@xsi:type"]]);
    expect(codesOf(admit(`<relationship identifier="r1" xsi:type="Invented" source="e1" target="e2"/>`))).toEqual([["codec-input-invalid", "relationship/@xsi:type"]]);
    expect(admit(`<element identifier="e1" type="BusinessActor"/>`).status).toBe("refused");
    for (const name of ["BusinessActor", "Junction", "ValueStream", "Grouping"]) expect(admit(`<element identifier="e1" xsi:type="${name}"/>`).status, name).toBe("ok");
    for (const name of ["Serving", "Access", "Composition"]) expect(admit(`<relationship identifier="r1" xsi:type="${name}" source="e1" target="e2"/>`).status, name).toBe("ok");
  });

  it("r1_refuses wrong-parent, repeated-singleton and stray-text constructs", () => {
    expect(admit(`<element identifier="e1" xsi:type="BusinessActor"><element identifier="e2" xsi:type="BusinessActor"/></element>`).status).toBe("refused");
    expect(admit(`<element identifier="e1" xsi:type="BusinessActor"><name>a</name><name>b</name></element>`).status).toBe("refused");
    expect(admit(`<element identifier="e1" xsi:type="BusinessActor">loose</element>`).status).toBe("refused");
    expect(admit(`<element identifier="e1" xsi:type="BusinessActor"><property key="owner" value="v"/></element>`).status).toBe("refused");
  });

  it("r1_refuses documentation shortcuts and properties without a value", () => {
    expect(admit(`<element identifier="e1" xsi:type="BusinessActor"><documentation bogus="x">Note</documentation></element>`).status).toBe("refused");
    expect(admit(`<element identifier="e1" xsi:type="BusinessActor"><documentation><sketch/></documentation></element>`).status).toBe("refused");
    expect(admit(`<element identifier="e1" xsi:type="BusinessActor"><properties><property key="owner"/></properties></element>`).status).toBe("refused");
    expect(admit(`<element identifier="e1" xsi:type="BusinessActor"><properties><property/></properties></element>`).status).toBe("refused");
    expect(admit(`<element identifier="e1" xsi:type="BusinessActor"><properties><property key="owner" bogus="x" value="v"/></properties></element>`).status).toBe("refused");
    expect(admit(`<element identifier="e1" xsi:type="BusinessActor"><properties><property key="owner"><sketch>v</sketch></property></properties></element>`).status).toBe("refused");
  });

  it("r1_closes namespace lookup, extension locations and opaque definition collection", () => {
    expect(admit(`<element identifier="e1" ext:identifier="e9" xsi:type="BusinessActor"/>`).status).toBe("refused");
    expect(admit(`<diagram identifier="d1"><node identifier="o1" elementRef="e1"><bounds x="1" y="2" width="3" height="4"><ext:sheet/></bounds></node></diagram>`).status).toBe("refused");
    const opaque = `<ext:sheet><propertyDefinition identifier="px" type="string"><name>alias</name></propertyDefinition></ext:sheet><element identifier="e1" xsi:type="BusinessActor"><properties><property propertyDefinitionRef="px"><value>v</value></property></properties></element>`;
    expect(admit(opaque).status).toBe("refused");
    expect(admit(`<element identifier="e1" xsi:type="BusinessActor"><properties><property key="owner"><ext:value>v</ext:value></property></properties></element>`).status).toBe("refused");
  });

  it("r1_sealed extension reparses with inherited and shadowed QName prefixes", () => {
    const body = `<element identifier="e1" xsi:type="BusinessActor"><ext:item xsi:type="v:Thing"><ext:child xmlns:v="urn:v2" xsi:type="v:Other"/></ext:item></element>`;
    const admitted = admitOef(ENC.encode(`<model xmlns="${NS}" xmlns:xsi="${XSI}" xmlns:ext="${EXT}" xmlns:v="urn:v1" identifier="m1">${body}</model>`), {});
    expect(admitted.status).toBe("ok");
    if (admitted.status !== "ok") return;
    const opened = openDocumentExtensions(admitted.extensions);
    expect(opened.status).toBe("ok");
    if (opened.status !== "ok") return;
    const reparsed = readXml(opened.extensions[0]!.bytes);
    expect(reparsed.status).toBe("ok");
    if (reparsed.status !== "ok") return;
    const binding = (name: string) => reparsed.root.attributes.find((one) => one.name === name)?.value;
    expect([reparsed.root.name, reparsed.root.namespaceURI, binding("xmlns:v"), binding("xmlns:ext")]).toEqual(["ext:item", EXT, "urn:v1", EXT]);
    const child = reparsed.root.children.find((one) => typeof one !== "string")!;
    expect(child.attributes.find((one) => one.name === "xmlns:v")?.value).toBe("urn:v2");
  });

  it("r1_inventory digest hashes repeats and pins compare algorithm and canonical version", () => {
    const entry = OEF_INVENTORY.find((one) => one.id === "oef-name")!;
    expect(inventoryDigestOf([{ ...entry, repeats: true }])).not.toBe(inventoryDigestOf([entry]));
    const measuredValue = "9f".repeat(32);
    const recordFor = (pins: OefInventoryPins) => ({ format: "engram.oef-inventory/0.1", pins: { namespace: pins.namespace, schemaVersion: pins.schemaVersion, schemaDigest: { algorithm: pins.schemaDigest.algorithm, value: pins.schemaDigest.value }, inventoryDigest: pins.inventoryDigest }, schemaConstructs: OEF_INVENTORY.length, inventory: OEF_INVENTORY.length, missing: 0, extra: 0, outcome: "pass" });
    const arbitrary = { ...OEF_INVENTORY_PINS, schemaVersion: "9.9", schemaDigest: { algorithm: "sha256" as const, value: measuredValue } };
    const arbitraryStanding = inventoryStanding(arbitrary, recordFor(arbitrary));
    expect(arbitraryStanding.status).toBe("draft");
    if (arbitraryStanding.status === "draft") expect(arbitraryStanding.faults).toContain("mismatch:schemaVersion");
    const md5 = { ...OEF_INVENTORY_PINS, schemaDigest: { algorithm: "md5", value: measuredValue } } as unknown as OefInventoryPins;
    const md5Standing = inventoryStanding(md5, recordFor(md5));
    expect(md5Standing.status).toBe("draft");
    if (md5Standing.status === "draft") expect(md5Standing.faults).toContain("algorithm:schemaDigest");
    const good = { ...OEF_INVENTORY_PINS, schemaDigest: { algorithm: "sha256" as const, value: measuredValue } };
    const wrongRecord = { ...recordFor(good), pins: { ...recordFor(good).pins, schemaDigest: { algorithm: "md5", value: measuredValue } } };
    const wrongStanding = inventoryStanding(good, wrongRecord);
    expect(wrongStanding.status).toBe("draft");
    if (wrongStanding.status === "draft") expect(wrongStanding.faults).toContain("pins:reconciliation");
  });

  it("r1_prototype-named keys use own lookup and observations retain subject and key", () => {
    const lax = admit(`<element identifier="e1" xsi:type="BusinessActor"><properties><property key="constructor" value="v"/></properties></element>`);
    expect(lax.status).toBe("ok");
    if (lax.status === "ok") { const seen = lax.observations.find((one) => one.entry === "oef-property"); expect([seen?.target, seen?.text, seen?.key, seen?.subject]).toEqual(["taggedValues", "v", "constructor", "e1"]); }
    const strict = admit(`<element identifier="e1" xsi:type="BusinessActor"><properties><property key="constructor" value="v"/></properties></element>`, true);
    expect(codesOf(strict)).toEqual([["codec-metadata-tagged-unmapped", "tags.constructor"]]);
    const repeated = admit(`<element identifier="e1" xsi:type="BusinessActor"><properties><property key="owner" value="same"/></properties></element><element identifier="e1b" xsi:type="BusinessActor"><properties><property key="owner" value="same"/></properties></element>`);
    expect(repeated.status).toBe("ok");
    if (repeated.status === "ok") expect(repeated.observations.filter((one) => one.entry === "oef-property").map((one) => [one.subject, one.key, one.seq])).toEqual([["e1", "owner", 0], ["e1b", "owner", 0]]);
    const noted = admit(`<element identifier="e1" xsi:type="BusinessActor"><documentation>Note</documentation></element>`);
    expect(noted.status).toBe("ok");
    if (noted.status === "ok") expect(noted.observations.find((one) => one.entry === "oef-documentation")?.subject).toBe("e1");
  });
});
