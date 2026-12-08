import { describe, expect, it } from "vitest";
import { contentDiagramPreimage } from "../src/ontology-guardian/digests.js";
import {
  ARCHIMATE_CONCEPT_NAMES,
  ARCHIMATE_MATRIX_CELLS,
  RELATION_KEY,
} from "../src/ontology-guardian/diagram-matrix-data.js";
import type { ParsedMetamodelRow } from "../src/sheet-ontology/metamodel-rows.js";
import {
  contentPreimage,
  parseMetamodelRows,
} from "../src/sheet-ontology/metamodel-rows.js";
import { stringifyYamlCell } from "../src/sheet-ontology/yaml-emit.js";
import { splitCellParts } from "../src/sheet-ontology/yaml-cell.js";
import type { SheetDiagnostic } from "../src/sheet-ontology/types.js";

// S3b1a RED: parseMetamodelRows + contentPreimage (§2.1, §3.1 carriage parse
// half, §3.3, §3.4). Findings 2, 5, 6, 9, 11, 13, 14, 15 + parse side of 10.

const HEX64 = "ab".repeat(32);

function diagCodes(ds: readonly SheetDiagnostic[]): string[] {
  return ds.map((d) => d.code);
}

function miniValue(over: Readonly<Record<string, unknown>> = {}): Record<string, unknown> {
  return {
    format: "engram.sheet-metamodel/1",
    id: "mini@1",
    name: "mini",
    version: "1.0.0",
    completeness: "complete",
    contentDigest: HEX64,
    entityTypes: [],
    portTypes: [],
    relationTypes: [],
    constraints: [],
    limits: {},
    ...over,
  };
}

function sheetOf(entries: Readonly<Record<string, unknown>>[], ref = "1.0.0", mm = "mini"): string[][] {
  return [
    ["metamodel", "ref", "value"],
    ...entries.map((e) => [mm, ref, stringifyYamlCell(e)]),
  ];
}

describe("sheet-ontology S3b1a parse header and grouping (§2.1, §3.4)", () => {
  it("refuses a header missing the value column", () => {
    const res = parseMetamodelRows([["metamodel", "ref"], ["mini", "1.0.0"]]);
    expect(res.ok).toBe(false);
    expect(diagCodes(res.diagnostics)).toContain("sheet-header-invalid");
  });

  it("refuses duplicate normalized headers", () => {
    const res = parseMetamodelRows([["metamodel", "ref", "value", " Value "], ["mini", "1.0.0", "{}"]]);
    expect(res.ok).toBe(false);
    expect(diagCodes(res.diagnostics)).toContain("sheet-header-invalid");
  });

  it("refuses duplicate (metamodel, ref) outside a valid part sequence", () => {
    const res = parseMetamodelRows(sheetOf([miniValue(), miniValue()]));
    expect(res.ok).toBe(false);
    expect(diagCodes(res.diagnostics)).toContain("sheet-duplicate-key");
  });

  it("refuses gapped and mixed part sequences", () => {
    const v = stringifyYamlCell(miniValue());
    const gapped = parseMetamodelRows([
      ["metamodel", "ref", "value", "part"],
      ["mini", "1.0.0", v.split("\n")[0] ?? "", "1"],
      ["mini", "1.0.0", v.split("\n").slice(1).join("\n"), "3"],
    ]);
    expect(gapped.ok).toBe(false);
    expect(diagCodes(gapped.diagnostics)).toContain("sheet-part-sequence-invalid");
    const mixed = parseMetamodelRows([
      ["metamodel", "ref", "value", "part"],
      ["mini", "1.0.0", v, ""],
      ["mini", "1.0.0", v, "1"],
    ]);
    expect(mixed.ok).toBe(false);
    expect(diagCodes(mixed.diagnostics)).toContain("sheet-part-sequence-invalid");
  });

  it("skips the derived _workbook index row and ignores sole native_status and list columns", () => {
    const res = parseMetamodelRows([
      ["metamodel", "ref", "value", "native_status", "list:mini:color"],
      ["_workbook", "index/1", stringifyYamlCell({ format: "engram.sheet-index/1" }), "", ""],
      ["mini", "1.0.0", stringifyYamlCell(miniValue()), "native", "red"],
    ]);
    expect(res.ok).toBe(true);
    expect(res.entries).toHaveLength(1);
    expect(res.entries[0]!.metamodel).toBe("mini");
  });

  it("keeps ab|1 and a|b1 as two entries (finding 5: NUL-separated group keys)", () => {
    const ab = miniValue({ id: "ab@1", name: "ab", version: "1" });
    const a = miniValue({ id: "a@1", name: "a", version: "b1" });
    const res = parseMetamodelRows([
      ["metamodel", "ref", "value"],
      ["ab", "1", stringifyYamlCell(ab)],
      ["a", "b1", stringifyYamlCell(a)],
    ]);
    expect(res.ok).toBe(true);
    expect(res.entries).toHaveLength(2);
  });

  it("refuses empty ref, arbitrary id on non-numeric ref, and non-index _workbook (finding 6)", () => {
    const emptyRef = parseMetamodelRows([
      ["metamodel", "ref", "value"],
      ["mini", "", stringifyYamlCell(miniValue({ version: "" }))],
    ]);
    expect(emptyRef.ok).toBe(false);
    expect(diagCodes(emptyRef.diagnostics)).toContain("sheet-meta-field-invalid");
    const banana = parseMetamodelRows(sheetOf([miniValue({ id: "banana", version: "custom-alpha" })], "custom-alpha"));
    expect(banana.ok).toBe(false);
    expect(diagCodes(banana.diagnostics)).toEqual(["sheet-meta-field-invalid"]);
    expect(banana.diagnostics[0]!.path).toBe("/id");
    expect(banana.diagnostics[0]!.subjectRef).toBe("mini|custom-alpha");
    const labels = parseMetamodelRows(sheetOf([miniValue({ id: "mini@7", version: "custom-alpha" })], "custom-alpha"));
    expect(labels.ok).toBe(true);
    const workbook = parseMetamodelRows([
      ["metamodel", "ref", "value"],
      ["_workbook", "other/9", "{}"],
    ]);
    expect(workbook.ok).toBe(false);
    expect(diagCodes(workbook.diagnostics)).toContain("sheet-meta-field-invalid");
  });
});

