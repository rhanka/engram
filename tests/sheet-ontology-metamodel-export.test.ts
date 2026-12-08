import { describe, expect, it } from "vitest";
import { contentDiagramDigest } from "../src/ontology-guardian/digests.js";
import {
  ARCHIMATE_CONCEPT_NAMES,
  ARCHIMATE_MATRIX_CELLS,
  RELATION_KEY,
} from "../src/ontology-guardian/diagram-matrix-data.js";
import { expandMatrixEncoding, NATIVE_DIAGRAM_PROFILE_PINS } from "../src/sheet-ontology/metamodel-pins.js";
import { NODE_SHEET_CRYPTO_PORT } from "../src/sheet-ontology/node-crypto.js";
import type { SheetMetamodelDeclaration } from "../src/sheet-ontology/metamodel-export.js";
import {
  buildNativeMetamodelRows,
  exportMetamodelRows,
} from "../src/sheet-ontology/metamodel-export.js";
import { canonicalJsonBytes } from "../src/sheet-ontology/yaml-cell.js";
import { isRecord, parseMetamodelRows } from "../src/sheet-ontology/metamodel-rows.js";
import type { SheetDiagnostic } from "../src/sheet-ontology/types.js";

// S3b1b RED: exportMetamodelRows + buildNativeMetamodelRows (§2.1, §3.1
// export half, §3.3). Findings 3, 4, 5, 7, 8, 10, 12 + R3 docs passthrough.

const HEX64 = "ab".repeat(32);

function diagCodes(ds: readonly SheetDiagnostic[]): string[] {
  return ds.map((d) => d.code);
}

function tinyDecl(): SheetMetamodelDeclaration {
  return {
    metamodel: "mini",
    ref: "1.0.0",
    profileId: "mini@1",
    contentDigest: HEX64,
    declaration: {
      completeness: "complete",
      entityTypes: [{ id: "node", label: "Node", attributes: [{ name: "name", kind: "text" }] }],
      portTypes: [],
      relationTypes: [],
      constraints: [],
      limits: {},
    },
  };
}

