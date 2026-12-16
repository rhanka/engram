import { describe, expect, it } from "vitest";
import Ajv2020 from "ajv/dist/2020.js";
import schema010 from "../../src/diagram-pivot/schema/pivot-0.1.0.json" with { type: "json" };
import schema020 from "../../src/diagram-pivot/schema/pivot-0.2.0.json" with { type: "json" };
import { downgradePivotDocument, validatePivotDocument, PIVOT_FORMAT_0_1_0, PIVOT_FORMAT_0_2_0 } from "../../src/diagram-pivot/contract.js";
import { semanticFacetDigest, viewsFacetDigest } from "../../src/diagram-pivot/carrier-facets.js";
import { canonicalBytes } from "../../src/ontology-guardian/canonical.js";
import { constraintProvenanceKey, descriptionProvenanceKey, documentProvenanceKey, keywordProvenanceKey, taggedValueProvenanceKey } from "../../src/diagram-pivot/metadata-fields.js";

type AnyDoc = Record<string, any>;
const ajv = new Ajv2020({ strict: true, allErrors: true });
const validate010 = ajv.compile(schema010);
const validate020 = ajv.compile(schema020);
const codesOf = (r: { status: string; diagnostics?: readonly { code: string }[] }): string[] => (r.status === "refused" ? (r.diagnostics ?? []).map((d) => d.code) : []);
const el = (entity: string): AnyDoc => ({ entity, profile: "p", type: "box", name: entity, attributes: {}, parts: [] });
const base = (extra: AnyDoc = {}): AnyDoc => ({
  format: PIVOT_FORMAT_0_2_0,
  source: { entry: "e", fingerprint: "f", documentId: "d", revision: "1", references: [] },
  profiles: [{ id: "p", pin: "1" }],
  elements: [el("ent-1"), el("ent-2")],
  relations: [{ relation: "rel-1", profile: "p", type: "link", attributes: {}, ends: [{ role: "source", entity: "ent-1" }, { role: "target", entity: "ent-2" }] }],
  views: [{ view: "view-main", name: "Main", kind: "structural", nodes: [{ occurrence: "occ-1", entity: "ent-1" }], edges: [] }],
  digests: { document: "1".repeat(64), projection: {} },
  ...extra,
});
const prov = (): AnyDoc => ({ origin: "manual" });
const entry = (subject: string, kind: string, fields: AnyDoc, provenance: AnyDoc): AnyDoc => ({ subject, kind, fields, provenance });
const goodEntry = entry("entity/ent-1", "entity", {
  description: [{ lang: "fr", text: "Bonjour" }, { text: "Hello" }],
  alias: "Alpha", status: "active", keywords: ["k1"],
  taggedValues: [{ key: "owner", value: "team-a" }],
  documents: [{ title: "Spec", reference: "https://example.com/spec" }],
  constraints: [{ kind: "requirement", text: "must hold" }],
}, {
  "description#fr,0": prov(), "description#,0": prov(), alias: prov(), status: prov(), "keywords#k1": prov(),
  "taggedValues#owner,,0": prov(), "documents#Spec+https://example.com/spec": prov(), "constraints#requirement+must hold": prov(),
});

