// RED `gate-pivot` import guard (NOTE-diagram-pivot.r2.md §6 P8 row): the gate
// imports no design-system, host or network module, and no module of `src/
// diagram-pivot` reaches a `node:` surface. A static scan of the source text,
// through the scanner whose every import form is itself tested (M4).
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { denied, hasUnresolvedImport, relative, requiresModule, specifiers } from "./gate-scan.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const SOURCE = resolve(HERE, "../../src/diagram-pivot");

function sources(): readonly string[] {
  return readdirSync(SOURCE)
    .filter((name) => name.endsWith(".ts"))
    .sort()
    .map((name) => join(SOURCE, name));
}

function text(name: string): string {
  return readFileSync(join(SOURCE, name), "utf8");
}

describe("gate-pivot: the import guard (P8, RED 6)", () => {
  it("reads every module of the lot", () => {
    const files = sources();
    expect(files.length).toBeGreaterThan(40);
    expect(files.some((path) => path.endsWith("gate.ts"))).toBe(true);
    expect(files.some((path) => path.endsWith("gate-check.ts"))).toBe(true);
    expect(files.some((path) => path.endsWith("codec-registry.ts"))).toBe(true);
  });

  it("keeps every specifier relative and names no denied module", () => {
    for (const path of sources()) {
      const source = readFileSync(path, "utf8");
      for (const specifier of specifiers(source)) {
        expect(denied(specifier), `${path} imports a denied module`).toBe(false);
        expect(relative(specifier), `${path} imports ${specifier} by bare name`).toBe(true);
      }
      expect(requiresModule(source), `${path} requires a module at run time`).toBe(false);
      expect(hasUnresolvedImport(source), `${path} hides a dynamic specifier behind a non-literal`).toBe(false);
    }
  });

  it("keeps the gate itself on the port, its helpers, its results and the canonicaliser", () => {
    const gate = specifiers(text("gate.ts"));
    expect(gate.length).toBeGreaterThan(0);
    for (const specifier of gate) {
      expect(specifier, `the gate reaches ${specifier}`).toMatch(/^\.\/(?:port|port-change|port-surface|codes|order|check-internal|gate-check)\.js$|^\.\.\/ontology-guardian\/canonical\.js$/);
    }
    const check = specifiers(text("gate-check.ts"));
    expect(check.length).toBeGreaterThan(0);
    for (const specifier of check) {
      expect(specifier, `the gate's result check reaches ${specifier}`).toMatch(/^\.\/(?:port|port-change|codes|check-internal|order)\.js$/);
    }
    const registry = specifiers(text("codec-registry.ts"));
    for (const specifier of registry) {
      expect(specifier, `the qualification registry reaches ${specifier}`).toMatch(/^\.\/(?:gate|codes|port|order|check-internal|registry)\.js$/);
    }
  });
});
