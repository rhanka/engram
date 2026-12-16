import { describe, expect, it } from "vitest";
import Ajv2020 from "ajv/dist/2020.js";
import schema020 from "../../src/diagram-pivot/schema/pivot-0.2.0.json" with { type: "json" };
import { validatePivotDocument, PIVOT_FORMAT_0_2_0 } from "../../src/diagram-pivot/contract.js";
import { taggedValueProvenanceKey } from "../../src/diagram-pivot/metadata-fields.js";

type AnyDoc = Record<string, any>;
const validate020 = new Ajv2020({ strict: true, allErrors: true }).compile(schema020);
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
const prov = (extra: AnyDoc = {}): AnyDoc => ({ origin: "manual", ...extra });
const entry = (subject: string, kind: string, fields: AnyDoc, provenance: AnyDoc): AnyDoc => ({ subject, kind, fields, provenance });
const docWith = (fields: AnyDoc, provenance: AnyDoc): AnyDoc => base({ metadata: [entry("entity/ent-1", "entity", fields, provenance)] });

describe("MH1 metadata contract review round 1 witnesses", () => {
  it("r1_tagged_sequence_grouping_is_unambiguous_for_nul_parts", () => {
    expect(taggedValueProvenanceKey({ key: "a", lang: "b\u0000c" }, 0)).toBe("taggedValues#a,b\u0000c,0");
    const doc = docWith(
      { taggedValues: [{ key: "a\u0000b", lang: "c", value: "v1" }, { key: "a", lang: "b\u0000c", value: "v2" }] },
      { "taggedValues#a\u0000b,c,0": prov(), "taggedValues#a,b\u0000c,0": prov() },
    );
    expect(validatePivotDocument(doc).status).toBe("ok");
    expect(validate020(doc)).toBe(true);
  });

  it("r1_document_identifier_reference_admitted_by_both_validators", () => {
    const doc = docWith({ documents: [{ title: "Spec", reference: "DOC-42" }] }, { "documents#Spec+DOC-42": prov() });
    expect(validatePivotDocument(doc).status).toBe("ok");
    expect(validate020(doc)).toBe(true);
    const upper = docWith({ documents: [{ title: "Spec", reference: "HTTPS://example.org/spec" }] }, { "documents#Spec+HTTPS://example.org/spec": prov() });
    expect(validatePivotDocument(upper).status).toBe("ok");
    expect(validate020(upper)).toBe(true);
    for (const reference of ["http://example.com/spec", "https://example.com/spec?token=abc", "not a reference"]) {
      const badDoc = docWith({ documents: [{ title: "Spec", reference }] }, { [`documents#Spec+${reference}`]: prov() });
      expect(codesOf(validatePivotDocument(badDoc))).toContain("codec-metadata-invalid-value");
    }
    expect(validate020(docWith({ documents: [{ title: "Spec", reference: "http://example.com/spec" }] }, { "documents#Spec+http://example.com/spec": prov() }))).toBe(false);
  });

  it("r1_impossible_calendar_dates_refused_in_fields_and_provenance", () => {
    for (const created of ["2025-02-30", "2025-02-29", "2025-04-31", "2025-13-01", "2025-00-10", "2025-01-00", "2025-01-32", "2025-02-30T10:00:00Z"]) {
      const badDoc = docWith({ created }, { created: prov() });
      expect(codesOf(validatePivotDocument(badDoc)), created).toContain("codec-metadata-invalid-value");
    }
    for (const created of ["2024-02-29", "2025-02-28", "2025-01-31T23:59:59Z", "2025-01-01T00:00:00.123456+05:30", "2025-01-01T00:00:00+0000"]) {
      const goodDoc = docWith({ created }, { created: prov() });
      expect(validatePivotDocument(goodDoc).status, created).toBe("ok");
    }
    const badAt = docWith({ alias: "x" }, { alias: prov({ at: "2025-02-30T10:00:00Z" }) });
    expect(codesOf(validatePivotDocument(badAt))).toContain("codec-metadata-invalid-value");
    const goodAt = docWith({ alias: "x" }, { alias: prov({ at: "2024-02-29T10:00:00Z" }) });
    expect(validatePivotDocument(goodAt).status).toBe("ok");
  });

  it("r1_string_length_limits_count_unicode_code_points", () => {
    const keyword = "😀".repeat(21); const taggedValue = "😀".repeat(501); const constraintText = "😀".repeat(501);
    const doc = docWith(
      { alias: "😀".repeat(101), keywords: [keyword], description: [{ text: "😀".repeat(4001) }], taggedValues: [{ key: "k", value: taggedValue }], constraints: [{ kind: "constraint", text: constraintText }] },
      { alias: prov(), [`keywords#${keyword}`]: prov(), "description#,0": prov(), "taggedValues#k,,0": prov(), [`constraints#constraint+${constraintText}`]: prov() },
    );
    expect(validatePivotDocument(doc).status).toBe("ok");
    expect(validate020(doc)).toBe(true);
    const over = docWith({ alias: "😀".repeat(201) }, { alias: prov() });
    expect(codesOf(validatePivotDocument(over))).toContain("codec-metadata-invalid-value");
    expect(validate020(over)).toBe(false);
  });

  it("r1_duplicate_subject_refused_with_exact_code", () => {
    const first = entry("entity/ent-1", "entity", { alias: "x" }, { alias: prov() });
    expect(codesOf(validatePivotDocument(base({ metadata: [first, first] })))).toEqual(["codec-metadata-subject-duplicate"]);
  });

  it("r1_kind_mismatch_refused_with_exact_code", () => {
    const doc = docWith({ alias: "x" }, { alias: prov() }); doc.metadata[0].kind = "relation";
    expect(codesOf(validatePivotDocument(doc))).toEqual(["codec-metadata-kind-mismatch"]);
  });

  it("r1_unresolved_subject_refused_with_exact_code", () => {
    const doc = base({ metadata: [entry("entity/nope", "entity", { alias: "x" }, { alias: prov() })] });
    expect(codesOf(validatePivotDocument(doc))).toEqual(["codec-metadata-subject-unresolved"]);
  });

  it("r1_missing_provenance_refused_with_exact_code", () => {
    expect(codesOf(validatePivotDocument(docWith({ alias: "x" }, {})))).toEqual(["codec-metadata-provenance-missing"]);
  });

  it("r1_orphan_provenance_refused_with_exact_code", () => {
    expect(codesOf(validatePivotDocument(docWith({ alias: "x" }, { alias: prov(), status: prov() })))).toEqual(["codec-metadata-provenance-missing"]);
  });
});
