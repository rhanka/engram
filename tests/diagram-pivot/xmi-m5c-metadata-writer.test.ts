// RED M5c — the five metadata constructs the M6 gate pinned as writer drops
// (NOTE-M6-export-proof §1-§3): the annotation reference, the constraint
// reference, the comment body with its language, the constraint specification
// body, and the opaque-expression language. Each test is a round trip
// pivot -> XMI -> admit -> project and asserts the distinguishing field on the
// round-tripped output, never on the input.
import { describe, expect, it } from "vitest";
import { admitXmi } from "../../src/diagram-pivot/xmi/xmi-admit.js";
import { projectXmiErd, type XmiErdProjection } from "../../src/diagram-pivot/xmi/xmi-map-erd.js";
import { writeXmi, type XmiWriteInput, type XmiWriteResult } from "../../src/diagram-pivot/xmi/xmi-write.js";
import { sealSparxState } from "../../src/diagram-pivot/sparx-state.js";
import type { CodecState } from "../../src/diagram-pivot/port.js";

const XMI = "http://www.omg.org/spec/XMI/20131001", UML = "http://www.omg.org/spec/UML/20161101";
const enc = new TextEncoder(), dec = (b: Uint8Array): string => new TextDecoder("utf-8", { fatal: true }).decode(b);
const doc = (inner: string): Uint8Array => enc.encode(
  `<xmi:XMI xmlns:xmi="${XMI}" xmlns:uml="${UML}" xmi:version="2.5.1">` +
  `<xmi:Documentation exporter="SparxEA" exporterVersion="16.1"/>` +
  `<uml:Model xmi:type="uml:Model" xmi:id="M1" name="Root"><packagedElement xmi:type="uml:Class" xmi:id="C1">${inner}</packagedElement></uml:Model></xmi:XMI>`);
const emptyState = (): CodecState => {
  const sealed = sealSparxState({ codec: "xmi", version: "0.1.0", bindings: [], baselines: [] });
  if (sealed.status !== "ok") throw new Error("state seal refused");
  return sealed.state;
};
const admit = (bytes: Uint8Array, state?: CodecState) => {
  const res = admitXmi(bytes, state === undefined ? undefined : { state });
  if (res.status !== "ok") throw new Error(`admission refused: ${JSON.stringify(res.diagnostics)}`);
  return res;
};
const projected = (admitted: ReturnType<typeof admit>): XmiErdProjection => {
  const res = projectXmiErd(admitted);
  if (res.status !== "ok") throw new Error(`projection refused: ${JSON.stringify(res.diagnostics)}`);
  return res;
};
const inputOf = (p: XmiErdProjection): XmiWriteInput => ({ profile: p.profile, elements: p.elements, relations: p.relations, views: p.views, placements: p.placements, routing: p.routing, metadata: p.metadata });
const written = (r: XmiWriteResult): Uint8Array => {
  if (r.status !== "ok") throw new Error(`export refused: ${JSON.stringify(r.diagnostics)}`);
  return r.bytes;
};
const fieldsOf = (p: XmiErdProjection) => p.metadata[0]?.fields;

/** One round trip: the exported bytes, the re-admitted document and the
 * re-projection it yields. Export is repeated from the re-projection with the
 * same bindings, so a field the writer only synthesised once is caught. */
function roundTrip(inner: string) {
  const admitted = admit(doc(inner), emptyState()), proj = projected(admitted);
  const bytes = written(writeXmi(inputOf(proj), { bindings: admitted.bindings, holder: admitted.holder }));
  const reAdmitted = admit(bytes, admitted.state), again = projected(reAdmitted);
  const twice = written(writeXmi(inputOf(again), { bindings: reAdmitted.bindings ?? admitted.bindings }));
  return { proj, text: dec(bytes), again, twice: dec(twice) };
}

describe("Sparx XMI writer metadata constructs (M5c)", () => {
  it("m5c_annotation_reference_survives_the_round_trip_from_outside_the_comment", () => {
    const { proj, text, again, twice } = roundTrip(
      `<ownedComment xmi:type="uml:Comment" xmi:id="CM1"><body>Note</body><annotatedElement xmi:idref="C1"/></ownedComment>`);
    expect(fieldsOf(proj)?.description).toEqual([{ text: "Note" }]);
    expect(text).toContain(`<annotatedElement xmi:idref="C1"/>`);
    expect(fieldsOf(again)?.description).toEqual([{ text: "Note" }]);
    expect(twice).toBe(text);
  });

  it("m5c_constraint_reference_survives_the_round_trip_from_outside_the_rule", () => {
    const { proj, text, again } = roundTrip(
      `<ownedRule xmi:type="uml:Constraint" xmi:id="R1" name="Rule"><constrainedElement xmi:idref="C1"/></ownedRule>`);
    expect(fieldsOf(proj)?.constraints).toEqual([{ kind: "constraint", text: "Rule" }]);
    expect(text).toContain(`<constrainedElement xmi:idref="C1"/>`);
    expect(fieldsOf(again)?.constraints).toEqual([{ kind: "constraint", text: "Rule" }]);
  });

  it("m5c_comment_body_keeps_its_language_and_text", () => {
    const { proj, text, again } = roundTrip(
      `<ownedComment xmi:type="uml:Comment" xmi:id="CM1" xml:lang="en"><body xml:lang="en">Note</body></ownedComment>`);
    expect(fieldsOf(proj)?.description).toEqual([{ lang: "en", text: "Note" }]);
    expect(text).toContain(`<body xml:lang="en">Note</body>`);
    expect(fieldsOf(again)?.description).toEqual([{ lang: "en", text: "Note" }]);
  });

  it("m5c_constraint_specification_keeps_its_expression_body", () => {
    const { proj, text, again } = roundTrip(
      `<ownedRule xmi:type="uml:Constraint" xmi:id="R1" name="Rule"><specification xmi:type="uml:OpaqueExpression" xmi:id="SP1"><body>self.ok</body></specification></ownedRule>`);
    expect(fieldsOf(proj)?.constraints).toEqual([{ kind: "constraint", text: "self.ok" }]);
    expect(text).toContain(`<specification xmi:type="uml:OpaqueExpression"><body>self.ok</body></specification>`);
    expect(fieldsOf(again)?.constraints).toEqual([{ kind: "constraint", text: "self.ok" }]);
  });

  it("m5c_opaque_expression_language_stays_a_writer_fault_the_pivot_cannot_carry", () => {
    const { proj, text, again } = roundTrip(
      `<ownedRule xmi:type="uml:Constraint" xmi:id="R1" name="Rule"><specification xmi:type="uml:OpaqueExpression" xmi:id="SP1"><language>OCL</language><body>self.ok</body></specification></ownedRule>`);
    // The expression body survives (M5c), so this case is the uml.spec proof.
    expect(text).toContain(`<body>self.ok</body>`);
    expect(fieldsOf(again)?.constraints).toEqual([{ kind: "constraint", text: "self.ok" }]);
    // The language does not: PivotMetadataConstraint is {kind,text} only, so the
    // writer would have to invent "OCL". uml.lang stays in exportFaults.
    expect(fieldsOf(proj)?.constraints).toEqual([{ kind: "constraint", text: "self.ok" }]);
    expect(text).not.toContain(`<language>`);
  });
});
