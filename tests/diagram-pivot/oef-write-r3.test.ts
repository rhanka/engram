// Round-3 regressions for the O4 review (REVIEW-O4-r2 DEGRADED-DOM):
// B1 xsi:type must validate against the resolved effective (derived) type;
// B2 an actual record must cover the exact exported bytes digest, one record
// never authorizes unrelated exports; M3 extension restore touches only
// explicitly registered reference attributes (ext:href/ext:pref are literal);
// M5 duplicate placement sidecars for one view refuse instead of overwriting;
// M7 the inventory discriminator binds every entry to its subject and its
// structural context (wrapper membership and mega-o1's element binding).
import { describe, expect, it } from "vitest";
import { OEF_ELEMENT_TYPES, OEF_RELATIONSHIP_TYPES } from "../../src/diagram-pivot/oef/oef-types.js";
import { writeOefProjection } from "../../src/diagram-pivot/oef/oef-write.js";
import { validateOefAgainstSchemas, type OefSchemaMount } from "../../src/diagram-pivot/oef/oef-write-schema.js";
import { sealDocumentExtensions } from "../../src/diagram-pivot/sparx-ext.js";
import { sha256Hex } from "../../src/ontology-guardian/canonical.js";
import { NS, XSI, EXT, enc, dec, emptyState, foreignFile, megaFile, okProj, discriminatorMap } from "./oef-write-r1-helpers.js";

const XS = "http://www.w3.org/2001/XMLSchema";
// elType declares only identifier; BusinessActor derives from it adding the
// required level attribute (the B1 witness shape).
const XSD_B1 = `<xs:schema xmlns:xs="${XS}" targetNamespace="${NS}" xmlns:m="${NS}"><xs:element name="model" type="m:modelType"/><xs:complexType name="modelType"><xs:sequence><xs:element name="elements" type="m:elsType" minOccurs="0"/></xs:sequence><xs:attribute name="identifier" type="xs:string" use="required"/></xs:complexType><xs:complexType name="elsType"><xs:sequence><xs:element name="element" type="m:elType" minOccurs="0" maxOccurs="unbounded"/></xs:sequence></xs:complexType><xs:complexType name="elType"><xs:sequence><xs:element name="name" type="xs:string" minOccurs="0"/></xs:sequence><xs:attribute name="identifier" type="xs:string" use="required"/></xs:complexType><xs:complexType name="BusinessActor"><xs:complexContent><xs:extension base="m:elType"><xs:attribute name="level" type="xs:string" use="required"/></xs:extension></xs:complexContent></xs:complexType></xs:schema>`;
const XSD_MINI = `<xs:schema xmlns:xs="${XS}" targetNamespace="${NS}" xmlns:m="${NS}"><xs:element name="model" type="m:modelType"/><xs:complexType name="modelType"><xs:sequence><xs:element name="elements" type="m:elsType" minOccurs="0"/></xs:sequence><xs:attribute name="identifier" type="xs:string" use="required"/></xs:complexType><xs:complexType name="elsType"><xs:sequence><xs:element name="element" type="m:elType" minOccurs="0" maxOccurs="unbounded"/></xs:sequence></xs:complexType><xs:complexType name="elType"><xs:sequence><xs:element name="name" type="xs:string" minOccurs="0"/></xs:sequence><xs:attribute name="identifier" type="xs:string" use="required"/></xs:complexType></xs:schema>`;
const mountOf = (xsd: string): OefSchemaMount => ({ directory: ".tmp/oef-schemas", files: { "s.xsd": enc.encode(xsd) } });
const miniBytes = (id: string, name: string): Uint8Array => enc.encode(`<model xmlns="${NS}" identifier="m"><elements><element identifier="${id}"><name>${name}</name></element></elements></model>`);
const b1Bytes = (level: string | null): Uint8Array => enc.encode(`<model xmlns="${NS}" xmlns:xsi="${XSI}" identifier="m"><elements><element identifier="e" xsi:type="BusinessActor"${level === null ? "" : ` level="${level}"`}><name>x</name></element></elements></model>`);

