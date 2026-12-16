// RED r1 (O3 review round 1): reproduces every BLOCKING, MAJOR and MINOR
// witness from REVIEW-O3-chatgpt.md before fixing src/diagram-pivot/oef/*.
import { describe, expect, it } from "vitest";
import { classifyOef, oefDiagramRefs, oefElementRefs, oefModelRefs, oefNodeRefs, oefRelationshipRefs, projectOef } from "../../src/diagram-pivot/oef/oef-map.js";
import { deriveSourceId, resolveSparxIds } from "../../src/diagram-pivot/sparx-ids.js";
import type { CodecState } from "../../src/diagram-pivot/port.js";

const NS = "http://www.opengroup.org/xsd/archimate/3.0/", XSI = "http://www.w3.org/2001/XMLSchema-instance", D = "exchange-3.1";
const ENC = new TextEncoder(), EXPECT = { codec: "oef", version: "0.1.0" } as const;
const derived = (refs: readonly string[]): string => deriveSourceId(D, refs);
const state = (): CodecState => { const r = resolveSparxIds({ expect: EXPECT, presented: [] }); if (r.status !== "ok") throw new Error("empty state refused"); return r.state; };
const doc = (body: string, modelId = "m-r1"): Uint8Array => ENC.encode(`<model xmlns="${NS}" xmlns:xsi="${XSI}" identifier="${modelId}" version="1"><name>M</name>${body}</model>`);
const project = (body: string) => projectOef(doc(body), { state: state() });
const codesOf = (r: { status: string; diagnostics?: readonly { code: string }[] }): string[] =>
  r.status === "refused" ? (r.diagnostics ?? []).map((d) => d.code) : [];

function derivedNested(withRel: boolean, extraEl = ""): Uint8Array {
  const mR = oefModelRefs(), e1R = oefElementRefs("Node", 0), e2R = oefElementRefs("SystemSoftware", 0);
  const dR = oefDiagramRefs("Technology", 0), n1R = oefNodeRefs(dR, e1R, 0), n2R = oefNodeRefs(dR, e2R, 0);
  const rR = oefRelationshipRefs("Composition", e1R, e2R, 0);
  const body = `<element identifier="${derived(e1R)}" xsi:type="Node"><name>Host</name>${extraEl}</element>`
    + `<element identifier="${derived(e2R)}" xsi:type="SystemSoftware"><name>OS</name></element>`
    + (withRel ? `<relationship identifier="${derived(rR)}" xsi:type="Composition" source="${derived(e1R)}" target="${derived(e2R)}"/>` : "")
    + `<diagram identifier="${derived(dR)}" viewpoint="Technology"><name>Tech</name><node identifier="${derived(n1R)}" elementRef="${derived(e1R)}"><node identifier="${derived(n2R)}" elementRef="${derived(e2R)}"/></node></diagram>`;
  return doc(body, derived(mR));
}

function nestedXml(srcType: string, tgtType: string, rels: readonly string[], cont: "src" | "tgt" = "src"): string {
  const els = `<element identifier="e-s" xsi:type="${srcType}"><name>S</name></element><element identifier="e-t" xsi:type="${tgtType}"><name>T</name></element>`;
  const par = cont === "src" ? "e-s" : "e-t", kid = cont === "src" ? "e-t" : "e-s";
  const relXml = rels.map((t, i) => `<relationship identifier="r-${i}" xsi:type="${t}" source="e-s" target="e-t"/>`).join("");
  return `${els}${relXml}<diagram identifier="d-1" viewpoint="Application"><name>V</name><node identifier="o-p" elementRef="${par}"><node identifier="o-c" elementRef="${kid}"/></node></diagram>`;
}

