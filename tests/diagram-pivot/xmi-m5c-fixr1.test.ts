// RED M5c review r1 fixes, test-first (REVIEW-M5c-gemini):
// R1 the writer never invents an <annotatedElement>/<constrainedElement> the
// pivot does not carry, so uml.ann and uml.conel stay pinned export faults next
// to uml.lang (option (b) of the brief: the pivot carries no such reference);
// R2 a blank direct <body> falls back to the rule name again;
// R3 a blank language is never emitted as an empty xml:lang.
import { describe, expect, it } from "vitest";
import { admitXmi, type XmiAdmitResult } from "../../src/diagram-pivot/xmi/xmi-admit.js";
import { XMI_CONSTRUCT_DISCRIMINATORS, runXmiExportDiscriminator } from "../../src/diagram-pivot/xmi/xmi-gate-discriminators.js";
import { runXmiSyntheticGate } from "../../src/diagram-pivot/xmi/xmi-gate.js";
import type { XmiGateProfile } from "../../src/diagram-pivot/xmi/xmi-gate.js";
import { projectXmiErd, type XmiErdProjection } from "../../src/diagram-pivot/xmi/xmi-map-erd.js";
import { constraintTextOf } from "../../src/diagram-pivot/xmi/xmi-map-metadata-helpers.js";
import { modelCommentKids } from "../../src/diagram-pivot/xmi/xmi-write-metadata.js";
import { at, elem, kid, XMLNS_NS, XMI_PINNED_UML_NS, XMI_PINNED_XMI_NS } from "../../src/diagram-pivot/xmi/xmi-write-helpers.js";
import { writeXmi, type XmiWriteInput, type XmiWriteResult } from "../../src/diagram-pivot/xmi/xmi-write.js";
import { writeXml } from "../../src/diagram-pivot/xml-write.js";
import { sealSparxState } from "../../src/diagram-pivot/sparx-state.js";
import type { XmlElement } from "../../src/diagram-pivot/xml-read.js";
import type { CodecState } from "../../src/diagram-pivot/port.js";

const XMI = "http://www.omg.org/spec/XMI/20131001", UML = "http://www.omg.org/spec/UML/20161101";
const PROFILES: readonly XmiGateProfile[] = ["archimate", "erd"];
const enc = new TextEncoder(), dec = (b: Uint8Array): string => new TextDecoder("utf-8", { fatal: true }).decode(b);
const VALID_EVIDENCE = { status: "externally-verified", digest: `sha256:${"0123456789abcdef".repeat(4)}`, verifier: "m5c-fixr1", acquired: "2026-01-01" };
const doc = (modelBody: string): Uint8Array => enc.encode(
  `<xmi:XMI xmlns:xmi="${XMI}" xmlns:uml="${UML}" xmi:version="2.5.1">` +
  `<xmi:Documentation exporter="SparxEA" exporterVersion="16.1"/>` +
  `<uml:Model xmi:type="uml:Model" xmi:id="M1" name="Root">${modelBody}</uml:Model></xmi:XMI>`);