describe("sheet-ontology S3b1a parse value checks (§2.1, §3.4)", () => {
  it("parses a minimal row into a projection with empty carriage siblings", () => {
    const res = parseMetamodelRows(sheetOf([miniValue()]));
    expect(res.ok).toBe(true);
    const e: ParsedMetamodelRow = res.entries[0]!;
    expect(e.projection).toMatchObject({ profile: "mini@1", completeness: "complete" });
    expect(e.projection!.limits).toEqual({ maxEntities: null, maxRelations: null, maxEndpointsPerRelation: null });
    expect(e.sheetColumns).toEqual([]);
    expect(e.mapping).toEqual([]);
    expect(e.baseRef).toBeNull();
  });

  it("refuses scalar cells, explicit tags, and unknown formats", () => {
    const scalar = parseMetamodelRows(sheetOf(["oops"] as unknown as Readonly<Record<string, unknown>>[]));
    expect(diagCodes(scalar.diagnostics)).toContain("sheet-yaml-not-mapping");
    const tagged = parseMetamodelRows([["metamodel", "ref", "value"], ["mini", "1.0.0", "!!str x"]]);
    expect(diagCodes(tagged.diagnostics)).toContain("sheet-yaml-tag-forbidden");
    expect(tagged.diagnostics[0]!.nativeCode).toBe("EXPLICIT_TAG");
    const fmt = parseMetamodelRows(sheetOf([miniValue({ format: "engram.sheet-metamodel/9" })]));
    expect(diagCodes(fmt.diagnostics)).toContain("sheet-format-unsupported");
  });

  it("refuses name/version/id/completeness/digest mismatches", () => {
    for (const over of [
      { name: "other" },
      { version: "2.0.0" },
      { id: "mini@2" },
      { completeness: "partial" },
      { contentDigest: "zz" },
    ]) {
      const res = parseMetamodelRows(sheetOf([miniValue(over)]));
      expect(diagCodes(res.diagnostics)).toContain("sheet-meta-field-invalid");
    }
  });

  it("carries path, subjectRef, row, column, nativeCode on every diagnostic (finding 13)", () => {
    const res = parseMetamodelRows(sheetOf([miniValue({ completeness: "partial" })]));
    expect(res.ok).toBe(false);
    const d = res.diagnostics[0]!;
    expect(d.code).toBe("sheet-meta-field-invalid");
    expect(d.path).toBe("/completeness");
    expect(d.subjectRef).toBe("mini|1.0.0");
    expect(d.row).toBe(2);
    expect(d.column).toBe(1);
    expect(d.nativeCode).toBe("sheet-meta-field-invalid");
    const shuffled = parseMetamodelRows([
      ["value", "ref", "metamodel"],
      [stringifyYamlCell(miniValue({ completeness: "partial" })), "1.0.0", "mini"],
    ]);
    expect(shuffled.diagnostics[0]!.column).toBe(3);
  });

  it("keeps the declared value on checkValue stubs (finding 14)", () => {
    const res = parseMetamodelRows(sheetOf([miniValue({ completeness: "partial" })]));
    expect(res.ok).toBe(false);
    const e = res.entries[0]!;
    expect(e.projection).toBeNull();
    expect(e.value["id"]).toBe("mini@1");
    expect(e.value["contentDigest"]).toBe(HEX64);
  });

  it("expands a compact matrix encoding and refuses a ragged one", () => {
    const good = parseMetamodelRows(sheetOf([miniValue({
      constraints: [{ kind: "relationship-matrix", matrixEncoding: { format: "archimate-compact-v1", relationKey: RELATION_KEY, conceptNames: ARCHIMATE_CONCEPT_NAMES, rows: ARCHIMATE_MATRIX_CELLS } }],
    })]));
    expect(good.ok).toBe(true);
    expect(good.entries[0]!.projection!.constraints[0]).toMatchObject({ kind: "relationship-matrix" });
    expect((good.entries[0]!.projection!.constraints[0] as { tuples: unknown[] }).tuples).toHaveLength(11_569);
    const bad = parseMetamodelRows(sheetOf([miniValue({
      constraints: [{ kind: "relationship-matrix", matrixEncoding: { format: "archimate-compact-v1", relationKey: RELATION_KEY, conceptNames: ["A"], rows: ["e", "e"] } }],
    })]));
    expect(diagCodes(bad.diagnostics)).toContain("sheet-meta-field-invalid");
  });

  it("refuses both-present matrix inconsistency but keeps equal pairs (finding 15)", () => {
    const encoding = { format: "archimate-compact-v1", relationKey: { a: "likes" }, conceptNames: ["A", "B"], rows: ["a -", "- -"] };
    const equal = parseMetamodelRows(sheetOf([miniValue({
      constraints: [{ kind: "relationship-matrix", tuples: [{ relationType: "likes", sourceType: "a", targetType: "a" }], matrixEncoding: encoding }],
    })]));
    expect(equal.ok).toBe(true);
    const mismatch = parseMetamodelRows(sheetOf([miniValue({
      constraints: [{ kind: "relationship-matrix", tuples: [{ relationType: "likes", sourceType: "a", targetType: "b" }], matrixEncoding: encoding }],
    })]));
    expect(mismatch.ok).toBe(false);
    expect(diagCodes(mismatch.diagnostics)).toContain("sheet-meta-field-invalid");
  });

  it("reassembles non-adjacent split parts into one value", () => {
    const text = stringifyYamlCell(miniValue({ notes: [`${"line\n".repeat(300)}end`] }));
    const split = splitCellParts(text);
    expect(split.ok).toBe(true);
    if (!split.ok) return;
    expect(split.parts.length).toBeGreaterThan(1);
    const rows: string[][] = [["metamodel", "ref", "value", "part"]];
    split.parts.forEach((p, i) => rows.push(["mini", "1.0.0", p, String(i + 1)]));
    rows.splice(2, 0, ["other", "9.9.9", stringifyYamlCell(miniValue({ id: "other@9", name: "other", version: "9.9.9" })), ""]);
    const res = parseMetamodelRows(rows);
    expect(res.ok).toBe(true);
    expect(res.entries).toHaveLength(2);
    expect(stringifyYamlCell(res.entries[0]!.value)).toBe(text);
  });

  it("refuses non-blank continuation native_status but passes blank ones (finding 11)", () => {
    const text = stringifyYamlCell(miniValue({ notes: [`${"line\n".repeat(300)}end`] }));
    const split = splitCellParts(text);
    expect(split.ok).toBe(true);
    if (!split.ok) return;
    expect(split.parts.length).toBeGreaterThan(1);
    const rows: string[][] = [["metamodel", "ref", "value", "part", "native_status"]];
    split.parts.forEach((p, i) => rows.push(["mini", "1.0.0", p, String(i + 1), i === 0 ? "native" : "modified"]));
    const bad = parseMetamodelRows(rows);
    expect(bad.ok).toBe(false);
    expect(diagCodes(bad.diagnostics)).toContain("sheet-column-value-conflict");
    const rows2: string[][] = [["metamodel", "ref", "value", "part", "native_status"]];
    split.parts.forEach((p, i) => rows2.push(["mini", "1.0.0", p, String(i + 1), i === 0 ? "native" : ""]));
    expect(parseMetamodelRows(rows2).ok).toBe(true);
  });

  it("ignores padding rows blank in key columns (finding 10c)", () => {
    const res = parseMetamodelRows([
      ["metamodel", "ref", "value", "list:mini:color"],
      ["mini", "1.0.0", stringifyYamlCell(miniValue()), "red"],
      ["", "", "", "blue"],
    ]);
    expect(res.ok).toBe(true);
    expect(res.entries).toHaveLength(1);
  });
});

