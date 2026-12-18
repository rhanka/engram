import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import * as pub from "../src/sheet-ontology/index.js";
import type { PortableDiagramBundle, SheetDiagnostic, SheetTab } from "../src/sheet-ontology/index.js";
import pkg from "../package.json";
import lock from "../package-lock.json";
import manifestRaw from "./fixtures/sheet-ontology/manifest.json";
type Fx = { id: string; status?: string; tabs?: SheetTab[]; metamodelRows?: string[][];
  cases?: { name: string; kind?: string; rows?: unknown[][]; tabs?: SheetTab[]; codes: string[]; policy?: string; hook?: string }[] };
type ManFi = { id: string; file: string; sha256: string; bundleSha256?: string[]; rowsSha256?: string[]; gapSha256?: string };
const DIR = join(process.cwd(), "tests", "fixtures", "sheet-ontology");
const SRC = join(process.cwd(), "src", "sheet-ontology");
const manifest = manifestRaw as { format: string; yamlVersion: string; fixtures: ManFi[] };
const manOf = (id: string): ManFi => manifest.fixtures.find((f) => f.id === id)!;
const loadFx = (id: string): Fx => JSON.parse(readFileSync(join(DIR, manOf(id).file), "utf8")) as Fx;
const sha = (b: Buffer | string): string => createHash("sha256").update(b).digest("hex");
const bundleOf = (b: PortableDiagramBundle): unknown => ({ document: b.document, ...(b.view === undefined ? {} : { view: b.view }),
  ...(b.viewSchemaVersion === undefined ? {} : { viewSchemaVersion: b.viewSchemaVersion }),
  ...(b.layoutHints === undefined ? {} : { layoutHints: b.layoutHints }), ...(b.folds === undefined ? {} : { folds: b.folds }) });
const bundleSha = (b: PortableDiagramBundle): string => sha(pub.canonicalJsonBytes(bundleOf(b)));
const docBytes = (r: ReturnType<typeof pub.importSheetRowsToDiagram>): string => (r.ok ? pub.canonicalJsonBytes(r.bundle.document) : "");
const rowsSha = (rows: readonly (readonly string[])[]): string => sha(pub.canonicalJsonBytes(rows.map((r) => [...r])));
const codesOf = (ds: readonly SheetDiagnostic[]): string[] => [...new Set(ds.map((d) => d.code))].sort();
const nativeRows = pub.buildNativeMetamodelRows().rows;
const resolverFor = (fx: Fx) => pub.createMetamodelResolver([...nativeRows, ...(fx.metamodelRows ?? [])]).resolver;
const revive = (v: unknown): unknown => Array.isArray(v) ? v.map(revive)
  : (v !== null && typeof v === "object" && "$date" in v ? new Date(String((v as { $date: unknown }).$date)) : v);