describe("sheet-ontology S3b1b export value assembly (§2.1, §3.3)", () => {
  it("emits canonical §3.3 key order and ref-derived id/version", () => {
    const res = exportMetamodelRows([tinyDecl()]);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.rows[0]).toEqual(["metamodel", "ref", "value"]);
    const text: string = res.rows[1]![2]!;
    const keys = [...text.matchAll(/^([A-Za-z]+):/gm)].map((m) => m[1]);
    expect(keys.slice(0, 7)).toEqual(["format", "id", "name", "version", "completeness", "contentDigest", "entityTypes"]);
    expect(res.stats.partColumnEmitted).toBe(false);
    const back = parseMetamodelRows(res.rows);
    expect(back.ok).toBe(true);
    expect(back.entries[0]!.projection!.profile).toBe("mini@1");
    expect(back.entries[0]!.value["version"]).toBe("1.0.0");
  });

  it("emits declaration items id/name-first with UTF-16 ascending rest (finding 4)", () => {
    const ordered: SheetMetamodelDeclaration = {
      ...tinyDecl(),
      declaration: {
        ...tinyDecl().declaration,
        entityTypes: [{ id: "node", label: "Node", attributes: [{ name: "name", kind: "text", maxLength: 200, required: true }] }],
      },
    };
    const before = canonicalJsonBytes(ordered.declaration);
    const shuffled: SheetMetamodelDeclaration = {
      ...ordered,
      declaration: {
        ...ordered.declaration,
        entityTypes: [{ label: "Node", attributes: [{ required: true, maxLength: 200, kind: "text", name: "name" }], id: "node" }],
      },
    };
    const a = exportMetamodelRows([ordered]);
    const b = exportMetamodelRows([shuffled]);
    expect(a.ok).toBe(true);
    expect(b.ok).toBe(true);
    if (!a.ok || !b.ok) return;
    expect(b.rows).toEqual(a.rows);
    expect(canonicalJsonBytes(shuffled.declaration)).toBe(before);
    const text: string = a.rows[1]![2]!;
    expect(text.indexOf("- id: node")).toBeLessThan(text.indexOf("label: Node"));
  });

  it("sorts rows by (metamodel, ref) and refuses duplicate declarations", () => {
    const b = { ...tinyDecl(), metamodel: "aaa", profileId: "aaa@1" };
    const res = exportMetamodelRows([tinyDecl(), b]);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.rows[1]![0]).toBe("aaa");
    const dup = exportMetamodelRows([tinyDecl(), tinyDecl()]);
    expect(dup.ok).toBe(false);
    expect(diagCodes(dup.diagnostics)).toContain("sheet-duplicate-key");
  });

  it("keeps ab|1 and a|b1 as two declarations (finding 5: no false duplicate)", () => {
    const ab: SheetMetamodelDeclaration = { metamodel: "ab", ref: "1", profileId: "ab@1", contentDigest: HEX64, declaration: { completeness: "complete", entityTypes: [], portTypes: [], relationTypes: [], constraints: [], limits: {} } };
    const a: SheetMetamodelDeclaration = { metamodel: "a", ref: "b1", profileId: "a@1", contentDigest: HEX64, declaration: { completeness: "complete", entityTypes: [], portTypes: [], relationTypes: [], constraints: [], limits: {} } };
    const res = exportMetamodelRows([ab, a]);
    expect(res.ok).toBe(true);
  });

  it("refuses an unsplittable single-line YAML cell", () => {
    const res = exportMetamodelRows([{
      ...tinyDecl(),
      declaration: { ...tinyDecl().declaration, entityTypes: [{ id: "n", label: "x".repeat(30_001) }] },
    }]);
    expect(res.ok).toBe(false);
    expect(diagCodes(res.diagnostics)).toContain("sheet-cell-limit-exceeded");
  });

  it("validates declarations on the write path (finding 7)", () => {
    const banana = exportMetamodelRows([{ ...tinyDecl(), profileId: "banana" }]);
    expect(banana.ok).toBe(false);
    expect(diagCodes(banana.diagnostics)).toContain("sheet-meta-field-invalid");
    const rich = banana.diagnostics[0]!;
    expect(rich.path).toBe("/id");
    expect(rich.subjectRef).toBe("mini|1.0.0");
    expect(rich.row).toBe(2);
    expect(rich.column).toBe(1);
    expect(rich.message).toBe("value id must read <metamodel>@<major>");
    const zz = exportMetamodelRows([{ ...tinyDecl(), contentDigest: "zz" }]);
    expect(zz.ok).toBe(false);
    expect(diagCodes(zz.diagnostics)).toContain("sheet-meta-field-invalid");
    const limits = exportMetamodelRows([{ ...tinyDecl(), declaration: { ...tinyDecl().declaration, limits: { maxEntities: "many" } } }]);
    expect(limits.ok).toBe(false);
    expect(diagCodes(limits.diagnostics)).toContain("sheet-meta-field-invalid");
    const cols = exportMetamodelRows([{ ...tinyDecl(), declaration: { ...tinyDecl().declaration, sheetColumns: [{ header: "x", appliesTo: ["banana"], yamlPath: "/a", mode: "derived" }] } }]);
    expect(cols.ok).toBe(false);
    expect(diagCodes(cols.diagnostics)).toContain("sheet-meta-field-invalid");
  });

  it("round-trips every ok:true export back through parse", () => {
    const ab: SheetMetamodelDeclaration = { metamodel: "ab", ref: "1", profileId: "ab@1", contentDigest: HEX64, declaration: { completeness: "complete", entityTypes: [], portTypes: [], relationTypes: [], constraints: [], limits: {} } };
    for (const decls of [[tinyDecl()], [ab], [tinyDecl()], [{ ...tinyDecl(), declaration: { ...tinyDecl().declaration, docs: { summary: "x" } } }]]) {
      const res = exportMetamodelRows(decls);
      expect(res.ok).toBe(true);
      if (!res.ok) continue;
      expect(parseMetamodelRows(res.rows).ok).toBe(true);
    }
  });

  it("verifies declared digests when crypto is supplied (finding 8)", () => {
    const decl = tinyDecl();
    const proj = { profile: "mini@1", completeness: "complete" as const, entityTypes: decl.declaration["entityTypes"], portTypes: [], relationTypes: [], constraints: [], limits: {} };
    const digest = contentDiagramDigest(proj as Parameters<typeof contentDiagramDigest>[0]);
    const good = exportMetamodelRows([{ ...decl, contentDigest: digest }], { crypto: NODE_SHEET_CRYPTO_PORT });
    expect(good.ok).toBe(true);
    const bad = exportMetamodelRows([{ ...decl, contentDigest: HEX64 }], { crypto: NODE_SHEET_CRYPTO_PORT });
    expect(bad.ok).toBe(false);
    expect(diagCodes(bad.diagnostics)).toContain("sheet-metamodel-digest-mismatch");
    expect(bad.rows).toEqual([]);
  });

  it("trusts the declaration without crypto (finding 8: no verification)", () => {
    const res = exportMetamodelRows([{ ...tinyDecl(), contentDigest: HEX64 }]);
    expect(res.ok).toBe(true);
  });

  it("pins a second-declaration validation failure to its own would-be sheet row", () => {
    const aaa: SheetMetamodelDeclaration = { metamodel: "aaa", ref: "1.0.0", profileId: "aaa@1", contentDigest: HEX64, declaration: { completeness: "complete", entityTypes: [], portTypes: [], relationTypes: [], constraints: [], limits: {} } };
    const res = exportMetamodelRows([aaa, { ...tinyDecl(), profileId: "banana" }]);
    expect(res.ok).toBe(false);
    expect(res.diagnostics[0]).toMatchObject({ path: "/id", subjectRef: "mini|1.0.0", row: 3, column: 1 });
    expect(exportMetamodelRows([{ ...tinyDecl(), profileId: "banana" }]).diagnostics[0]!.row).toBe(2);
  });

  it("keeps docs by default and drops them with includeDocs:false (reading 3)", () => {
    const decl: SheetMetamodelDeclaration = { ...tinyDecl(), declaration: { ...tinyDecl().declaration, docs: { summary: "x" } } };
    const kept = exportMetamodelRows([decl]);
    expect(kept.ok).toBe(true);
    if (!kept.ok) return;
    expect((kept.rows[1]![2] ?? "")).toContain("docs:");
    const dropped = exportMetamodelRows([decl], { includeDocs: false });
    expect(dropped.ok).toBe(true);
    if (!dropped.ok) return;
    expect(dropped.rows[1]![2] ?? "").not.toContain("docs:");
  });

  it("converts a throwing valuePolicyHook into sheet-policy-hook-error", () => {
    const res = exportMetamodelRows([tinyDecl()], {
      valuePolicyHook: () => { throw new Error("boom"); },
    });
    expect(res.ok).toBe(false);
    expect(diagCodes(res.diagnostics)).toContain("sheet-policy-hook-error");
  });

  it("runs hooks in canonical order with profile and row, preserving prior diagnostics (finding 12)", () => {
    const zzz: SheetMetamodelDeclaration = { metamodel: "zzz", ref: "1.0.0", profileId: "zzz@1", contentDigest: HEX64, declaration: { completeness: "complete", entityTypes: [], portTypes: [], relationTypes: [], constraints: [], limits: {} } };
    const aaa: SheetMetamodelDeclaration = { metamodel: "aaa", ref: "1.0.0", profileId: "aaa@1", contentDigest: HEX64, declaration: { completeness: "complete", entityTypes: [], portTypes: [], relationTypes: [], constraints: [], limits: {} } };
    const seen: string[] = [];
    const res = exportMetamodelRows([zzz, aaa], {
      valuePolicyHook: (ctx) => {
        seen.push(`${ctx.key}|${ctx.profile}|${ctx.row}`);
        return [];
      },
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.rows[1]![0]).toBe("aaa");
    expect(seen).toEqual(["aaa | 1.0.0|aaa@1|2", "zzz | 1.0.0|zzz@1|3"]);
    const abort = exportMetamodelRows([tinyDecl()], {
      valuePolicyHook: () => [{ origin: "engram", severity: "error", code: "sheet-policy-hook-error", nativeCode: "sheet-policy-hook-error", path: "", subjectRef: "", message: "no" }],
    });
    expect(abort.ok).toBe(false);
    const throwing = exportMetamodelRows([aaa, zzz], {
      valuePolicyHook: (ctx) => {
        if (ctx.key.startsWith("aaa")) return [{ origin: "engram", severity: "info", code: "sheet-index-stale", nativeCode: "sheet-index-stale", path: "", subjectRef: "", message: "prior" }];
        throw new Error("boom");
      },
    });
    expect(throwing.ok).toBe(false);
    expect(throwing.diagnostics).toHaveLength(2);
    expect(diagCodes(throwing.diagnostics)).toContain("sheet-policy-hook-error");
  });
});

