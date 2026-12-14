// RED E3 purity (r3 guarantee 1): a static import scan of the new codec
// modules. No node:, design-system, host or network module; no clock,
// randomness or environment read reaches the codec.
import { readFileSync } from "node:fs";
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
const SPECIFIER = /\bfrom\s+["']([^"']+)["']|\bimport\s*\(\s*["']([^"']+)["']\s*\)/g;
const DENIED_TEXT = [
  /\bprocess\s*\./, /\bprocess\.env\b/, /\bDate\.now\b/, /\bnew Date\b/,
  /\bMath\.random\b/, /\brandomUUID\b/, /\brandomBytes\b/, /\bfetch\s*\(/,
  /\brequire\s*\(/, /\bglobalThis\b/, /\bsetTimeout\b/, /\bsetInterval\b/,
];

function withoutComments(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
}

function specifiers(text: string): readonly string[] {
  return [...new Set([...text.matchAll(SPECIFIER)].map((match) => match[1] ?? match[2]!))];
}

describe("codec-purity: carrier-json (E3 RED 3)", () => {
  it("reads every new codec module", () => {
    for (const name of FILES) expect(typeof readFileSync(join(SOURCE, name), "utf8")).toBe("string");
  });

  it("imports no node, DS, host or network module, on relative paths only", () => {
    const denied = new RegExp(DENIED.map((one) => one.source).join("|"));
    for (const name of FILES) {
      const text = withoutComments(readFileSync(join(SOURCE, name), "utf8"));
      for (const specifier of specifiers(text)) {
        expect(specifier, `${name} imports a denied module`).not.toMatch(denied);
        expect(specifier.startsWith("./") || specifier.startsWith("../"), `${name} imports ${specifier} by bare name`).toBe(true);
      }
    }
  });

  it("reads no clock, randomness, environment or timer", () => {
    for (const name of FILES) {
      const text = withoutComments(readFileSync(join(SOURCE, name), "utf8"));
      for (const pattern of DENIED_TEXT) expect(text, `${name} matches ${pattern}`).not.toMatch(pattern);
      expect(text, `${name} requires a module`).not.toContain("node:");
    }
  });
});
