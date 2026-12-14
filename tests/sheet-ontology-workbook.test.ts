import { describe, expect, it } from "vitest";
import type { NativeAttributeSchema, NativeSemanticDocument, NativeViewDocument } from "../src/ontology-guardian/diagram-native-types.js";
import type { DiagramProfileProjection } from "../src/ontology-guardian/digests.js";
import { exportDiagramToSheetRows } from "../src/sheet-ontology/diagram-export.js";
import { NATIVE_DIAGRAM_PROFILE_PINS } from "../src/sheet-ontology/metamodel-pins.js";
import { isDiagramTab, validateWorkbookTabs } from "../src/sheet-ontology/workbook-validate.js";
import { stringifyYamlCell } from "../src/sheet-ontology/yaml-emit.js";
import type { MetamodelResolver, NativeProfilePin, PortableDiagramBundle, ResolvedMetamodel, SheetDiagnostic, SheetTab } from "../src/sheet-ontology/types.js";

// S7b workbook validation, SPEC_EVOL r3.2.1 §3.1 (`isDiagramTab`, `validateWorkbookTabs`) over
// §1.4 tab recognition & host protection (`sheet-marker-misplaced`), §1.6 workbook uniqueness
// (multi-view semantic equality, `sheet-duplicate-document-id`) and `[DECISION D-13]`'s advisory
// `_workbook | index/1` (`sheet-index-stale`). Diagram tabs are minted by the merged S6 export, so
// every cell the validator reads is produced by the codec itself, never hand-written.

const HEX_A = "aa".repeat(32), HEX_B = "bb".repeat(32);
const CONTRACT_PIN = { id: "diagram-presentation", version: "1", contentDigest: HEX_B } as const;
const TEXT: NativeAttributeSchema = { name: "name", kind: "text", required: true, maxLength: 200 };
const WEIGHT: NativeAttributeSchema = { name: "weight", kind: "quantity", units: ["unit"] };
const CAMERA = { x: 0, y: 0, zoom: 1 };
const HEAD = ["type", "key", "value"];

function projectionOf(over: Partial<DiagramProfileProjection> = {}): DiagramProfileProjection {
  return { profile: "mini@1", completeness: "complete",
    entityTypes: [{ id: "node", label: "Node", attributes: [TEXT, WEIGHT] }, { id: "store", label: "Store", attributes: [TEXT, WEIGHT] }],
    portTypes: [{ id: "p", label: "P", attributes: [] }],
    relationTypes: [{ id: "link", label: "Link", direction: "directed",
      roles: [{ role: "source", cardinality: { min: 1, max: 1 }, targets: ["entity"] },
        { role: "target", cardinality: { min: 1, max: 1 }, targets: ["entity"] }],
      attributes: [{ name: "name", kind: "text" }, { name: "mode", kind: "enum", values: ["read", "write"] }] }],
    constraints: [], limits: {}, ...over } as DiagramProfileProjection;
}
function pinOf(metamodel = "mini", ref = "1.0.0", profileId = "mini@1", contentDigest = HEX_A): NativeProfilePin {
  return { metamodel, ref, profileId, lifecycle: "draft", contentDigest, artifactDigest: HEX_B, engramPackageVersion: "0.0.0-test" };
}
function resolved(over: Partial<ResolvedMetamodel> = {}): ResolvedMetamodel {
  const meta = over.metamodel ?? "mini", ref = over.ref ?? "1.0.0", id = over.profileId ?? `${meta}@1`;
  return { metamodel: meta, ref, profileId: id, contentDigest: HEX_A, projection: projectionOf({ profile: id }), sheetColumns: [], mapping: [],
    baseRef: null, nativeStatus: "native", pin: pinOf(meta, ref, id), ...over };
}
const resolverOf = (...entries: readonly ResolvedMetamodel[]): MetamodelResolver => ({
  resolve: (m, r) => entries.find((e) => e.metamodel === m && e.ref === r) ?? null,
  resolveByProfileId: (id) => entries.filter((e) => e.profileId === id), listPins: () => NATIVE_DIAGRAM_PROFILE_PINS,
});
const R = resolverOf(resolved());

