// Round-1 regressions for the O4 review (REVIEW-O4-chatgpt.md.DEGRADED-DOM):
// mounted-schema validation must refuse incomplete schemas and never earn the
// actual passed state from a synthetic XSD; extension restore touches only
// explicit references; pivot names win over imported name facts; placement
// kind, collisions and unknown views refuse; O3 rank context survives export;
// one executable discriminator per inventory entry; public boundaries never
// throw. Each test name carries the r1_ prefix and reproduces its witness.
import { describe, expect, it } from "vitest";
import { OEF_ELEMENT_TYPES, OEF_RELATIONSHIP_TYPES } from "../../src/diagram-pivot/oef/oef-types.js";
import { writeOef, writeOefProjection } from "../../src/diagram-pivot/oef/oef-write.js";
import { validateOefAgainstSchemas, type OefSchemaMount } from "../../src/diagram-pivot/oef/oef-write-schema.js";
import { sealDocumentExtensions } from "../../src/diagram-pivot/sparx-ext.js";
import { geometryEntryDigest } from "../../src/diagram-pivot/carrier-facets.js";
import { readXml } from "../../src/diagram-pivot/xml-read.js";
import { NS, XSI, EXT, enc, dec, emptyState, clonePivot, derivedFile, foreignFile, megaFile, okProj, discriminatorMap, attrOf, textOf, kidsOf } from "./oef-write-r1-helpers.js";

