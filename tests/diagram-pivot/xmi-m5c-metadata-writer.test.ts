// RED M5c — the metadata constructs the M6 gate pinned as writer drops
// (NOTE-M6-export-proof §1-§3): the comment body with its language, the
// constraint specification body, and the opaque-expression language. Each test
// is a round trip pivot -> XMI -> admit -> project and asserts the distinguishing
// field on the round-tripped output, never on the input. Every round trip also
// proves the export is stable: writing the re-projection again yields the same
// bytes (`twice === text`), so no field survives only on the first pass.
//
// Review r1: the pivot carries neither the annotatedElement nor the
// constrainedElement reference, so the writer no longer invents either one;
// both stay export faults (xmi-m5c-fixr1.test.ts). The reference cases below
// carry a reference in the input and prove the exporter drops it instead of
// re-pointing it at the owning element.
import { describe, expect, it } from "vitest";
import { admitXmi, type XmiAdmitResult } from "../../src/diagram-pivot/xmi/xmi-admit.js";
import { projectXmiArchi } from "../../src/diagram-pivot/xmi/xmi-map-archi.js";
import { projectXmiErd } from "../../src/diagram-pivot/xmi/xmi-map-erd.js";
import { writeXmi, type XmiWriteInput, type XmiWriteResult } from "../../src/diagram-pivot/xmi/xmi-write.js";
import { sealSparxState } from "../../src/diagram-pivot/sparx-state.js";
import type { CodecState } from "../../src/diagram-pivot/port.js";
import type { PivotMetadataFields } from "../../src/diagram-pivot/metadata-fields.js";

const XMI = "http://www.omg.org/spec/XMI/20131001", UML = "http://www.omg.org/spec/UML/20161101";
const ext = (inner: string): string => `<xmi:Extension extender="ea">${inner}</xmi:Extension>`;
const elementSheet = (id: string, inner: string): string => ext(`<elements><element xmi:idref="${id}">${inner}</element></elements>`);
const enc = new TextEncoder(), dec = (b: Uint8Array): string => new TextDecoder("utf-8", { fatal: true }).decode(b);
const doc = (modelBody: string, extBody = ""): Uint8Array => enc.encode(
  `<xmi:XMI xmlns:xmi="${XMI}" xmlns:uml="${UML}" xmi:version="2.5.1">` +
  `<xmi:Documentation exporter="SparxEA" exporterVersion="16.1"/>` +
  `<uml:Model xmi:type="uml:Model" xmi:id="M1" name="Root">${modelBody}</uml:Model>${extBody}</xmi:XMI>`);
const cls = (id: string, inner = ""): string => `<packagedElement xmi:type="uml:Class" xmi:id="${id}">${inner}</packagedElement>`;
const emptyState = (): CodecState => {
  const sealed = sealSparxState({ codec: "xmi", version: "0.1.0", bindings: [], baselines: [] });
  if (sealed.status !== "ok") throw new Error("state seal refused");
  return sealed.state;
};
type Admitted = Extract<XmiAdmitResult, { status: "ok" }>;
type Proj = Pick<XmiWriteInput, "profile" | "elements" | "relations" | "views" | "placements" | "routing">
  & { readonly metadata: NonNullable<XmiWriteInput["metadata"]> };
const admit = (bytes: Uint8Array, state?: CodecState): Admitted => {
  const res = admitXmi(bytes, state === undefined ? undefined : { state });
  if (res.status !== "ok") throw new Error(`admission refused: ${JSON.stringify(res.diagnostics)}`);
  return res;
};
const projected = (admitted: Admitted, kind: "erd" | "archimate"): Proj => {
  const res = kind === "archimate" ? projectXmiArchi(admitted) : projectXmiErd(admitted);
  if (res.status !== "ok") throw new Error(`projection refused: ${JSON.stringify(res.diagnostics)}`);
  return res;
};
const inputOf = (p: Proj): XmiWriteInput => ({ profile: p.profile, elements: p.elements, relations: p.relations, views: p.views, placements: p.placements, routing: p.routing, metadata: p.metadata });
const written = (r: XmiWriteResult): Uint8Array => {
  if (r.status !== "ok") throw new Error(`export refused: ${JSON.stringify(r.diagnostics)}`);
  return r.bytes;
};
const fieldsOf = (p: Proj): PivotMetadataFields | undefined => p.metadata[0]?.fields;const occurrences = (text: string, value: string): number => text.split(value).length - 1;