function documentOf(over: Partial<NativeSemanticDocument> = {}): NativeSemanticDocument {
  return { documentId: "document:demo", schemaVersion: { major: 1, minor: 1 }, revision: 1, profileRefs: ["mini@1"], typeDefinitions: {},
    entities: {
      "entity:a": { id: "entity:a", profile: "mini@1", type: "node", attributes: { name: { kind: "text", value: "A" } } },
      "entity:b": { id: "entity:b", profile: "mini@1", type: "store", attributes: { name: { kind: "text", value: "B" } } },
    }, relations: {}, ports: {}, resources: {}, extensions: [], ...over } as NativeSemanticDocument;
}
function viewOf(over: Partial<NativeViewDocument> = {}): NativeViewDocument {
  return { viewId: "main", semanticDocumentId: "document:demo", revision: 1,
    entityOccurrences: {
      a: { id: "a", entity: "entity:a", geometry: { x: 0, y: 0, width: 10, height: 10 } },
      b: { id: "b", entity: "entity:b", geometry: { x: 20, y: 0, width: 10, height: 10 } },
    }, relationOccurrences: {}, portOccurrences: {}, groups: {}, filters: [],
    presentation: { camera: CAMERA, diagram: { contractPin: CONTRACT_PIN, legends: {}, categoryTokens: [],
      entities: { a: { form: "card", text: { title: "A" } } } } },
    ...over } as NativeViewDocument;
}
/** A diagram tab minted by the merged S6 export, so the validator reads codec bytes only. */
function tab(name: string, view: NativeViewDocument = viewOf(), document = documentOf()): SheetTab {
  const bundle: PortableDiagramBundle = { document, view };
  const rows = exportDiagramToSheetRows(bundle, R);
  expect(rows.ok, JSON.stringify(rows).slice(0, 600)).toBe(true);
  return { name, rows: rows.ok ? rows.rows : [] };
}
const MM_HEAD = ["metamodel", "ref", "value"];
const metamodelsTab = (index: string | null = null): SheetTab =>
  ({ name: "_engram_metamodels", rows: index === null ? [MM_HEAD] : [MM_HEAD, ["_workbook", "index/1", index]] });
const indexOf = (diagrams: readonly unknown[]): string => stringifyYamlCell({ format: "engram.sheet-index/1", diagrams });
const codes = (ds: readonly SheetDiagnostic[]): readonly string[] => ds.map((d) => d.code);
/** A1 (§6): every accepted legacy `/1` tab reports one `info` event, so a successful import is never silent. */
const legacyInfo = (tab: string): unknown => expect.objectContaining({ severity: "info", code: "sheet-meta-field-invalid",
  nativeCode: "sheet-format-deprecated", path: "/format", tab, row: 2 });
const buried = (): string[][] => [HEAD, ["entity", "entity:a", "type: node"], ["meta", "engram.diagram", "format: engram.sheet-diagram/1"]];
/** MINOR 5: the same decoded document under host rows that are not in the canonical row order. */
const swapEntities = (rows: readonly (readonly string[])[]): string[][] => {
  const out = rows.map((row) => [...row]), at = out.map((row, i) => (row[0] === "entity" ? i : -1)).filter((i) => i >= 0);
  const [a, b] = at;
  if (a === undefined || b === undefined) return out;
  const keep = out[a]!;
  out[a] = out[b]!;
  out[b] = keep;
  return out;
};
/** MAJOR 4.2: a host blank row above the marker, so the marker no longer sits on row 2 (§1.2). */
const blankAbove = (t: SheetTab): SheetTab => ({ name: t.name, rows: [t.rows[0]!, t.rows[0]!.map(() => ""), ...t.rows.slice(1)] });

