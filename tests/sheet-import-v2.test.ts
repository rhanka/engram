import { describe, expect, it } from "vitest";
import { importSheetRowsToDiagram } from "../src/sheet-ontology/diagram-import.js"; import type { DecodedRow } from "../src/sheet-ontology/diagram-import-rows.js"; import { readMarker } from "../src/sheet-ontology/diagram-import-values.js";
import { NODE_SHEET_CRYPTO_PORT as SYNC } from "../src/sheet-ontology/node-crypto.js"; import { admitSheetFormat } from "../src/sheet-ontology/sheet-format.js"; import { liftSheetImportV2, type SheetImportV2Result, type SheetImportV2Tab } from "../src/sheet-ontology/sheet-import-v2.js";
// C3 (NOTE §6 row C3, §3 rows, §2 bundle): the PRIVATE r3.3 lift wires buckets/keys/edges/nesting, B6 manual or B7 auto, B8 guardian,
// C1/C2 columns and A4/A5 book parity for standalone, linked and zero-view tabs; public `0.2.0` stays CLOSED until C4. Closed codes.
const F2 = "engram.sheet-diagram/0.2.0", F2D = "engram.sheet-diagram/2", HEX = "aa".repeat(32), HEAD = ["type", "key", "value", "part", "view.x"];
const DOC = { documentId: "doc", schemaVersion: { major: 1, minor: 1 }, revision: 4, profileRefs: ["generic@1"], typeDefinitions: {}, entities: {}, relations: {}, ports: {}, resources: {}, extensions: [] };
const PRES = { camera: { x: 0, y: 0, zoom: 1 }, diagram: { contractPin: { id: "diagram-presentation", version: "1", contentDigest: "a".repeat(64) }, legends: {}, categoryTokens: [] } };
const ENDS = [{ role: "source", occurrence: "o1", anchor: { side: "east", position: 0.5 } }, { role: "target", occurrence: "o2" }];
const R = (type: string, key: string, value: Record<string, unknown>, at: number, claim = ""): DecodedRow => ({ type, key, value, row: at, cells: [type, key, "", "", claim] });
const viewRows = (pres: Record<string, unknown> = PRES, waypoints?: readonly Record<string, unknown>[], claim = "0"): DecodedRow[] => [R("view", "view:v", { presentation: pres }, 2, claim),
  R("view", "occ:1:v:o1", { entity: "entity:a", geometry: { x: 0, y: 0, width: 10, height: 10 } }, 3), R("view", "occ:1:v:o2", { entity: "entity:b", geometry: { x: 20, y: 0, width: 10, height: 10 } }, 4),
  R("view", "rocc:1:v:r1", { relation: "relation:r", endpoints: ENDS, ...(waypoints === undefined ? {} : { waypoints }) }, 5)];
