import { existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync, truncateSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { main } from "../src/cli.js";
import type { SerializedGraphData } from "../src/graph.js";
import { GRAPH_JSON_MAX_BYTES } from "../src/graph-size-guard.js";
import { build, deduplicateByLabel, edgeKey, ENTITIES_COLUMNS, projectGraphToSheets, RELATIONS_COLUMNS, resolveEntityReference, SHEETS_PROJECTION_SCHEMA, toJson, toSheetsProjection, type EntityRemap, type Extraction } from "../src/index.js";

const LANE_ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const tmpDirs: string[] = [];
const laneDir = () => { const d = mkdtempSync(join(LANE_ROOT, ".sheets-l2-tmp-")); tmpDirs.push(d); return d; };
afterEach(() => { while (tmpDirs.length) rmSync(tmpDirs.pop()!, { recursive: true, force: true }); });

function writeT1Graph(directed: boolean): { path: string; raw: SerializedGraphData } {
  const ext: Extraction = {
    input_tokens: 0, output_tokens: 0,
    nodes: [
      { id: "007", label: "=1+1", file_type: "code", source_file: "src/a.ts", source_location: "L1", aliases: ["Bond"], status: "validated", raw: { secret: "x" }, profile_hash: "ph1", custom_unlisted: 99 },
      { id: "b", label: "Orders", file_type: "document", source_file: "docs/b.md", node_type: "Service", registry_id: "apps", registry_record_id: "ORD-1", raw: { col: "drop" } },
    ],
    edges: [
      { source: "007", target: "b", relation: "reads", confidence: "EXTRACTED", source_file: "src/a.ts", weight: 0, provenance_handle: "prov:reads" },
      { source: "007", target: "b", relation: "reads", confidence: "EXTRACTED", source_file: "src/a.ts", weight: 0, provenance_handle: "prov:reads" },
      { source: "007", target: "b", relation: "reads", confidence: "INFERRED", source_file: "src/a.ts", confidence_score: 0.4 },
      { source: "007", target: "b", relation: "writes", confidence: "EXTRACTED", source_file: "src/a.ts" },
      { source: "b", target: "007", relation: "reads", confidence: "EXTRACTED", source_file: "docs/b.md" },
      { source: "007", target: "ghost", relation: "reads", confidence: "EXTRACTED", source_file: "src/a.ts" },
    ],
    hyperedges: [{ id: "h1", label: "H", nodes: ["007", "ghost", "007"], relation: "groups", confidence: "EXTRACTED", source_file: "src/a.ts" }],
  };
  const path = join(laneDir(), "graph.json");
  toJson(build([ext], { directed }), new Map([[0, ["007", "b"]]]), path, { force: true });
  return { path, raw: JSON.parse(readFileSync(path, "utf-8")) as SerializedGraphData };
}

describe("projectGraphToSheets (lot 2)", () => {
  it.each([true, false])("projects writer-built probe T1 fixture (directed=%s)", (directed) => {
    const { raw } = writeT1Graph(directed);
    const p = projectGraphToSheets(raw);
    expect([p.schema, p.graph_format, p.directed, p.multigraph]).toEqual([SHEETS_PROJECTION_SCHEMA, "engram-graph/2", directed, true]);
    expect(p.topology_signature).toBe(raw.topology_signature);
    expect(p.topology_signature).toMatch(/^topo\/2;/);
    expect(ENTITIES_COLUMNS.map((c) => c.name)).toEqual(["id", "label", "file_type", "source_file", "node_type", "registry_id", "record_id", "props_json"]);
    expect(RELATIONS_COLUMNS.map((c) => c.name)).toEqual(["relation_key", "source", "target", "type", "confidence", "confidence_score", "weight", "observation_count", "source_file", "provenance_handle", "props_json"]);
    const [e007, eb] = p.tables.Entities.rows;
    expect([e007!.cells.id, e007!.cells.label, e007!.cells.file_type, e007!.cells.source_file, e007!.cells.node_type]).toEqual([{ type: "text", value: "007" }, { type: "text", value: "=1+1" }, { type: "text", value: "code" }, { type: "text", value: "src/a.ts" }, { type: "null", value: null }]);
    expect(JSON.parse(e007!.cells.props_json.value)).toEqual({ aliases: ["Bond"], community: 0, community_name: "Community 0", source_location: "L1", status: "validated" });
    expect([eb!.cells.source_file, eb!.cells.node_type, eb!.cells.registry_id, eb!.cells.record_id]).toEqual([{ type: "text", value: "docs/b.md" }, { type: "text", value: "Service" }, { type: "text", value: "apps" }, { type: "text", value: "ORD-1" }]);
    expect(JSON.parse(eb!.cells.props_json.value)).not.toHaveProperty("raw");
    expect(p.tables.Relations.rows.map((r) => r.key)).toEqual([edgeKey("007", "b", "reads"), edgeKey("007", "b", "writes"), edgeKey("b", "007", "reads")]);
    const r0 = p.tables.Relations.rows[0]!.cells;
    expect([r0.observation_count, r0.weight, r0.confidence, r0.confidence_score, r0.relation_key, r0.source_file, r0.provenance_handle]).toEqual([{ type: "number", value: 2 }, { type: "number", value: 0 }, { type: "text", value: "EXTRACTED" }, { type: "number", value: 1 }, { type: "text", value: JSON.stringify(["007", "b", "reads"]) }, { type: "text", value: "src/a.ts" }, { type: "text", value: "prov:reads" }]);
  });

  it("joins remapped _src/_tgt, normalizes blank/non-string relation (T2), counts dropped links, and rejects bad formats", () => {
    const raw: SerializedGraphData = {
      graph_format: "engram-graph/2", directed: true, multigraph: true,
      nodes: [{ id: "a", label: "A", file_type: "code", source_file: "a.ts" }, { id: "b", label: "B", file_type: "code", source_file: "b.ts" }],
      links: [
        { source: "old_a", target: "old_b", _src: "a", _tgt: "b", relation: "calls", confidence: "EXTRACTED", source_file: "a.ts", source_location: "L10", status: "validated", provenance_handle: "prov:calls", unlisted: "drop" },
        { source: "a", target: "b", relation: "", confidence: "EXTRACTED", source_file: "a.ts" },
        { source: "a", target: "b", relation: 5 as unknown as string, confidence: "INFERRED", source_file: "b.ts" },
        { source: "a", target: "ghost", relation: "reads", confidence: "EXTRACTED", source_file: "a.ts" },
      ],
    };
    const p = projectGraphToSheets(raw);
    expect([p.counts, p.tables.Relations.rows.map((r) => r.key)]).toEqual([{ entities: 2, relations: 2, dropped_links: 1 }, [edgeKey("a", "b", "calls"), edgeKey("a", "b", "related_to")]]);
    expect([p.tables.Relations.rows[0]!.cells.source, p.tables.Relations.rows[0]!.cells.target, p.tables.Relations.rows[0]!.cells.source_file, p.tables.Relations.rows[0]!.cells.provenance_handle, p.tables.Relations.rows[1]!.cells.observation_count]).toEqual([{ type: "text", value: "a" }, { type: "text", value: "b" }, { type: "text", value: "a.ts" }, { type: "text", value: "prov:calls" }, { type: "number", value: 2 }]);
    expect(JSON.parse(p.tables.Relations.rows[0]!.cells.props_json.value)).toEqual({ source_location: "L10", status: "validated" });
    expect(() => projectGraphToSheets({ ...raw, graph_format: "engram-graph/1" })).toThrow(/unsupported graph format/);
  });
  it("resolves renamed or merged endpoints only by exact key or confirmed unambiguous remap", () => {
    const deduped = deduplicateByLabel({
      input_tokens: 0, output_tokens: 0,
      nodes: [
        { id: "billing_svc", label: "Billing Service", file_type: "code", source_file: "src/billing.ts" }, { id: "billing_svc_c1", label: "Billing Service", file_type: "code", source_file: "src/billing.ts" },
        { id: "registry_apps_ord_1", label: "Orders v2", file_type: "document", source_file: "reg.csv", registry_id: "apps", registry_record_id: "ORD-1" }, { id: "renamed_svc", label: "Old Billing", file_type: "code", source_file: "src/renamed.ts" },
      ],
      edges: [{ source: "billing_svc_c1", target: "registry_apps_ord_1", relation: "reads", confidence: "EXTRACTED", source_file: "src/billing.ts" }],
    });
    const path = join(laneDir(), "dedup.json"); toJson(build([deduped], { directed: true }), new Map(), path, { force: true });
    const p = toSheetsProjection(path);
    expect(p.tables.Relations.rows.map((r) => r.key)).toEqual([edgeKey("billing_svc", "registry_apps_ord_1", "reads")]);
    expect(resolveEntityReference(p, "registry_apps_ord_1")).toEqual({ status: "exact", entity_id: "registry_apps_ord_1" });
    expect(resolveEntityReference(p, "billing_svc_c1")).toEqual({ status: "unresolved", original_key: "billing_svc_c1", reason: "missing" });
    expect(resolveEntityReference(p, "billing_svc_c1", [{ from: "billing_svc_c1", to: "billing_svc", provenance: "dedup:r2" }])).toEqual({ status: "remapped", entity_id: "billing_svc", from: "billing_svc_c1", provenance: "dedup:r2" });
    expect(resolveEntityReference(p, "old_svc")).toEqual({ status: "unresolved", original_key: "old_svc", reason: "missing" });
    expect(resolveEntityReference(p, "x", [{ from: "x", to: "billing_svc", provenance: "dedup:r1" }, { from: "x", to: "renamed_svc", provenance: "dedup:r2" }])).toEqual({ status: "unresolved", original_key: "x", reason: "ambiguous_remap" });
    for (const badProv of ["", "   ", undefined]) {
      const badRemap = (badProv === undefined ? { from: "billing_svc_c1", to: "billing_svc" } : { from: "billing_svc_c1", to: "billing_svc", provenance: badProv }) as EntityRemap;
      expect(() => resolveEntityReference(p, "billing_svc_c1", [badRemap])).toThrow(/provenance/i);
    }
  });
  it("exposes file export and `engram export sheets` CLI entry", async () => {
    const { path } = writeT1Graph(true); const outPath = join(laneDir(), "sheets.json");
    const prevArgv = process.argv; const origLog = console.log; const origErr = console.error; const logs: string[] = []; const errs: string[] = [];
    console.log = (...a: unknown[]) => { logs.push(a.join(" ")); }; console.error = (...a: unknown[]) => { errs.push(a.join(" ")); };
    const exitSpy = vi.spyOn(process, "exit").mockImplementation(((code?: number) => { throw new Error(`CLI_EXIT_${code}`); }) as never);
    try {
      process.argv = ["node", "engram", "export", "sheets", "--graph", path, "--out", outPath]; await main();
      expect((JSON.parse(readFileSync(outPath, "utf-8")) as ReturnType<typeof projectGraphToSheets>).counts).toEqual({ entities: 2, relations: 3, dropped_links: 0 });
      logs.length = 0; const rawPath = join(laneDir(), "raw.json");
      writeFileSync(rawPath, JSON.stringify({ graph_format: "engram-graph/2", directed: false, multigraph: true, nodes: [{ id: "n1", label: "N1", file_type: "code", source_file: "a.ts" }], links: [{ source: "n1", target: "ghost", relation: "x" }] }));
      process.argv = ["node", "engram", "export", "sheets", "--graph", rawPath]; await main();
      expect((JSON.parse(logs.join("\n")) as ReturnType<typeof projectGraphToSheets>).counts).toEqual({ entities: 1, relations: 0, dropped_links: 1 });
      process.argv = ["node", "engram", "export", "sheets", "--graph", outPath];
      await expect(main()).rejects.toThrow("CLI_EXIT_1");
      expect(errs.join("\n")).toMatch(/schema/i);
    } finally { process.argv = prevArgv; console.log = origLog; console.error = origErr; exitSpy.mockRestore(); }
  });

  it("enforces file size cap on read", () => {
    const oversizePath = join(laneDir(), "oversize.json");
    writeFileSync(oversizePath, "{}"); truncateSync(oversizePath, GRAPH_JSON_MAX_BYTES + 1);
    expect(() => toSheetsProjection(oversizePath)).toThrow(/exceeds.*byte cap/);
  });

  it("enforces memory freshness gate via enforceMemoryFreshnessForSurface", () => {
    const dir = laneDir();
    const memRaw: SerializedGraphData = {
      graph_format: "engram-graph/2", directed: true, multigraph: true,
      graph: { memory_projection_cursor: "7", memory_high_water_cursor: "7" },
      nodes: [{ id: "code", label: "Code", file_type: "code" }, { id: "memory:r1", label: "r1", file_type: "memory" }],
      links: [{ source: "memory:r1", target: "code", relation: "memory_about" }],
    };
    const memPath = join(dir, "mem.json"); const memOut = join(dir, "mem-out.json");
    writeFileSync(memPath, JSON.stringify(memRaw));
    expect(() => projectGraphToSheets(memRaw)).toThrow(/PROJECTION_STALE/);
    expect(() => toSheetsProjection(memPath, memOut)).toThrow(/PROJECTION_STALE/);
    expect(existsSync(memOut)).toBe(false);
    expect(() => projectGraphToSheets(memRaw, { memoryHighWaterCursor: "12" })).toThrow(/PROJECTION_STALE/);
    expect(toSheetsProjection(memPath, memOut, { memoryHighWaterCursor: "7" }).counts.entities).toBe(2);
  });

  it("refuses to overwrite the source graph", () => {
    const { path } = writeT1Graph(true); const before = readFileSync(path, "utf-8");
    const linkOut = join(dirname(path), "link-to-graph.json"); symlinkSync(path, linkOut);
    expect(() => toSheetsProjection(path, path)).toThrow(/overwrite/i);
    expect(() => toSheetsProjection(path, linkOut)).toThrow(/overwrite/i);
    expect(readFileSync(path, "utf-8")).toBe(before);
  });

  it("rejects projection envelopes, foreign schemas, and missing or non-array nodes/links", () => {
    const { path } = writeT1Graph(true); const projOut = join(laneDir(), "proj.json");
    const proj = toSheetsProjection(path, projOut);
    expect(() => projectGraphToSheets(proj as unknown as SerializedGraphData)).toThrow(/schema/i);
    expect(() => toSheetsProjection(projOut)).toThrow(/schema/i);
    expect(() => projectGraphToSheets({ schema: "foreign/v1", graph_format: "engram-graph/2", nodes: [], links: [] } as unknown as SerializedGraphData)).toThrow(/schema/i);
    expect(() => projectGraphToSheets({ graph_format: "engram-graph/2" } as unknown as SerializedGraphData)).toThrow(/nodes/i);
    expect(() => projectGraphToSheets({ graph_format: "engram-graph/2", nodes: [] } as unknown as SerializedGraphData)).toThrow(/links|edges/i);
    expect(() => projectGraphToSheets({ graph_format: "engram-graph/2", nodes: "abc", links: [] } as unknown as SerializedGraphData)).toThrow(/nodes/i);
    expect(() => projectGraphToSheets({ graph_format: "engram-graph/2", nodes: [], links: "abc" } as unknown as SerializedGraphData)).toThrow(/links/i);
    expect(() => projectGraphToSheets({ graph_format: "engram-graph/2", nodes: [], edges: "abc" } as unknown as SerializedGraphData)).toThrow(/edges/i);
  });
});
