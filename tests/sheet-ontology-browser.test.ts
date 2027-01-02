import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { browserEntrySurface } from "./helpers/sheet-ontology-browser-surface.js";

// S9b (H3): the browser entry is inlined verbatim into a Google Sheets HtmlService page. The host strips
// comment-like text from the served document — string literals included — so any `//`, `/*`, `<!--` or `-->`
// in the bundle silently corrupts the codec. This scan is the only place that can see the emitted text.
//
// M2: a missing build artefact is a FAILURE, never a skip, and the import scan is an AST parse of the
// emitted ESM plus the metafile of this very build — a bare builtin (`"fs"`) or a minified
// `import{…}from"crypto"` is exactly what a quoted-`node:` regex misses.

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const BUNDLE = join(ROOT, "dist/sheet-ontology-browser.js");
const METAFILE = join(ROOT, ".metafiles/sheet-browser.json");
const MISSING = "the browser bundle is absent: run `npm run build:bundles` (it also generates the browser data)";
if (!existsSync(BUNDLE) || !existsSync(METAFILE)) throw new Error(MISSING);

const source = readFileSync(BUNDLE, "utf8");
const metafile = JSON.parse(readFileSync(METAFILE, "utf8")) as {
  readonly inputs: Readonly<Record<string, unknown>>;
  readonly outputs: Readonly<Record<string, { readonly imports: readonly unknown[] }>>;
};
const count = (pattern: RegExp): number => (source.match(pattern) ?? []).length;

/** The first few offenders, with enough context to find the emitting site. */
function offenders(needle: string, limit = 3): string[] {
  const found: string[] = [];
  for (let at = source.indexOf(needle); at >= 0 && found.length < limit; at = source.indexOf(needle, at + 1)) {
    found.push(`${needle} @${at}: ${JSON.stringify(source.slice(Math.max(0, at - 60), at + 60))}`);
  }
  return found;
}

/** Every module reference the emitted ESM holds: static import/re-export specifiers, `require`, `import()`. */
function moduleReferences(): string[] {
  const file = ts.createSourceFile("sheet-ontology-browser.js", source, ts.ScriptTarget.ES2020, true, ts.ScriptKind.JS);
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier !== undefined) {
      found.push(node.moduleSpecifier.getText(file));
    }
    if (ts.isImportEqualsDeclaration(node)) found.push(node.moduleReference.getText(file));
    if ((ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) &&
        ts.isIdentifier(node.expression) && node.expression.text === "process") found.push(node.getText(file));
    if (ts.isCallExpression(node)) {
      const callee = node.expression;
      if (callee.kind === ts.SyntaxKind.ImportKeyword) found.push(`import(${node.arguments.map((a) => a.getText(file)).join(",")})`);
      if (ts.isIdentifier(callee) && callee.text === "require") found.push(`require(${node.arguments.map((a) => a.getText(file)).join(",")})`);
    }
    node.forEachChild(visit);
  };
  visit(file);
  expect(file.parseDiagnostics, "the emitted bundle is not valid ESM").toEqual([]);
  return found;
}