describe("MH1 metadata facet contract (0.2.0)", () => {
  it("round-trips the facet with semantic and views digests unchanged", () => {
    const withMeta = base({ metadata: [goodEntry] });
    const without = base();
    expect(validatePivotDocument(withMeta).status).toBe("ok");
    expect(validate020(withMeta)).toBe(true);
    expect(semanticFacetDigest(withMeta)).toBe(semanticFacetDigest(without));
    expect(viewsFacetDigest(withMeta)).toBe(viewsFacetDigest(without));
    const roundTripped = JSON.parse(canonicalBytes(withMeta)) as AnyDoc;
    expect(validatePivotDocument(roundTripped).status).toBe("ok");
    expect(roundTripped.metadata).toEqual([goodEntry]);
  });

  it("reads 0.1.0 bytes as undescribed and refuses the facet under the 0.1.0 reader", () => {
    const old = base({ format: PIVOT_FORMAT_0_1_0 });
    const read = validatePivotDocument(old);
    expect(read.status).toBe("ok");
    if (read.status === "ok") expect(read.pivot.metadata ?? []).toEqual([]);
    expect(validate010(old)).toBe(true);
    expect(validate010(base({ metadata: [goodEntry] }))).toBe(false);
    expect(validatePivotDocument(base({ format: PIVOT_FORMAT_0_1_0, metadata: [goodEntry] })).status).toBe("refused");
  });

  it("rejects an unknown top-level field in a 0.2.0 document by its metadata code", () => {
    const doc = base({ metadata: [goodEntry], bogus: 1 });
    expect(codesOf(validatePivotDocument(doc))).toContain("codec-metadata-unknown-field");
    expect(validate020(doc)).toBe(false);
  });

  it.each([
    ["duplicate subject", [goodEntry, goodEntry], "codec-metadata-subject-duplicate"],
    ["kind mismatch", [entry("entity/ent-1", "relation", { alias: "x" }, { alias: prov() })], "codec-metadata-kind-mismatch"],
    ["unresolved subject", [entry("entity/nope", "entity", { alias: "x" }, { alias: prov() })], "codec-metadata-subject-unresolved"],
    ["occurrence subject", [entry("view/view-main/occurrence/entity/occ-1", "entity", { alias: "x" }, { alias: prov() })], "codec-metadata-subject-unresolved"],
    ["unknown field", [entry("entity/ent-1", "entity", { bogus: "x" }, {})], "codec-metadata-unknown-field"],
    ["missing provenance", [entry("entity/ent-1", "entity", { alias: "x" }, {})], "codec-metadata-provenance-missing"],
    ["orphan provenance", [entry("entity/ent-1", "entity", { alias: "x" }, { alias: prov(), status: prov() })], "codec-metadata-provenance-missing"],
    ["status outside the closed enum", [entry("entity/ent-1", "entity", { status: "live" }, { status: prov() })], "codec-metadata-invalid-value"],
  ])("refuses %s under its named code", (_name, metadata, code) => {
    expect(codesOf(validatePivotDocument(base({ metadata })))).toContain(code);
  });

  it("encodes provenance keys canonically and refuses an unescaped key", () => {
    expect(descriptionProvenanceKey("fr", 1)).toBe("description#fr,1");
    expect(descriptionProvenanceKey(undefined, 0)).toBe("description#,0");
    expect(taggedValueProvenanceKey({ key: "k", definitionRef: "d#f", lang: "en" }, 2)).toBe("taggedValues#d%23f,en,2");
    expect(keywordProvenanceKey("a,b+c%d")).toBe("keywords#a%2Cb%2Bc%25d");
    expect(documentProvenanceKey({ title: "A+B", reference: "https://e/x" })).toBe("documents#A%2BB+https://e/x");
    expect(constraintProvenanceKey({ kind: "constraint", text: "a,b" })).toBe("constraints#constraint+a%2Cb");
    const wrong = entry("entity/ent-1", "entity", { keywords: ["a,b"] }, { "keywords#a,b": prov() });
    expect(codesOf(validatePivotDocument(base({ metadata: [wrong] })))).toContain("codec-metadata-provenance-missing");
  });

  it("refuses a 33rd tagged value as invalid-value, never oversize", () => {
    const items = Array.from({ length: 33 }, (_, i) => ({ key: `k${i}`, value: "v" }));
    const provenance = Object.fromEntries(items.map((item) => [`taggedValues#${item.key},,0`, prov()]));
    const codes = codesOf(validatePivotDocument(base({ metadata: [entry("entity/ent-1", "entity", { taggedValues: items }, provenance)] })));
    expect(codes).toContain("codec-metadata-invalid-value");
    expect(codes).not.toContain("codec-metadata-oversize");
  });

  it("admits 2048 entries and refuses the 2049th as oversize", () => {
    const many = (n: number): AnyDoc => {
      const elements = Array.from({ length: n }, (_, i) => el(`ent-${i}`));
      const metadata = elements.map((e) => entry(`entity/${e.entity}`, "entity", { author: "a" }, { author: prov() }));
      return base({ elements, relations: [], views: [{ view: "view-main", name: "Main", kind: "structural", nodes: [], edges: [] }], metadata });
    };
    expect(validatePivotDocument(many(2048)).status).toBe("ok");
    const codes = codesOf(validatePivotDocument(many(2049)));
    expect(codes).toContain("codec-metadata-oversize");
    expect(codes).not.toContain("codec-metadata-invalid-value");
  });

  it("admits exactly 1,048,576 canonical bytes and refuses one byte over as oversize", () => {
    const byteDoc = (target: number): AnyDoc => {
      const elements = Array.from({ length: 131 }, (_, i) => el(`ent-${i}`));
      const metadata = elements.map((e) => entry(`entity/${e.entity}`, "entity", { description: [{ text: "a".repeat(8000) }] }, { "description#,0": prov() }));
      const bytes = (): number => new TextEncoder().encode(canonicalBytes(metadata)).length;
      for (let i = metadata.length - 1, excess = bytes() - target; excess > 0 && i >= 0; i -= 1) {
        const text: string = metadata[i]!.fields.description[0].text;
        const cut = Math.min(excess, text.length);
        metadata[i]!.fields.description[0].text = text.slice(0, text.length - cut);
        excess -= cut;
      }
      expect(bytes()).toBe(target);
      return base({ elements, relations: [], views: [{ view: "view-main", name: "Main", kind: "structural", nodes: [], edges: [] }], metadata });
    };
    expect(validatePivotDocument(byteDoc(1_048_576)).status).toBe("ok");
    const codes = codesOf(validatePivotDocument(byteDoc(1_048_577)));
    expect(codes).toContain("codec-metadata-oversize");
    expect(codes).not.toContain("codec-metadata-invalid-value");
  });

  it("keeps promotedKeys and descriptionSync in the 0.2.0 shape (E8/E9)", () => {
    const promoted = entry("entity/ent-1", "entity", { description: [{ text: "Hello" }] }, { "description#,0": prov(), "attributes.owner": prov() });
    promoted.promotedKeys = ["owner"]; promoted.descriptionSync = { identity: "description#,0", digest: "a".repeat(64) };
    expect(validatePivotDocument(base({ metadata: [promoted] })).status).toBe("ok"); expect(validate020(base({ metadata: [promoted] }))).toBe(true);
    const mismatch = entry("entity/ent-1", "entity", { description: [{ text: "Hello" }] }, { "description#,0": prov(), "attributes.owner": prov() });
    mismatch.promotedKeys = []; expect(codesOf(validatePivotDocument(base({ metadata: [mismatch] })))).toContain("codec-metadata-provenance-missing");
  });

  it("refuses a lossy downgrade for any entry, author-only included, and allows an empty facet", () => {
    const authorOnly = base({ metadata: [entry("entity/ent-1", "entity", { author: "Ada" }, { author: prov() })] });
    expect(codesOf(downgradePivotDocument(authorOnly))).toContain("codec-metadata-downgrade-loss");
    const empty = downgradePivotDocument(base({ metadata: [] }));
    expect(empty.status).toBe("ok");
    if (empty.status === "ok") expect(empty.pivot.format).toBe(PIVOT_FORMAT_0_1_0);
  });
});
