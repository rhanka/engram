import { describe, expect, it } from "vitest";
import { assembleBookSlots, type BookSlotTab } from "../src/sheet-ontology/book-slots.js";
import { exportDiagramToSheetRows } from "../src/sheet-ontology/diagram-export.js";
import { parseMetamodelRows } from "../src/sheet-ontology/metamodel-rows.js";
import type { MetamodelResolver, ResolvedMetamodel, SheetDiagnostic, SheetTab } from "../src/sheet-ontology/types.js";
import { METAMODELS_TAB, validateWorkbookTabs } from "../src/sheet-ontology/workbook-validate.js";
import { stringifyYamlCell } from "../src/sheet-ontology/yaml-emit.js";

// A4 (NOTE §6 row A4, §3 rows, §4): one slot per `(documentId, viewId)` whatever marker version wrote the tab, the document-only slot first; duplicates or unequal r3.2 bytes refuse with no index; stems agree at `/0.1.0`; `format` is the exact string only, never an array or mapping.
const HEX = "aa".repeat(32), MM_HEAD = ["metamodel", "ref", "value"];
const ROW: ResolvedMetamodel = { metamodel: "mini", ref: "1.0.0", profileId: "mini@1", contentDigest: HEX, mapping: [], sheetColumns: [], baseRef: null, pin: null, nativeStatus: "native",
  projection: { profile: "mini@1", completeness: "complete", entityTypes: [], portTypes: [], relationTypes: [], constraints: [], limits: {} } };
const R: MetamodelResolver = { resolve: () => ROW, resolveByProfileId: () => [ROW], listPins: () => [] };
const slot = (viewId: string | undefined, version: string, graphBytes: string, tab: string): BookSlotTab =>
  ({ tab, documentId: "document:demo", ...(viewId === undefined ? {} : { viewId }), version, graphBytes });
const slots = (tabs: readonly BookSlotTab[]): unknown => { const a = assembleBookSlots(tabs); return a.ok ? a.slots.map((s) => `${s.documentId}|${s.viewId ?? "-"}|${s.tab}|${s.version}`) : `${a.code}|${a.subjectRef}|${a.tab}`; };
const codes = (ds: readonly SheetDiagnostic[]): string[] => ds.map((d) => d.nativeCode);
const indexTab = (key: string, format: string): SheetTab => ({ name: METAMODELS_TAB, rows: [MM_HEAD, ["_workbook", key, stringifyYamlCell({ format, diagrams: [] })]] });
const mini = (format: string): Record<string, unknown> => ({ format, id: "mini@1", name: "mini", version: "1.0.0", completeness: "complete", contentDigest: HEX });
const diagram = (name: string): SheetTab => { const res = exportDiagramToSheetRows({ document: { documentId: "document:demo", schemaVersion: { major: 1, minor: 1 }, revision: 1,
  profileRefs: ["mini@1"], typeDefinitions: {}, entities: {}, relations: {}, ports: {}, resources: {}, extensions: [] } }, R); return { name, rows: res.ok ? res.rows : [] }; };
describe("A4 workbook slots (`book-slots`)", () => {
  it("keeps one version-independent slot per (documentId, viewId), the document-only slot first", () => {
    expect(slots([slot("second", "0.1.0", "{}", "Second"), slot("main", "0.2.0", "{}", "Main"), slot(undefined, "0.1.0", "{}", "Doc")])).toEqual(["document:demo|-|Doc|0.1.0", "document:demo|main|Main|0.2.0", "document:demo|second|Second|0.1.0"]);
    // The version is not part of the slot identity, so a `/1` and a `0.2.0` spelling claim one slot.
    expect(slots([slot("main", "0.1.0", "{}", "Main"), slot("main", "0.2.0", "{}", "Dup")])).toBe("duplicate-slot|document:demo|Dup");
  });
  it("refuses duplicate slots and unequal graph bytes with no index, and never throws", () => {
    expect(slots([slot(undefined, "0.1.0", "{}", "Doc"), slot("main", "0.2.0", "{\"a\":1}", "Main")])).toBe("divergent-graph-bytes|document:demo|Main");
    // Both rules are the module's alone: the workbook refuses with no `_engram_metamodels` tab at all.
    const dup = validateWorkbookTabs([diagram("A"), diagram("B")], R);
    expect([dup.ok, dup.diagnostics.filter((d) => d.code === "sheet-duplicate-document-id").map((d) => d.tab)]).toEqual([false, ["B"]]);
    expect([null, {}, "view:a", [42]].map((v) => { const a = assembleBookSlots(v as readonly BookSlotTab[]); return a.ok ? "admitted" : a.code; })).toEqual(Array(4).fill("invalid-slot"));
  });
  it("admits the canonical metamodel and index aliases with the key and its value agreeing", () => {
    const mm = (format: string): boolean => parseMetamodelRows([MM_HEAD, ["mini", "1.0.0", stringifyYamlCell(mini(format))]]).ok;
    expect(["/1", "/0.1.0", "/9"].map((v) => mm(`engram.sheet-metamodel${v}`))).toEqual([true, true, false]);
    const fmt = (cell: string): unknown => { const p = parseMetamodelRows([MM_HEAD, ["mini", "1.0.0", cell]]); return [p.ok, codes(p.diagnostics)]; };
    expect(['format: ["engram.sheet-metamodel/1"]', "format: {toString: null}"].map(fmt)).toEqual(Array(2).fill([false, ["sheet-format-unsupported"]]));
    const parsed = parseMetamodelRows([MM_HEAD, ["_workbook", "index/0.1.0", stringifyYamlCell({ format: "engram.sheet-index/0.1.0", diagrams: [] })], ["mini", "1.0.0", stringifyYamlCell(mini("engram.sheet-metamodel/1"))]]);
    expect([parsed.ok, parsed.entries.length]).toEqual([true, 1]);
    const idx = (key: string, format: string): string[] => codes(validateWorkbookTabs([indexTab(key, format)], R).diagnostics);
    expect([idx("index/1", "engram.sheet-index/1"), idx("index/0.1.0", "engram.sheet-index/0.1.0")]).toEqual([[], []]);
    // Key and value must agree: a mixed pair is not the derived index, so the advisory names it stale.
    expect([idx("index/1", "engram.sheet-index/0.1.0"), idx("index/0.1.0", "engram.sheet-index/1")]).toEqual([["sheet-index-stale"], ["sheet-index-stale"]]);
    // Numbered fragments must share one key: a value split across `index/1` and `index/0.1.0` is unreadable, never the index.
    const splitIndex = (keys: readonly string[]): string[] => codes(validateWorkbookTabs([{ name: METAMODELS_TAB, rows: [[...MM_HEAD, "part"], ...keys.map((key, i) => ["_workbook", key, i === 0 ? "format: engram.sheet-index/1" : "diagrams: []", String(i + 1)])] }], R).diagnostics);
    expect([splitIndex(["index/1", "index/1"]), splitIndex(["index/1", "index/0.1.0"])]).toEqual([[], ["sheet-index-stale"]]);
  });
});
