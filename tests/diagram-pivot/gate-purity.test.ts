// RED `gate-pivot` import guard (NOTE-diagram-pivot.r2.md §6 P8 row): the gate
// imports no design-system, host or network module, and no module of `src/
// diagram-pivot` reaches a `node:` surface. A static scan of the source text.
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const HERE = dirname(fileURLToPath(import.meta.url));
const SOURCE = resolve(HERE, "../../src/diagram-pivot");

/** The design system, the dossier host, a network client, or a host surface. */
const DENIED = [
  /^node:/,
  /^@sentropic\//,
  /^@h2a\//,
  /^h2a/,
  /dossier/,
  /^https?:/,
  /^(?:undici|axios|ws|node-fetch|got)$/,
];

function sources(): readonly string[] {
  return readdirSync(SOURCE)
    .filter((name) => name.endsWith(".ts"))
    .sort()
    .map((name) => join(SOURCE, name));
}

/** `from "x"` and `import("x")`: the two forms the lot's sources use. */
const SPECIFIER = /\bfrom\s+["']([^"']+)["']|\bimport\s*\(\s*["']([^"']+)["']\s*\)/g;

function specifiers(text: string): readonly string[] {
  const found = [...text.matchAll(SPECIFIER)].map((match) => (match[1] ?? match[2])!);
  return [...new Set(found)];
}

function withoutComments(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
}

describe("gate-pivot: the import guard (P8, RED 6)", () => {
  it("reads every module of the lot", () => {
    const files = sources();
    expect(files.length).toBeGreaterThan(40);
    expect(files.some((path) => path.endsWith("gate.ts"))).toBe(true);
    expect(files.some((path) => path.endsWith("codec-registry.ts"))).toBe(true);
  });

  it("keeps every specifier relative and names no denied module", () => {
    for (const path of sources()) {
      const text = withoutComments(readFileSync(path, "utf8"));
      for (const specifier of specifiers(text)) {
        expect(specifier, `${path} imports a denied module`).not.toMatch(new RegExp(DENIED.map((one) => one.source).join("|")));
        expect(specifier.startsWith("./") || specifier.startsWith("../"), `${path} imports ${specifier} by bare name`).toBe(true);
      }
      expect(text, `${path} requires a module at run time`).not.toContain("require(");
    }
  });

  it("keeps the gate itself on the port, its helpers and the canonicaliser", () => {
    const gate = specifiers(withoutComments(readFileSync(join(SOURCE, "gate.ts"), "utf8")));
    expect(gate.every((one) => one.startsWith("./") || one.startsWith("../"))).toBe(true);
    for (const specifier of gate) {
      expect(specifier, `the gate reaches ${specifier}`).toMatch(/^\.\/(?:port|port-change|port-surface|codes|order|check-internal)\.js$|^\.\.\/ontology-guardian\/canonical\.js$/);
    }
    const registry = specifiers(withoutComments(readFileSync(join(SOURCE, "codec-registry.ts"), "utf8")));
    for (const specifier of registry) {
      expect(specifier, `the qualification registry reaches ${specifier}`).toMatch(/^\.\/(?:gate|codes|port|order|check-internal|registry)\.js$/);
    }
  });
});