describe("sheet-ontology S3b1b includeLists padding and union (finding 10)", () => {
  function colorDecl(values: readonly string[], extra: readonly unknown[] = []): SheetMetamodelDeclaration {
    return {
      ...tinyDecl(),
      declaration: {
        ...tinyDecl().declaration,
        entityTypes: [{ id: "node", label: "Node", attributes: [{ name: "color", kind: "enum", values: [...values] }] }, ...extra],
      },
    };
  }

  it("places all 12 values across data plus padding rows", () => {
    const values = Array.from({ length: 12 }, (_, i) => `c${i}`);
    const res = exportMetamodelRows([colorDecl(values)], { includeLists: true });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.rows[0]).toContain("list:mini:color");
    const li = res.rows[0]!.indexOf("list:mini:color");
    expect(res.rows.slice(1).map((r) => r[li])).toEqual(values);
  });

  it("unions colliding attributes first-seen without duplicates", () => {
    const res = exportMetamodelRows([colorDecl(["red"], [{ id: "box", label: "Box", attributes: [{ name: "color", kind: "enum", values: ["blue", "red"] }] }])], { includeLists: true });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const li = res.rows[0]!.indexOf("list:mini:color");
    expect(res.rows.slice(1).map((r) => r[li]).filter((c) => c !== "")).toEqual(["red", "blue"]);
  });

  it("round-trips listed sheets back through parse", () => {
    const res = exportMetamodelRows([colorDecl(["a", "b"])], { includeLists: true });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(parseMetamodelRows(res.rows).ok).toBe(true);
  });
});

