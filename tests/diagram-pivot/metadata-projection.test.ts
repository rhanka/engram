import { describe, expect, it } from "vitest";
import { validatePivotDocument, PIVOT_FORMAT_0_2_0 } from "../../src/diagram-pivot/contract.js";
import { semanticFacetDigest, viewsFacetDigest, metadataFacetDigest } from "../../src/diagram-pivot/carrier-facets.js";
import { projectMetadata, type MetadataTypeDeclaration } from "../../src/diagram-pivot/metadata-project.js";
import { canonicalBytes, digestOfPreimage } from "../../src/ontology-guardian/canonical.js";
type AnyDoc = Record<string, any>;
const el = (entity: string, attributes: AnyDoc = {}): AnyDoc => ({ entity, profile: "p", type: "box", name: entity, attributes, parts: [] });
const base = (extra: AnyDoc = {}): AnyDoc => ({ format: PIVOT_FORMAT_0_2_0, source: { entry: "e", fingerprint: "f", documentId: "d", revision: "1", references: [] }, profiles: [{ id: "p", pin: "1" }], elements: [el("ent-1"), el("ent-2")], relations: [{ relation: "rel-1", profile: "p", type: "link", attributes: {}, ends: [{ role: "source", entity: "ent-1" }, { role: "target", entity: "ent-2" }] }], views: [{ view: "view-main", name: "Main", kind: "structural", nodes: [{ occurrence: "occ-1", entity: "ent-1" }], edges: [] }], digests: { document: "1".repeat(64), projection: {} }, ...extra });
const P = (origin = "tool-file", at?: string, ref?: string): AnyDoc => ({ origin, ...(at ? { at } : {}), ...(ref ? { ref } : {}) });
const entry = (subject: string, kind: string, fields: AnyDoc, provenance: AnyDoc): AnyDoc => ({ subject, kind, fields, provenance });
const T0 = "2026-01-01T00:00:00Z"; const T1 = "2026-01-02T00:00:00Z";
const REGISTRY: readonly MetadataTypeDeclaration[] = [{ profile: "p", type: "box", attributes: [{ name: "owner", kind: "text", maxLength: 50 }, { name: "state", kind: "enum", values: ["draft", "active"] }, { name: "description", kind: "text", maxLength: 600 }] }, { profile: "p", type: "link", attributes: [{ name: "strength", kind: "text", maxLength: 50 }] }];
const aliasCand = (value: string, prov: AnyDoc): AnyDoc => entry("entity/ent-1", "entity", { alias: value }, { alias: prov });
const conflicts = (r: { diagnostics?: readonly AnyDoc[] }): AnyDoc[] => (r.diagnostics ?? []).filter((d) => d.code === "codec-metadata-conflict");
const ok = (r: { status: string }): AnyDoc => { if (r.status !== "ok") throw new Error(`status ${r.status}`); return r as AnyDoc; };
describe("MH2 metadata projection: promotion, merge, conflict rule", () => {
  it("promotes a declared tagged key with attribute provenance; an undeclared key stays tagged", () => {
    const cand = entry("entity/ent-1", "entity", { taggedValues: [{ key: "owner", value: "team-a" }, { key: "misc", value: "x" }] }, { "taggedValues#owner,,0": P(), "taggedValues#misc,,0": P() });
    const result = ok(projectMetadata(base(), [cand], REGISTRY));
    expect(result.pivot.elements[0].attributes.owner).toBe("team-a");
    expect(result.pivot.metadata[0].fields.taggedValues).toEqual([{ key: "misc", value: "x" }]);
    expect(result.pivot.metadata[0].provenance).toEqual({ "attributes.owner": P(), "taggedValues#misc,,0": P() });
    expect(validatePivotDocument(result.pivot).status).toBe("ok");
    const bad = ok(projectMetadata(base(), [entry("entity/ent-1", "entity", { taggedValues: [{ key: "state", value: "live" }] }, { "taggedValues#state,,0": P() })], REGISTRY));
    expect(bad.pivot.elements[0].attributes.state).toBeUndefined();
    expect(bad.pivot.metadata[0].fields.taggedValues).toEqual([{ key: "state", value: "live" }]);
  });
  it("changes the semantic digest for a promoted edit only, and the metadata digest for a facet-only edit", () => {
    const owner = (v: string): AnyDoc => entry("entity/ent-1", "entity", { taggedValues: [{ key: "owner", value: v }] }, { "taggedValues#owner,,0": P() });
    const a = ok(projectMetadata(base(), [aliasCand("Alpha", P())], REGISTRY)); const b = ok(projectMetadata(base(), [aliasCand("Beta", P())], REGISTRY));
    const c = ok(projectMetadata(base(), [owner("team-a")], REGISTRY)); const d = ok(projectMetadata(base(), [owner("team-b")], REGISTRY));
    expect(semanticFacetDigest(a.pivot)).toBe(semanticFacetDigest(b.pivot)); expect(viewsFacetDigest(a.pivot)).toBe(viewsFacetDigest(b.pivot));
    expect(metadataFacetDigest(a.pivot)).not.toBe(metadataFacetDigest(b.pivot)); expect(semanticFacetDigest(c.pivot)).not.toBe(semanticFacetDigest(d.pivot));
  });
  it("lets manual beat a newer tool-file candidate on a scalar field", () => {
    const result = ok(projectMetadata(base(), [aliasCand("ToolName", P("tool-file", T1)), aliasCand("ManualName", P("manual", T0))], REGISTRY));
    expect(result.pivot.metadata[0].fields.alias).toBe("ManualName");
  });
  it("omits a same-origin differing tie (two-way, three-way, missing at) with exactly one conflict diagnostic", () => {
    const mk = (v: string, at?: string): AnyDoc => aliasCand(v, P("tool-file", at));
    const two = ok(projectMetadata(base(), [mk("AlphaVal", T0), mk("BetaVal", T0)], REGISTRY));
    expect(two.pivot.metadata ?? []).toEqual([]); expect(conflicts(two)).toHaveLength(1);
    const message = conflicts(two)[0].message as string;
    expect(message).toContain("entity/ent-1"); expect(message).toContain("alias");
    expect(message).toContain(digestOfPreimage("AlphaVal")); expect(message).toContain(digestOfPreimage("BetaVal"));
    expect(message).not.toContain("AlphaVal"); expect(message).not.toContain("BetaVal");
    const three = ok(projectMetadata(base(), [mk("AlphaVal", T0), mk("BetaVal", T0), mk("GammaVal", T0)], REGISTRY));
    expect(conflicts(three)).toHaveLength(1); expect(conflicts(three)[0].message).toContain(digestOfPreimage("GammaVal"));
    const missing = ok(projectMetadata(base(), [mk("AlphaVal"), mk("BetaVal")], REGISTRY)); expect(conflicts(missing)).toHaveLength(1);
    const present = ok(projectMetadata(base(), [mk("AlphaVal"), mk("BetaVal", T0)], REGISTRY));
    expect(present.pivot.metadata[0].fields.alias).toBe("BetaVal"); expect(conflicts(present)).toHaveLength(0);
  });
  it("unions disjoint list items with distinct records and applies the scalar rule per shared identity", () => {
    const kw = ok(projectMetadata(base(), [entry("entity/ent-1", "entity", { keywords: ["b"] }, { "keywords#b": P("manual") }), entry("entity/ent-1", "entity", { keywords: ["a"] }, { "keywords#a": P() })], REGISTRY));
    expect(kw.pivot.metadata[0].fields.keywords).toEqual(["a", "b"]);
    expect(kw.pivot.metadata[0].provenance["keywords#a"]).toEqual(P()); expect(kw.pivot.metadata[0].provenance["keywords#b"]).toEqual(P("manual"));
    const tagged = ok(projectMetadata(base(), [entry("entity/ent-1", "entity", { alias: "keep", taggedValues: [{ key: "note", value: "v1" }] }, { alias: P(), "taggedValues#note,,0": P("tool-file", T0) }), entry("entity/ent-1", "entity", { taggedValues: [{ key: "note", value: "v2" }] }, { "taggedValues#note,,0": P("tool-file", T0) })], REGISTRY));
    expect(tagged.pivot.metadata[0].fields.alias).toBe("keep"); expect(tagged.pivot.metadata[0].fields.taggedValues).toBeUndefined(); expect(conflicts(tagged)).toHaveLength(1);
  });
  it("is invariant under candidate permutations, with canonical E4 order", () => {
    const c1 = entry("entity/ent-1", "entity", { alias: "Manual", keywords: ["k2"], description: [{ lang: "fr", text: "Bonjour" }] }, { alias: P("manual", T0), "keywords#k2": P("manual"), "description#fr,0": P("manual") });
    const c2 = entry("entity/ent-1", "entity", { alias: "Tool", keywords: ["k1"], description: [{ text: "Hello" }], taggedValues: [{ key: "owner", value: "team-a" }, { key: "misc", value: "x" }] }, { alias: P("tool-file", T1), "keywords#k1": P(), "description#,0": P(), "taggedValues#owner,,0": P(), "taggedValues#misc,,0": P() });
    const c3 = entry("entity/ent-1", "entity", { description: [{ lang: "en", text: "Hello en" }] }, { "description#en,0": P("web-export") });
    const results = [[c1, c2, c3], [c3, c1, c2], [c2, c3, c1]].map((candidates) => ok(projectMetadata(base(), candidates, REGISTRY)));
    const [first, ...rest] = results;
    for (const r of rest) { expect(r.pivot.metadata).toEqual(first.pivot.metadata); expect(r.pivot.elements).toEqual(first.pivot.elements); expect(r.diagnostics).toEqual(first.diagnostics); }
    expect(first.pivot.metadata[0].fields.alias).toBe("Manual");
    expect(first.pivot.metadata[0].fields.description).toEqual([{ text: "Hello" }, { lang: "en", text: "Hello en" }, { lang: "fr", text: "Bonjour" }]);
    expect(first.pivot.metadata[0].fields.keywords).toEqual(["k1", "k2"]);
  });
  it("keeps a French pair plus an English value under one definition, in per-language order (E1)", () => {
    const items = [{ key: "note", definitionRef: "def-note", valueKind: "text", lang: "fr", value: "un" }, { key: "note", definitionRef: "def-note", valueKind: "text", lang: "fr", value: "deux" }, { key: "note", definitionRef: "def-note", valueKind: "text", lang: "en", value: "one" }];
    const cand = entry("entity/ent-1", "entity", { taggedValues: items, description: [{ lang: "fr", text: "Bonjour" }, { text: "Hello" }] }, { "taggedValues#def-note,fr,0": P(), "taggedValues#def-note,fr,1": P(), "taggedValues#def-note,en,0": P(), "description#fr,0": P(), "description#,0": P() });
    const result = ok(projectMetadata(base(), [cand], REGISTRY)); const tagged = result.pivot.metadata[0].fields.taggedValues ?? [];
    expect(tagged).toHaveLength(3); expect(tagged.filter((i: AnyDoc) => i.lang === "fr").map((i: AnyDoc) => i.value)).toEqual(["un", "deux"]);
    expect(tagged.every((i: AnyDoc) => i.definitionRef === "def-note" && i.valueKind === "text")).toBe(true);
    expect(Object.keys(result.pivot.metadata[0].provenance)).toContain("taggedValues#def-note,fr,1");
    expect(result.pivot.metadata[0].fields.description).toEqual([{ text: "Hello" }, { lang: "fr", text: "Bonjour" }]);
  });
  it("keeps one copy with the predicted provenance on an equal-value tie, with no diagnostic (E4)", () => {
    const result = ok(projectMetadata(base(), [aliasCand("Same", P("manual", undefined, "b-ref")), aliasCand("Same", P("tool-file", T1, "a-ref"))], REGISTRY));
    expect(result.diagnostics).toEqual([]); expect(result.pivot.metadata[0].fields.alias).toBe("Same");
    expect(result.pivot.metadata[0].provenance.alias).toEqual(P("manual", undefined, "b-ref"));
  });
  it("coexists a declared scalar description with facet notes (E6)", () => {
    const cand = entry("entity/ent-1", "entity", { description: [{ text: "Hello" }, { lang: "fr", text: "Bonjour" }] }, { "description#,0": P(), "description#fr,0": P() });
    const first = ok(projectMetadata(base(), [cand], REGISTRY));
    expect(first.pivot.metadata[0].fields.description).toEqual([{ text: "Hello" }, { lang: "fr", text: "Bonjour" }]);
    expect(first.pivot.elements[0].attributes.description).toBe("Hello"); expect(first.pivot.metadata[0].provenance["attributes.description"]).toEqual(P());
    expect(canonicalBytes(first.pivot).split("Bonjour")).toHaveLength(2);
    const edited = entry("entity/ent-1", "entity", { description: [{ text: "Hello" }, { lang: "fr", text: "Salut" }] }, { "description#,0": P(), "description#fr,0": P("manual"), "attributes.description": P() });
    const second = ok(projectMetadata(first.pivot, [edited], REGISTRY));
    expect(second.pivot.elements[0].attributes.description).toBe("Hello");
    expect(semanticFacetDigest(second.pivot)).toBe(semanticFacetDigest(first.pivot)); expect(metadataFacetDigest(second.pivot)).not.toBe(metadataFacetDigest(first.pivot));
  });
  it("refuses an unmapped tagged key in strict mode and a candidate without its provenance record", () => {
    const strict = projectMetadata(base(), [entry("entity/ent-1", "entity", { taggedValues: [{ key: "misc", value: "x" }] }, { "taggedValues#misc,,0": P() })], REGISTRY, { strict: true });
    expect(strict.status).toBe("refused");
    if (strict.status === "refused") { expect(strict.diagnostics.map((d) => d.code)).toContain("codec-metadata-tagged-unmapped"); expect(strict.diagnostics[0]!.message).toContain("misc"); }
    const unprovenanced = projectMetadata(base(), [entry("entity/ent-1", "entity", { alias: "x" }, {})], REGISTRY);
    expect(unprovenanced.status).toBe("refused");
    if (unprovenanced.status === "refused") expect(unprovenanced.diagnostics.map((d) => d.code)).toContain("codec-metadata-provenance-missing");
  });
});
