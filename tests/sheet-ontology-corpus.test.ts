import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import * as pub from "../src/sheet-ontology/index.js";
import type { PortableDiagramBundle, SheetDiagnostic, SheetTab } from "../src/sheet-ontology/index.js";
import pkg from "../package.json";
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
describe("S9 manifest, yaml pin, subpath wiring, zero node:*", () => {
  it("pins yaml 2.9.0, lists fx-01..09 with raw-byte hashes, wires ESM+CJS+dts", () => {
    expect([manifest.format, manifest.yamlVersion, pkg.dependencies["yaml"], pkg.version].join("|")).toBe("engram.sheet-ontology-corpus/1|2.9.0|2.9.0|0.29.2");
    expect(manifest.fixtures.map((f) => f.id)).toEqual(readdirSync(DIR).filter((n) => n !== "manifest.json").map((n) => n.replace(".json", "")).sort());
    for (const f of manifest.fixtures) {
      expect(sha(readFileSync(join(DIR, f.file))), f.id).toBe(f.sha256);
      expect(loadFx(f.id).id).toBe(f.id);
    }
    expect(pkg.exports["./sheet-ontology"]).toEqual({ types: "./dist/sheet-ontology.d.ts",
      import: "./dist/sheet-ontology.js", require: "./dist/sheet-ontology.cjs" });
    const tsup = readFileSync(join(process.cwd(), "tsup.config.ts"), "utf8");
    expect(tsup.split(`"sheet-ontology": "src/sheet-ontology/index.ts"`).length - 1).toBe(2);
    const re = /(?:from|import|require)\s*\(?\s*["']node:/;
    const files = readdirSync(SRC).filter((n) => n.endsWith(".ts"));
    const hit = (n: string): boolean => re.test(readFileSync(join(SRC, n), "utf8"));
    expect(files.filter((n) => n !== "node-crypto.ts" && hit(n))).toEqual([]);
    expect(files.includes("index.ts") && hit("node-crypto.ts")).toBe(true);
  });
});
describe("S9 public subpath surface", () => {
  it("re-exports the merged public API of every S1-S8b module", () => {
    const fns = ["canonicalJsonBytes", "parseYamlCell", "stringifyYamlCell", "splitCellParts", "joinCellParts", "deriveMajor", "expandMatrixEncoding",
      "parseMetamodelRows", "classifyMetamodelRow", "createMetamodelResolver", "exportMetamodelRows", "buildNativeMetamodelRows", "diffMetamodelCore",
      "diffMetamodelAgainstNative", "decodeAttributes", "encodeAttributes", "decodeEndpoints", "encodeEndpoints", "exportDiagramToSheetRows",
      "importSheetRowsToDiagram", "stringifyHostRows", "isDiagramTab", "validateWorkbookTabs", "importSharedSemanticTab", "flattenSharedSemanticTab",
      "buildProfileDocs", "buildArchimateDocs", "markerSchema", "markerCell"];
    for (const n of fns) expect(typeof (pub as Record<string, unknown>)[n], n).toBe("function");
    expect([pub.SHEET_DIAGNOSTIC_CODES.length, pub.NATIVE_DIAGRAM_PROFILE_PINS.length, pub.NODE_SHEET_CRYPTO_PORT.sha256Hex("abc"),
      pub.MAX_ROWS_PER_TAB, pub.MAX_PARTS_PER_KEY, pub.METAMODELS_TAB]).toEqual([28, 8, sha("abc"), 200_000, 1_000, "_engram_metamodels"]);
  });
  it("serves built ESM, CJS and d.ts at dist/sheet-ontology.* when present", async () => {
    if (!existsSync(join(process.cwd(), "dist", "sheet-ontology.js"))) return;
    const esm = await import(join(process.cwd(), "dist", "sheet-ontology.js")) as Record<string, unknown>;
    const cjs = createRequire(import.meta.url)(join(process.cwd(), "dist", "sheet-ontology.cjs")) as Record<string, unknown>;
    expect(typeof esm["exportDiagramToSheetRows"] === "function" && typeof cjs["importSheetRowsToDiagram"] === "function").toBe(true);
    expect(readFileSync(join(process.cwd(), "dist", "sheet-ontology.d.ts"), "utf8")).toContain("exportDiagramToSheetRows");
  });
});
describe("S9 pinned corpus fx-01..06 — golden bundle and rows hashes", () => {
  it.each(["fx-01-generic-minimal", "fx-02-archi1-cards", "fx-03-archi2-component", "fx-04-archimate-biz-shape",
    "fx-05-layout-hints-v2", "fx-06-split-and-escaping"])("%s imports and re-exports to golden hashes", (id) => {
    const fx = loadFx(id);
    const man = manOf(id);
    const resolver = resolverFor(fx);
    const diagramTabs = fx.tabs!.filter((t) => t.name !== "_engram_metamodels");
    diagramTabs.forEach((tab) => {
      const i = diagramTabs.indexOf(tab);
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
      const parts = rows.filter((r) => r[0] === "entity" && r[1] === "entity:big");
      expect(parts.map((r) => r[3])).toEqual(parts.map((_, i) => String(i + 1)));
      expect(parts.map((r) => r[2]!).join("\n").length).toBeGreaterThan(30_000);
      expect(rows.some((r, i) => i > 0 && r[1] === "entity:big" && rows[i - 1]![1] !== "entity:big")).toBe(true);
    }
  });
  it("fx-07 matches the golden gap report under allow and refuses modified by default", () => {
    const fx = loadFx("fx-07-metamodel-drift");
    const parsed = pub.parseMetamodelRows(fx.metamodelRows!);
    expect(parsed.ok).toBe(true);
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
      expect(codesOf(res.diagnostics), c.name).toEqual([...c.codes].sort());
      codesOf(res.diagnostics).forEach((code) => seen.add(code));
    }
    expect([...seen].sort()).toEqual([...pub.SHEET_DIAGNOSTIC_CODES].sort());
  });
  it("fx-09 links 15 view tabs to one source (linked ≡ self-contained)", () => {
    const fx = loadFx("fx-09-shared-semantics-15views");
    const resolver = resolverFor(fx);
    const linked = fx.tabs!.filter((t) => t.name !== "Source");
    expect(linked.length).toBe(15);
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