describe("sheet-ontology browser bundle", () => {
  it("is one self-contained ESM module", () => {
    expect(statSync(BUNDLE).size).toBeGreaterThan(50_000);
    // Nothing to fetch and nothing to resolve: no static import, exactly one export list.
    expect(count(/^import\s/m)).toBe(0);
    expect(count(/export\s*\{/g)).toBe(1);
    expect(count(/module\.exports/g)).toBe(0);
  });

  it("imports nothing, bare builtin or node: specifier, and reads no ambient hash", () => {
    // Build evidence first: this build had no externals, so its metafile must list no import and no bare input.
    const outputs = Object.values(metafile.outputs);
    expect(outputs).toHaveLength(1);
    expect(outputs[0]!.imports).toEqual([]);
    const inputs = Object.keys(metafile.inputs);
    const bare = inputs.filter((input) => !input.includes("/") || input.startsWith("node:"));
    expect(bare, `bare builtin bundled into the browser entry: ${bare.join(", ")}`).toEqual([]);
    // Then the emitted module itself.
    expect(moduleReferences()).toEqual([]);
    expect(count(/[\"']node:/g)).toBe(0);
    expect(offenders("import.meta.url")).toEqual([]);
    expect(offenders("__dirname")).toEqual([]);
    expect(offenders("createHash")).toEqual([]);
  });

  it("carries no SHA-256 implementation (B2: all runtime hashing is the host port)", () => {
    // A SHA-256 in the bundle is an unbound hash that bypasses the required port. Its round constants
    // identify any implementation: K[0] 0x428a2f98 = 1116352408, K[1] 0x71374491 = 1899447441, and the
    // IV halves 0x6a09e667 = 1779033703, 0x5be0cd19 = 1541459225 are checked in both spellings.
    for (const needle of ["428a2f98", "71374491", "6a09e667", "5be0cd19", "1116352408", "1899447441", "1779033703", "1541459225"]) {
      expect(offenders(needle), `SHA-256 constant ${needle} survives in the bundle`).toEqual([]);
    }
  });

  it("ships declarations a browser project can read", () => {
    const types = readFileSync(join(ROOT, "dist/sheet-ontology-browser.d.ts"), "utf8");
    expect(types).not.toContain("node:");
    expect(/(?:^|\n)\s*(?:import|export)[^;]*from\s/.test(types)).toBe(false);
  });

  it("holds no comment-like sequence anywhere", () => {
    for (const needle of ["//", "/*", "<!--", "-->"]) expect(offenders(needle), `${needle} survives minification`).toEqual([]);
  });

  it("ships no test seam: a page cannot plant a row", () => {
    // NB1 forces the fingerprint collision in tests through `plantConstantDigestRow`, which the entry never
    // re-exports; nothing imports it from the bundle, so the emitted text cannot carry it.
    expect(offenders("plantConstantDigestRow")).toEqual([]);
  });
});

describe("browser entry surface (B1)", () => {
  const surface = browserEntrySurface(ROOT);

  it("re-exports no operation the factory binds: the raw twin is the bypass", () => {
    // The list is derived (`tests/helpers/sheet-ontology-browser-surface.ts`), never listed here: an
    // operation is public either unbound or port-bound, and the port-bound half goes through
    // `createSheetOntologyBrowser`. A name in both halves hands the caller an unvalidated copy.
    expect(surface.factory.length, "the derivation found no factory operation").toBeGreaterThan(0);
    expect(surface.exports.filter((name) => surface.factory.includes(name))).toEqual([]);
  });

  it("re-exports no operation that hashes on its own", () => {
    // The other bypass shape: a raw export whose body reaches `sha256Hex` or the Node default port.
    expect(surface.hashing).toEqual([]);
  });
});

describe("browser build wiring (M1)", () => {
  const wire = readFileSync(join(ROOT, "scripts/build-bundles.mjs"), "utf8");
  const scripts = (JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { scripts: Record<string, string> }).scripts;

  it("makes the browser data a prerequisite of build:bundles itself, so every path gets it", () => {
    // `predev` and a standalone `build:bundles` must not depend on `build` having run first.
    expect(wire).toContain('import { generateSheetBrowserData } from "./gen-sheet-browser-data.mjs"');
    expect(wire.indexOf("generateSheetBrowserData(")).toBeLessThan(wire.indexOf("spawnSync(process.execPath, [tsup"));
    expect(scripts["predev"]).toBe("npm run build:bundles");
    // One owner: the browser data is generated inside the wrapper, never again from the scripts calling it.
    for (const name of ["build", "build:server"]) expect(scripts[name], "build:bundles owns generation").not.toContain("gen-sheet-browser-data.mjs");
  });
});
