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
const buried = (): string[][] => [HEAD, ["entity", "entity:a", "type: node"], ["meta", "engram.diagram", "format: engram.sheet-diagram/1"]];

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
});

describe("S7b §1.6 validateWorkbookTabs — multi-view semantic equality", () => {
  it("accepts view tabs sharing one documentId with distinct viewIds and identical documents", () => {
    const res = validateWorkbookTabs([metamodelsTab(), tab("Diagram A"), tab("Diagram B", viewOf({ viewId: "second" }))], R, { profileValidator: () => [] });
    expect(res.ok, JSON.stringify(res.diagnostics).slice(0, 600)).toBe(true);
    expect(res.validated).toBe(true);
    expect(res.tabs.map((t) => t.kind)).toEqual(["metamodels", "diagram", "diagram"]);
    expect(res.diagrams.map((d) => [d.name, d.documentId, d.viewId]))
      .toEqual([["Diagram A", "document:demo", "main"], ["Diagram B", "document:demo", "second"]]);
    expect(res.diagnostics).toEqual([]);
  });
  it("refuses two tabs carrying the same (documentId, viewId) and still decodes both", () => {
    const res = validateWorkbookTabs([tab("Diagram A"), tab("Duplicate")], R);
    expect(res.ok).toBe(false);
    expect(res.diagrams).toHaveLength(2);
    expect(res.diagnostics.filter((d) => d.code === "sheet-duplicate-document-id"))
      .toEqual([expect.objectContaining({ severity: "error", tab: "Duplicate", subjectRef: "document:demo" })]);
  });
  it("refuses divergent semantic documents under one documentId with distinct viewIds", () => {
    const divergent = documentOf({ entities: {
      "entity:a": { id: "entity:a", profile: "mini@1", type: "node", attributes: { name: { kind: "text", value: "Z" } } },
      "entity:b": { id: "entity:b", profile: "mini@1", type: "store", attributes: { name: { kind: "text", value: "B" } } },
    } } as Partial<NativeSemanticDocument>);
    const res = validateWorkbookTabs([tab("Diagram A"), tab("Diagram B", viewOf({ viewId: "second" }), divergent)], R);
    expect(res.ok).toBe(false);
    expect(res.diagnostics.filter((d) => d.code === "sheet-duplicate-document-id").map((d) => d.tab)).toEqual(["Diagram B"]);
  });
});

describe("S7b §1.6/D-13 validateWorkbookTabs — advisory sheet-index-stale", () => {
  const stale = (index: string) => validateWorkbookTabs([metamodelsTab(index), tab("Diagram A")], R);
  const agreed = indexOf([{ documentId: "document:demo", viewId: "main", tabName: "Diagram A", metamodel: "mini", ref: "1.0.0" }]);
  it("stays silent when the derived index agrees with the actual diagram tabs", () => {
    const res = stale(agreed);
    expect(res.ok, JSON.stringify(res.diagnostics).slice(0, 600)).toBe(true);
    expect(codes(res.diagnostics)).not.toContain("sheet-index-stale");
  });
  it("reports a stale index as a non-blocking advisory naming the metamodels tab", () => {
    const renamed = indexOf([{ documentId: "document:demo", viewId: "main", tabName: "Old name", metamodel: "mini", ref: "1.0.0" }]);
    const res = stale(renamed);
    expect(res.ok).toBe(true);
    expect(res.diagnostics).toEqual([expect.objectContaining({ severity: "info", code: "sheet-index-stale",
      tab: "_engram_metamodels", subjectRef: "_workbook|index/1" })]);
  });
  it("treats an unreadable or foreign index value as stale without blocking the workbook", () => {
    for (const value of [stringifyYamlCell({ format: "engram.sheet-index/2", diagrams: [] }), ""]) {
      const res = stale(value);
      expect(res.ok).toBe(true);
      expect(codes(res.diagnostics)).toEqual(["sheet-index-stale"]);
    }
  });
  it("emits nothing when the metamodels tab carries no index row at all", () => {
    const res = validateWorkbookTabs([metamodelsTab(), tab("Diagram A")], R);
    expect(res.diagnostics).toEqual([]);
  });
});

describe("S7b §1.4 validateWorkbookTabs — advisory sheet-marker-misplaced", () => {
  it("advises when a host sort buried the marker on a tab that is not a diagram tab", () => {
    const res = validateWorkbookTabs([{ name: "Sorted", rows: buried() }, tab("Diagram A")], R);
    expect(res.ok).toBe(true);
    expect(res.tabs[0]!.kind).toBe("other");
    expect(res.diagnostics).toEqual([expect.objectContaining({ severity: "info", code: "sheet-marker-misplaced",
      tab: "Sorted", subjectRef: "engram.diagram", row: 3 })]);
  });
  it("leaves an untouched business tab and the metamodels tab alone", () => {
    const res = validateWorkbookTabs([{ name: "Contrôles", rows: [["account", "amount"], ["a", "1"]] }, metamodelsTab(), tab("Diagram A")], R);
    expect(res.ok).toBe(true);
    expect(res.diagnostics).toEqual([]);
    expect(res.tabs.map((t) => t.kind)).toEqual(["other", "metamodels", "diagram"]);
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
