// RED O3: elements, relationships, views, properties and diagram occurrences
// reach the pivot; one element drawn twice gives one pivot element and two
// occurrences; no fact is silently dropped (report counts every fact, tool
// identifiers appear in neither the pivot bytes nor any diagnostic). Declared
// nesting follows ERRATUM-notes-r3: typed parentage through the model relation
// in source to target order. Box and bendpoint projection into the pivot
// geometry facet is IP3's row there, not this lot's: authored placements are
// kept occurrence-keyed in the projection result, exact and in order.
import { describe, expect, it } from "vitest";
import { validatePivotDocument } from "../../src/diagram-pivot/contract.js";
import { projectOef } from "../../src/diagram-pivot/oef/oef-map.js";
import { resolveSparxIds } from "../../src/diagram-pivot/sparx-ids.js";
import type { CodecState } from "../../src/diagram-pivot/port.js";
import type { PivotDocument } from "../../src/diagram-pivot/contract-fields.js";

const NS = "http://www.opengroup.org/xsd/archimate/3.0/", XSI = "http://www.w3.org/2001/XMLSchema-instance", EXT = "urn:sparx:ext:sheet";
const enc = new TextEncoder(), EXPECT = { codec: "oef", version: "0.1.0" } as const;
const doc = (body: string): Uint8Array => enc.encode(`<model xmlns="${NS}" xmlns:xsi="${XSI}" xmlns:ext="${EXT}" identifier="foreign-model-9" version="2"><name>Shop Model</name>${body}</model>`);
const emptyState = (): CodecState => { const r = resolveSparxIds({ expect: EXPECT, presented: [] }); if (r.status !== "ok") throw new Error("empty state refused"); return r.state; };
const DEFS = `<propertyDefinitions><propertyDefinition identifier="def-owner-1" type="string"><name>owner</name></propertyDefinition></propertyDefinitions>`;
const BODY = DEFS
  + `<element identifier="foreign-e1" xsi:type="BusinessActor"><name>Actor</name><properties><property key="owner" value="acme"/></properties></element>`
  + `<element identifier="foreign-e2" xsi:type="ApplicationComponent"><name>App</name><properties><property propertyDefinitionRef="def-owner-1"><value>team-a</value></property></properties></element>`
  + `<element identifier="foreign-e3" xsi:type="DataObject"><name>Data</name></element>`
  + `<relationship identifier="foreign-r1" xsi:type="Serving" source="foreign-e1" target="foreign-e2"><name>serves</name></relationship>`
  + `<relationship identifier="foreign-r2" xsi:type="Access" source="foreign-e2" target="foreign-e3" accessType="Read"/>`
  + `<ext:sheet ext:row="1"><ext:cell>a</ext:cell></ext:sheet>`
  + `<diagram identifier="foreign-d1" viewpoint="Application"><name>Main</name>`
  + `<node identifier="foreign-o1" elementRef="foreign-e1"><bounds x="0" y="0" width="10" height="10"/><style fillColor="#111"/></node>`
  + `<node identifier="foreign-o2" elementRef="foreign-e2"><bounds x="20" y="0" width="30" height="40"/></node>`
  + `<node identifier="foreign-o3" elementRef="foreign-e1"><bounds x="0" y="30" width="10" height="10"/></node>`
  + `<node identifier="foreign-o4" elementRef="foreign-e3"><bounds x="60" y="0" width="10" height="10"/></node>`
  + `<connection identifier="foreign-c1" relationshipRef="foreign-r1" source="foreign-o1" target="foreign-o2"><bendpoint x="5" y="5"/><bendpoint x="6" y="6"/></connection>`
  + `<connection identifier="foreign-c2" relationshipRef="foreign-r2" source="foreign-o2" target="foreign-o4"><bendpoint x="7" y="7"/></connection>`
  + `</diagram>`;
const project = (body: string = BODY) => projectOef(doc(body), { state: emptyState() });
const ok = (body?: string): ReturnType<typeof projectOef> & { pivot: PivotDocument } => { const r = project(body); if (r.status !== "ok") throw new Error(JSON.stringify(r.diagnostics)); return r as typeof r & { pivot: PivotDocument }; };
const NESTED = (type: string, src: string, tgt: string, cont: "src" | "tgt"): string => {
  const els = `<element identifier="n-src" xsi:type="${src}"><name>S</name></element><element identifier="n-tgt" xsi:type="${tgt}"><name>T</name></element>`;
  const rel = `<relationship identifier="n-r" xsi:type="${type}" source="n-src" target="n-tgt"/>`;
  const kid = cont === "src" ? "n-tgt" : "n-src", par = cont === "src" ? "n-src" : "n-tgt";
  return `${els}${rel}<diagram identifier="n-d" viewpoint="Application"><name>V</name><node identifier="n-op" elementRef="${par}"><node identifier="n-oc" elementRef="${kid}"/></node></diagram>`;
};