describe("S7b §1.4 isDiagramTab — normalized header, marker on the first non-blank data row", () => {
  it("recognizes a minted diagram tab", () => {
    expect(isDiagramTab(tab("Diagram A").rows)).toBe(true);
  });
  it("locates the core columns by normalized header, never by position (§1.1 M-7)", () => {
    const reordered = [[" Key ", "value", "TYPE", "part"], ["engram.diagram", "format: engram.sheet-diagram/1", "meta", ""]];
    expect(isDiagramTab(reordered)).toBe(true);
  });
  it("accepts a blank row above the marker (§1.2) and refuses every non-recognized shape", () => {
    expect(isDiagramTab([HEAD, ["", "", ""], ["meta", "engram.diagram", "format: engram.sheet-diagram/1"]])).toBe(true);
    expect(isDiagramTab([])).toBe(false);
    expect(isDiagramTab([["account", "amount"], ["a", "1"]])).toBe(false);
    expect(isDiagramTab([["type", "key"], ["meta", "engram.diagram", ""]])).toBe(false);
    expect(isDiagramTab([[1, "key", "value"], ["meta", "engram.diagram", "x"]])).toBe(false);
  });
  it("returns false when a host sort buries the marker below the first non-blank data row (§1.4)", () => {
    expect(isDiagramTab(buried())).toBe(false);
  });
  it("reads a numeric first data row as content, so a buried marker is advised, never imported (§1.4)", () => {
    const rows = [HEAD, [1, 2, 3], ["meta", "engram.diagram", "format: engram.sheet-diagram/1"]] as unknown as string[][];
    expect(isDiagramTab(rows)).toBe(false);
    const res = validateWorkbookTabs([{ name: "Numeric", rows }, tab("Diagram A")], R);
    expect(res.ok, JSON.stringify(res.diagnostics).slice(0, 600)).toBe(true);
    expect(res.diagnostics).toEqual([legacyInfo("Diagram A"), expect.objectContaining({ severity: "info", code: "sheet-marker-misplaced",
      tab: "Numeric", subjectRef: "engram.diagram", row: 3 })]);
  });
});

describe("S7b §1.6 validateWorkbookTabs — multi-view semantic equality", () => {
  it("accepts view tabs sharing one documentId with distinct viewIds and identical documents", () => {
    const second = tab("Diagram B", viewOf({ viewId: "second" })), swapped = swapEntities(second.rows);
    expect(swapped, "the two tabs must not agree row for row").not.toEqual(second.rows);
    const res = validateWorkbookTabs([metamodelsTab(), tab("Diagram A"), { name: "Diagram B", rows: swapped }], R, { profileValidator: () => [] });
    expect(res.ok, JSON.stringify(res.diagnostics).slice(0, 600)).toBe(true);
    expect(res.validated).toBe(true);
    expect(res.tabs.map((t) => t.kind)).toEqual(["metamodels", "diagram", "diagram"]);
    expect(res.diagrams.map((d) => [d.name, d.documentId, d.viewId]))
      .toEqual([["Diagram A", "document:demo", "main"], ["Diagram B", "document:demo", "second"]]);
    expect(res.diagnostics).toEqual([legacyInfo("Diagram A"), legacyInfo("Diagram B")]);
  });
  it("refuses two tabs carrying the same (documentId, viewId) and still decodes both", () => {
    const res = validateWorkbookTabs([tab("Diagram A"), tab("Duplicate")], R, { profileValidator: () => [] });
    expect(res.ok).toBe(false);
    expect(res.validated).toBe(false);
    expect(res.diagrams).toHaveLength(2);
    expect(res.diagnostics.filter((d) => d.code === "sheet-duplicate-document-id"))
      .toEqual([expect.objectContaining({ severity: "error", tab: "Duplicate", subjectRef: "document:demo" })]);
  });
  it("points a duplicate at the marker row, below any host blank row (§1.2, §1.6)", () => {
    const res = validateWorkbookTabs([tab("Diagram A"), blankAbove(tab("Duplicate"))], R);
    expect(res.ok).toBe(false);
    expect(res.diagnostics.filter((d) => d.code === "sheet-duplicate-document-id"))
      .toEqual([expect.objectContaining({ tab: "Duplicate", row: 3 })]);
  });
  it("refuses divergent semantic documents under one documentId with distinct viewIds", () => {
    const divergent = documentOf({ entities: {
      "entity:a": { id: "entity:a", profile: "mini@1", type: "node", attributes: { name: { kind: "text", value: "Z" } } },
      "entity:b": { id: "entity:b", profile: "mini@1", type: "store", attributes: { name: { kind: "text", value: "B" } } },
    } } as Partial<NativeSemanticDocument>);
    const res = validateWorkbookTabs([tab("Diagram A"), tab("Diagram B", viewOf({ viewId: "second" }), divergent)], R, { profileValidator: () => [] });
    expect([res.ok, res.validated]).toEqual([false, false]);
    expect(res.diagnostics.filter((d) => d.code === "sheet-duplicate-document-id").map((d) => d.tab)).toEqual(["Diagram B"]);
  });
  it("reports an edited duplicate (documentId, viewId) once, on its own tab (§1.6)", () => {
    const edited = documentOf({ entities: {
      "entity:a": { id: "entity:a", profile: "mini@1", type: "node", attributes: { name: { kind: "text", value: "Z" } } },
      "entity:b": { id: "entity:b", profile: "mini@1", type: "store", attributes: { name: { kind: "text", value: "B" } } },
    } } as Partial<NativeSemanticDocument>);
    const res = validateWorkbookTabs([tab("Diagram A"), tab("Duplicate", viewOf(), edited)], R);
    expect(res.ok).toBe(false);
    expect(res.diagnostics.filter((d) => d.code === "sheet-duplicate-document-id")).toHaveLength(1);
    expect(res.tabs[0]!.diagnostics).toEqual([legacyInfo("Diagram A")]);
    expect(res.tabs[1]!.diagnostics).toEqual([expect.objectContaining({ severity: "error", code: "sheet-duplicate-document-id", tab: "Duplicate" }), legacyInfo("Duplicate")]);
  });
});