describe("sheet-ontology S3b1b native rows and golden counts (§2.1, finding 3)", () => {
  it("builds one row per native pin with golden byte and part counts", () => {
    const res = buildNativeMetamodelRows();
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const groups = new Map<string, { parts: number; joined: number }>();
    for (const r of res.rows.slice(1)) groups.set(`${r[0]}|${r[1]}`, { parts: (groups.get(`${r[0]}|${r[1]}`)?.parts ?? 0) + 1, joined: (groups.get(`${r[0]}|${r[1]}`)?.joined ?? 0) + (r[2] ?? "").length + 1 });
    for (const [k, g] of groups) groups.set(k, { parts: g.parts, joined: g.joined - 1 });
    expect([...groups.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1))).toEqual(GOLDEN_NATIVE_GROUPS);
    expect({ rowCount: res.stats.rowCount, splitKeyCount: res.stats.splitKeyCount, partColumnEmitted: res.stats.partColumnEmitted }).toEqual(GOLDEN_NATIVE_STATS);
    const names = res.rows.slice(1).map((r) => `${r[0]} | ${r[1]}`);
    expect([...names].sort()).toEqual(names);
    const archiText = res.rows.filter((r) => r[0] === "archimate" && r[1] === "2.0.0").map((r) => r[2] ?? "").join("\n");
    expect(archiText).toContain("matrixEncoding");
    expect(archiText).toContain("archimate-compact-v1");
    const back = parseMetamodelRows(res.rows);
    expect(back.ok).toBe(true);
    const entry = back.entries.find((e) => e.metamodel === "archimate" && e.ref === "2.0.0")!;
    const matrix = entry.projection!.constraints.find((c) => isRecord(c) && Array.isArray((c as { tuples?: unknown }).tuples)) as { tuples: unknown[] };
    expect(matrix.tuples).toHaveLength(11_569);
    expect(matrix.tuples).toEqual(expandMatrixEncoding({ relationKey: RELATION_KEY, conceptNames: ARCHIMATE_CONCEPT_NAMES, rows: ARCHIMATE_MATRIX_CELLS }));
    for (const e of back.entries) {
      const pin = NATIVE_DIAGRAM_PROFILE_PINS.find((p) => p.metamodel === e.metamodel && p.ref === e.ref)!;
      expect(e.value["contentDigest"]).toBe(pin.contentDigest);
    }
  });
});

const GOLDEN_NATIVE_GROUPS: readonly (readonly [string, { parts: number; joined: number }])[] = [
  ["archimate|1.0.0", { parts: 1, joined: 4073 }],
  ["archimate|2.0.0", { parts: 6, joined: 44050 }],
  ["archi|1.0.0", { parts: 5, joined: 26464 }],
  ["bpmn|2.0.0", { parts: 17, joined: 96725 }],
  ["generic|1.0.0", { parts: 1, joined: 2555 }],
  ["generic|2.0.0", { parts: 1, joined: 3853 }],
  ["uml|1.0.0", { parts: 1, joined: 2927 }],
  ["uml|2.0.0", { parts: 2, joined: 6141 }],
];

const GOLDEN_NATIVE_STATS = { rowCount: 34, splitKeyCount: 4, partColumnEmitted: true };
