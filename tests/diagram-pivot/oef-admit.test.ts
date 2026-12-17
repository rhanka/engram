// RED O2: closed admission of an OEF file through the shared reader.
// Every construct is admitted only if the closed inventory names it, and every
// inventory entry carries its own import discriminator below: one witness
// document per entry, asserting both that the entry was recognised and that it
// reaches its declared route. Content outside the inventory is refused by name;
// a schema-valid extension point is preserved as a hash-pinned document
// extension, never refused. A metadata-shaped construct the inventory does not
// name is the A-O2 refusal, distinct from an out-of-scope construct.
import { rows, hint } from "./sparx-o6b-witnesses.js";
import { describe, expect, it } from "vitest";
import { OEF_INVENTORY, entryFor } from "../../src/diagram-pivot/oef/oef-inventory.js";
import { admitOef } from "../../src/diagram-pivot/oef/oef-admit.js";
import { openDocumentExtensions } from "../../src/diagram-pivot/sparx-ext.js";

const NS = "http://www.opengroup.org/xsd/archimate/3.0/";
const XSI = "http://www.w3.org/2001/XMLSchema-instance";
const EXT = "urn:sparx:ext:sheet";
const ENCODER = new TextEncoder();
const doc = (body: string): string =>
  `<model xmlns="${NS}" xmlns:xsi="${XSI}" xmlns:ext="${EXT}" identifier="m1" version="1" xsi:schemaLocation="${hint}">${body}</model>`;
const admit = (body: string, strict = false) => admitOef(ENCODER.encode(doc(body)), { strict });
const codes = (result: { status: string; diagnostics?: readonly { code: string; path?: string }[] }) =>
  result.status === "refused" ? (result.diagnostics ?? []).map((entry) => [entry.code, entry.path ?? ""]) : [];

const ACTOR = `<element identifier="e1" xsi:type="BusinessActor"/>`;
const SERVING = `<relationship identifier="r1" xsi:type="Serving" source="e1" target="e2"/>`;
const NODE = `<node identifier="o1" elementRef="e1"/>`;
const CONN = `<connection identifier="c1" relationshipRef="r1" source="o1" target="o2"/>`;
const DEFS = `<propertyDefinitions><propertyDefinition identifier="p1" type="string"><name>alias</name></propertyDefinition></propertyDefinitions>`;
const prop = (key: string) => `<element identifier="e1" xsi:type="BusinessActor"><properties><property key="${key}" value="v"/></properties></element>`;