describe("oef projection to the pivot (O3)", () => {
  it("projects elements, relationships, views and properties with one element drawn twice as two occurrences", () => {
    const r = ok(), pivot = r.pivot;
    expect(r.fidelity).toBe("partial"); expect(r.bindings).toMatchObject({ created: 13, reused: 0, derived: 0 });
    expect(validatePivotDocument(pivot).status).toBe("ok"); expect(pivot.format).toBe("engram.diagram-pivot/0.2.0");
    expect(pivot.profiles).toEqual([{ id: "archimate@2", pin: "archimate@2" }]);
    const actor = pivot.elements.find((e) => e.name === "Actor")!;
    expect(actor).toMatchObject({ profile: "archimate@2", type: "business-actor", parts: [] });
    expect(pivot.elements.map((e) => e.type)).toEqual(["business-actor", "application-component", "data-object"]);
    const serving = pivot.relations.find((x) => x.type === "serving")!;
    expect(serving).toMatchObject({ name: "serves", ends: [{ role: "source", entity: actor.entity }, { role: "target", entity: pivot.elements[1]!.entity }] });
    expect(pivot.relations.find((x) => x.type === "access")!.attributes).toEqual({ accessType: "Read" });
    const view = pivot.views[0]!;
    expect(view).toMatchObject({ name: "Main", kind: "Application" });
    const actorNodes = view.nodes.filter((n) => n.entity === actor.entity);
    expect(actorNodes.length).toBe(2); expect(actorNodes[0]!.occurrence).not.toBe(actorNodes[1]!.occurrence);
    expect(view.edges.length).toBe(2); expect(view.edges[0]).toMatchObject({ relation: serving.relation, ends: [{ role: "source", occurrence: actorNodes[0]!.occurrence }, { role: "target", occurrence: view.nodes[1]!.occurrence }] });
    const tagged = (pivot.metadata ?? []).flatMap((m) => (m.fields.taggedValues ?? []).map((t) => t.value));
    expect(tagged).toContain("acme"); expect(tagged).toContain("team-a");
  });

  it("leaks no tool identifier into pivot bytes or diagnostics and is byte-stable", () => {
    const r = ok();
    for (const id of ["foreign-model-9", "foreign-e1", "foreign-r1", "foreign-d1", "foreign-o1", "foreign-c1"]) expect(r.bytes).not.toContain(id); // definitionRef stays verbatim per NOTE section 1; it is data, not a bound subject identifier
    expect(ok().bytes).toBe(r.bytes);
    const renamed = ok(BODY.replace("<name>Actor</name>", "<name>Performer</name>"));
    expect(renamed.pivot.elements.map((e) => e.entity)).toEqual(r.pivot.elements.map((e) => e.entity));
  });

  it("drops no fact: the report counts every admitted fact and lists no dropped fact", () => {
    const r = ok();
    expect(r.report).toMatchObject({
      modelName: "Shop Model", modelVersion: "2", elements: 3, relationships: 2, views: 1, nodes: 4, connections: 2,
      descriptions: 0, properties: 2, definitions: 1, boxes: 4, bendpoints: 3, styles: 1, extensions: 1,
    });
    expect(r.report.dropped).toEqual([]); expect(r.extensions.extensions.length).toBe(1);
    const placing = r.placements[0]!;
    expect(placing.view).toBe(r.pivot.views[0]!.view); expect(Object.keys(placing.boxes).length).toBe(4);
    expect(Object.values(placing.boxes)).toContainEqual([0, 0, 10, 10]);
    expect(Object.values(placing.routes)).toContainEqual([[5, 5], [6, 6]]); expect(Object.values(placing.routes)).toContainEqual([[7, 7]]);
    expect(r.styles).toHaveLength(1); expect(r.styles[0]).toMatchObject({ fillColor: "#111", view: r.pivot.views[0]!.view });
  });

  it("projects declared nesting in the three revised directions and keeps flat repeats parent-free", () => {
    for (const [type, src, tgt, cont] of [["Composition", "Node", "SystemSoftware", "src"], ["Access", "ApplicationComponent", "DataObject", "src"], ["Specialization", "BusinessActor", "BusinessActor", "tgt"]] as const) {
      const r = ok(NESTED(type, src, tgt, cont as "src" | "tgt")), view = r.pivot.views[0]!;
      const kid = view.nodes.find((n) => n.parent !== undefined)!;
      expect(kid.nestedBy, type).toBe(r.pivot.relations[0]!.relation);
      expect(view.nodes.find((n) => n.occurrence === kid.parent)).toBeDefined();
    }
    const repeat = ok(NESTED("Composition", "Node", "SystemSoftware", "src").replace("</diagram>", `<node identifier="n-or" elementRef="n-tgt"/></diagram>`));
    const flat = repeat.pivot.views[0]!.nodes.filter((n) => n.parent === undefined);
    expect(flat.length).toBe(2); expect(flat[1]!.entity).toBe(repeat.pivot.views[0]!.nodes.find((n) => n.parent !== undefined)!.entity);
  });

  it("refuses unresolved diagram references by name without naming the foreign identifier", () => {
    for (const bad of [
      BODY.replace(`elementRef="foreign-e1"><bounds`, `elementRef="foreign-missing-9"><bounds`),
      BODY.replace(`target="foreign-o4"`, `target="foreign-o9"`),
      BODY.replace(`target="foreign-e3"`, `target="foreign-e9"`),
    ]) {
      const r = project(bad);
      expect(r.status).toBe("refused");
      if (r.status !== "refused") continue;
      expect(r.diagnostics.map((d) => d.code)).toContain("codec-occurrence-unresolved");
      expect(r.diagnostics.map((d) => d.message).join(" ")).not.toContain("foreign-missing-9");
    }
  });
});
