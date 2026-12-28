import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { buildStaticStudio, removeLegacyGraphViz } from "../src/studio-export.js";

import { migrateLegacyState } from "../src/migrate-state.js";

describe("migrate-state: offline Studio bundle", () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });

  it.each(["studio.html", "Studio.HTML"])("converts the bundle and fallback reader in a dual-key %s", (name) => {
    const root = mkdtempSync(join(tmpdir(), "engram-studio-migrate-"));
    dirs.push(root);
    const studioDir = join(root, ".engram", "studio");
    mkdirSync(studioDir, { recursive: true });
    const file = join(studioDir, name);
    const classic = '<script>window.__ENGRAM_BUNDLE__ = window.__GRAPHIFY_BUNDLE__ = JSON.parse("{}");</script>';
    const app = '<script type="module">const legacy=window.__GRAPHIFY_BUNDLE__;mount(window.__ENGRAM_BUNDLE__ ?? legacy);</script>';
    const html = `<html><body><!--${classic}-->${classic}${app}</body></html>`;
    writeFileSync(file, html);
    migrateLegacyState({ root, apply: true });
    expect(readFileSync(file, "utf8")).toBe(html.replace(classic + app,
      classic.replace("window.__GRAPHIFY_BUNDLE__ = ", "") + app.replace("__GRAPHIFY_BUNDLE__", "__ENGRAM_BUNDLE__")));
    expect(migrateLegacyState({ root, env: {} })).toMatchObject({ changes: [], reports: [] });
  });

  it.each([
    `const legacyStudioBundleKey = "__GRAPHIFY_BUNDLE__";
      if (Object.hasOwn(window, legacyStudioBundleKey)) {
        throw new Error("Legacy Studio bundle. Run engram migrate-state and re-export Studio if needed.");
      }
      delete window[legacyStudioBundleKey];`,
    'const version=1,$e="__GRAPHIFY_BUNDLE__";if(Object.hasOwn(window,$e))throw new Error("Re-export with Engram");delete window[$e];',
    'if(Object.hasOwn(window,"__GRAPHIFY_BUNDLE__"))throw new Error("Re-export with Engram");delete window["__GRAPHIFY_BUNDLE__"];',
    'if(typeof window<"u"&&Object.hasOwn(window,`__GRAPHIFY_BUNDLE__`))throw Error("Re-export with Engram");',
    'const n="__GRAPHIFY_BUNDLE__";function t(){if(typeof window>"u")return null;if(Object.hasOwn(window,n))throw new Error("Legacy Studio bundle.");return window.__ENGRAM_BUNDLE__}function d(){typeof window<"u"&&(delete window.__ENGRAM_BUNDLE__,delete window[n])}',
  ])("leaves a current Studio export with the legacy refusal guard untouched (%#)", (guard) => {
    const root = mkdtempSync(join(tmpdir(), "engram-studio-current-"));
    dirs.push(root);
    const stateDir = join(root, ".engram");
    mkdirSync(stateDir);
    writeFileSync(join(stateDir, "graph.json"), JSON.stringify({
      nodes: [{ id: "a", label: "Example", description: "window.__GRAPHIFY_BUNDLE__ = {};" }],
      links: [],
    }));

    const spaDir = join(root, "spa");
    mkdirSync(spaDir);
    writeFileSync(join(spaDir, "index.html"), "<html></html>");
    writeFileSync(join(spaDir, "studio-template.html"),
      `<html><head></head><body><script type="module">${guard}</script></body></html>`);
    const { studioHtmlPath } = buildStaticStudio({ stateDir, spaDir, outDir: join(stateDir, "studio"), onWarning: () => {} });
    expect(studioHtmlPath).toBe(join(stateDir, "studio", "studio.html"));
    const html = readFileSync(studioHtmlPath!, "utf8");
    expect(html).toContain("__GRAPHIFY_BUNDLE__");
    expect(html).toContain("__ENGRAM_BUNDLE__");
    expect(migrateLegacyState({ root, apply: true, env: {} })).toMatchObject({ changes: [], reports: [], backups: [] });
    expect(readFileSync(studioHtmlPath!, "utf8")).toBe(html);
  });

  it("ignores legacy assignment text inside the current bundle payload", () => {
    const root = mkdtempSync(join(tmpdir(), "engram-studio-current-"));
    dirs.push(root);
    mkdirSync(join(root, ".engram"));
    const file = join(root, ".engram", "studio.html");
    const data = JSON.stringify({ description: "window.__GRAPHIFY_BUNDLE__ = {};" });
    const html = `<script>window.__ENGRAM_BUNDLE__ = JSON.parse(${JSON.stringify(data)});</script>`;
    writeFileSync(file, html);
    expect(migrateLegacyState({ root, apply: true, env: {} })).toMatchObject({ changes: [], reports: [], backups: [] });
    expect(readFileSync(file, "utf8")).toBe(html);
  });

  it.each([
    '<script type="module">window.__GRAPHIFY_BUNDLE__ = {};</script>',
    '<script>  window.__GRAPHIFY_BUNDLE__ = {};</script>',
    '<script>init(); globalThis["__GRAPHIFY_BUNDLE__"] = {};</script>',
    '<script>window.__GRAPHIFY_BUNDLE__ = {};</script>',
  ])("reports a second legacy assignment and leaves the full HTML unchanged: %s", (extra) => {
    const root = mkdtempSync(join(tmpdir(), "engram-studio-migrate-"));
    dirs.push(root);
    mkdirSync(join(root, ".engram"));
    const file = join(root, ".engram", "studio.html");
    const classic = '<script>window.__ENGRAM_BUNDLE__ = window.__GRAPHIFY_BUNDLE__ = JSON.parse("{}");</script>';
    const html = classic + extra;
    writeFileSync(file, html);
    const result = migrateLegacyState({ root, apply: true });
    expect(result.reports.join("\n")).toMatch(/studio\.html.*re-export/);
    expect(readFileSync(file, "utf8")).toBe(html);
  });

  it.each([
    'var __GRAPHIFY_BUNDLE__ = {};',
    'Object.defineProperty(window, "__GRAPHIFY_BUNDLE__", {value: {}});',
    'Object.assign(window, {__GRAPHIFY_BUNDLE__: {}});',
    'window[`__GRAPHIFY_BUNDLE__`] = {};',
    'window.__GRAPHIFY_BUNDLE__ ||= {};',
    'window["__GRAPHIFY_BUNDLE__"] ??= {};',
    'window.__GRAPHIFY_BUNDLE__ &&= {};',
    'const legacy=window.__GRAPHIFY_BUNDLE__;mount(legacy);',
    'mount(window[`__GRAPHIFY_BUNDLE__`]);',
    'const key="__GRAPHIFY_BUNDLE__";if(Object.hasOwn(window,key))throw Error();window[key]={};',
  ])("reports unsupported legacy Studio code: %s", (body) => {
    const root = mkdtempSync(join(tmpdir(), "engram-studio-migrate-"));
    dirs.push(root);
    mkdirSync(join(root, ".engram"));
    const file = join(root, ".engram", "studio.html");
    const bundle = '<script>window.__ENGRAM_BUNDLE__ = JSON.parse("{}");</script>';
    for (const prefix of ["", bundle]) {
      const html = `${prefix}<script>${body}</script>`;
      writeFileSync(file, html);
      expect(migrateLegacyState({ root, apply: true, env: {} })).toMatchObject({
        changes: [], backups: [], reports: [expect.stringContaining(`${file}: re-export`)],
      });
      expect(readFileSync(file, "utf8")).toBe(html);
    }
  });
});