const COLS = [{ header: "view.x", appliesTo: ["view"], yamlPath: "/presentation/camera/x", mode: "derived" }];
const T = (patch: Partial<SheetImportV2Tab> = {}): SheetImportV2Tab => ({ tab: "Main", format: F2, documentId: "doc", rows: viewRows(), head: HEAD, document: DOC as never, pin: { metamodel: "mini", ref: "1.0.0", contentDigest: HEX }, pins: [{ claim: { metamodel: "generic", ref: "1.0.0" } }], version: "1", ...patch });
const run = (tabs: unknown, auto?: unknown): SheetImportV2Result => liftSheetImportV2(tabs as never, { crypto: SYNC, ...(auto === undefined ? {} : { auto: auto as never }) });
const fail = (code: string, subjectRef: string, row = 0, tab = "Main") => Object.freeze({ ok: false, code, subjectRef, row, tab }); const bundle = (r: SheetImportV2Result, i = 0) => { if (!r.ok) throw new Error(r.code); return r.bundles[i]!; };
const MANUAL = { ...PRES, layoutMode: "manual", canvas: { width: 100, height: 100 } }, ROUTE = [{ x: 10, y: 5 }, { x: 20, y: 5 }], FIXED = { constraints: { o1: { x: 99, y: 99 } } };
describe("C3 private Sheet v2 lift (`sheet-import-v2`)", () => {
  it("lifts a standalone r3.3 tab to the §2 bundle, scoped `{}` replacing the unscoped default, columns reconciled", () => {
    const rows = [...viewRows(), R("constraint", "layout.hints", { d: 1 }, 6), R("constraint", "layout.hints:v", {}, 7), R("constraint", "layout.folds", { o1: true }, 8)];
    const b = bundle(run([T({ rows, sheetColumns: COLS })])), view = b.views["v"]!;
    expect([b.meta, Object.keys(b.views), Object.keys(view.layout).sort(), view.layout.entities["o1"], view.layout.relations["r1"]?.anchors, view.viewSchemaVersion, view.view.viewId, b.layoutHints, b.folds, view.layout.hints, Object.hasOwn(view.layout, "folds"), bundle(run([T({ format: F2D })])).meta.spelling, run([T({ rows: viewRows(PRES, undefined, "1"), sheetColumns: COLS })]), run([T({ rows: [...viewRows(), R("constraint", "layout.hints", [] as never, 6)] })]), run([T({ rows: [...viewRows(), R("constraint", "layout.folds", "bad" as never, 7)] })])]).toEqual([
      { format: "0.2.0", spelling: F2, documentId: "doc" }, ["v"], ["entities", "groups", "hints", "ports", "presentation", "relations", "summaries"], { box: { x: 0, y: 0, width: 10, height: 10 } }, [{ side: "east", position: 0.5 }, null], "1", "v", { d: 1 }, { o1: true }, {}, false, F2D, fail("view-column-cell-mismatch", "view.x", 2), fail("invalid-layout-fold", "layout.hints", 6), fail("invalid-layout-fold", "layout.folds", 7)]);
  });
  it("places by B7 constraints in auto, lets B6 manual bypass them, and refuses a route off its anchor terminal", () => {
    const auto = bundle(run([T()], FIXED)).views["v"]!.layout, manual = bundle(run([T({ rows: viewRows(MANUAL, ROUTE) })], FIXED)).views["v"]!.layout;
    expect([auto.entities["o1"]!.box, manual.entities["o1"]!.box, manual.presentation, run([T({ rows: viewRows(MANUAL, [{ x: 0, y: 5 }, { x: 20, y: 5 }]) })]), run([T()], { constraints: { o1: { x: 1 } } })]).toEqual([{ x: 99, y: 99, width: 10, height: 10 }, { x: 0, y: 0, width: 10, height: 10 }, { ...PRES, layoutMode: "manual", canvas: { width: 100, height: 100 } }, fail("manual-terminal-mismatch", "r1", 5), fail("invalid-auto-value", "o1")]);
  });
  it("inherits semantics for a linked tab, admits zero views as `views: {}`, and refuses their rule breaches", () => {
    const linked = run([T({ rows: [], tab: "Source" }), T({ sourceTab: "Source", document: undefined })]);
    expect([bundle(linked).views, bundle(linked, 1).document === DOC, bundle(linked, 1).meta, Object.keys(bundle(linked, 1).views)]).toEqual([{}, true, { format: "0.2.0", spelling: F2, documentId: "doc", semanticSourceTab: "Source" }, ["v"]]);
    expect([run([T({ rows: [], document: undefined })]), run([T({ rows: [R("constraint", "layout.hints", {}, 2)] })]), run([T({ rows: [], sheetColumns: COLS })]), run([T({ rows: [], sourceTab: "Main" })]),
      run([T({ sourceTab: "Source", rows: [...viewRows(), R("entity", "entity:a", { type: "node" }, 9)] }), T({ tab: "Source", rows: [] })]), run([T({ sourceTab: "Source" }), T({ tab: "Source", rows: [], pin: { metamodel: "mini", ref: "2.0.0", contentDigest: HEX } })])]).toEqual([
      fail("missing-document", "doc"), fail("zero-view-not-self-contained", "layout.hints", 2), fail("zero-view-not-self-contained", "sheetColumns"), fail("linked-without-view", "Main"), fail("local-semantic-beside-link", "entity:a", 9), fail("pin-mismatch", "doc")]);
  });
  it("propagates verbatim refusals from A3/A4/B1/B2/B3/B4/B5/B8/C1 including row and tab", () => {
    const V = R("view", "view:v", { presentation: PRES }, 2), O = (v: Record<string, unknown>) => R("view", "occ:1:v:o1", v, 3);
    expect([run([T({ rows: [O({ entity: "entity:a", geometry: { x: 0, y: 0, width: 10, height: 10 } })] })]), run([T({ rows: [V, O({ geometry: { x: 0, y: 0, width: 10, height: 10 } })] })]),
      run([T({ rows: [V, O({ entity: "entity:a", geometry: { x: 0, y: 0, width: -1, height: 10 } })] })]), run([T({ rows: viewRows(PRES, [{ x: 0, y: 0 }]) })]), run([T({ rows: viewRows({ camera: { x: 0, y: 0 } }) })]),
      run([T({ rows: [V, O({ entity: "entity:a", geometry: { x: 0, y: 0, width: 10, height: 10 }, parentOccurrence: "missing" })] })]), run([T({ sheetColumns: [{ header: "view.x", appliesTo: ["view"], yamlPath: "/presentation/unknown", mode: "derived" }] })]),
      run([T(), T({ tab: "Second" })]), run([T({ pins: [] })]), run([T({ version: "3" })])]).toEqual([
      fail("orphan-view-row", "occ:1:v:o1", 3), fail("orphan-layout-binding", "o1", 3), fail("invalid-entity-box", "o1", 3), fail("invalid-layout-edge", "r1", 5),
      fail("invalid-layout-camera", "camera", 2), fail("foreign-parent", "o1", 3), fail("invalid-view-column-pointer", "/presentation/unknown"), fail("duplicate-slot", "doc", 0, "Second"), fail("missing-native-pin", ""), fail("missing-native-pin", "3")]); });
  it("refuses divergent book graphs, unsupported formats and host garbage closed, never throwing; public /2 and /0.2.0 stay closed", () => {
    const mk = ((c: string, s: string, m: string, p = "", row = 2) => ({ origin: "engram", code: c, nativeCode: c, severity: "error", path: p, subjectRef: s, message: m, row, column: 2 })) as never;
    const pub = [F2D, F2].map((f) => [admitSheetFormat(f), readMarker(R("meta", "engram.diagram", { format: f }, 2), mk), importSheetRowsToDiagram([["type", "key", "value"], ["meta", "engram.diagram", `format: ${f}`]], {} as never)].map((r) => (r.ok ? "admitted" : "code" in r ? r.code : r.diagnostics.map((d) => d.code))));
    expect([run([T(), T({ tab: "Second", rows: [], document: { ...DOC, revision: 9 } as never })]), run([T({ format: "engram.sheet-diagram/1" })]), run([T({ format: "engram.sheet-diagram/9" })]), liftSheetImportV2([T()], {} as never), ...[null, {}, "x", [null], [42]].map(run), ...pub]).toEqual([
      fail("divergent-graph-bytes", "doc", 0, "Second"), fail("unsupported-sheet-format", "engram.sheet-diagram/1"), fail("unsupported-sheet-format", "engram.sheet-diagram/9"), fail("invalid-sheet-import-v2", "", 0, ""), ...Array(5).fill(fail("invalid-sheet-import-v2", "", 0, "")),
      ["closed-format", ["sheet-format-unsupported"], ["sheet-format-unsupported"]], ["closed-format", ["sheet-format-unsupported"], ["sheet-format-unsupported"]]]); });
});
