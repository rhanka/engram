import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// S9b (H3): the browser entry is inlined verbatim into a Google Sheets HtmlService page.
// The host strips comment-like text from the served document — string literals included — so
// any `//`, `/*`, `<!--` or `-->` in the bundle silently corrupts the codec. This scan is the
// only place that can see the emitted text, hence it reads `dist/` and says how to produce it.

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const BUNDLE = join(ROOT, "dist/sheet-ontology-browser.js");
const PRESENT = existsSync(BUNDLE);
if (!PRESENT) console.warn("dist/sheet-ontology-browser.js is absent: run `npm run build:bundles` to scan it");

const source = PRESENT ? readFileSync(BUNDLE, "utf8") : "";
const count = (pattern: RegExp): number => (source.match(pattern) ?? []).length;

/** The first few offenders, with enough context to find the emitting site. */
function offenders(needle: string, limit = 3): string[] {
  const found: string[] = [];
  for (let at = source.indexOf(needle); at >= 0 && found.length < limit; at = source.indexOf(needle, at + 1)) {
    found.push(`${needle} @${at}: ${JSON.stringify(source.slice(Math.max(0, at - 60), at + 60))}`);
  }
  return found;
}

describe.runIf(PRESENT)("sheet-ontology browser bundle", () => {
  it("is one self-contained ESM module", () => {
    expect(statSync(BUNDLE).size).toBeGreaterThan(50_000);
    // Nothing to fetch and nothing to resolve: no static import, exactly one export list.
    expect(count(/^import\s/m)).toBe(0);
    expect(count(/export\s*\{/g)).toBe(1);
    expect(count(/module\.exports/g)).toBe(0);
  });

  it("imports no Node builtin and reads no ambient hash", () => {
    // `node:` is searched as a quoted specifier: the inlined descriptor holds `"node":null` keys.
    expect(count(/["']node:/g)).toBe(0);
    expect(offenders("require(")).toEqual([]);
    expect(offenders("import.meta.url")).toEqual([]);
    expect(offenders("__dirname")).toEqual([]);
    expect(offenders("createHash")).toEqual([]);
    expect(offenders("process.")).toEqual([]);
  });

  it("ships declarations a browser project can read", () => {
    const types = readFileSync(join(ROOT, "dist/sheet-ontology-browser.d.ts"), "utf8");
    expect(types).not.toContain("node:");
    expect(/(?:^|\n)\s*(?:import|export)[^;]*from\s/.test(types)).toBe(false);
  });

  it("holds no comment-like sequence anywhere", () => {
    for (const needle of ["//", "/*", "<!--", "-->"]) expect(offenders(needle), `${needle} survives minification`).toEqual([]);
  });
});
