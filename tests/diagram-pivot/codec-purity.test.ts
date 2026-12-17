// RED E3 purity (r3 guarantee 1): a static import scan of the new codec
// modules and every diagram-pivot module they reach transitively. No node:,
// design-system, host or network module; no clock, randomness or environment
// read reaches the codec. The platform canonical twin outside diagram-pivot
// is the one sanctioned seam: it is named here by path, its digest half is not
// followed, and a relative dependency on any other module outside the lot is a
// finding rather than a silent escape.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const HERE = dirname(fileURLToPath(import.meta.url));
const SOURCE = resolve(HERE, "../../src/diagram-pivot");
/** Modules outside the lot a codec may reach: the canonical twin and the
 * pinned ArchiMate matrix data (pure data, reached by nesting-check only). */
const SANCTIONED = resolve(SOURCE, "../ontology-guardian/canonical.ts");
const SANCTIONED_MATRIX = resolve(SOURCE, "../ontology-guardian/diagram-matrix-data.ts");
const SANCTIONED_ALL = [SANCTIONED, SANCTIONED_MATRIX].sort();
const PPTX = Object.keys(import.meta.glob("../../src/diagram-pivot/pptx/**/*", { query: "?raw" }))
  .map((path) => path.slice("../../src/diagram-pivot/".length));
const FILES = ["carrier-json/codec.ts", "export.ts", "import.ts", "composition-read.ts", ...PPTX];