const cls = (id: string, inner = ""): string => `<packagedElement xmi:type="uml:Class" xmi:id="${id}">${inner}</packagedElement>`;
const emptyState = (): CodecState => {
  const sealed = sealSparxState({ codec: "xmi", version: "0.1.0", bindings: [], baselines: [] });
  if (sealed.status !== "ok") throw new Error("state seal refused");
  return sealed.state;
};
type Admitted = Extract<XmiAdmitResult, { status: "ok" }>;
const admit = (bytes: Uint8Array, state?: CodecState): Admitted => {
  const res = admitXmi(bytes, state === undefined ? undefined : { state });
  if (res.status !== "ok") throw new Error(`admission refused: ${JSON.stringify(res.diagnostics)}`);
  return res;
};
const projected = (admitted: Admitted): XmiErdProjection => {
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

/** One round trip from a model body: exported bytes, the re-admitted document
 * and the re-projection it yields. Export is repeated from the re-projection so
 * a field the writer only synthesised once is caught. */
function roundTrip(modelBody: string) {
  const admitted = admit(doc(modelBody)), proj = projected(admitted);
  const bytes = written(writeXmi(inputOf(proj), { bindings: admitted.bindings, holder: admitted.holder }));
  const reAdmitted = admit(bytes, admitted.state), again = projected(reAdmitted);
  const twice = written(writeXmi(inputOf(again), { bindings: reAdmitted.bindings ?? admitted.bindings }));
  return { proj, text: dec(bytes), again, twice: dec(twice) };
}

describe("Sparx XMI writer metadata review r1 (M5c)", () => {
  it("fixr1_1_an_annotation_reference_the_pivot_cannot_carry_is_not_invented", () => {
    // The reference points OUTSIDE the owning element: ownership is C1, annotation is C2.
    const { proj, text, again, twice } = roundTrip(cls("C2") + cls("C1",
      `<ownedComment xmi:type="uml:Comment" xmi:id="CM1"><body>Note</body><annotatedElement xmi:idref="C2"/></ownedComment>`));
    expect(fieldsOf(proj)?.description).toEqual([{ text: "Note" }]);
    // The pivot carries no annotation reference, so the writer must not mint one:
    // an invented <annotatedElement idref="C1"> would annotate the wrong element.
    expect(text).not.toContain("<annotatedElement");
    expect(text).not.toContain(`idref="C2"`);
    expect(fieldsOf(again)?.description).toEqual([{ text: "Note" }]);
    expect(twice).toBe(text);
  });

  it("fixr1_1_a_constraint_reference_the_pivot_cannot_carry_is_not_invented", () => {
    const { proj, text, again, twice } = roundTrip(cls("C2") + cls("C1",
      `<ownedRule xmi:type="uml:Constraint" xmi:id="R1" name="Rule"><constrainedElement xmi:idref="C2"/></ownedRule>`));
    expect(fieldsOf(proj)?.constraints).toEqual([{ kind: "constraint", text: "Rule" }]);
    expect(text).not.toContain("<constrainedElement");
    expect(fieldsOf(again)?.constraints).toEqual([{ kind: "constraint", text: "Rule" }]);
    expect(twice).toBe(text);
  });

  it("fixr1_1_the_two_references_stay_pinned_export_faults_next_to_the_expression_language", () => {
    const state = emptyState();
    for (const id of ["uml.ann", "uml.conel"]) {
      expect(runXmiExportDiscriminator(XMI_CONSTRUCT_DISCRIMINATORS.find((d) => d.id === id)!, state), `${id}:dropped`).toBe(false);
    }
    const result = runXmiSyntheticGate({ schemaByteEvidence: VALID_EVIDENCE });
    for (const profile of PROFILES) {
      expect(result[profile].perConstruct.exportFaults, profile).toEqual(["uncovered:uml.ann", "uncovered:uml.conel", "uncovered:uml.lang"]);
    }
  });

  it("fixr1_2_a_blank_direct_body_falls_back_to_the_rule_name", () => {
    // A direct <body> under ownedRule is outside the admitted subset, so the
    // reader guard is proved on the mapper: every blank route reaches the name.
    const named = (children: readonly XmlElement[]): XmlElement => kid("ownedRule", [at("name", "Rule")], children);
    const spec = (children: readonly XmlElement[]): XmlElement => kid("ownedRule", [at("name", "Rule")], [kid("specification", [], children)]);
    expect(constraintTextOf(named([kid("body", [], [])]))).toBe("Rule");
    expect(constraintTextOf(named([kid("body", [], ["   "])]))).toBe("Rule");
    expect(constraintTextOf(kid("ownedRule", [at("name", "Rule"), at("body", "   ")], []))).toBe("Rule");
    expect(constraintTextOf(spec([kid("body", [], [])]))).toBe("Rule");
    // A body that carries text still wins over the name.
    expect(constraintTextOf(spec([kid("body", [], ["self.ok"])]))).toBe("self.ok");
  });

  it("fixr1_3_a_blank_language_is_never_emitted_as_an_empty_xml_lang", () => {
    const root = elem("root", null, [at("xmlns:xmi", XMI_PINNED_XMI_NS, XMLNS_NS), at("xmlns:uml", XMI_PINNED_UML_NS, XMLNS_NS)],
      modelCommentKids([{ lang: "  ", text: "Note" }, { text: "Plain" }]));
    const out = writeXml(root);
    if (out.status !== "ok") throw new Error(`serialisation refused: ${JSON.stringify(out.diagnostics)}`);
    const xml = dec(out.bytes);
    expect(xml).not.toContain("xml:lang");
    expect(xml).toContain(">Note<");
    expect(xml).toContain(">Plain<");
  });
});
