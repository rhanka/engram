// RED E3 purity (r3 guarantee 1): a static import scan of the new codec
// modules and every diagram-pivot module they reach transitively. No node:,
// design-system, host or network module; no clock, randomness or environment
// read reaches the codec. The platform canonical twin outside diagram-pivot
// is not followed: its digest half is the one sanctioned platform seam.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const HERE = dirname(fileURLToPath(import.meta.url));
const SOURCE = resolve(HERE, "../../src/diagram-pivot");
const FILES = ["carrier-json/codec.ts", "export.ts", "import.ts"] as const;

const DENIED = [
  /^node:/, /^@sentropic\//, /^@h2a\//, /^h2a/, /dossier/, /^https?:/,
  /^(?:undici|axios|ws|node-fetch|got)$/, /design-system/, /@ds\//,
];
const SPECIFIER = /\bfrom\s+["']([^"']+)["']|\bimport\s*\(\s*["']([^"']+)["']\s*\)|\bimport\s+["']([^"']+)["']/g;
const DENIED_TEXT = [
  /\bprocess\s*\./, /\bprocess\.env\b/, /\bDate\.now\b/, /\bnew Date\b/,
  /\bMath\.random\b/, /\brandomUUID\b/, /\brandomBytes\b/, /\bfetch\s*\(/,
  /\brequire\s*\(/, /\bglobalThis\b/, /\bsetTimeout\b/, /\bsetInterval\b/,
];

function withoutComments(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
}

function specifiers(text: string): readonly string[] {
  return [...new Set([...text.matchAll(SPECIFIER)].map((match) => match[1] ?? match[2] ?? match[3]!))];
}

/** Every diagram-pivot module the codec reaches, with its comment-free text. */
function reachable(): Map<string, string> {
  const seen = new Map<string, string>();
  const queue = FILES.map((name) => join(SOURCE, name));
  while (queue.length > 0) {
    const file = queue.shift()!;
    if (seen.has(file)) continue;
    const text = withoutComments(readFileSync(file, "utf8"));
    seen.set(file, text);
    for (const specifier of specifiers(text)) {
      if (!specifier.startsWith("./") && !specifier.startsWith("../")) continue;
      const target = resolve(dirname(file), specifier).replace(/\.js$/, ".ts");
      if (target.startsWith(SOURCE) && existsSync(target)) queue.push(target);
    }
  }
  return seen;
}

describe("codec-purity: carrier-json (E3 RED 3)", () => {
  it("reads every new codec module", () => {
    for (const name of FILES) expect(typeof readFileSync(join(SOURCE, name), "utf8")).toBe("string");
  });

  it("imports no node, DS, host or network module, on relative paths only", () => {
    const denied = new RegExp(DENIED.map((one) => one.source).join("|"));
    for (const [file, text] of reachable()) {
      for (const specifier of specifiers(text)) {
        expect(specifier, `${file} imports a denied module`).not.toMatch(denied);
        expect(specifier.startsWith("./") || specifier.startsWith("../"), `${file} imports ${specifier} by bare name`).toBe(true);
      }
    }
  });

  it("reads no clock, randomness, environment or timer", () => {
    for (const [file, text] of reachable()) {
      for (const pattern of DENIED_TEXT) expect(text, `${file} matches ${pattern}`).not.toMatch(pattern);
      expect(text, `${file} requires a module`).not.toContain("node:");
    }
  });

  it("catches side-effect imports", () => {
    expect(specifiers('import "./side-effect.js";')).toContain("./side-effect.js");
    expect(specifiers("import './side-effect.js';")).toContain("./side-effect.js");
  });

  it("scans transitive diagram-pivot imports", () => {
    const reached = reachable();
    expect(reached.size).toBeGreaterThan(FILES.length);
    expect(reached.has(join(SOURCE, "carrier.ts"))).toBe(true);
    expect(reached.has(join(SOURCE, "diff.ts"))).toBe(true);
  });
});
