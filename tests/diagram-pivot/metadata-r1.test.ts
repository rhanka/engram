import { describe, expect, it } from "vitest"; import { validatePivotDocument, PIVOT_FORMAT_0_2_0 } from "../../src/diagram-pivot/contract.js";
import { semanticFacetDigest, metadataFacetDigest } from "../../src/diagram-pivot/carrier-facets.js"; import { projectMetadata, type MetadataTypeDeclaration } from "../../src/diagram-pivot/metadata-project.js";
import { checkMetadataLeaks, checkMetadataProvenance } from "../../src/diagram-pivot/metadata-check.js"; import { digestOfPreimage } from "../../src/ontology-guardian/canonical.js";
import { bindMetadataIdentifier, metadataBindingId, restoreMetadataIdentifiers, sealMetadataBindings, substituteMetadataIdentifiers, type MetadataBindingKey, type MetadataBindings } from "../../src/diagram-pivot/metadata-bind.js";
type AnyDoc = Record<string, any>;
const el = (entity: string, attributes: AnyDoc = {}): AnyDoc => ({ entity, profile: "p", type: "box", name: entity, attributes, parts: [] });
const base = (extra: AnyDoc = {}): AnyDoc => ({ format: PIVOT_FORMAT_0_2_0, source: { entry: "e", fingerprint: "f", documentId: "d", revision: "1", references: [] }, profiles: [{ id: "p", pin: "1" }], elements: [el("ent-1"), el("ent-2")], relations: [{ relation: "rel-1", profile: "p", type: "link", attributes: {}, ends: [{ role: "source", entity: "ent-1" }, { role: "target", entity: "ent-2" }] }], views: [{ view: "view-main", name: "Main", kind: "structural", nodes: [{ occurrence: "occ-1", entity: "ent-1" }], edges: [] }], digests: { document: "1".repeat(64), projection: {} }, ...extra });
const P = (origin = "tool-file", at?: string, ref?: string): AnyDoc => ({ origin, ...(at ? { at } : {}), ...(ref ? { ref } : {}) }); const entry = (subject: string, kind: string, fields: AnyDoc, provenance: AnyDoc): AnyDoc => ({ subject, kind, fields, provenance });
const T0 = "2026-01-01T00:00:00Z"; const T1 = "2026-01-02T00:00:00Z"; const clone = (v: AnyDoc): AnyDoc => JSON.parse(JSON.stringify(v)) as AnyDoc;
const REGISTRY: readonly MetadataTypeDeclaration[] = [{ profile: "p", type: "box", attributes: [{ name: "owner", kind: "text", maxLength: 50 }, { name: "state", kind: "enum", values: ["draft", "active"] }, { name: "description", kind: "text", maxLength: 600 }] }, { profile: "p", type: "link", attributes: [{ name: "strength", kind: "text", maxLength: 50 }] }];
const aliasCand = (value: string, prov: AnyDoc): AnyDoc => entry("entity/ent-1", "entity", { alias: value }, { alias: prov });
const conflicts = (r: { diagnostics?: readonly AnyDoc[] }): AnyDoc[] => (r.diagnostics ?? []).filter((d) => d.code === "codec-metadata-conflict"); const codes = (r: { diagnostics?: readonly AnyDoc[] }): string[] => (r.diagnostics ?? []).map((d) => d.code as string);
const ok = (r: { status: string }): AnyDoc => { if (r.status !== "ok") throw new Error(`status ${r.status} ${(r as AnyDoc).diagnostics?.map?.((d: AnyDoc) => d.code).join(",") ?? ""}`); return r as AnyDoc; };
const CTX = { dialect: "xmi-2.5.1" as const, tool: "toolA" }; const bkey = (sourceId: string, extender = "ext-1"): MetadataBindingKey => ({ dialect: "xmi-2.5.1", tool: "toolA", extender, sourceId });
const bindOk = (bindings: MetadataBindings, key: MetadataBindingKey, pivotKey: string): MetadataBindings => { const r = bindMetadataIdentifier(bindings, key, pivotKey); if (r.status !== "ok") throw new Error(`bind refused: ${r.diagnostics.map((d) => d.code).join(",")}`); return r.bindings; };
describe("MH2 review round 1 witnesses (r1_)", () => {
  it("r1_bind_single_pass_no_cascade", () => {
    let bindings = bindOk([], bkey("A"), "entity/B"); bindings = bindOk(bindings, bkey("B"), "entity/C");
    const sub = ok(substituteMetadataIdentifiers([{ extender: "ext-1", text: `<ext id="A" ref="B"/>`, identifiers: ["A", "B"] }], bindings, CTX)); expect(sub.fragments[0]!.text).toBe(`<ext id="entity/B" ref="entity/C"/>`);
    const back = ok(restoreMetadataIdentifiers(sub.fragments.map((f: AnyDoc) => ({ extender: f.extender, text: f.text, identifiers: ["entity/B", "entity/C"] })), bindings, CTX)); expect(back.fragments[0]!.text).toBe(`<ext id="A" ref="B"/>`);
  });
  it("r1_bind_reverse_collision_refused", () => {
    let bindings = bindOk([], bkey("old"), "entity/ent-1"); const clash = bindMetadataIdentifier(bindings, bkey("new"), "entity/ent-1");
    expect(clash.status).toBe("refused"); if (clash.status === "refused") expect(codes(clash)).toEqual(["codec-binding-conflict"]);
    bindings = bindOk(bindings, bkey("new", "ext-2"), "entity/ent-1"); expect(bindings).toHaveLength(2);
    const handcrafted = [{ ...bkey("old"), pivotKey: "entity/ent-1" }, { ...bkey("new"), pivotKey: "entity/ent-1" }] as MetadataBindings;
    const restored = restoreMetadataIdentifiers([{ extender: "ext-1", text: `<ext id="entity/ent-1"/>`, identifiers: ["entity/ent-1"] }], handcrafted, CTX);
    expect(restored.status).toBe("refused"); if (restored.status === "refused") expect(codes(restored)).toContain("codec-binding-conflict");
  });
  it("r1_bind_opaque_unlisted_bound_identifier", () => {
    const bindings = bindOk([], bkey("secret"), "entity/ent-1"); const opaque = substituteMetadataIdentifiers([{ extender: "ext-1", text: `<ext id="secret"/>`, identifiers: [] }], bindings, CTX);
    expect(opaque.status).toBe("refused"); if (opaque.status === "refused") expect(codes(opaque)).toContain("codec-metadata-binding-opaque");
    const unlisted = restoreMetadataIdentifiers([{ extender: "ext-1", text: `<ext id="entity/ent-1"/>`, identifiers: [] }], bindings, CTX); expect(unlisted.status).toBe("refused");
    if (unlisted.status === "refused") expect(codes(unlisted)).toContain("codec-binding-missing");
  });
  it("r1_bind_malformed_derived_and_bindings_refused_not_throw", () => {
    const bindings = bindOk([], bkey("secret"), "entity/ent-1");
    const badDerived = substituteMetadataIdentifiers([{ extender: "ext-1", text: `<ext id="secret"/>`, identifiers: ["secret"] }], bindings, { ...CTX, derived: 42 } as AnyDoc);
    expect(badDerived.status).toBe("refused"); if (badDerived.status === "refused") expect(codes(badDerived)).toContain("codec-input-invalid");
    expect(bindMetadataIdentifier([null] as AnyDoc, bkey("x"), "entity/ent-1").status).toBe("refused"); expect(substituteMetadataIdentifiers([{ extender: "ext-1", text: "secret", identifiers: ["secret"] }], [null] as AnyDoc, CTX).status).toBe("refused");
  });
  it("r1_leak_exact_token_and_sanitized_path", () => {
    let bindings = bindOk([], bkey("A"), "entity/ent-1"); bindings = bindOk(bindings, bkey("secret"), "entity/ent-2"); expect(checkMetadataLeaks(bindings, { pivot: { name: "Alpha" } })).toEqual([]);
    const keyed = checkMetadataLeaks(bindings, { pivot: { secret: 1 } }); expect(keyed.length).toBeGreaterThan(0); expect(keyed.every((d) => d.code === "codec-metadata-guid-leaked")).toBe(true);
    expect(keyed.every((d) => !(d.path ?? "").includes("secret") && !d.message.includes("secret"))).toBe(true);
    const payload = checkMetadataLeaks(bindings, { carrier: `<ext id="secret"/>` }); expect(payload).toHaveLength(1); expect(payload[0]!.path).toBe("carrier");
    const quadruple = checkMetadataLeaks(bindings, { report: { note: metadataBindingId(bkey("secret")) } }); expect(quadruple).toHaveLength(1); expect(quadruple[0]!.path).toBe("report.note");
  });
  it("r1_leak_each_artifact_independently", () => {
    const bindings = bindOk([], bkey("secret"), "entity/ent-1");
    const planted: AnyDoc = { carrier: `<ext id="secret"/>`, report: { note: "secret" }, diagnostics: [{ kind: "refused", code: "codec-input-invalid", message: "secret", path: "x" }] };
    for (const name of ["carrier", "report", "diagnostics"]) { const leaks = checkMetadataLeaks(bindings, { [name]: planted[name] }); expect(leaks).toHaveLength(1); expect(leaks[0]!.code).toBe("codec-metadata-guid-leaked"); expect((leaks[0]!.path ?? "").startsWith(name)).toBe(true); expect(leaks[0]!.message).not.toContain("secret"); }
  });
  it("r1_sealed_remap_and_reverse_seal_explicit_conflict", () => {
    const sealed = ok(sealMetadataBindings(undefined, "xmi", "1", bindOk([], bkey("elem-1"), "entity/ent-1")));
    const remapped = sealMetadataBindings(sealed.state, "xmi", "1", bindOk([], bkey("elem-1"), "entity/ent-2")); expect(remapped.status).toBe("refused");
    if (remapped.status !== "refused") throw new Error("sealed remap not refused"); expect(codes(remapped)).toEqual(["codec-binding-conflict"]);
    const colliding = [{ ...bkey("old"), pivotKey: "entity/ent-1" }, { ...bkey("new"), pivotKey: "entity/ent-1" }] as MetadataBindings; const badSeal = sealMetadataBindings(undefined, "xmi", "1", colliding);
    expect(badSeal.status).toBe("refused"); if (badSeal.status === "refused") expect(codes(badSeal)).toContain("codec-binding-conflict");
  });
  it("r1_project_e6_edit_direction", () => {
    const first = ok(projectMetadata(base(), [entry("entity/ent-1", "entity", { description: [{ text: "Hello" }] }, { "description#,0": P() })], REGISTRY));
    const textOnly = clone(first.pivot); textOnly.metadata[0].fields.description[0].text = "Hi"; const a = ok(projectMetadata(textOnly, [], REGISTRY));
    expect(a.pivot.metadata[0].fields.description).toEqual([{ text: "Hi" }]); expect(a.pivot.elements[0].attributes.description).toBe("Hi");
    const facetEdit = clone(first.pivot); facetEdit.metadata[0].fields.description[0].text = "Hi"; facetEdit.metadata[0].provenance["description#,0"] = P("manual"); const b = ok(projectMetadata(facetEdit, [], REGISTRY));
    expect(b.pivot.metadata[0].fields.description).toEqual([{ text: "Hi" }]); expect(b.pivot.elements[0].attributes.description).toBe("Hi"); expect(b.pivot.metadata[0].provenance["attributes.description"]).toEqual(P("manual"));
    const attrEdit = clone(first.pivot); attrEdit.elements[0].attributes.description = "Yo"; attrEdit.metadata[0].provenance["attributes.description"] = P("manual"); const c = ok(projectMetadata(attrEdit, [], REGISTRY));
    expect(c.pivot.metadata[0].fields.description).toEqual([{ text: "Yo" }]); expect(c.pivot.elements[0].attributes.description).toBe("Yo"); expect(c.pivot.metadata[0].provenance["description#,0"]).toEqual(P("manual"));
  });
  it("r1_project_promotion_preserves_typed_items_and_tagged_description", () => {
    const cand = entry("entity/ent-1", "entity", { description: [{ text: "Hello" }], taggedValues: [{ key: "owner", valueKind: "text", value: "team-a" }, { key: "description", value: "tagged-desc" }] }, { "description#,0": P(), "taggedValues#owner,,0": P(), "taggedValues#description,,0": P() });
    const result = ok(projectMetadata(base(), [cand], REGISTRY)); expect(result.pivot.elements[0].attributes.owner).toBeUndefined(); expect(result.pivot.elements[0].attributes.description).toBe("Hello");
    expect(result.pivot.metadata[0].fields.taggedValues).toEqual([{ key: "description", value: "tagged-desc" }, { key: "owner", valueKind: "text", value: "team-a" }]);
    expect(result.pivot.metadata[0].provenance["attributes.owner"]).toBeUndefined(); expect(result.pivot.metadata[0].provenance["taggedValues#owner,,0"]).toEqual(P());
    expect(result.pivot.metadata[0].provenance["taggedValues#description,,0"]).toEqual(P()); expect(validatePivotDocument(result.pivot).status).toBe("ok");
  });
  it("r1_project_description_over_limit_not_promoted", () => {
    const long = "x".repeat(601); const result = ok(projectMetadata(base(), [entry("entity/ent-1", "entity", { description: [{ text: long }] }, { "description#,0": P() })], REGISTRY));
    expect(result.pivot.metadata[0].fields.description).toEqual([{ text: long }]); expect(result.pivot.elements[0].attributes.description).toBeUndefined(); expect(result.pivot.metadata[0].provenance["attributes.description"]).toBeUndefined();
    const exact = "y".repeat(600); const atLimit = ok(projectMetadata(base(), [entry("entity/ent-1", "entity", { description: [{ text: exact }] }, { "description#,0": P() })], REGISTRY)); expect(atLimit.pivot.elements[0].attributes.description).toBe(exact);
  });
  it("r1_project_merged_keywords_over_limit_refused", () => {
    const kwCand = (words: string[]): AnyDoc => entry("entity/ent-1", "entity", { keywords: words }, Object.fromEntries(words.map((w) => [`keywords#${w}`, P()])));
    const a = Array.from({ length: 16 }, (_, i) => `ka${i}`); const b = Array.from({ length: 16 }, (_, i) => `kb${i}`); const merged = projectMetadata(base(), [kwCand(a), kwCand(b)], REGISTRY);
    expect(merged.status).toBe("refused"); if (merged.status === "refused") { expect(codes(merged)).toContain("codec-metadata-invalid-value"); expect(codes(merged)).not.toContain("codec-metadata-oversize"); }
    const single = projectMetadata(base(), [kwCand([...a, "extra"])], REGISTRY); expect(single.status).toBe("refused"); if (single.status === "refused") expect(codes(single)).toContain("codec-metadata-invalid-value");
    const many = Array.from({ length: 33 }, (_, i) => ({ key: `t${i}`, value: "v" })); const tagged = projectMetadata(base(), [entry("entity/ent-1", "entity", { taggedValues: many }, Object.fromEntries(many.map((t) => [`taggedValues#${t.key},,0`, P()])))], REGISTRY);
    expect(tagged.status).toBe("refused"); if (tagged.status === "refused") { expect(codes(tagged)).toContain("codec-metadata-invalid-value"); expect(codes(tagged)).not.toContain("codec-metadata-oversize"); }
  });
  it("r1_project_aggregate_oversize_refused", () => {
    const elements = Array.from({ length: 2049 }, (_, i) => el(`ent-${i}`)); const result = projectMetadata(base({ elements }), elements.map((e: AnyDoc) => entry(`entity/${e.entity}`, "entity", { alias: "A" }, { alias: P() })), REGISTRY);
    expect(result.status).toBe("refused"); if (result.status === "refused") expect(codes(result)).toContain("codec-metadata-oversize");
  });
  it("r1_project_timestamp_instant_precedence_and_ties", () => {
    const later = ok(projectMetadata(base(), [aliasCand("EarlyVal", P("tool-file", T0)), aliasCand("LaterVal", P("tool-file", "2026-01-01T00:00:00.500Z"))], REGISTRY)); expect(later.pivot.metadata[0].fields.alias).toBe("LaterVal"); expect(conflicts(later)).toEqual([]);
    const equalInstant = ok(projectMetadata(base(), [aliasCand("AlphaVal", P("tool-file", T0)), aliasCand("BetaVal", P("tool-file", "2026-01-01T00:00:00.000Z"))], REGISTRY));
    expect(equalInstant.pivot.metadata ?? []).toEqual([]); expect(conflicts(equalInstant)).toHaveLength(1);
    const offset = ok(projectMetadata(base(), [aliasCand("GammaVal", P("tool-file", "2026-01-01T01:00:00+01:00")), aliasCand("DeltaVal", P("tool-file", T0))], REGISTRY));
    expect(offset.pivot.metadata ?? []).toEqual([]); expect(conflicts(offset)).toHaveLength(1);
    const repr = ok(projectMetadata(base(), [aliasCand("Same", P("tool-file", T0, "r")), aliasCand("Same", P("tool-file", "2026-01-01T00:00:00+00:00", "r"))], REGISTRY)); expect(repr.pivot.metadata[0].provenance.alias.at).toBe("2026-01-01T00:00:00+00:00"); expect(conflicts(repr)).toEqual([]);
  });
  it("r1_project_malformed_inputs_refused_not_throw", () => {
    const noProv = projectMetadata(base(), [{ subject: "entity/ent-1", kind: "entity", fields: { alias: "x" } } as AnyDoc], REGISTRY); expect(noProv.status).toBe("refused");
    if (noProv.status === "refused") expect(codes(noProv)).toContain("codec-metadata-provenance-missing");
    expect(projectMetadata(base(), [null] as AnyDoc, REGISTRY).status).toBe("refused"); expect(projectMetadata(base(), [entry("entity/ent-1", "entity", { description: [null] }, { "description#,0": P() })], REGISTRY).status).toBe("refused");
    expect(projectMetadata(base(), [entry("entity/ent-1", "entity", { alias: "x" }, { alias: 42 })], REGISTRY).status).toBe("refused");
    const direct = checkMetadataProvenance({ subject: "entity/ent-1", kind: "entity", fields: { alias: "x" } } as AnyDoc, {}); expect(direct.map((d) => d.code)).toContain("codec-metadata-provenance-missing");
  });
  it("r1_project_promoted_provenance_bidirectional", () => {
    const first = ok(projectMetadata(base(), [entry("entity/ent-1", "entity", { taggedValues: [{ key: "owner", value: "team-a" }] }, { "taggedValues#owner,,0": P() })], REGISTRY));
    const noRecord = clone(first.pivot); delete noRecord.metadata[0].provenance["attributes.owner"]; const refused = projectMetadata(noRecord, [], REGISTRY);
    expect(refused.status).toBe("refused"); if (refused.status === "refused") expect(codes(refused)).toContain("codec-metadata-provenance-missing");
    const noAttr = clone(first.pivot); delete noAttr.elements[0].attributes.owner; const refused2 = projectMetadata(noAttr, [], REGISTRY);
    expect(refused2.status).toBe("refused"); if (refused2.status === "refused") expect(codes(refused2)).toContain("codec-metadata-provenance-missing");
  });
  it("r1_project_all_six_permutations_agree", () => {
    const c1 = entry("entity/ent-1", "entity", { alias: "Manual", keywords: ["k2"], description: [{ lang: "fr", text: "Bonjour" }] }, { alias: P("manual", T0), "keywords#k2": P("manual"), "description#fr,0": P("manual") });
    const c2 = entry("entity/ent-1", "entity", { alias: "Tool", keywords: ["k1"], description: [{ text: "Hello" }], taggedValues: [{ key: "owner", value: "team-a" }, { key: "misc", value: "x" }] }, { alias: P("tool-file", T1), "keywords#k1": P(), "description#,0": P(), "taggedValues#owner,,0": P(), "taggedValues#misc,,0": P() });
    const c3 = entry("entity/ent-1", "entity", { description: [{ lang: "en", text: "Hello en" }] }, { "description#en,0": P("web-export") });
    const results = [[c1, c2, c3], [c1, c3, c2], [c2, c1, c3], [c2, c3, c1], [c3, c1, c2], [c3, c2, c1]].map((cs) => ok(projectMetadata(base(), cs, REGISTRY))); const [first, ...rest] = results;
    for (const r of rest) { expect(r.pivot.metadata).toEqual(first.pivot.metadata); expect(r.pivot.elements).toEqual(first.pivot.elements); expect(r.diagnostics).toEqual(first.diagnostics); }
  });
  it("r1_project_same_rank_ref_ties_equal_and_differing", () => {
    const equal = ok(projectMetadata(base(), [aliasCand("Same", P("manual", undefined, "b-ref")), aliasCand("Same", P("manual", undefined, "a-ref"))], REGISTRY));
    expect(equal.diagnostics).toEqual([]); expect(equal.pivot.metadata[0].provenance.alias).toEqual(P("manual", undefined, "a-ref"));
    const item = (v: string, ref: string): AnyDoc => entry("entity/ent-1", "entity", { taggedValues: [{ key: "note", value: v }] }, { "taggedValues#note,,0": P("manual", T0, ref) });
    const differing = ok(projectMetadata(base(), [item("v1", "b-ref"), item("v2", "a-ref")], REGISTRY)); expect(differing.pivot.metadata ?? []).toEqual([]); expect(conflicts(differing)).toHaveLength(1);
    expect(conflicts(differing)[0].message).toContain("a-ref"); expect(conflicts(differing)[0].message).toContain("b-ref"); expect(conflicts(differing)[0].message).toContain(digestOfPreimage({ key: "note", value: "v1" })); expect(conflicts(differing)[0].message).toContain(digestOfPreimage({ key: "note", value: "v2" }));
  });
  it("r1_project_selected_entry_edit_and_notes_export", () => {
    const first = ok(projectMetadata(base(), [entry("entity/ent-1", "entity", { description: [{ text: "Hello" }, { lang: "fr", text: "Bonjour" }] }, { "description#,0": P(), "description#fr,0": P() })], REGISTRY));
    expect(first.pivot.metadata[0].fields.description).toEqual([{ text: "Hello" }, { lang: "fr", text: "Bonjour" }]); expect(first.pivot.elements[0].attributes.description).toBe("Hello");
    const second = ok(projectMetadata(first.pivot, [entry("entity/ent-1", "entity", { description: [{ text: "Hi" }, { lang: "fr", text: "Bonjour" }] }, { "description#,0": P("manual"), "description#fr,0": P() })], REGISTRY));
    expect(second.pivot.metadata[0].fields.description).toEqual([{ text: "Hi" }, { lang: "fr", text: "Bonjour" }]); expect(second.pivot.elements[0].attributes.description).toBe("Hi"); expect(semanticFacetDigest(second.pivot)).not.toBe(semanticFacetDigest(first.pivot));
    const third = ok(projectMetadata(first.pivot, [entry("entity/ent-1", "entity", { description: [{ text: "Hello" }, { lang: "fr", text: "Salut" }] }, { "description#,0": P(), "description#fr,0": P("manual") })], REGISTRY));
    expect(third.pivot.elements[0].attributes.description).toBe("Hello"); expect(semanticFacetDigest(third.pivot)).toBe(semanticFacetDigest(first.pivot)); expect(metadataFacetDigest(third.pivot)).not.toBe(metadataFacetDigest(first.pivot));
  });
});