const XS = "http://www.w3.org/2001/XMLSchema";
const MINI = `<xs:schema xmlns:xs="${XS}" targetNamespace="${NS}" xmlns:m="${NS}"><xs:element name="model" type="m:modelType"/><xs:complexType name="modelType"><xs:sequence><xs:element name="elements" type="m:elsType" minOccurs="0"/></xs:sequence><xs:attribute name="identifier" type="xs:string" use="required"/></xs:complexType><xs:complexType name="elsType"><xs:sequence><xs:element name="element" type="m:elType" minOccurs="0" maxOccurs="unbounded"/></xs:sequence></xs:complexType><xs:complexType name="elType"><xs:sequence><xs:element name="name" type="xs:string" minOccurs="0"/></xs:sequence><xs:attribute name="identifier" type="xs:string" use="required"/></xs:complexType></xs:schema>`;
const mountOf = (xsd: string): OefSchemaMount => ({ directory: ".tmp/oef-schemas", files: { "s.xsd": enc.encode(xsd) } });
const miniBytes = enc.encode(`<model xmlns="${NS}" identifier="m"><elements><element identifier="e"><name>x</name></element></elements></model>`);
const decOf = (b: Uint8Array): string => dec(b);
describe("oef export round-1 regressions (O4 r1)", () => {
  it("r1_schema_unresolved_type_is_failed_not_passed", () => {
    const xsd = `<xs:schema xmlns:xs="${XS}" targetNamespace="${NS}" xmlns:m="${NS}"><xs:element name="model" type="m:missingType"/></xs:schema>`;
    expect(validateOefAgainstSchemas(enc.encode(`<model xmlns="${NS}" identifier="m"/>`), mountOf(xsd)).status).toBe("failed");
  });
  it("r1_schema_root_namespace_mismatch_is_failed", () => {
    const bytes = enc.encode(`<model xmlns="urn:evil" identifier="m"><elements xmlns="${NS}"><element identifier="e"><name>x</name></element></elements></model>`);
    expect(validateOefAgainstSchemas(bytes, mountOf(MINI)).status).toBe("failed");
  });
  it("r1_schema_bogus_xsi_type_is_failed", () => {
    const bytes = enc.encode(`<model xmlns="${NS}" xmlns:xsi="${XSI}" identifier="m"><elements><element identifier="e" xsi:type="Bogus"><name>x</name></element></elements></model>`);
    expect(validateOefAgainstSchemas(bytes, mountOf(MINI)).status).toBe("failed");
  });
  it("r1_schema_inherited_required_attribute_is_failed_when_missing", () => {
    const xsd = `<xs:schema xmlns:xs="${XS}" targetNamespace="${NS}" xmlns:m="${NS}"><xs:element name="model" type="m:modelType"/><xs:complexType name="modelType"><xs:sequence><xs:element name="elements" type="m:elsType" minOccurs="0"/></xs:sequence><xs:attribute name="identifier" type="xs:string" use="required"/></xs:complexType><xs:complexType name="elsType"><xs:sequence><xs:element name="element" type="m:elType" minOccurs="0" maxOccurs="unbounded"/></xs:sequence></xs:complexType><xs:complexType name="baseType"><xs:sequence><xs:element name="name" type="xs:string" minOccurs="0"/></xs:sequence><xs:attribute name="identifier" type="xs:string" use="required"/></xs:complexType><xs:complexType name="elType"><xs:complexContent><xs:extension base="m:baseType"><xs:sequence><xs:element name="documentation" type="xs:string" minOccurs="0" maxOccurs="unbounded"/></xs:sequence></xs:extension></xs:complexContent></xs:complexType></xs:schema>`;
    const bytes = enc.encode(`<model xmlns="${NS}" identifier="m"><elements><element><documentation>d</documentation></element></elements></model>`);
    expect(validateOefAgainstSchemas(bytes, mountOf(xsd)).status).toBe("failed");
  });
  it("r1_synthetic_mount_never_earns_actual_passed", () => {
    expect(validateOefAgainstSchemas(miniBytes, mountOf(MINI))).toMatchObject({ status: "passed-synthetic", files: 1 });
    const actual = { ...mountOf(MINI), actual: true };
    expect(validateOefAgainstSchemas(miniBytes, actual)).toEqual({ status: "draft", reason: "unpinned-schema-set" });
    const proj = okProj(derivedFile()), w = writeOefProjection(proj);
    expect(w.status).toBe("ok"); if (w.status === "ok") { expect(w.schemaValidation).toEqual({ status: "draft", reason: "missing-validation-record" }); expect(validateOefAgainstSchemas(w.bytes, mountOf(MINI)).status).not.toBe("passed"); }
  });
  it("r1_extension_literal_preserved_reference_restored", () => {
    const proj = okProj(foreignFile(), { state: emptyState() }), pk = proj.pivot.elements[0]!.entity;
    const payload = `<ext:sheet xmlns:ext="${EXT}" ext:owner="${pk}" ext:label="${pk}"><ext:cell>${pk}</ext:cell><ext:cell>see ${pk} here</ext:cell></ext:sheet>`;
    const sealed = sealDocumentExtensions([{ id: "oef-extension#0", namespace: EXT, bytes: enc.encode(payload) }]);
    if (sealed.status !== "ok") throw new Error("extension seal refused");
    const w = writeOefProjection(proj, { extensions: sealed.holder }); expect(w.status).toBe("ok"); if (w.status !== "ok") return;
    const text = decOf(w.bytes);
    expect(text).toContain(`ext:owner="foreign-host"`); expect(text).toContain(`ext:label="${pk}"`);
    expect(text).toContain(`<ext:cell>${pk}</ext:cell>`); expect(text).toContain(`see ${pk} here`); expect(text).not.toContain(`>foreign-host</ext:cell>`);
  });
  it("r1_pivot_name_authoritative_over_imported_name", () => {
    const proj = okProj(derivedFile()), pivot = clonePivot(proj.pivot); pivot.elements[0] = { ...pivot.elements[0]!, name: "ActeurX" };
    const w = writeOefProjection({ ...proj, pivot }); expect(w.status).toBe("ok"); if (w.status !== "ok") return;
    const read = readXml(w.bytes); if (read.status !== "ok") throw new Error("unreadable export");
    const el = read.root.children.flatMap((c) => typeof c === "string" ? [] : [c]).flatMap((c) => c.children).find((c): c is typeof read.root => typeof c !== "string" && attrOf(c, "type") === "BusinessActor")!;
    const name = kidsOf(el, "name")[0]!;
    expect(textOf(name)).toBe("ActeurX"); expect(name.attributes.find((a) => a.namespaceURI === "http://www.w3.org/XML/1998/namespace")?.value).toBe("fr");
  });
  it("r1_placement_kind_collision_unknown_view_refused", () => {
    const proj = okProj(foreignFile(), { state: emptyState() }), view = proj.pivot.views[0]!.view, nodeOcc = proj.pivot.views[0]!.nodes[0]!.occurrence, edgeOcc = proj.pivot.views[0]!.edges[0]!.occurrence;
    const cases: unknown[] = [
      [{ view, boxes: {}, routes: { [nodeOcc]: [[0, 0], [1, 1]] } }],
      [{ view, boxes: { [edgeOcc]: [0, 0, 1, 1] }, routes: {} }],
      [{ view, boxes: { [nodeOcc]: [0, 0, 1, 1] }, routes: { [nodeOcc]: [[0, 0]] } }],
      [{ view: "view:not-in-document", boxes: { x: [0, 0, 1, 1] }, routes: {} }],
    ];
    for (const placements of cases) expect(writeOefProjection(proj, { placements: placements as never }).status, JSON.stringify(placements)).toBe("refused");
    const pivot = clonePivot(proj.pivot), entry = { view, frame: "engram-scene-px/1" as const, origin: "scene" as const, boxes: { [edgeOcc]: { x: 0, y: 0, width: 1, height: 1 } }, routes: {}, provenance: {} };
    pivot.geometry = [{ ...entry, digest: geometryEntryDigest(entry) }];
    expect(writeOef(pivot, { state: proj.state, extensions: proj.extensions, placements: proj.placements, styles: proj.styles, propertyDefinitions: proj.propertyDefinitions, names: proj.names }).status).toBe("refused");
  });
  it("r1_rank_context_preserved_and_stateless_export_direct", () => {
    const proj = okProj(derivedFile()), direct = writeOef(proj.pivot);
    expect(direct).toMatchObject({ status: "ok", fidelity: "full", bindings: { created: 0, reused: 0 } });
    const ranked = okProj(derivedFile(), { state: emptyState(), rank: 1 }); expect(ranked.fidelity).toBe("partial");
    const w = writeOefProjection(ranked); expect(w).toMatchObject({ status: "ok", fidelity: "partial" });
  });
  it("r1_inventory_discriminator_detects_swap", () => {
    const proj = okProj(megaFile(OEF_ELEMENT_TYPES, OEF_RELATIONSHIP_TYPES), { state: emptyState() });
    const w = writeOefProjection(proj); expect(w.status).toBe("ok"); if (w.status !== "ok") return;
    const map = discriminatorMap(w.bytes) as { elements: Record<string, unknown>; relationships: Record<string, unknown> } & Record<string, unknown>;
    OEF_ELEMENT_TYPES.forEach((t, i) => expect(map.elements[`mega-e${i}`], t).toEqual([t, `E${i}`]));
    OEF_RELATIONSHIP_TYPES.forEach((t, i) => expect(map.relationships[`mega-r${i}`], t).toEqual([t, "mega-e0", "mega-e1", t === "Access" ? "Read" : null]));
    expect(map.model).toEqual(["mega-m", "1", "Mega", "fr"]);
    expect(map.defs).toMatchObject({ p1: ["string", "owner", null], "p-unused": ["number", "budget", "en"] });
    expect(map.plain).toMatchObject({ alias: ["A"], stereotype: ["S"], status: ["active"], version: ["1"], phase: ["P"], author: ["Ada"], created: ["2024-01-02T03:04:05Z"], modified: ["2024-01-03T03:04:05Z"], keyword: ["k"], document: ["https://example.invalid/d"], constraint: ["c"], requirement: ["r"], vendor: ["v"] });
    expect(map.typed).toEqual([["p1", "a", "fr"], ["p1", "b", "fr"]]); expect(map.docs).toEqual(expect.arrayContaining([["fr", "Une"], ["fr", "Deux"], ["en", "A note"]]));
    expect(map.d0).toEqual(["mega-d0", "Application", "D0"]); expect(map.d1).toEqual(["mega-d1", "Technology", "D1"]);
    expect(map.node0).toEqual(["mega-o0", "mega-e0", ["0", "0", "1", "1"], "#000"]);
    expect(map.conn).toEqual(["mega-c1", "mega-r0", "mega-o1", "mega-o1", [["1", "2"]]]); expect(map.extRow).toBe("1");
    const pivot = clonePivot(proj.pivot), i0 = pivot.elements.findIndex((e) => e.name === "E0"), i1 = pivot.elements.findIndex((e) => e.name === "E1"), first = pivot.elements[i0]!.type;
    pivot.elements[i0] = { ...pivot.elements[i0]!, type: pivot.elements[i1]!.type }; pivot.elements[i1] = { ...pivot.elements[i1]!, type: first };
    const swapped = writeOef(pivot, { state: proj.state, extensions: proj.extensions, placements: proj.placements, styles: proj.styles, propertyDefinitions: proj.propertyDefinitions, names: proj.names, modelVersion: proj.report.modelVersion });
    expect(swapped.status).toBe("ok"); if (swapped.status !== "ok") return;
    const map2 = discriminatorMap(swapped.bytes) as typeof map;
    expect(Object.values(map2.elements).map((v) => (v as [string, string])[0]).sort()).toEqual(Object.values(map.elements).map((v) => (v as [string, string])[0]).sort());
    expect(map2.elements["mega-e0"], "swap must be detected per subject").not.toEqual(map.elements["mega-e0"]);
  });
  it("r1_never_throws_on_null_projection_and_malformed_mount", () => {
    expect(writeOefProjection(null as never)).toMatchObject({ status: "refused" });
    expect(writeOef(null as never, null as never)).toMatchObject({ status: "refused" });
    const proj = okProj(derivedFile()); expect(writeOef(proj.pivot, null as never)).toMatchObject({ status: "refused" });
    expect(validateOefAgainstSchemas(miniBytes, null as never)).toMatchObject({ status: "draft" });
    expect(validateOefAgainstSchemas(miniBytes, { directory: ".tmp/x", files: null } as never)).toMatchObject({ status: "failed" });
    expect(validateOefAgainstSchemas(miniBytes, { directory: ".tmp/x", files: { "a.xsd": "not-bytes" } } as never)).toMatchObject({ status: "failed" });
    expect(validateOefAgainstSchemas("not-bytes" as never, mountOf(MINI))).toMatchObject({ status: "failed" });
  });
});
