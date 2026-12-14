import { describe, expect, it } from "vitest";
import { exportDiagramToSheetRows, importSharedSemanticTab, importSheetRowsToDiagram, NODE_SHEET_CRYPTO_PORT, validateWorkbookTabs } from "../src/sheet-ontology/index.js";
import type { MetamodelResolver, ResolvedMetamodel, SheetDiagnostic, SheetTab } from "../src/sheet-ontology/index.js";
import { admitSheetFormat } from "../src/sheet-ontology/sheet-format.js";

// A1 (NOTE §6 row A1, §5): `engram.sheet-diagram/1` is PERMANENTLY accepted and IS `0.1.0`, one legacy `info` event per tab; `/2` and public `0.2.0` stay CLOSED.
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
const withFormat = (format: string): SheetTab => ({ name: "Probe", rows: TAB.rows.map((r, i) => (i === 1 ? [r[0]!, r[1]!, `format: engram.sheet-diagram${format}`] : [...r])) });
const refused = (format: string): string[] => { const res = importSheetRowsToDiagram(withFormat(format).rows, R, { legacyFormatInfo: true }); return res.ok ? ["admitted"] : codes(res.diagnostics); };

describe("A1 Sheet baseline format (`sheet-format`)", () => {
  it("freezes the `0.1.0` golden bytes and digest, and names one baseline for both spellings", () => {
    const bytes = TAB.rows.map((r) => r.join("\u0001")).join("\n");
    expect([bytes, NODE_SHEET_CRYPTO_PORT.sha256Hex(bytes)]).toEqual([GOLDEN, DIGEST]);
    // No writer emits `0.2.0`: the baseline export still writes the historical `/1` spelling.
    expect([TAB.rows[1]!.slice(0, 2), TAB.rows[1]![2]!.split("\n")[0]]).toEqual([["meta", "engram.diagram"], "format: engram.sheet-diagram/1"]);
    expect(["engram.sheet-diagram/1", "engram.sheet-diagram/0.1.0"].map(admitSheetFormat)).toEqual([
      { ok: true, canonical: "0.1.0", spelling: "engram.sheet-diagram/1", legacy: true },
      { ok: true, canonical: "0.1.0", spelling: "engram.sheet-diagram/0.1.0", legacy: false }]);
  });

  it("accepts `/1` permanently, adding exactly one legacy `info` event per tab, reuse included", () => {
    // Explicit opt-in (§5) then one event per tab: the unopted import stays event-free and reuse never doubles it.
    expect(codes(importSheetRowsToDiagram(TAB.rows, R).diagnostics)).toEqual([]);
    const res = importSheetRowsToDiagram(TAB.rows, R, { legacyFormatInfo: true, tabName: TAB.name });
    expect([res.ok, codes(res.diagnostics)]).toEqual([true, ["info:sheet-format-deprecated"]]);
    expect(res.diagnostics).toEqual([expect.objectContaining({ origin: "engram", severity: "info", code: "sheet-meta-field-invalid",
      nativeCode: "sheet-format-deprecated", path: "/format", subjectRef: "engram.sheet-diagram/1", tab: TAB.name, row: 2 })]);
    const workbook = validateWorkbookTabs([{ name: "_engram_metamodels", rows: [] }, TAB, { ...TAB, name: "Second" }], R, { legacyFormatInfo: true });
    expect([info(workbook.diagnostics), workbook.tabs.slice(1).map((t) => info(t.diagnostics).length)]).toEqual([
      ["Baseline:sheet-format-deprecated", "Second:sheet-format-deprecated"], [1, 1]]);
    // Reuse never multiplies it: the source tab reports one event and the merge adds no second one.
    expect([info(importSharedSemanticTab(TAB, [TAB], R, { legacyFormatInfo: true }).diagnostics), info(importSharedSemanticTab(TAB, [TAB], R).diagnostics)])
      .toEqual([["Baseline:sheet-format-deprecated"], []]);
  });

  it("refuses unknown, draft `/2`, public `0.2.0` markers and r3.3-only rows with closed codes and no event", () => {
    expect(["/9", "/2", "/0.2.0"].map(refused)).toEqual(Array(3).fill(["error:sheet-format-unsupported"]));
    expect(["/9", "/2", "/0.2.0"].map((v) => admitSheetFormat(`engram.sheet-diagram${v}`)))
      .toEqual([{ ok: false, code: "unknown-marker" }, { ok: false, code: "closed-format" }, { ok: false, code: "closed-format" }]);
    // Erratum 2 (H1b): a `/1` tab carrying r3.3-only rows is refused as today, never read as `0.2.0` by inference.
    const VIEW = ["view", "view:main", "viewId: main"], r33 = importSheetRowsToDiagram([...TAB.rows, VIEW, VIEW], R, { legacyFormatInfo: true });
    expect([r33.ok, codes(r33.diagnostics)]).toEqual([false, ["error:sheet-duplicate-key"]]);
  });
});
