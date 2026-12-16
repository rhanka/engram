import { describe, expect, it } from "vitest";
import { projectMetadata, type MetadataTypeDeclaration } from "../../src/diagram-pivot/metadata-project.js";
import { checkMetadataLeaks } from "../../src/diagram-pivot/metadata-check.js";
import { bindMetadataIdentifier, metadataBindingId, openMetadataBindings, restoreMetadataIdentifiers, sealMetadataBindings, substituteMetadataIdentifiers, type MetadataBindingKey, type MetadataBindings } from "../../src/diagram-pivot/metadata-bind.js";
import { sealState } from "../../src/diagram-pivot/state.js"; import { CODEC_STATE_FORMAT } from "../../src/diagram-pivot/codes.js";
import { semanticFacetDigest, metadataFacetDigest } from "../../src/diagram-pivot/carrier-facets.js";
import { canonicalBytes, digestOfPreimage } from "../../src/ontology-guardian/canonical.js"; import { PIVOT_FORMAT_0_2_0 } from "../../src/diagram-pivot/contract.js";
type AnyDoc = Record<string, any>;
const CTX = { dialect: "xmi-2.5.1" as const, tool: "toolA" }; const bkey = (sourceId: string, extender = "ext-1"): MetadataBindingKey => ({ dialect: "xmi-2.5.1", tool: "toolA", extender, sourceId });
const bindOk = (bindings: MetadataBindings, key: MetadataBindingKey, pivotKey: string): MetadataBindings => { const r = bindMetadataIdentifier(bindings, key, pivotKey); if (r.status !== "ok") throw new Error(`bind refused: ${r.diagnostics.map((d) => d.code).join(",")}`); return r.bindings; };
const codes = (r: { diagnostics?: readonly AnyDoc[] }): string[] => (r.diagnostics ?? []).map((d) => d.code as string);
const ok = (r: { status: string }): AnyDoc => { if (r.status !== "ok") throw new Error(`status ${r.status}: ${(r as AnyDoc).diagnostics?.map?.((d: AnyDoc) => d.code).join(",")}`); return r as AnyDoc; };
const sp = (text: string, raw: string, value: string = raw, point = "id"): AnyDoc => { const start = text.indexOf(raw); return { start, end: start + raw.length, point, raw, value }; };
const el = (entity: string, attributes: AnyDoc = {}): AnyDoc => ({ entity, profile: "p", type: "box", name: entity, attributes, parts: [] });
const base = (extra: AnyDoc = {}): AnyDoc => ({ format: PIVOT_FORMAT_0_2_0, source: { entry: "e", fingerprint: "f", documentId: "d", revision: "1", references: [] }, profiles: [{ id: "p", pin: "1" }], elements: [el("ent-1"), el("ent-2")], relations: [{ relation: "rel-1", profile: "p", type: "link", attributes: {}, ends: [{ role: "source", entity: "ent-1" }, { role: "target", entity: "ent-2" }] }], views: [{ view: "view-main", name: "Main", kind: "structural", nodes: [{ occurrence: "occ-1", entity: "ent-1" }], edges: [] }], digests: { document: "1".repeat(64), projection: {} }, ...extra });
const P = (origin = "tool-file"): AnyDoc => ({ origin }); const entry = (subject: string, kind: string, fields: AnyDoc, provenance: AnyDoc): AnyDoc => ({ subject, kind, fields, provenance });
const clone = (v: AnyDoc): AnyDoc => JSON.parse(JSON.stringify(v)) as AnyDoc; const conflicts = (r: AnyDoc): AnyDoc[] => (r.diagnostics ?? []).filter((d: AnyDoc) => d.code === "codec-metadata-conflict");
const REGISTRY: readonly MetadataTypeDeclaration[] = [{ profile: "p", type: "box", attributes: [{ name: "owner", kind: "text", maxLength: 50 }, { name: "state", kind: "enum", values: ["draft", "active"] }, { name: "description", kind: "text", maxLength: 600 }] }, { profile: "p", type: "link", attributes: [{ name: "strength", kind: "text", maxLength: 50 }] }];
const firstDesc = (): AnyDoc => ok(projectMetadata(base(), [entry("entity/ent-1", "entity", { description: [{ text: "Hello" }] }, { "description#,0": P() })], REGISTRY));
describe("MH2 round 3 witnesses (r3_)", () => {
  it("r3_bind_span_only_preserves_native_pivotkey_label", () => {
    const bindings = bindOk([], bkey("A"), "entity/B"); const text = `<ext id="A" label="entity/B"/>`;
    const sub = ok(substituteMetadataIdentifiers([{ extender: "ext-1", text, spans: [sp(text, "A")] }], bindings, CTX));
    expect(sub.fragments[0]!.text).toBe(`<ext id="entity/B" label="entity/B"/>`); expect(sub.fragments[0]!.spans[0]).toMatchObject({ value: "entity/B", raw: "entity/B" });
    const back = ok(restoreMetadataIdentifiers(sub.fragments, bindings, CTX)); expect(back.fragments[0]!.text).toBe(text);
  });
  it("r3_bind_decoded_span_substitutes_and_restores", () => {
    const bindings = bindOk([], bkey("secret"), "entity/ent-1");
    const t1 = `<ext id="secr&#101;t"/>`; const t2 = `<ext id="secr&#x65;t"/>`;
    const sub = ok(substituteMetadataIdentifiers([{ extender: "ext-1", text: t1, spans: [sp(t1, "secr&#101;t", "secret")] }, { extender: "ext-1", text: t2, spans: [sp(t2, "secr&#x65;t", "secret")] }], bindings, CTX));
    expect(sub.fragments.map((f) => f.text)).toEqual([`<ext id="entity/ent-1"/>`, `<ext id="entity/ent-1"/>`]);
    const back = ok(restoreMetadataIdentifiers(sub.fragments, bindings, CTX)); expect(back.fragments.map((f) => f.text)).toEqual([`<ext id="secret"/>`, `<ext id="secret"/>`]);
  });
  it("r3_bind_encoded_unbound_span_is_opaque", () => {
    const bindings = bindOk([], bkey("secret", "ext-2"), "entity/ent-1"); const text = `<ext id="secr&#101;t"/>`;
    const r = substituteMetadataIdentifiers([{ extender: "ext-1", text, spans: [sp(text, "secr&#101;t", "secret")] }], bindings, CTX);
    expect(r.status).toBe("refused"); if (r.status === "refused") expect(codes(r)).toContain("codec-metadata-binding-opaque");
  });
  it("r3_bind_derived_namespace_conflict", () => {
    const bindings = bindOk([], bkey("A"), "entity/B"); const text = `<ext id="A"/>`; const frag = [{ extender: "ext-1", text, spans: [sp(text, "A")] }];
    for (const derived of [["entity/B"], ["A"]]) { expect(codes(substituteMetadataIdentifiers(frag, bindings, { ...CTX, derived }))).toContain("codec-binding-conflict"); }
    const rtext = `<ext id="entity/B"/>`; const rfrag = [{ extender: "ext-1", text: rtext, spans: [sp(rtext, "entity/B")] }];
    for (const derived of [["entity/B"], ["A"]]) { expect(codes(restoreMetadataIdentifiers(rfrag, bindings, { ...CTX, derived }))).toContain("codec-binding-conflict"); }
    const clean = ok(substituteMetadataIdentifiers(frag, bindings, { ...CTX, derived: ["derived-1"] })); expect(clean.fragments[0]!.text).toBe(`<ext id="entity/B"/>`);
    const dtext = `<ext id="A" ref="derived-1"/>`; const dfrag = [{ extender: "ext-1", text: dtext, spans: [sp(dtext, "A"), sp(dtext, "derived-1")] }];
    const dsub = ok(substituteMetadataIdentifiers(dfrag, bindings, { ...CTX, derived: ["derived-1"] })); expect(dsub.fragments[0]!.text).toBe(`<ext id="entity/B" ref="derived-1"/>`);
    expect(ok(restoreMetadataIdentifiers(dsub.fragments, bindings, { ...CTX, derived: ["derived-1"] })).fragments[0]!.text).toBe(dtext);
  });
  it("r3_bind_source_pivot_overlap_conflict", () => {
    let bindings = bindOk([], bkey("A"), "entity/B");
    expect(codes(bindMetadataIdentifier(bindings, bkey("entity/B"), "entity/ent-9"))).toContain("codec-binding-conflict");
    bindings = bindOk([], bkey("B"), "entity/C"); expect(codes(bindMetadataIdentifier(bindings, bkey("A"), "B"))).toContain("codec-binding-conflict");
    const hand = [{ ...bkey("A"), pivotKey: "entity/B" }, { ...bkey("entity/B"), pivotKey: "entity/C" }] as MetadataBindings;
    expect(codes(sealMetadataBindings(undefined, "xmi", "1", hand))).toContain("codec-binding-conflict");
    const text = `<ext id="A"/>`; expect(codes(substituteMetadataIdentifiers([{ extender: "ext-1", text, spans: [sp(text, "A")] }], hand, CTX))).toContain("codec-binding-conflict");
    const state = ok(sealState({ codec: "xmi", version: "1", body: { format: CODEC_STATE_FORMAT, keys: [], recordBindings: { [metadataBindingId(bkey("A"))]: "entity/B", [metadataBindingId(bkey("entity/B"))]: "entity/C" }, bindings: [], baselines: [] } }));
    expect(codes(openMetadataBindings(state.state, { codec: "xmi", version: "1" }))).toContain("codec-binding-conflict");
  });
  it("r3_leak_decoded_serialized_forms", () => {
    let bindings = bindOk([], bkey("secret"), "entity/ent-1"); bindings = bindOk(bindings, bkey("A"), "entity/ent-2");
    const carrier = checkMetadataLeaks(bindings, { carrier: `<ext id="secr&#101;t"/>` }); expect(carrier).toHaveLength(1); expect(carrier[0]!.path).toBe("carrier");
    const report = checkMetadataLeaks(bindings, { report: { note: '"secr\\u0065t"' } }); expect(report).toHaveLength(1); expect(report[0]!.path).toBe("report.note");
    const diag = checkMetadataLeaks(bindings, { diagnostics: [{ message: "secr&#x65;t" }] }); expect(diag).toHaveLength(1);
    for (const d of [...carrier, ...report, ...diag]) { expect(d.code).toBe("codec-metadata-guid-leaked"); expect(d.message).not.toContain("secr"); expect(d.path ?? "").not.toContain("secr"); expect(d.message).not.toContain("&#"); }
    expect(checkMetadataLeaks(bindings, { pivot: { name: "Alpha" } })).toEqual([]);
    expect(checkMetadataLeaks(bindings, { carrier: `<ext id="secr&#101;t"/>`, report: { note: '"secr\\u0065t"' }, diagnostics: [{ message: "secr&#x65;t" }] })).toHaveLength(3);
  });
  it("r3_bind_unextractable_and_malformed_spans_refused_not_throw", () => {
    const bindings = bindOk([], bkey("secret"), "entity/ent-1"); const text = `<ext id="secret"/>`; const good = sp(text, "secret");
    const unex = substituteMetadataIdentifiers([{ extender: "ext-1", text, spans: [], unextractable: true }], bindings, CTX);
    expect(unex.status).toBe("refused"); if (unex.status === "refused") expect(codes(unex)).toContain("codec-metadata-binding-opaque");
    const overlap = substituteMetadataIdentifiers([{ extender: "ext-1", text, spans: [good, { start: good.start + 2, end: good.end, point: "id", raw: text.slice(good.start + 2, good.end), value: "x" }] }], bindings, CTX);
    expect(codes(overlap)).toContain("codec-input-invalid");
    const range = substituteMetadataIdentifiers([{ extender: "ext-1", text, spans: [{ start: 0, end: 999, point: "id", raw: "x", value: "secret" }] }], bindings, CTX); expect(codes(range)).toContain("codec-input-invalid");
    const nonStr = substituteMetadataIdentifiers([{ extender: "ext-1", text, spans: [{ ...good, value: 42 }] }], bindings, CTX); expect(codes(nonStr)).toContain("codec-input-invalid");
    const strList = substituteMetadataIdentifiers([{ extender: "ext-1", text, spans: ["secret"] }], bindings, CTX); expect(codes(strList)).toContain("codec-input-invalid");
    const badDerived = substituteMetadataIdentifiers([{ extender: "ext-1", text, spans: [good] }], bindings, { ...CTX, derived: 42 } as AnyDoc); expect(codes(badDerived)).toContain("codec-input-invalid");
  });
  it("r3_project_e6_attribute_edit_equal_provenance", () => {
    const first = firstDesc(); const edited = clone(first.pivot); edited.elements[0].attributes.description = "Yo";
    const r = ok(projectMetadata(edited, [], REGISTRY)); expect(r.pivot.metadata[0].fields.description).toEqual([{ text: "Yo" }]); expect(r.pivot.elements[0].attributes.description).toBe("Yo");
    expect(r.pivot.metadata[0].provenance["description#,0"]).toEqual(P()); expect(r.pivot.metadata[0].provenance["attributes.description"]).toEqual(P());
    expect(semanticFacetDigest(r.pivot)).not.toBe(semanticFacetDigest(first.pivot)); expect(metadataFacetDigest(r.pivot)).not.toBe(metadataFacetDigest(first.pivot));
  });
  it("r3_project_e6_facet_edit_equal_provenance_and_idempotent", () => {
    const first = firstDesc(); const edited = clone(first.pivot); edited.metadata[0].fields.description[0].text = "Hi";
    const r = ok(projectMetadata(edited, [], REGISTRY)); expect(r.pivot.elements[0].attributes.description).toBe("Hi"); expect(r.pivot.metadata[0].provenance["attributes.description"]).toEqual(P());
    const again = ok(projectMetadata(r.pivot, [], REGISTRY)); expect(again.pivot.metadata).toEqual(r.pivot.metadata);
    expect(semanticFacetDigest(again.pivot)).toBe(semanticFacetDigest(r.pivot)); expect(metadataFacetDigest(again.pivot)).toBe(metadataFacetDigest(r.pivot));
  });
  it("r3_project_e6_both_edited_divergent_conflict", () => {
    const first = firstDesc(); const edited = clone(first.pivot); edited.metadata[0].fields.description[0].text = "FacetText"; edited.elements[0].attributes.description = "AttrText";
    const r = ok(projectMetadata(edited, [], REGISTRY)); expect(r.pivot.metadata[0].fields.description).toEqual([{ text: "FacetText" }]); expect(r.pivot.elements[0].attributes.description).toBe("FacetText");
    expect(conflicts(r)).toHaveLength(1); expect(conflicts(r)[0].message).toContain(digestOfPreimage("FacetText")); expect(conflicts(r)[0].message).toContain(digestOfPreimage("AttrText"));
    expect(conflicts(r)[0].message).not.toContain("FacetText"); expect(conflicts(r)[0].message).not.toContain("AttrText");
    expect(conflicts(ok(projectMetadata(r.pivot, [], REGISTRY)))).toHaveLength(0);
  });
  it("r3_project_native_attribute_is_not_promoted", () => {
    const pivot = base(); pivot.elements[0].attributes = { owner: "native" };
    const r = ok(projectMetadata(pivot, [entry("entity/ent-1", "entity", { alias: "Alpha" }, { alias: P() })], REGISTRY));
    expect(r.pivot.elements[0].attributes.owner).toBe("native"); expect(r.pivot.metadata[0].promotedKeys ?? []).not.toContain("owner"); expect(r.pivot.metadata[0].provenance["attributes.owner"]).toBeUndefined();
    expect(ok(projectMetadata(r.pivot, [], REGISTRY)).pivot.elements[0].attributes.owner).toBe("native");
  });
  it("r3_project_promoted_membership_mismatch_refused", () => {
    const first = ok(projectMetadata(base(), [entry("entity/ent-1", "entity", { taggedValues: [{ key: "owner", value: "team-a" }] }, { "taggedValues#owner,,0": P() })], REGISTRY));
    const noRecord = clone(first.pivot); delete noRecord.metadata[0].provenance["attributes.owner"];
    expect(codes(projectMetadata(noRecord, [], REGISTRY))).toContain("codec-metadata-provenance-missing");
    const noAttr = clone(first.pivot); delete noAttr.elements[0].attributes.owner;
    expect(codes(projectMetadata(noAttr, [], REGISTRY))).toContain("codec-metadata-provenance-missing");
    const emptied = clone(first.pivot); emptied.metadata[0].promotedKeys = [];
    expect(codes(projectMetadata(emptied, [], REGISTRY))).toContain("codec-metadata-provenance-missing");
    const widened = clone(first.pivot); widened.metadata[0].promotedKeys = ["bogus", "owner"];
    expect(codes(projectMetadata(widened, [], REGISTRY))).toContain("codec-metadata-provenance-missing");
  });
  it("r3_project_registry_nested_validation_refused_not_throw", () => {
    const box = (attributes: AnyDoc): AnyDoc => ({ profile: "p", type: "box", attributes });
    const regs: AnyDoc[] = [[box([null])], [box([42])], [box([{ name: "state", kind: "enum" }])], [box([{ name: "state", kind: "enum", values: [42] }])], [box([{ name: "owner", kind: "text", maxLength: 0 }])], [box([{ name: "owner", kind: "text" }, { name: "owner", kind: "text" }])], [box([]), box([])], [box([{ name: "owner", kind: "text", values: ["x"] }])], [{ profile: " ", type: "box", attributes: [] }]];
    for (const reg of regs) { const pivot = base(); const before = canonicalBytes(pivot); const r = projectMetadata(pivot, [], reg); expect(r.status).toBe("refused"); expect(codes(r)).toContain("codec-input-invalid"); expect(canonicalBytes(pivot)).toBe(before); }
  });
  it("r3_project_promoted_keys_persist_across_reprojection", () => {
    const cand = entry("entity/ent-1", "entity", { description: [{ text: "Hello" }, { lang: "fr", text: "Bonjour" }], taggedValues: [{ key: "owner", value: "team-a" }] }, { "description#,0": P(), "description#fr,0": P(), "taggedValues#owner,,0": P() });
    const first = ok(projectMetadata(base(), [cand], REGISTRY)); expect(first.pivot.metadata[0].promotedKeys).toEqual(["description", "owner"]);
    const second = ok(projectMetadata(first.pivot, [], REGISTRY)); expect(second.pivot.metadata[0].promotedKeys).toEqual(["description", "owner"]);
    expect(ok(projectMetadata(second.pivot, [], REGISTRY)).pivot.metadata[0].promotedKeys).toEqual(["description", "owner"]);
    const edited = clone(first.pivot); edited.metadata[0].fields.description[1].text = "Salut"; const r = ok(projectMetadata(edited, [], REGISTRY));
    expect(r.pivot.elements[0].attributes.description).toBe("Hello"); expect(semanticFacetDigest(r.pivot)).toBe(semanticFacetDigest(first.pivot)); expect(metadataFacetDigest(r.pivot)).not.toBe(metadataFacetDigest(first.pivot)); expect(r.pivot.metadata[0].promotedKeys).toEqual(["description", "owner"]);
  });
});