/** One witness per inventory entry, and none missing: the case count is the inventory count. */
const WITNESSES: Record<string, string> = {
  "oef-model": "",
  "oef-model-identifier": "",
  "oef-model-version": "",
  "oef-name": `<name xml:lang="en">Actor</name>`,
  "oef-lang": `<name xml:lang="en">Actor</name>`,
  "oef-documentation": `<documentation xml:lang="fr">Note</documentation>`,
  "oef-properties": `<element identifier="e1" xsi:type="BusinessActor"><properties/></element>`,
  "oef-property": prop("owner"),
  "oef-property-key": prop("owner"),
  "oef-property-inline": prop("owner"),
  "oef-property-ref": `${DEFS}<element identifier="e1" xsi:type="BusinessActor"><properties><property propertyDefinitionRef="p1"><value>v</value></property></properties></element>`,
  "oef-value": `<element identifier="e1" xsi:type="BusinessActor"><properties><property key="owner"><value>v</value></property></properties></element>`,
  "oef-property-definitions": DEFS,
  "oef-property-definition": DEFS,
  "oef-property-definition-id": DEFS,
  "oef-property-definition-type": DEFS,
  "oef-element": ACTOR,
  "oef-element-identifier": ACTOR,
  "oef-element-type": ACTOR,
  "oef-relationship": SERVING,
  "oef-relationship-identifier": SERVING,
  "oef-relationship-type": SERVING,
  "oef-relationship-source": SERVING,
  "oef-relationship-target": SERVING,
  "oef-relationship-access": `<relationship identifier="r2" xsi:type="Access" source="e1" target="e2" accessType="Read"/>`,
  "oef-elements": `<elements>${ACTOR}</elements>`,
  "oef-relationships": `<relationships>${SERVING}</relationships>`,
  "oef-diagrams": `<diagrams><diagram identifier="d1"/></diagrams>`,
  "oef-extension": `<ext:sheet ext:row="1"><ext:cell>a</ext:cell></ext:sheet>`,
  "oef-diagram": `<diagram identifier="d1" viewpoint="Application">${NODE}${CONN}</diagram>`,
  "oef-diagram-identifier": `<diagram identifier="d1" viewpoint="Application">${NODE}</diagram>`,
  "oef-diagram-viewpoint": `<diagram identifier="d1" viewpoint="Application">${NODE}</diagram>`,
  "oef-node": `<diagram identifier="d1">${NODE}</diagram>`,
  "oef-node-identifier": `<diagram identifier="d1">${NODE}</diagram>`,
  "oef-node-ref": `<diagram identifier="d1">${NODE}</diagram>`,
  "oef-connection": `<diagram identifier="d1">${CONN}</diagram>`,
  "oef-connection-identifier": `<diagram identifier="d1">${CONN}</diagram>`,
  "oef-connection-ref": `<diagram identifier="d1">${CONN}</diagram>`,
  "oef-connection-source": `<diagram identifier="d1">${CONN}</diagram>`,
  "oef-connection-target": `<diagram identifier="d1">${CONN}</diagram>`,
  "oef-style": `<diagram identifier="d1"><node identifier="o1" elementRef="e1"><style fillColor="#fff"/></node></diagram>`,
  "oef-style-fill": `<diagram identifier="d1"><node identifier="o1" elementRef="e1"><style fillColor="#fff"/></node></diagram>`,
  "oef-bounds": `<diagram identifier="d1"><node identifier="o1" elementRef="e1"><bounds x="1" y="2" width="3" height="4"/></node></diagram>`,
  "oef-bounds-x": `<diagram identifier="d1"><node identifier="o1" elementRef="e1"><bounds x="1" y="2" width="3" height="4"/></node></diagram>`,
  "oef-bounds-y": `<diagram identifier="d1"><node identifier="o1" elementRef="e1"><bounds x="1" y="2" width="3" height="4"/></node></diagram>`,
  "oef-bounds-width": `<diagram identifier="d1"><node identifier="o1" elementRef="e1"><bounds x="1" y="2" width="3" height="4"/></node></diagram>`,
  "oef-bounds-height": `<diagram identifier="d1"><node identifier="o1" elementRef="e1"><bounds x="1" y="2" width="3" height="4"/></node></diagram>`,
  "oef-bendpoint": `<diagram identifier="d1"><connection identifier="c1" relationshipRef="r1" source="o1" target="o2"><bendpoint x="5" y="6"/></connection></diagram>`,
  "oef-bendpoint-x": `<diagram identifier="d1"><connection identifier="c1" relationshipRef="r1" source="o1" target="o2"><bendpoint x="5" y="6"/></connection></diagram>`,
  "oef-bendpoint-y": `<diagram identifier="d1"><connection identifier="c1" relationshipRef="r1" source="o1" target="o2"><bendpoint x="5" y="6"/></connection></diagram>`,
  "oef-alias": prop("alias"),
  "oef-stereotype": prop("stereotype"),
  "oef-status": `<element identifier="e1" xsi:type="BusinessActor"><properties><property key="status" value="active"/></properties></element>`,
  "oef-version": prop("version"),
  "oef-phase": prop("phase"),
  "oef-author": prop("author"),
  "oef-created": prop("created"),
  "oef-modified": prop("modified"),
  "oef-keywords": prop("keyword"),
  "oef-documents": prop("document"),
  "oef-constraints": prop("constraint"),
  "oef-requirements": prop("requirement"),
};
for (const [id, , , , body] of rows) WITNESSES[id] = body;
for (const name of "ApplicationCollaboration ApplicationComponent ApplicationEvent ApplicationFunction ApplicationInteraction ApplicationInterface ApplicationProcess ApplicationService Artifact Assessment BusinessActor BusinessCollaboration BusinessEvent BusinessFunction BusinessInteraction BusinessInterface BusinessObject BusinessProcess BusinessRole BusinessService Capability CommunicationNetwork Constraint Contract CourseOfAction DataObject Deliverable Device DistributionNetwork Driver Equipment Facility Gap Goal Grouping ImplementationEvent Junction Location Material Meaning Node Outcome Path Plateau Principle Product Representation Requirement Resource Stakeholder SystemSoftware TechnologyCollaboration TechnologyEvent TechnologyFunction TechnologyInteraction TechnologyInterface TechnologyProcess TechnologyService Value ValueStream WorkPackage".split(" ")) WITNESSES[`oef-element-type-${name}`] = `<element identifier="e1" xsi:type="${name}"/>`;
for (const name of "Access Aggregation Assignment Association Composition Flow Influence Realization Serving Specialization Triggering".split(" ")) WITNESSES[`oef-relationship-type-${name}`] = `<relationship identifier="r1" xsi:type="${name}" source="e1" target="e2"/>`;