describe("sheet-ontology S3b1a carriage validation (§3.1, finding 9)", () => {
  it("refuses bad appliesTo, duplicate headers, and garbage mapping", () => {
    const badApplies = parseMetamodelRows(sheetOf([miniValue({
      sheetColumns: [{ header: "label", appliesTo: ["banana"], yamlPath: "/attributes/label", mode: "derived" }],
    })]));
    expect(diagCodes(badApplies.diagnostics)).toContain("sheet-meta-field-invalid");
    const dupHeader = parseMetamodelRows(sheetOf([miniValue({
      sheetColumns: [
        { header: "label", appliesTo: ["entity"], yamlPath: "/a", mode: "derived" },
        { header: "label", appliesTo: ["entity"], yamlPath: "/b", mode: "derived" },
      ],
    })]));
    expect(diagCodes(dupHeader.diagnostics)).toContain("sheet-meta-field-invalid");
    const badMapping = parseMetamodelRows(sheetOf([miniValue({ mapping: [42, null] })]));
    expect(diagCodes(badMapping.diagnostics)).toContain("sheet-meta-field-invalid");
  });

  it("carries valid sheetColumns, mapping, and baseRef (finding 9 positive probe)", () => {
    const res = parseMetamodelRows(sheetOf([miniValue({
      sheetColumns: [{ header: "label", appliesTo: ["entity"], yamlPath: "/attributes/label", mode: "derived" }],
      mapping: [{ kind: "rename", from: "a", to: "b" }],
      baseRef: { metamodel: "mini", ref: "0.9.0", contentDigest: HEX64 },
    })]));
    expect(res.ok).toBe(true);
    const e = res.entries[0]!;
    expect(e.sheetColumns).toHaveLength(1);
    expect(e.mapping).toEqual([{ kind: "rename", from: "a", to: "b" }]);
    expect(e.baseRef).toEqual({ metamodel: "mini", ref: "0.9.0", contentDigest: HEX64 });
  });
});

describe("sheet-ontology S3b1a pure preimage (finding 2)", () => {
  it("matches the guardian P-CONTENT-DIAGRAM preimage on empty projections", () => {
    const res = parseMetamodelRows(sheetOf([miniValue()]));
    expect(res.ok).toBe(true);
    expect(contentPreimage(res.entries[0]!.projection!)).toEqual(
      contentDiagramPreimage({
        profile: "mini@1",
        completeness: "complete",
        entityTypes: [],
        portTypes: [],
        relationTypes: [],
        constraints: [],
        limits: {},
      }),
    );
  });

  it("matches the guardian preimage on a non-empty projection", () => {
    const proj = {
      profile: "mini@1",
      completeness: "complete" as const,
      entityTypes: [{ id: "node", attributes: [{ name: "name", kind: "text" }] }],
      portTypes: [{ id: "p" }],
      relationTypes: [{ id: "r" }],
      constraints: [{ kind: "limit" }],
      limits: { maxEntities: 5, maxRelations: null, maxEndpointsPerRelation: 2 },
    };
    expect(contentPreimage(proj)).toEqual(contentDiagramPreimage(proj));
  });
});