it("pins yaml 2.9.0 and lists fx-01..09 with raw-byte hashes", () => {
  expect(manifest.format).toBe("engram.sheet-ontology-corpus/1");
  expect([manifest.yamlVersion, pkg.dependencies.yaml, lock.packages[""].dependencies.yaml,
    lock.packages["node_modules/yaml"].version]).toEqual(Array(4).fill("2.9.0"));
  expect(manifest.fixtures.map((f) => f.id)).toEqual(readdirSync(DIR).filter((n) => /^fx-.*\.json$/.test(n)).map((n) => n.slice(0, -5)).sort());
  for (const f of manifest.fixtures) {
    expect(sha(readFileSync(join(DIR, f.file))), f.id).toBe(f.sha256);
    expect(loadFx(f.id).id).toBe(f.id);
  }
  const re = /(?:from|import|require)\s*\(?\s*["']node:/;
  const files = readdirSync(SRC).filter((n) => n.endsWith(".ts"));
  const hit = (n: string): boolean => re.test(readFileSync(join(SRC, n), "utf8"));
  expect(files.filter((n) => n !== "node-crypto.ts" && hit(n))).toEqual([]);
  expect(files.includes("index.ts") && hit("node-crypto.ts")).toBe(true);
});
it("re-exports the merged public API of every S1-S8b module", () => {
  const fns = ["validateSheetTabsV2", "importSheetTabsV2", "exportSheetTabsV2", "exportBaselineTab", "canonicalJsonBytes", "parseYamlCell", "stringifyYamlCell", "splitCellParts", "joinCellParts", "deriveMajor", "expandMatrixEncoding",
    "parseMetamodelRows", "classifyMetamodelRow", "createMetamodelResolver", "exportMetamodelRows", "buildNativeMetamodelRows", "diffMetamodelCore",
    "diffMetamodelAgainstNative", "decodeAttributes", "encodeAttributes", "decodeEndpoints", "encodeEndpoints", "exportDiagramToSheetRows",
    "importSheetRowsToDiagram", "stringifyHostRows", "isDiagramTab", "validateWorkbookTabs", "importSharedSemanticTab", "flattenSharedSemanticTab",
    "buildProfileDocs", "buildArchimateDocs", "markerSchema", "markerCell"];
  for (const n of fns) expect(typeof (pub as Record<string, unknown>)[n], n).toBe("function");
  expect([pub.SHEET_DIAGNOSTIC_CODES.length, pub.NATIVE_DIAGRAM_PROFILE_PINS.length, pub.NODE_SHEET_CRYPTO_PORT.sha256Hex("abc"),
    pub.MAX_ROWS_PER_TAB, pub.MAX_PARTS_PER_KEY, pub.METAMODELS_TAB]).toEqual([28, 8, sha("abc"), 200_000, 1_000, "_engram_metamodels"]);
});
it("loads and typechecks both package subpath conditions", () => {
  const runtime = execFileSync(process.execPath, [join(DIR, "consumer.mjs")], { encoding: "utf8" });
  const keys = Object.keys(pub).sort();
  expect(JSON.parse(runtime)).toEqual([keys, keys]);
});
describe("S9 pinned corpus fx-01..06 — golden bundle and rows hashes", () => {
  it.each([
    ["fx-01-generic-minimal", 2, 2], ["fx-02-archi1-cards", 1, 1], ["fx-03-archi2-component", 1, 1],
    ["fx-04-archimate-biz-shape", 3, 2], ["fx-05-layout-hints-v2", 1, 1], ["fx-06-split-and-escaping", 1, 1],
  ])("%s imports and re-exports to golden hashes", (id, tabs, diagrams) => {
    const fx = loadFx(id);
    const man = manOf(id);
    const resolver = resolverFor(fx);
    const diagramTabs = fx.tabs!.filter((t) => t.name !== "_engram_metamodels");
    expect([fx.tabs!.length, diagramTabs.length, man.bundleSha256?.length, man.rowsSha256?.length])
      .toEqual([tabs, diagrams, diagrams, diagrams]);
    diagramTabs.forEach((tab, i) => {
      const res = pub.importSheetRowsToDiagram(tab.rows, resolver);
      expect(res.ok, `${id} ${tab.name} ${JSON.stringify(res.ok ? "" : res.diagnostics).slice(0, 300)}`).toBe(true);
      if (!res.ok) return;
      expect(bundleSha(res.bundle), `${id} bundle ${tab.name}`).toBe(man.bundleSha256![i]);
      const back = pub.exportDiagramToSheetRows(res.bundle, resolver);
      expect(back.ok, `${id} re-export ${tab.name}`).toBe(true);
      if (back.ok) expect(rowsSha(back.rows), `${id} rows ${tab.name}`).toBe(man.rowsSha256![i]);
      const hosted = pub.stringifyHostRows(tab.rows.slice(1), { columns: [...tab.rows[0]!] });
      const viaHost = hosted.ok ? pub.importSheetRowsToDiagram(hosted.rows, resolver) : null;
      expect(viaHost?.ok && bundleSha(viaHost.bundle), `${id} host ${tab.name}`).toBe(man.bundleSha256![i]);
    });
    if (id.startsWith("fx-03")) expect([fx.status, resolver.resolve("archi", "2.0.0-fx.1")?.nativeStatus]).toEqual(["pending-archi2", "custom-unlinked"]);
    if (id.startsWith("fx-04")) {
      const ds2 = diagramTabs.map((t) => pub.importSheetRowsToDiagram(t.rows, resolver));
      expect(docBytes(ds2[1]!).length > 0 && docBytes(ds2[0]!) === docBytes(ds2[1]!)).toBe(true);
      expect(pub.validateWorkbookTabs(fx.tabs!, resolver).diagnostics.filter((d) => d.severity === "error")).toEqual([]);
    }
    if (id.startsWith("fx-06")) {
      const rows = fx.tabs![0]!.rows;
      const indices = rows.flatMap((r, i) => r[0] === "entity" && r[1] === "entity:big" ? [i] : []);
      const parts = indices.map((i) => rows[i]!);
      const cell = parts.map((r) => r[2]!).join("\n");
      expect(parts.map((r) => r[3])).toEqual(parts.map((_, i) => String(i + 1)));
      expect(cell.length).toBeGreaterThan(pub.EXPORT_MAX_CELL_CHARS);
      expect(cell.split("\n").length - 1).toBeGreaterThan(pub.EXPORT_MAX_CELL_LFS);
      expect(indices.slice(1).some((index, i) => index > indices[i]! + 1)).toBe(true);
    }
  });
  it("fx-07 matches the golden gap report under allow and refuses modified by default", () => {
    const fx = loadFx("fx-07-metamodel-drift");
    const parsed = pub.parseMetamodelRows(fx.metamodelRows!);
    expect([fx.tabs!.length, parsed.ok]).toEqual([1, true]);
    const drift = parsed.entries.find((e) => e.metamodel === "archi")!;
    expect(pub.classifyMetamodelRow(drift, pub.NATIVE_DIAGRAM_PROFILE_PINS).nativeStatus).toBe("modified");
    const resolver = pub.createMetamodelResolver(fx.metamodelRows!).resolver;
    const native = pub.createMetamodelResolver(nativeRows).resolver.resolve("archi", "1.0.0")!;
    const report = pub.diffMetamodelAgainstNative(resolver.resolve("archi", "1.0.0")!, pub.NATIVE_DIAGRAM_PROFILE_PINS,
      { baselineProjection: native.projection });
    expect(sha(pub.canonicalJsonBytes(report))).toBe(manOf("fx-07-metamodel-drift").gapSha256);
    const refused = pub.importSheetRowsToDiagram(fx.tabs![0]!.rows, resolver);
    expect(refused.ok === false && codesOf(refused.diagnostics).includes("sheet-metamodel-digest-mismatch")).toBe(true);
    expect(refused.ok === false && refused.metamodelStatus === "modified" && refused.gapReport !== undefined).toBe(true);
    expect(pub.importSheetRowsToDiagram(fx.tabs![0]!.rows, resolver, { metamodelPolicy: "allow" }).ok).toBe(true);
  });
  it("fx-08 emissions exact code sets, all 28 covered", () => {
    const fx = loadFx("fx-08-refusals");
    const seen = new Set<string>();
    for (const c of fx.cases!) {
      const resolver = resolverFor(fx);
      const hook = c.hook === "throw" ? () => { throw new Error("fx08 hook boom"); } : undefined;
      const rows = (c.rows ?? []).map(revive) as unknown[][];
      const res = c.kind === "workbook" ? pub.validateWorkbookTabs(c.tabs!, resolver)
        : pub.importSheetRowsToDiagram(rows, resolver, { metamodelPolicy: c.policy as never, valuePolicyHook: hook });
      expect(res.ok, c.name).toBe(c.name === "index-stale" || c.name === "marker-misplaced");
      expect(codesOf(res.diagnostics), c.name).toEqual([...c.codes].sort());
      codesOf(res.diagnostics).forEach((code) => seen.add(code));
    }
    expect([...seen].sort()).toEqual([...pub.SHEET_DIAGNOSTIC_CODES].sort());
  });
  it("fx-09 links 15 view tabs to one source (linked ≡ self-contained)", () => {
    const fx = loadFx("fx-09-shared-semantics-15views");
    const resolver = resolverFor(fx);
    const linked = fx.tabs!.filter((t) => t.name !== "Source");
    expect([fx.tabs!.length, linked.length]).toEqual([16, 15]);
    for (const tab of linked) {
      expect(tab.rows.slice(1).filter((r) => ["entity", "relation", "port", "typedef", "resource", "extension"].includes(r[0]!))).toEqual([]);
      const res = pub.importSharedSemanticTab(tab, fx.tabs!, resolver);
      const flat = pub.flattenSharedSemanticTab(tab, fx.tabs!, resolver);
      expect(res.ok && flat.ok, tab.name).toBe(true);
      if (!res.ok || !flat.ok) continue;
      const viaFlat = pub.importSheetRowsToDiagram(flat.rows, resolver);
      expect(viaFlat.ok && bundleSha(viaFlat.bundle)).toBe(bundleSha(res.bundle));
      const direct = pub.exportDiagramToSheetRows(res.bundle, resolver, { selfContained: true });
      expect(direct.ok && rowsSha(direct.rows)).toBe(rowsSha(flat.rows));
    }
  });
});