/** One round trip: the exported bytes, the re-admitted document and the
 * re-projection it yields. Export is repeated from the re-projection with the
 * same bindings, so a field the writer only synthesised once is caught. */
function roundTrip(bytes: Uint8Array, kind: "erd" | "archimate" = "erd") {
  const admitted = admit(bytes, emptyState()), proj = projected(admitted, kind);
  const once = written(writeXmi(inputOf(proj), { bindings: admitted.bindings, holder: admitted.holder }));
  const reAdmitted = admit(once, admitted.state), again = projected(reAdmitted, kind);
  const twice = written(writeXmi(inputOf(again), { bindings: reAdmitted.bindings ?? admitted.bindings }));
  return { proj, text: dec(once), again, twice: dec(twice) };
}

describe("Sparx XMI writer metadata constructs (M5c)", () => {
  it("m5c_annotation_reference_is_not_re_pointed_at_the_owning_element", () => {
    const { proj, text, again, twice } = roundTrip(doc(cls("C2") + cls("C1",
      `<ownedComment xmi:type="uml:Comment" xmi:id="CM1"><body>Note</body><annotatedElement xmi:idref="C2"/></ownedComment>`)));
    expect(fieldsOf(proj)?.description).toEqual([{ text: "Note" }]);
    // The reference names another element; ownership names C1. Neither is carried,
    // so the export must carry no reference rather than the wrong one.
    expect(text).not.toContain("<annotatedElement");
    expect(fieldsOf(again)?.description).toEqual([{ text: "Note" }]);
    expect(twice).toBe(text);
  });

  it("m5c_constraint_reference_is_not_re_pointed_at_the_owning_element", () => {
    const { proj, text, again, twice } = roundTrip(doc(cls("C2") + cls("C1",
      `<ownedRule xmi:type="uml:Constraint" xmi:id="R1" name="Rule"><constrainedElement xmi:idref="C2"/></ownedRule>`)));
    expect(fieldsOf(proj)?.constraints).toEqual([{ kind: "constraint", text: "Rule" }]);
    expect(text).not.toContain("<constrainedElement");
    expect(fieldsOf(again)?.constraints).toEqual([{ kind: "constraint", text: "Rule" }]);
    expect(twice).toBe(text);
  });

  it("m5c_comment_body_keeps_its_language_and_text", () => {
    const { proj, text, again, twice } = roundTrip(doc(cls("C1",
      `<ownedComment xmi:type="uml:Comment" xmi:id="CM1" xml:lang="en"><body xml:lang="en">Note</body></ownedComment>`)));
    expect(fieldsOf(proj)?.description).toEqual([{ lang: "en", text: "Note" }]);
    expect(text).toContain(`<body xml:lang="en">Note</body>`);
    expect(fieldsOf(again)?.description).toEqual([{ lang: "en", text: "Note" }]);
    expect(twice).toBe(text);
  });

  it("m5c_constraint_specification_keeps_its_expression_body", () => {
    const { proj, text, again, twice } = roundTrip(doc(cls("C1",
      `<ownedRule xmi:type="uml:Constraint" xmi:id="R1" name="Rule"><specification xmi:type="uml:OpaqueExpression" xmi:id="SP1"><body>self.ok</body></specification></ownedRule>`)));
    expect(fieldsOf(proj)?.constraints).toEqual([{ kind: "constraint", text: "self.ok" }]);
    expect(text).toContain(`<specification xmi:type="uml:OpaqueExpression"><body>self.ok</body></specification>`);
    expect(fieldsOf(again)?.constraints).toEqual([{ kind: "constraint", text: "self.ok" }]);
    expect(twice).toBe(text);
  });

  it("m5c_opaque_expression_language_stays_a_writer_fault_the_pivot_cannot_carry", () => {
    const { proj, text, again, twice } = roundTrip(doc(cls("C1",
      `<ownedRule xmi:type="uml:Constraint" xmi:id="R1" name="Rule"><specification xmi:type="uml:OpaqueExpression" xmi:id="SP1"><language>OCL</language><body>self.ok</body></specification></ownedRule>`)));
    // The expression body survives (M5c), so this case is the uml.spec proof.
    expect(text).toContain(`<body>self.ok</body>`);
    expect(fieldsOf(again)?.constraints).toEqual([{ kind: "constraint", text: "self.ok" }]);
    // The language does not: PivotMetadataConstraint is {kind,text} only, so the
    // writer would have to invent "OCL". uml.lang stays in exportFaults.
    expect(fieldsOf(proj)?.constraints).toEqual([{ kind: "constraint", text: "self.ok" }]);
    expect(text).not.toContain(`<language>`);
    expect(twice).toBe(text);
  });

  it("m5c_archimate_round_trip_keeps_the_comment_body_with_its_stereotype", () => {
    const { proj, text, again, twice } = roundTrip(doc(cls("C1",
      `<ownedComment xmi:type="uml:Comment" xmi:id="CM1" xml:lang="en"><body xml:lang="en">Note</body></ownedComment>`),
      elementSheet("C1", `<properties stereotype="ArchiMate_ApplicationComponent"/>`)), "archimate");
    expect(proj.profile).toBe("archimate@2");
    expect(fieldsOf(proj)?.description).toEqual([{ lang: "en", text: "Note" }]);
    expect(fieldsOf(proj)?.stereotype).toBe("ArchiMate_ApplicationComponent");
    expect(text).toContain(`stereotype="ArchiMate_ApplicationComponent"`);
    expect(text).toContain(`<body xml:lang="en">Note</body>`);
    expect(fieldsOf(again)?.description).toEqual([{ lang: "en", text: "Note" }]);
    expect(fieldsOf(again)?.stereotype).toBe("ArchiMate_ApplicationComponent");
    expect(twice).toBe(text);
  });

  it("m5c_relation_comment_survives_the_round_trip", () => {
    const association = `<packagedElement xmi:type="uml:Association" xmi:id="AS1">` +
      `<memberEnd xmi:idref="E1"/><memberEnd xmi:idref="E2"/>` +
      `<ownedEnd xmi:type="uml:Property" xmi:id="E1" type="C2"/><ownedEnd xmi:type="uml:Property" xmi:id="E2" type="C1"/>` +
      `<ownedComment xmi:type="uml:Comment" xmi:id="CM1"><body>Rel note</body></ownedComment></packagedElement>`;
    const { proj, text, again, twice } = roundTrip(doc(cls("C1") + cls("C2") + association));
    expect(proj.relations.length).toBe(1);
    expect(proj.metadata[0]?.subject.startsWith("relation/")).toBe(true);
    expect(fieldsOf(proj)?.description).toEqual([{ text: "Rel note" }]);
    expect(text).toContain(`<body>Rel note</body>`);
    expect(fieldsOf(again)?.description).toEqual([{ text: "Rel note" }]);
    expect(twice).toBe(text);
  });

  it("m5c_mixed_model_and_sheet_keeps_one_item_on_each_side", () => {
    const { proj, text, again, twice } = roundTrip(doc(
      cls("C1", `<ownedComment xmi:type="uml:Comment" xmi:id="CM1" xml:lang="en"><body xml:lang="en">Note</body></ownedComment>`),
      elementSheet("C1", `<notes xml:lang="en">Sheet</notes>`)));
    const both = [{ lang: "en", text: "Note" }, { lang: "en", text: "Sheet" }];
    expect(fieldsOf(proj)?.description).toEqual(both);
    // The model part carries the model-origin item and the sheet the sheet-origin
    // one: neither is written twice, and neither side is dropped.
    expect(text).toContain(`<body xml:lang="en">Note</body>`);
    expect(text).toContain(`<documentation value="Sheet" xml:lang="en"/>`);
    expect(occurrences(text, ">Note<")).toBe(1);
    expect(occurrences(text, "Note")).toBe(1);
    expect(occurrences(text, "Sheet")).toBe(1);
    expect(again.metadata.length).toBe(1);
    expect(fieldsOf(again)?.description).toEqual(both);
    expect(twice).toBe(text);
  });
});
