import { describe, expect, it } from "vitest";
import { exportDiagramToSheetRows, importSharedSemanticTab, importSheetRowsToDiagram, NODE_SHEET_CRYPTO_PORT, validateWorkbookTabs } from "../src/sheet-ontology/index.js";
import type { MetamodelResolver, ResolvedMetamodel, SheetDiagnostic, SheetTab } from "../src/sheet-ontology/index.js";
import { admitSheetFormat } from "../src/sheet-ontology/sheet-format.js";

// A1 (NOTE §6 row A1, §5): `engram.sheet-diagram/1` is PERMANENTLY accepted and IS `0.1.0`, one legacy `info` event per accepted tab with no opt-in; `/2` stays closed and `0.2.0` opens via opt-in.
const HEX = "aa".repeat(32);
const ROW: ResolvedMetamodel = { metamodel: "mini", ref: "1.0.0", profileId: "mini@1", contentDigest: HEX, mapping: [], sheetColumns: [], baseRef: null, pin: null, nativeStatus: "native",
  projection: { profile: "mini@1", completeness: "complete", entityTypes: [], portTypes: [], relationTypes: [], constraints: [], limits: {} } };
const R: MetamodelResolver = { resolve: () => ROW, resolveByProfileId: () => [ROW], listPins: () => [] };
const EXPORTED = exportDiagramToSheetRows({ document: { documentId: "document:demo", schemaVersion: { major: 1, minor: 1 }, revision: 1, profileRefs: ["mini@1"],
  typeDefinitions: {}, entities: {}, relations: {}, ports: {}, resources: {}, extensions: [] } }, R);
const TAB: SheetTab = { name: "Baseline", rows: EXPORTED.ok ? EXPORTED.rows : [] };
/** The frozen `0.1.0` golden: the exact baseline cell bytes (`\u0001` joins cells) and their sha256. */
const GOLDEN = ["type\u0001key\u0001value", "meta\u0001engram.diagram\u0001format: engram.sheet-diagram/1", "documentId: document:demo",
  "schemaVersion:", "  major: 1", "  minor: 1", "revision: 1", "metamodel: mini", "ref: 1.0.0", `contentDigest: ${HEX}`,
  "profileRefs: [mini@1]"].join("\n");
const DIGEST = "762a0ca07d85b7e3c3359a3aeaa9a36ee297fa7f008118be4108352d62036484";
const codes = (ds: readonly SheetDiagnostic[]): string[] => ds.map((d) => `${d.severity}:${d.nativeCode}`);
const info = (ds: readonly SheetDiagnostic[]): string[] => ds.filter((d) => d.severity === "info").map((d) => `${d.tab}:${d.nativeCode}`);
/** The marker cell is one multi-line YAML mapping: `line` joins it, so the probe is otherwise byte-identical to the golden tab. */
const withMarker = (name: string, line: string): SheetTab => ({ name, rows: TAB.rows.map((r, i) => (i === 1 ? [r[0]!, r[1]!, `${r[2]!}\n${line}`] : [...r])) });
const withFormat = (format: string): SheetTab => ({ name: "Probe", rows: TAB.rows.map((r, i) => (i === 1 ? [r[0]!, r[1]!, `format: engram.sheet-diagram${format}`] : [...r])) });
const refused = (format: string): string[] => { const res = importSheetRowsToDiagram(withFormat(format).rows, R); return res.ok ? ["admitted"] : codes(res.diagnostics); };