describe("S7b §1.6/D-13 validateWorkbookTabs — advisory sheet-index-stale", () => {
  const stale = (index: string) => validateWorkbookTabs([metamodelsTab(index), tab("Diagram A")], R);
  const agreed = indexOf([{ documentId: "document:demo", viewId: "main", tabName: "Diagram A", metamodel: "mini", ref: "1.0.0" }]);
  const MM_PART_HEAD = ["metamodel", "ref", "value", "part"];
  const half = (index: string): readonly [string, string] => {
    const lines = index.split("\n"), cut = Math.ceil(lines.length / 2);
    return [lines.slice(0, cut).join("\n"), lines.slice(cut).join("\n")];
  };
  it("stays silent when the derived index agrees with the actual diagram tabs", () => {
    const res = stale(agreed);
    expect(res.ok, JSON.stringify(res.diagnostics).slice(0, 600)).toBe(true);
    expect(codes(res.diagnostics)).not.toContain("sheet-index-stale");
  });
  it("joins an out-of-order multi-part index in numeric order, numeric or string parts (D-13)", () => {
    const [first, second] = half(agreed);
    const rows = (two: unknown, one: unknown): string[][] =>
      [MM_PART_HEAD, ["_workbook", "index/1", second, two], ["_workbook", "index/1", first, one]] as unknown as string[][];
    for (const [two, one] of [[2, 1], ["2", "1"], [2, "1"], ["2", 1]]) {
      const res = validateWorkbookTabs([{ name: "_engram_metamodels", rows: rows(two, one) }, tab("Diagram A")], R);
      expect(res.diagnostics, JSON.stringify([two, one])).toEqual([legacyInfo("Diagram A")]);
    }
  });
  it("treats gapped parts and repeated unnumbered rows as unreadable (D-13)", () => {
    const [first, second] = half(agreed), name = "_engram_metamodels";
    const tabs: readonly SheetTab[] = [
      { name, rows: [MM_PART_HEAD, ["_workbook", "index/1", first, 1], ["_workbook", "index/1", second, 3]] },
      { name, rows: [MM_HEAD, ["_workbook", "index/1", first], ["_workbook", "index/1", second]] },
    ];
    for (const metamodels of tabs) {
      const res = validateWorkbookTabs([metamodels, tab("Diagram A")], R);
      expect(res.ok).toBe(true);
      expect(codes(res.diagnostics)).toEqual(["sheet-meta-field-invalid", "sheet-index-stale"]);
    }
  });
  /**
   * MAJOR 3: a numeric `value` cell beside a complete index part. Coercing it to `""` rejoins the
   * very same valid index, so only the typed read can report the cell.
   */
  it("refuses a numeric value cell beside a complete index part (D-13)", () => {
    const name = "_engram_metamodels";
    const payload = (value: unknown): string[][] =>
      [MM_PART_HEAD, ["_workbook", "index/1", agreed, 1], ["_workbook", "index/1", value, 2]] as unknown as string[][];
    const control = validateWorkbookTabs([{ name, rows: payload("") }, tab("Diagram A")], R);
    expect(control.diagnostics, "a blank text part adds nothing, so the index still agrees").toEqual([legacyInfo("Diagram A")]);
    const res = validateWorkbookTabs([{ name, rows: payload(123) }, tab("Diagram A")], R);
    expect(res.ok).toBe(true);
    expect(codes(res.diagnostics)).toEqual(["sheet-meta-field-invalid", "sheet-index-stale"]);
    expect(res.diagnostics[1]).toMatchObject({ severity: "info", tab: name, row: 2, path: "/value" });
  });
  /** MAJOR 3: every rejoin of these parts reproduces `agreed`, so only the numbering rules can refuse. */
  it("treats duplicate, non-contiguous and mixed numbered/unnumbered parts as unreadable (D-13)", () => {
    const [first, second] = half(agreed), name = "_engram_metamodels";
    const rowsOf = (...parts: readonly (readonly unknown[])[]): string[][] => [MM_PART_HEAD, ...parts] as unknown as string[][];
    const cases: readonly (readonly [string, string[][]])[] = [
      ["duplicate parts [1,1]", rowsOf(["_workbook", "index/1", first, 1], ["_workbook", "index/1", second, 1])],
      ["lone part [2]", rowsOf(["_workbook", "index/1", agreed, 2])],
      ["unnumbered then part 2", rowsOf(["_workbook", "index/1", first, ""], ["_workbook", "index/1", second, 2])],
      ["part 1 then unnumbered", rowsOf(["_workbook", "index/1", first, 1], ["_workbook", "index/1", second, ""])],
    ];
    for (const [label, rows] of cases) {
      const res = validateWorkbookTabs([{ name, rows }, tab("Diagram A")], R);
      expect(res.ok, label).toBe(true);
      expect(codes(res.diagnostics), label).toEqual(["sheet-meta-field-invalid", "sheet-index-stale"]);
    }
  });
  /** MAJOR 3: the remaining part domains — `1.0` and `01` coerce to the valid position 1 under a lax parse. */
  it("treats a zero, fractional, zero-padded or NaN part as unreadable (D-13)", () => {
    const name = "_engram_metamodels";
    for (const part of [0, 1.5, Number.NaN, "0", "01", "1.0", "1.5", "-1"]) {
      const rows = [MM_PART_HEAD, ["_workbook", "index/1", agreed, part]] as unknown as string[][];
      const res = validateWorkbookTabs([{ name, rows }, tab("Diagram A")], R);
      expect(res.ok, String(part)).toBe(true);
      expect(codes(res.diagnostics), String(part)).toEqual(["sheet-meta-field-invalid", "sheet-index-stale"]);
    }
  });
  it("reports a stale index as a non-blocking advisory naming the metamodels tab", () => {
    const renamed = indexOf([{ documentId: "document:demo", viewId: "main", tabName: "Old name", metamodel: "mini", ref: "1.0.0" }]);
    const res = stale(renamed);
    expect(res.ok).toBe(true);
    expect(res.diagnostics).toEqual([legacyInfo("Diagram A"), expect.objectContaining({ severity: "info", code: "sheet-index-stale",
      tab: "_engram_metamodels", subjectRef: "_workbook|index/1" })]);
    expect(res.tabs[0]!.diagnostics).toEqual([expect.objectContaining({ code: "sheet-index-stale", tab: "_engram_metamodels" })]);
    expect(res.tabs[1]!.diagnostics).toEqual([legacyInfo("Diagram A")]);
  });
  it("treats an unreadable or foreign index value as stale without blocking the workbook", () => {
    for (const value of [stringifyYamlCell({ format: "engram.sheet-index/2", diagrams: [] }), ""]) {
      const res = stale(value);
      expect(res.ok).toBe(true);
      expect(codes(res.diagnostics)).toEqual(["sheet-meta-field-invalid", "sheet-index-stale"]);
    }
  });
  it("emits nothing when the metamodels tab carries no index row at all", () => {
    const res = validateWorkbookTabs([metamodelsTab(), tab("Diagram A")], R);
    expect(res.diagnostics).toEqual([legacyInfo("Diagram A")]);
  });
});