const DENIED = [
  /^node:/, /^@sentropic\//, /^@h2a\//, /^h2a/, /dossier/, /^https?:/,
  /^(?:undici|axios|ws|node-fetch|got)$/, /design-system/, /@ds\//,
];
const SPECIFIER = /\bfrom\s+["']([^"']+)["']|\bimport\s*\(\s*["']([^"']+)["']\s*\)|\bimport\s+["']([^"']+)["']/g;
const NODE_SCHEME = /["'`]node:/;
const DENIED_TEXT = [
  NODE_SCHEME, /\bprocess\s*\./, /\bprocess\.env\b/, /\bDate\.now\b/, /\bnew Date\b/,
  /\bMath\.random\b/, /\brandomUUID\b/, /\brandomBytes\b/, /\bfetch\s*\(/,
  /\brequire\s*\(/, /\bglobalThis\b/, /\bsetTimeout\b/, /\bsetInterval\b/,
];

function withoutComments(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
}

function specifiers(text: string): readonly string[] {
  return [...new Set([...text.matchAll(SPECIFIER)].map((match) => match[1] ?? match[2] ?? match[3]!))];
}

/** Where the module a relative specifier names lies, without following it. */
type Dependency = "inside" | "sanctioned" | "escapes" | "missing";

function dependency(file: string, specifier: string): { readonly where: Dependency; readonly target: string } {
  const target = resolve(dirname(file), specifier).replace(/\.js$/, ".ts");
  if (target === SANCTIONED || target === SANCTIONED_MATRIX) return { where: "sanctioned", target };
  if (!target.startsWith(`${SOURCE}${sep}`)) return { where: "escapes", target };
  return { where: existsSync(target) ? "inside" : "missing", target };
}

interface Reached {
  /** Every diagram-pivot module the codec reaches, with its comment-free text. */
  readonly scanned: Map<string, string>;
  /** The relative dependencies that lead to the sanctioned twin. */
  readonly sanctioned: readonly string[];
  /** The relative dependencies that leave the lot anywhere else. */
  readonly escapes: readonly string[];
  /** The relative dependencies of the reached modules that name no file. */
  readonly missing: readonly string[];
}

/** Every diagram-pivot module the codec reaches, with its comment-free text. */
function reachable(): Reached {
  const scanned = new Map<string, string>();
  const found: Record<"sanctioned" | "escapes" | "missing", Set<string>> = {
    sanctioned: new Set(), escapes: new Set(), missing: new Set(),
  };
  const queue = FILES.map((name) => join(SOURCE, name));
  while (queue.length > 0) {
    const file = queue.shift()!;
    if (scanned.has(file)) continue;
    const text = withoutComments(readFileSync(file, "utf8"));
    scanned.set(file, text);
    for (const specifier of specifiers(text)) {
      if (!specifier.startsWith("./") && !specifier.startsWith("../")) continue;
      const { where, target } = dependency(file, specifier);
      if (where === "inside") queue.push(target);
      else found[where].add(target);
    }
  }
  const sorted = (set: Set<string>) => [...set].sort();
  return {
    scanned,
    sanctioned: sorted(found.sanctioned),
    escapes: sorted(found.escapes),
    missing: sorted(found.missing),
  };
}

describe("codec-purity: carrier-json, composition and PPTX", () => {
  it("reads every new codec module", () => {
    expect(PPTX).toContain("pptx/opc.ts");
    for (const name of FILES) expect(typeof readFileSync(join(SOURCE, name), "utf8")).toBe("string");
  });

  it("imports no node, DS, host or network module, on relative paths only", () => {
    const denied = new RegExp(DENIED.map((one) => one.source).join("|"));
    for (const [file, text] of reachable().scanned) {
      for (const specifier of specifiers(text)) {
        expect(specifier, `${file} imports a denied module`).not.toMatch(denied);
        expect(specifier.startsWith("./") || specifier.startsWith("../"), `${file} imports ${specifier} by bare name`).toBe(true);
      }
    }
  });

  it("reads no clock, randomness, environment or timer", () => {
    for (const [file, text] of reachable().scanned) {
      for (const pattern of DENIED_TEXT) expect(text, `${file} matches ${pattern}`).not.toMatch(pattern);
    }
  });

  it("distinguishes Node module strings from typed parameters", () => {
    expect("node: XmlElement").not.toMatch(NODE_SCHEME);
    for (const quote of ["'", '"', "`"]) expect(quote + "node:fs" + quote).toMatch(NODE_SCHEME);
  });

  it("catches side-effect imports", () => {
    expect(specifiers('import "./side-effect.js";')).toContain("./side-effect.js");
    expect(specifiers("import './side-effect.js';")).toContain("./side-effect.js");
  });

  it("scans transitive diagram-pivot imports", () => {
    const reached = reachable().scanned;
    expect(reached.size).toBeGreaterThan(FILES.length);
    expect(reached.has(join(SOURCE, "carrier.ts"))).toBe(true);
    expect(reached.has(join(SOURCE, "diff.ts"))).toBe(true);
    expect(reached.has(join(SOURCE, "composition-schema.ts"))).toBe(true);
    expect(reached.has(join(SOURCE, "schema/focus-composition.v1.schema.json"))).toBe(true);
  });

  it("r3_purity_escape names the sanctioned twin and refuses every other escape", () => {
    const reached = reachable();
    // Every relative dependency leaves the lot for the sanctioned twin, or not
    // at all; a dependency that names no file is a finding, not a skip.
    expect(reached.escapes).toEqual([]);
    expect(reached.missing).toEqual([]);
    expect(reached.sanctioned).toEqual(SANCTIONED_ALL);
    // The twins are allowlisted, not followed: the canonical `node:crypto`
    // half is the platform's digest seam, not a module the codec may read.
    expect(reached.scanned.has(SANCTIONED)).toBe(false);
    expect(reached.scanned.has(SANCTIONED_MATRIX)).toBe(false);
    // Any other module outside the lot is refused by name.
    expect(dependency(join(SOURCE, "import.ts"), "../../scripts/check-no-python.mjs").where).toBe("escapes");
    expect(dependency(join(SOURCE, "import.ts"), "../ontology-guardian/canonical.js").where).toBe("sanctioned");
    expect(dependency(join(SOURCE, "nesting-check.ts"), "../ontology-guardian/diagram-matrix-data.js").where).toBe("sanctioned");
  });
});