describe("oef closed admission (O2)", () => {
  it("has one import discriminator per inventory entry and no orphan witness", () => {
    expect(Object.keys(WITNESSES).sort()).toEqual(OEF_INVENTORY.map((entry) => entry.id).sort());
  });

  it("recognises every entry from its own witness and routes it to its declared target", () => {
    for (const entry of OEF_INVENTORY) {
      const admitted = admit(WITNESSES[entry.id] ?? "", false);
      expect(admitted.status, entry.id).toBe("ok");
      if (admitted.status !== "ok") continue;
      expect(admitted.seen, entry.id).toContain(entry.id);
      expect(admitted.observations.find((one) => one.entry === entry.id)?.target, entry.id).toBe(entry.target);
    }
  });

  it("refuses an element outside the inventory, by name", () => {
    expect(codes(admit("<sketch identifier=\"s1\"/>"))).toEqual([["graph-codec-out-of-scope", "sketch"]]);
  });

  it("refuses an attribute outside the inventory, by name", () => {
    expect(codes(admit(`<element identifier="e1" xsi:type="BusinessActor" foreign="x"/>`))).toEqual([["graph-codec-out-of-scope", "element/@foreign"]]);
  });

  it("preserves a schema-valid extension point instead of refusing it", () => {
    const admitted = admit(`<element identifier="e1" xsi:type="BusinessActor">${WITNESSES["oef-extension"]}<ext:sheet ext:row="1"/></element>`);
    expect(admitted.status).toBe("ok");
    if (admitted.status !== "ok") return;
    expect(admitted.seen).toContain("oef-extension");
    expect(admitted.extensions.extensions.length).toBe(2);
    expect(openDocumentExtensions(admitted.extensions).status).toBe("ok");
    expect(admitted.extensions.extensions[0]?.namespace).toBe(EXT);
  });

  it("keeps an unmapped tagged key in lax mode and refuses it by name in strict mode", () => {
    const lax = admit(prop("owner"));
    expect(lax.status).toBe("ok");
    if (lax.status === "ok") expect(lax.observations.find((one) => one.entry === "oef-property")?.target).toBe("taggedValues");
    const strict = admit(`<element identifier="e1" xsi:type="BusinessActor"><properties><property key="owner" value="v"/><property key="vendor" value="w"/></properties></element>`, true);
    expect(codes(strict)).toEqual([["codec-metadata-tagged-unmapped", "tags.owner"], ["codec-metadata-tagged-unmapped", "tags.vendor"]]);
  });

  it("refuses a metadata-shaped construct the inventory does not name, and passes the reader refusal through", () => {
    expect(codes(admit("<stereotype>x</stereotype>"))).toEqual([["codec-metadata-unknown-field", "stereotype"]]);
    expect(codes(admitOef(ENCODER.encode("not xml"), {}))).toEqual([["codec-read-malformed", "xml"]]);
    expect(entryFor("element", "stereotype")).toBeUndefined();
  });
});
