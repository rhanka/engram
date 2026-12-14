import { describe, expect, it } from "vitest";
import { BASELINE_CANONICAL_FORMAT, rewriteBaselineMarker } from "../src/sheet-ontology/baseline-rewrite.js";
import { exportBaselineTab } from "../src/sheet-ontology/diagram-export.js";
import { EXPORT_MAX_CELL_CHARS, EXPORT_MAX_CELL_LFS, joinCellParts } from "../src/sheet-ontology/yaml-cell.js";

// A1W (§6 row A1W, §2 H1): the ordinary export of an UNCHANGED `/1` tab changes ONE scalar — the marker's `format`
// becomes the canonical `0.1.0` — so every other cell keeps its bytes; reordered columns, linked tabs and split
// markers repeat it and the marker is re-partitioned only when a cell limit requires it.
const HEX = "aa".repeat(32), LEGACY = "engram.sheet-diagram/1", moved = (text: string): string => text.replace(/format:\s*["']?engram\.sheet-diagram\/1/, (m) => m.split(LEGACY).join(BASELINE_CANONICAL_FORMAT));
const marker = (format: string, extra: readonly string[] = []): string => [`format: ${format}`, "documentId: document:demo", "schemaVersion:", "  major: 1", "  minor: 1", "revision: 1", "metamodel: mini", "ref: 1.0.0", `contentDigest: ${HEX}`, "profileRefs: [mini@1]", ...extra].join("\n");
const BASE = (extra: readonly string[] = []): string[][] => [["type", "key", "value"], ["meta", "engram.diagram", marker(LEGACY, extra)], ["entity", "entity:a", "type: node"]];
const refused = (rows: readonly (readonly string[])[]): string[] => { const res = rewriteBaselineMarker(rows); return res.ok ? ["admitted"] : res.diagnostics.map((d) => d.code); };

describe("A1W baseline rewrite (`baseline-rewrite`)", () => {
  it("exports an unchanged `/1` tab with only the `0.1.0` marker value moved, idempotently", () => {
    const rows = BASE([`title: ${LEGACY}`]); rows[2]![2] = `type: node\nnote: ${LEGACY}`;
    const out = exportBaselineTab({ name: "Baseline", rows });
    expect(out.ok && out.rows).toEqual(rows.map((r) => r.map(moved)));   // every other row and cell keeps its exact bytes
    expect([out.ok && out.rows[1]![2]!.length - rows[1]![2]!.length, out.diagnostics.map((d) => `${d.tab}:${d.severity}:${d.nativeCode}:${d.row}`)])
      .toEqual([4, ["Baseline:info:sheet-format-deprecated:2"]]);   // one legacy event, never an error
    expect([out.ok && out.rows[1]![2]!.includes(`title: ${LEGACY}`), out.ok && out.rows[2]![2]]).toEqual([true, `type: node\nnote: ${LEGACY}`]);   // unrelated spellings stay put
    expect(rewriteBaselineMarker(out.ok ? out.rows : [])).toEqual({ ok: true, rows: out.ok ? out.rows : [], diagnostics: [] });
  });

  it("resolves reordered columns by normalized header, keeping physical order and the scalar's quotes", () => {
    const rows = [[" Key ", "part", "TYPE", "value"], ["engram.diagram", "", "meta", marker(`"${LEGACY}"`)], ["entity:a", "", "entity", "type: node"]], out = rewriteBaselineMarker(rows, { tabName: "Baseline" });
    expect([out.ok && out.rows, out.ok && out.diagnostics.map((d) => `${d.tab}:${d.row}`)]).toEqual([rows.map((r) => r.map(moved)), ["Baseline:2"]]);
  });

  it("keeps a linked tab's source and native view version byte-identical, naming its tab once", () => {
    const link = "semanticSourceTab: Baseline", rows = BASE([link, 'viewSchemaVersion: "2"']), out = rewriteBaselineMarker(rows, { tabName: "Dependent" });
    expect([out.ok && out.rows, out.ok && out.rows[1]![2]!.includes(link), out.ok && out.diagnostics.map((d) => `${d.tab}:${d.nativeCode}`)])
      .toEqual([rows.map((r) => r.map(moved)), true, ["Dependent:sheet-format-deprecated"]]);
  });

  it("splices the scalar into the part that holds it when the marker is split", () => {
    const one = 'title: demo\nviewSchemaVersion: "2"', two = `format: ${LEGACY}\ndocumentId: document:demo`, rows = [["type", "key", "value", "part"], ["meta", "engram.diagram", one, "1"], ["meta", "engram.diagram", two, "2"], ["entity", "entity:a", "type: node", ""]];
    const out = rewriteBaselineMarker(rows);
    expect([out.ok && out.rows, out.ok && out.diagnostics.map((d) => d.row)]).toEqual([[rows[0], rows[1], ["meta", "engram.diagram", moved(two), "2"], rows[3]], [2]]);
  });

  it("re-partitions the marker only when the new scalar leaves its cell", () => {
    const base = [...marker(LEGACY).split("\n"), "description:"], pad = EXPORT_MAX_CELL_CHARS - 5 - base.join("\n").length;
    const rows = [["type", "key", "value"], ["meta", "engram.diagram", [...base, `  ${"x".repeat(pad)}`].join("\n")], ["entity", "entity:a", "type: node"]];
    const out = rewriteBaselineMarker(rows), parts = out.ok ? out.rows.slice(1, 3) : [];
    // §1.1: a split key needs the `part` column numbered 1..k; the marker cell is the only one re-partitioned.
    expect([out.ok && out.rows[0], parts.map((r) => r[3]), out.ok && out.rows[3], parts.every((r) => r[2]!.length <= EXPORT_MAX_CELL_CHARS), joinCellParts(parts.map((r) => r[2]!))])
      .toEqual([["type", "key", "value", "part"], ["1", "2"], ["entity", "entity:a", "type: node", ""], true, moved(rows[1]![2]!)]);
  });

  it("stays unsplit at the exact cell-char boundary", () => {
    const base = [...marker(LEGACY).split("\n"), "description:"], pad = EXPORT_MAX_CELL_CHARS - 7 - base.join("\n").length, rows = [["type", "key", "value"], ["meta", "engram.diagram", [...base, `  ${"x".repeat(pad)}`].join("\n")], ["entity", "entity:a", "type: node"]];
    const out = rewriteBaselineMarker(rows);
    expect([out.ok && out.rows, out.ok && out.rows[1]![2]!.length]).toEqual([rows.map((r) => r.map(moved)), EXPORT_MAX_CELL_CHARS]);
  });

  it("re-partitions only past the LF limit, never at it", () => {
    const text = (lfs: number): string => { const m = marker(LEGACY), need = lfs - (m.split("\n").length - 1); return `${m}\n${Array(need).fill("# pad").join("\n")}`; }, tab = (t: string): string[][] => [["type", "key", "value"], ["meta", "engram.diagram", t], ["entity", "entity:a", "type: node"]];
    const at = tab(text(EXPORT_MAX_CELL_LFS)), over = tab(text(EXPORT_MAX_CELL_LFS + 1)), a = rewriteBaselineMarker(at), b = rewriteBaselineMarker(over), parts = b.ok ? b.rows.slice(1, -1) : [];
    expect([a.ok && a.rows, a.ok && a.rows[1]![2]!.split("\n").length - 1]).toEqual([at.map((r) => r.map(moved)), EXPORT_MAX_CELL_LFS]);
    expect([b.ok && b.rows[0], parts.map((r) => r[3]), parts.every((r) => r[2]!.split("\n").length - 1 <= EXPORT_MAX_CELL_LFS && r[2]!.length <= EXPORT_MAX_CELL_CHARS), joinCellParts(parts.map((r) => r[2]!)), b.ok && b.rows.at(-1)])
      .toEqual([["type", "key", "value", "part"], ["1", "2"], true, moved(over[1]![2]!), ["entity", "entity:a", "type: node", ""]]);
  });

  it("re-partitions an already-split marker preserving extra cells and interleaved placement", () => {
    const H4 = ["type", "key", "value", "part", "note"], head = [...marker(LEGACY).split("\n"), "description:"], padLine = `  ${"x".repeat(EXPORT_MAX_CELL_CHARS - 5 - head.join("\n").length)}`;
    const p1 = [...head, padLine].join("\n"), p2 = 'title: demo\nviewSchemaVersion: "2"', rows = [H4, ["meta", "engram.diagram", p1, "1", "A"], ["entity", "entity:a", "type: node", "", "E"], ["meta", "engram.diagram", p2, "2", "B"]];
    const out = rewriteBaselineMarker(rows);
    expect(out.ok && out.rows).toEqual([H4, ["meta", "engram.diagram", moved(head.join("\n")), "1", "A"], rows[2], ["meta", "engram.diagram", `${padLine}\n${p2}`, "2", "B"]]);
  });

  it("refuses closed, misplaced and malformed markers with closed codes, never a throw", () => {
    const H = ["type", "key", "value"], at = (v: string): string[][] => [H, ["meta", "engram.diagram", marker(`engram.sheet-diagram${v}`)]], E = ["entity", "entity:a", "type: node"];
    const P = ["type", "key", "value", "part"], part = (...ps: string[]): string[][] => [P, ...ps.map((p, i) => ["meta", "engram.diagram", i === 0 ? marker(LEGACY) : "title: demo", p])];
    expect([["/2", "/0.2.0", "/9", ""].map((v) => refused(at(v))), refused([["key", "value"]]), refused([H]), refused([H, E, ...at("").slice(1)]), refused([H, ...at("").slice(1), ...at("").slice(1)]), refused([H, ["meta", "engram.diagram", "format: [a, b]\ndocumentId: document:demo"]]), refused([H, ["meta", "engram.diagram", "format: {toString: null}\ndocumentId: document:demo"]])])
      .toEqual([Array(4).fill(["sheet-format-unsupported"]), ["sheet-header-invalid"], ["sheet-marker-missing"], ["sheet-marker-missing"], ["sheet-marker-misplaced"], ["sheet-meta-field-invalid"], ["sheet-meta-field-invalid"]]);
    expect(rewriteBaselineMarker([H, ["meta", "engram.diagram", "format: {toString: null}"]])).toMatchObject({ ok: false, diagnostics: [{ code: "sheet-meta-field-invalid", subjectRef: "engram.diagram" }] });
    // §1.1 (#7): parts are `1..k` once each, so a lone `2` or a mixed blank/numbered pair refuses exactly as the parser does.
    expect([refused(part("2")), refused(part("", "2")), refused(part("1"))]).toEqual([["sheet-part-sequence-invalid"], ["sheet-part-sequence-invalid"], ["admitted"]]);
    expect(() => rewriteBaselineMarker([[], ["meta"]])).not.toThrow();
  });
});