describe("S7b §1.4 validateWorkbookTabs — advisory sheet-marker-misplaced", () => {
  it("advises when a host sort buried the marker on a tab that is not a diagram tab", () => {
    const res = validateWorkbookTabs([{ name: "Sorted", rows: buried() }, tab("Diagram A")], R);
    expect(res.ok).toBe(true);
    expect(res.tabs[0]!.kind).toBe("other");
    expect(res.diagnostics).toEqual([legacyInfo("Diagram A"), expect.objectContaining({ severity: "info", code: "sheet-marker-misplaced",
      tab: "Sorted", subjectRef: "engram.diagram", row: 3 })]);
  });
  it("leaves an untouched business tab and the metamodels tab alone", () => {
    const res = validateWorkbookTabs([{ name: "Contrôles", rows: [["account", "amount"], ["a", "1"]] }, metamodelsTab(), tab("Diagram A")], R);
    expect(res.ok).toBe(true);
    expect(res.diagnostics).toEqual([legacyInfo("Diagram A")]);
    expect(res.tabs.map((t) => t.kind)).toEqual(["other", "metamodels", "diagram"]);
  });
});

describe("S7b §1.4 validateWorkbookTabs — the reserved metamodels name outranks diagram rows", () => {
  /** MAJOR 4: `_engram_metamodels` holding a decodable marker row still dispatches as metamodels. */
  it("keeps the exact metamodels name ahead of diagram-shaped rows on that tab (§1.4)", () => {
    const reserved = tab("_engram_metamodels");
    expect(isDiagramTab(reserved.rows), "the reserved tab must carry a decodable marker row").toBe(true);
    const res = validateWorkbookTabs([reserved, tab("Diagram A")], R, { profileValidator: () => [] });
    expect(res.tabs[0]!.kind).toBe("metamodels");
    expect(res.tabs[0]!.imported).toBeUndefined();
    expect(res.diagrams.map((d) => d.name)).toEqual(["Diagram A"]);
    expect(res.ok, JSON.stringify(res.diagnostics).slice(0, 600)).toBe(true);
    expect(res.diagnostics).toEqual([legacyInfo("Diagram A")]);
  });
});

describe("S7b validateWorkbookTabs — per-tab refusals and the validated gate", () => {
  it("attributes a per-tab refusal to its tab and reports the workbook not ok", () => {
    const res = validateWorkbookTabs([tab("Diagram A")], resolverOf());
    expect(res.ok).toBe(false);
    expect(res.diagrams).toEqual([]);
    expect(res.tabs[0]!.imported?.ok).toBe(false);
    expect(res.diagnostics[0]).toMatchObject({ severity: "error", code: "sheet-metamodel-unresolved", tab: "Diagram A" });
  });
  it("reports validated true only when a profileValidator ran over every diagram tab", () => {
    const unvalidated = validateWorkbookTabs([tab("Diagram A")], R);
    const validated = validateWorkbookTabs([tab("Diagram A")], R, { profileValidator: () => [] });
    expect([unvalidated.ok, unvalidated.validated]).toEqual([true, false]);
    expect([validated.ok, validated.validated]).toEqual([true, true]);
    const empty = validateWorkbookTabs([metamodelsTab()], R, { profileValidator: () => [] });
    expect([empty.ok, empty.validated, empty.diagrams.length]).toEqual([true, false, 0]);
  });
});