describe("A1 Sheet baseline format (`sheet-format`)", () => {
  it("freezes the `0.1.0` golden bytes and digest, and admits one baseline spelling", () => {
    const bytes = TAB.rows.map((r) => r.join("\u0001")).join("\n");
    expect([bytes, NODE_SHEET_CRYPTO_PORT.sha256Hex(bytes)]).toEqual([GOLDEN, DIGEST]);
    // The legacy export still writes the historical `/1` spelling.
    expect([TAB.rows[1]!.slice(0, 2), TAB.rows[1]![2]!.split("\n")[0]]).toEqual([["meta", "engram.diagram"], "format: engram.sheet-diagram/1"]);
    // §6 A1: `/1` is the one open baseline spelling — the parser honours no other, so the registry claims none.
    expect(["engram.sheet-diagram/1", "engram.sheet-diagram/0.1.0"].map(admitSheetFormat)).toEqual([
      { ok: true, canonical: "0.1.0", spelling: "engram.sheet-diagram/1", legacy: true },
      { ok: false, code: "unknown-marker" }]);
  });

  it("accepts `/1` through the default switch, adding exactly one legacy `info` event per tab without any opt-in", () => {
    // §5: the envelope is unconditional — a default import of an accepted legacy tab reports it once.
    const res = importSheetRowsToDiagram(TAB.rows, R, { tabName: TAB.name });
    expect([res.ok, codes(res.diagnostics)]).toEqual([true, ["info:sheet-format-deprecated"]]);
    expect(res.diagnostics).toEqual([expect.objectContaining({ origin: "engram", severity: "info", code: "sheet-meta-field-invalid",
      nativeCode: "sheet-format-deprecated", path: "/format", subjectRef: "engram.sheet-diagram/1", tab: TAB.name, row: 2 })]);
    // Default validation of a workbook reports one event per accepted tab, never one per operation.
    const workbook = validateWorkbookTabs([{ name: "_engram_metamodels", rows: [] }, TAB, { ...TAB, name: "Second" }], R);
    expect([info(workbook.diagnostics), workbook.tabs.slice(1).map((t) => info(t.diagnostics).length)]).toEqual([
      ["Baseline:sheet-format-deprecated", "Second:sheet-format-deprecated"], [1, 1]]);
  });

  it("reports one event per accepted tab when a linked tab reuses its source", () => {
    // §1.7: the dependent carries the link; the source is reused, so neither tab may report twice.
    const linked = withMarker("Dependent", "semanticSourceTab: Baseline"), tabs = [TAB, linked];
    // The link is load-bearing: without its source in the workbook context the tab refuses instead of importing.
    expect(codes(importSharedSemanticTab(linked, [], R).diagnostics)).toEqual(["error:sheet-dangling-reference"]);
    const derived = importSharedSemanticTab(linked, tabs, R), source = importSharedSemanticTab(TAB, tabs, R);
    expect([derived.ok, derived.ok && derived.meta.semanticSourceTab, source.ok]).toEqual([true, "Baseline", true]);
    expect(info([...derived.diagnostics, ...source.diagnostics]))
      .toEqual(["Dependent:sheet-format-deprecated", "Baseline:sheet-format-deprecated"]);
  });

  it("refuses unknown, the unhonoured `0.1.0` spelling, draft `/2`, public `0.2.0` and an r3.3-only marker field", () => {
    // The legacy parser remains baseline-only even after the registry opens the opt-in reader.
    expect(["/9", "/0.1.0", "/2", "/0.2.0"].map(refused)).toEqual(Array(4).fill(["error:sheet-format-unsupported"]));
    expect(["/9", "/0.1.0", "/2", "/0.2.0"].map((v) => admitSheetFormat(`engram.sheet-diagram${v}`)))
      .toEqual([{ ok: false, code: "unknown-marker" }, { ok: false, code: "unknown-marker" },
        { ok: false, code: "closed-format" }, { ok: true, canonical: "0.2.0", spelling: "engram.sheet-diagram/0.2.0", legacy: false }]);
    // §6 A1 + Erratum: the `/2` marker's `sheetColumns` under `/1` refuses — embedded r3.3 fields are never silently dropped.
    const r33 = importSheetRowsToDiagram(withMarker("Probe", "sheetColumns: [{header: view.status, appliesTo: [view], yamlPath: /attributes/name, mode: derived}]").rows, R);
    expect([r33.ok, codes(r33.diagnostics)]).toEqual([false, ["error:sheet-meta-field-invalid"]]);
  });
});