describe("removeLegacyGraphViz (legacy graph.html migration cleanup)", () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });

  it("deletes a stale legacy graph viz and reports it, idempotently", () => {
    const stateDir = mkdtempSync(join(tmpdir(), "engram-migrate-"));
    dirs.push(stateDir);
    const legacy = join(stateDir, "graph" + ".html");
    writeFileSync(legacy, "<html>legacy vis-network</html>");
    expect(existsSync(legacy)).toBe(true);

    // First emit: the stale viz is erased and the cleanup is reported.
    expect(removeLegacyGraphViz(stateDir)).toBe(true);
    expect(existsSync(legacy)).toBe(false);

    // Second emit on an already-clean state dir: no-op, nothing to report.
    expect(removeLegacyGraphViz(stateDir)).toBe(false);
  });

  it("is a safe no-op when there is no legacy viz", () => {
    const stateDir = mkdtempSync(join(tmpdir(), "engram-migrate-"));
    dirs.push(stateDir);
    expect(removeLegacyGraphViz(stateDir)).toBe(false);
  });
});

describe("buildStaticStudio destructive-target guard", () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });

  function makeStateDir(): { stateDir: string; spaDir: string; graphRaw: string } {
    const stateDir = mkdtempSync(join(tmpdir(), "engram-export-state-"));
    dirs.push(stateDir);
    const graphRaw = JSON.stringify({
      nodes: [{ id: "a", label: "A" }],
      links: [],
    });
    writeFileSync(join(stateDir, "graph.json"), graphRaw);
    // A source ontology artifact that the destructive cleanup would have wiped.
    mkdirSync(join(stateDir, "ontology"), { recursive: true });
    writeFileSync(join(stateDir, "ontology", "citations.json"), "{}");

    // Minimal fake prebuilt SPA so the SPA-not-built guard passes.
    const spaDir = mkdtempSync(join(tmpdir(), "engram-export-spa-"));
    dirs.push(spaDir);
    writeFileSync(join(spaDir, "index.html"), "<html></html>");
    return { stateDir, spaDir, graphRaw };
  }

  it("rejects exporting into the state dir and leaves the source graph.json intact", () => {
    const { stateDir, spaDir, graphRaw } = makeStateDir();
    expect(() =>
      buildStaticStudio({ stateDir, outDir: stateDir, spaDir, onWarning: () => {} }),
    ).toThrow(/refusing to export into the state dir/i);

    // The source artifacts survive untouched.
    expect(existsSync(join(stateDir, "graph.json"))).toBe(true);
    expect(readFileSync(join(stateDir, "graph.json"), "utf-8")).toBe(graphRaw);
    expect(existsSync(join(stateDir, "ontology", "citations.json"))).toBe(true);
  });

  it("rejects exporting into an ancestor of the state dir and leaves graph.json intact", () => {
    const { stateDir, spaDir, graphRaw } = makeStateDir();
    // outDir is the PARENT of the state dir: cleaning it would erase stateDir.
    const outDir = join(stateDir, "..");
    expect(() =>
      buildStaticStudio({ stateDir, outDir, spaDir, onWarning: () => {} }),
    ).toThrow(/refusing to export into .* it contains the state dir/i);

    expect(existsSync(join(stateDir, "graph.json"))).toBe(true);
    expect(readFileSync(join(stateDir, "graph.json"), "utf-8")).toBe(graphRaw);
  });

  it("succeeds into a separate sibling out dir (graph.json + scene.json emitted)", () => {
    const { stateDir, spaDir } = makeStateDir();
    const outDir = join(stateDir, "studio");
    const result = buildStaticStudio({ stateDir, outDir, spaDir, onWarning: () => {} });
    expect(result.outDir).toBe(outDir);
    expect(existsSync(join(outDir, "graph.json"))).toBe(true);
    expect(existsSync(join(outDir, "scene.json"))).toBe(true);
    expect(existsSync(join(outDir, "index.html"))).toBe(true);
    // Source survives.
    expect(existsSync(join(stateDir, "graph.json"))).toBe(true);
  });

  it("removes a stale multi-model bundle (models.json + models/) on a single-model export", () => {
    const { stateDir, spaDir } = makeStateDir();
    const outDir = join(stateDir, "studio");
    mkdirSync(outDir, { recursive: true });
    // Simulate a previous multi-model export left in the out dir.
    writeFileSync(join(outDir, "models.json"), JSON.stringify({ models: ["old"] }));
    mkdirSync(join(outDir, "models", "old"), { recursive: true });
    writeFileSync(join(outDir, "models", "old", "scene.json"), "{}");

    buildStaticStudio({ stateDir, outDir, spaDir, onWarning: () => {} });

    expect(existsSync(join(outDir, "models.json"))).toBe(false);
    expect(existsSync(join(outDir, "models"))).toBe(false);
    // The fresh single-model artifacts are present.
    expect(existsSync(join(outDir, "scene.json"))).toBe(true);
    expect(existsSync(join(outDir, "graph.json"))).toBe(true);
  });
});