describe("oef O3 review round 1 (r1_)", () => {
  it("r1_classify_refuses_invalid_nesting_and_metadata_without_export", () => {
    const noRel = derivedNested(false);
    expect(codesOf(projectOef(noRel))).toContain("codec-nesting-missing-relation");
    const clsNoRel = classifyOef(noRel);
    expect(clsNoRel.status).toBe("refused");
    expect(codesOf(clsNoRel)).toContain("codec-nesting-missing-relation");
    expect(clsNoRel).not.toHaveProperty("bytes");

    const badMeta = derivedNested(true, `<properties><property key="created" value="yesterday"/></properties>`);
    expect(codesOf(classifyOef(badMeta))).toContain("codec-metadata-invalid-value");

    const valid = classifyOef(derivedNested(true));
    expect(valid).toMatchObject({ status: "ok", fidelity: "full" });
    expect(valid).not.toHaveProperty("bytes");
    expect(valid).not.toHaveProperty("pivot");
  });

  it("r1_preserves_unused_property_definitions_and_refuses_incomplete_ones", () => {
    const unused = `<propertyDefinitions><propertyDefinition identifier="def-unused-1" type="number"><name xml:lang="en">budget</name></propertyDefinition></propertyDefinitions>`
      + `<element identifier="e1" xsi:type="BusinessActor"><name>Actor</name></element>`;
    const r = project(unused);
    expect(r.status).toBe("ok");
    if (r.status !== "ok") return;
    expect(r.report.definitions).toBe(1);
    expect(r.report.dropped).toEqual([]);
    expect(r.propertyDefinitions).toEqual([{ identifier: "def-unused-1", name: "budget", type: "number", lang: "en" }]);

    const noId = `<propertyDefinitions><propertyDefinition type="string"><name>orphan</name></propertyDefinition></propertyDefinitions>`;
    expect(codesOf(project(noId))).toContain("codec-input-invalid");
    const dupId = `<propertyDefinitions><propertyDefinition identifier="d1" type="string"><name>a</name></propertyDefinition><propertyDefinition identifier="d1" type="number"><name>b</name></propertyDefinition></propertyDefinitions>`;
    expect(codesOf(project(dupId))).toContain("codec-input-invalid");
  });

  it("r1_preserves_name_subject_language_sequence_and_refuses_repeated_names", () => {
    const onFirst = project(`<element identifier="e1" xsi:type="BusinessActor"><name xml:lang="fr">Acteur</name></element><element identifier="e2" xsi:type="BusinessObject"><name>Obj</name></element>`);
    const onSecond = project(`<element identifier="e1" xsi:type="BusinessActor"><name>Act</name></element><element identifier="e2" xsi:type="BusinessObject"><name xml:lang="fr">Acteur</name></element>`);
    expect(onFirst.status).toBe("ok"); expect(onSecond.status).toBe("ok");
    if (onFirst.status !== "ok" || onSecond.status !== "ok") return;
    const fr1 = onFirst.names.find((n) => n.lang === "fr"), fr2 = onSecond.names.find((n) => n.lang === "fr");
    expect(fr1).toEqual({ subject: `entity/${onFirst.pivot.elements[0]!.entity}`, text: "Acteur", lang: "fr", seq: 0 });
    expect(fr2).toEqual({ subject: `entity/${onSecond.pivot.elements[1]!.entity}`, text: "Acteur", lang: "fr", seq: 0 });
    expect(fr1?.subject).not.toBe(fr2?.subject);
    expect(onFirst.report).not.toHaveProperty("extraNames");
    const repeated = project(`<element identifier="e1" xsi:type="BusinessActor"><name>A</name><name>B</name></element>`);
    expect(codesOf(repeated)).toContain("codec-input-invalid");
  });

  it("r1_refuses_parallel_same_type_and_mixed_type_nesting_ambiguity", () => {
    const twoCompOneAccess = project(nestedXml("Grouping", "DataObject", ["Composition", "Composition", "Access"]));
    expect(twoCompOneAccess.status).toBe("refused");
    expect(codesOf(twoCompOneAccess)).toContain("codec-nesting-ambiguous-relation");

    const twoAccess = project(nestedXml("ApplicationComponent", "DataObject", ["Access", "Access"]));
    expect(codesOf(twoAccess)).toContain("codec-nesting-ambiguous-relation");

    const mixedTypes = project(nestedXml("Grouping", "DataObject", ["Composition", "Access"]));
    expect(codesOf(mixedTypes)).toContain("codec-nesting-ambiguous-relation");
  });

  it("r1_preserves_language_on_routed_scalar_and_collection_properties", () => {
    const body = `<element identifier="e1" xsi:type="BusinessActor"><name>A</name><properties>`
      + `<property key="alias"><value xml:lang="fr">Court</value></property>`
      + `<property key="keyword"><value xml:lang="en">core</value><value xml:lang="fr">core</value></property>`
      + `<property key="constraint"><value xml:lang="fr">doit</value></property>`
      + `<property key="constructor" value="safe"/>`
      + `</properties></element>`;
    const r = project(body);
    expect(r.status).toBe("ok");
    if (r.status !== "ok") return;
    const entry = r.pivot.metadata?.find((m) => m.subject === `entity/${r.pivot.elements[0]!.entity}`);
    expect(entry?.fields.alias).toBeUndefined();
    expect(entry?.fields.keywords).toBeUndefined();
    expect(entry?.fields.constraints).toBeUndefined();
    expect(entry?.fields.taggedValues).toEqual(expect.arrayContaining([
      { key: "alias", lang: "fr", value: "Court" },
      { key: "keyword", lang: "en", value: "core" },
      { key: "keyword", lang: "fr", value: "core" },
      { key: "constraint", lang: "fr", value: "doit" },
      { key: "constructor", value: "safe" },
    ]));
    expect(entry?.provenance["taggedValues#alias,fr,0"]).toMatchObject({ origin: "tool-file" });
    expect(entry?.provenance["taggedValues#keyword,en,0"]).toMatchObject({ origin: "tool-file" });
    expect(entry?.provenance["taggedValues#keyword,fr,0"]).toMatchObject({ origin: "tool-file" });
  });

  it("r1_verifies_realization_reversed_directions_and_wrapped_containers", () => {
    const realOk = project(nestedXml("ApplicationComponent", "ApplicationService", ["Realization"], "src"));
    expect(realOk.status).toBe("ok");
    if (realOk.status === "ok") {
      const kid = realOk.pivot.views[0]!.nodes.find((n) => n.parent !== undefined);
      expect(kid?.nestedBy).toBe(realOk.pivot.relations[0]!.relation);
    }
    for (const [src, tgt, rel, cont] of [
      ["ApplicationComponent", "ApplicationService", "Realization", "tgt"],
      ["ApplicationComponent", "DataObject", "Access", "tgt"],
      ["BusinessActor", "BusinessActor", "Specialization", "src"],
    ] as const) {
      expect(codesOf(project(nestedXml(src, tgt, [rel], cont))), `${rel}-reversed`).toContain("codec-nesting-invalid-relation");
    }
    const wrapped = project(`<elements><element identifier="e1" xsi:type="BusinessActor"><name>A</name></element><element identifier="e2" xsi:type="BusinessObject"><name>B</name></element></elements><relationships><relationship identifier="r1" xsi:type="Serving" source="e1" target="e2"/></relationships><diagrams><diagram identifier="d1" viewpoint="Application"><name>V</name><node identifier="o1" elementRef="e1"/></diagram></diagrams>`);
    expect(wrapped.status).toBe("ok");
    if (wrapped.status === "ok") expect([wrapped.pivot.elements.length, wrapped.pivot.relations.length, wrapped.pivot.views.length]).toEqual([2, 1, 1]);
  });
});