describe("oef export round-3 regressions (O4 r3)", () => {
  it("r3_b1_derived_type_required_attribute_enforced", () => {
    expect(validateOefAgainstSchemas(b1Bytes(null), mountOf(XSD_B1)).status).toBe("failed");
    expect(validateOefAgainstSchemas(b1Bytes("1"), mountOf(XSD_B1))).toMatchObject({ status: "passed-synthetic" });
  });
  it("r3_b2_record_must_cover_exact_export_digest", () => {
    const good = miniBytes("e", "x"), other = miniBytes("e2", "y");
    const recordFor = (b: Uint8Array, withDigest = true): unknown => ({ outcome: "pass", failed: 0, schemaDigest: "a".repeat(64), ...(withDigest ? { exportDigest: { algorithm: "sha256", value: sha256Hex(dec(b)) } } : {}) });
    const actual = (record: unknown): OefSchemaMount => ({ directory: ".tmp/oef-schemas", files: { "s.xsd": enc.encode(XSD_MINI) }, actual: true, record });
    // A record covering one export never authorizes a different export.
    expect(validateOefAgainstSchemas(other, actual(recordFor(good)))).toEqual({ status: "draft", reason: "missing-actual-record" });
    // The old shape (outcome, failed, schema digest only) covers nothing.
    expect(validateOefAgainstSchemas(good, actual(recordFor(good, false)))).toEqual({ status: "draft", reason: "missing-actual-record" });
    // A record covering this exact export passes coverage; the still-absent
    // pin keeps actual acceptance an honest draft, never a borrowed pass.
    expect(validateOefAgainstSchemas(good, actual(recordFor(good)))).toEqual({ status: "draft", reason: "unpinned-schema-set" });
  });
  it("r3_m3_href_and_pref_are_literal_only_registered_refs_restore", () => {
    const proj = okProj(foreignFile(), { state: emptyState() }), pk = proj.pivot.elements[0]!.entity;
    const payload = `<ext:sheet xmlns:ext="${EXT}" ext:owner="${pk}" ext:href="${pk}" ext:pref="${pk}"><ext:cell href="${pk}">x</ext:cell></ext:sheet>`;
    const sealed = sealDocumentExtensions([{ id: "oef-extension#0", namespace: EXT, bytes: enc.encode(payload) }]);
    if (sealed.status !== "ok") throw new Error("extension seal refused");
    const w = writeOefProjection(proj, { extensions: sealed.holder }); expect(w.status).toBe("ok"); if (w.status !== "ok") return;
    const text = dec(w.bytes);
    expect(text).toContain(`ext:owner="foreign-host"`);
    expect(text).toContain(`ext:href="${pk}"`); expect(text).toContain(`ext:pref="${pk}"`); expect(text).toContain(`href="${pk}"`);
    expect(text).not.toContain(`ext:href="foreign-host"`); expect(text).not.toContain(`ext:pref="foreign-host"`);
  });
  it("r3_m5_duplicate_placement_sidecars_for_one_view_refused", () => {
    const proj = okProj(foreignFile(), { state: emptyState() }), view = proj.pivot.views[0]!.view, nodeOcc = proj.pivot.views[0]!.nodes[0]!.occurrence;
    const first = { view, boxes: { [nodeOcc]: [0, 0, 1, 1] }, routes: {} };
    const second = { view, boxes: { [nodeOcc]: [9, 9, 2, 2] }, routes: {} };
    for (const placements of [[first, second], [first, first]]) {
      const r = writeOefProjection(proj, { placements: placements as never });
      expect(r.status, JSON.stringify(placements)).toBe("refused");
      if (r.status === "refused") expect(r.diagnostics.map((d) => d.message).join(" ")).toContain("duplicate placement");
    }
    expect(writeOefProjection(proj, { placements: [first] as never }).status).toBe("ok");
  });
  it("r3_m7_discriminator_binds_wrapper_membership_and_mega_o1_element", () => {
    const proj = okProj(megaFile(OEF_ELEMENT_TYPES, OEF_RELATIONSHIP_TYPES), { state: emptyState() });
    const w = writeOefProjection(proj); expect(w.status).toBe("ok"); if (w.status !== "ok") return;
    type Disc = { node1: unknown; wrappers: unknown; nodeContext: unknown };
    const map = discriminatorMap(w.bytes) as unknown as Disc;
    expect(map.node1).toEqual(["mega-o1", "mega-e1"]);
    expect(map.nodeContext).toEqual({ "mega-o0": ["mega-d0", "mega-e0"], "mega-o1": ["mega-d1", "mega-e1"] });
    const wrappers = map.wrappers as { elements: string[]; relationships: string[]; diagrams: unknown; directDiagrams: unknown };
    expect([...wrappers.elements].sort()).toEqual(OEF_ELEMENT_TYPES.map((_, i) => `mega-e${i}`).sort());
    expect([...wrappers.relationships].sort()).toEqual(OEF_RELATIONSHIP_TYPES.map((_, i) => `mega-r${i}`).sort());
    expect(wrappers.diagrams).toEqual(["mega-d1"]); expect(wrappers.directDiagrams).toEqual(["mega-d0"]);
    const stripped = enc.encode(dec(w.bytes).replaceAll("<elements>", "").replaceAll("</elements>", "").replaceAll("<relationships>", "").replaceAll("</relationships>", "").replaceAll("<diagrams>", "").replaceAll("</diagrams>", ""));
    expect((discriminatorMap(stripped) as unknown as Disc).wrappers).not.toEqual(map.wrappers);
    const rebound = enc.encode(dec(w.bytes).replace(`elementRef="mega-e1"`, `elementRef="mega-e0"`));
    const reboundMap = discriminatorMap(rebound) as unknown as Disc;
    expect(reboundMap.node1).toEqual(["mega-o1", "mega-e0"]); expect(reboundMap.node1).not.toEqual(map.node1);
  });
});
