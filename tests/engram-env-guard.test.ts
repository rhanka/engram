import { engramEnv } from "../src/env.js";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Forbid direct legacy access, including destructuring, aliasing, and
// literal bracket access. The startup guard works from environment names.
const BARE_LEGACY_IDENTIFIER = /(?<![A-Za-z0-9_$])GRAPHIFY_[A-Z0-9_]*(?![A-Za-z0-9_$])/;

// Blanks // and /* */ comments and the contents of '…', "…" and `…` literals.
// ${…} substitutions inside template literals are kept as code, so an
// expression interpolated into a template is still scanned.
function codeOnly(source: string): string {
  let out = "";
  let i = 0;
  const templateDepth: number[] = [];
  let braceDepth = 0;
  const skipQuoted = (quote: string) => {
    i += 1;
    while (i < source.length && source[i] !== quote) {
      if (source[i] === "\\") i += 1;
      else if (source[i] === "\n") out += "\n";
      i += 1;
    }
    i += 1;
    out += " ";
  };
  const skipTemplate = () => {
    i += 1;
    while (i < source.length) {
      const c = source[i];
      if (c === "\\") { i += 2; continue; }
      if (c === "`") { i += 1; out += " "; return; }
      if (c === "$" && source[i + 1] === "{") { i += 2; templateDepth.push(braceDepth); braceDepth += 1; out += " "; return; }
      if (c === "\n") out += "\n";
      i += 1;
    }
  };
  while (i < source.length) {
    const c = source[i];
    const n = source[i + 1];
    if (c === "/" && n === "/") { while (i < source.length && source[i] !== "\n") i += 1; continue; }
    if (c === "/" && n === "*") { i += 2; while (i < source.length && !(source[i] === "*" && source[i + 1] === "/")) { if (source[i] === "\n") out += "\n"; i += 1; } i += 2; continue; }
    if (c === "'" || c === '"') { skipQuoted(c); continue; }
    if (c === "`") { skipTemplate(); continue; }
    if (c === "{") { braceDepth += 1; }
    if (c === "}") {
      braceDepth -= 1;
      if (templateDepth.length && templateDepth[templateDepth.length - 1] === braceDepth) { templateDepth.pop(); skipTemplate(); continue; }
    }
    out += c;
    i += 1;
  }
  return out;
}

const DIRECT_LEGACY_ENV_READ =
  /(?:process\s*\.\s*env|(?<![A-Za-z0-9_$.])env)\s*(\?\.\s*|\.\s*|\[\s*["'`])GRAPHIFY_[A-Z0-9_]*/;

const SRC_ROOT = "src";
const SKIP_DIRS = new Set(["node_modules", "dist", "tests", ".git"]);

function sourceFiles(root: string): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    let entries: string[];
    try {
      entries = readdirSync(dir);
    } catch {
      return;
    }
    for (const entry of entries) {
      if (SKIP_DIRS.has(entry)) continue;
      const full = join(dir, entry);
      const stat = statSync(full);
      if (stat.isDirectory()) walk(full);
      else if (entry.endsWith(".ts") && !entry.endsWith(".d.ts") && !entry.endsWith(".test.ts"))
        out.push(full);
    }
  };
  walk(root);
  return out;
}

describe("legacy environment guard", () => {
  const files = sourceFiles(SRC_ROOT);

  it("scans a non-empty set of source files", () => {
    expect(files.length).toBeGreaterThan(0);
  });

  it("has no direct GRAPHIFY_* environment read in runtime code", () => {
    const offenders = files.filter((file) =>
      DIRECT_LEGACY_ENV_READ.test(readFileSync(file, "utf8")),
    );
    expect(offenders).toEqual([]);
  });

  it("has no GRAPHIFY_* identifier in code in runtime code (destructuring, aliasing)", () => {
    const offenders = files.filter((file) => BARE_LEGACY_IDENTIFIER.test(codeOnly(readFileSync(file, "utf8"))));
    expect(offenders).toEqual([]);
  });

  it("catches the destructured and aliased read forms, and ignores literals", () => {
    expect(BARE_LEGACY_IDENTIFIER.test(codeOnly("const { GRAPHIFY_STORE } = process.env;"))).toBe(true);
    expect(BARE_LEGACY_IDENTIFIER.test(codeOnly("const e = env; const v = e.GRAPHIFY_STORE;"))).toBe(true);
    expect(BARE_LEGACY_IDENTIFIER.test(codeOnly("const v = `${process.env.GRAPHIFY_STORE}`;"))).toBe(true);
    expect(BARE_LEGACY_IDENTIFIER.test(codeOnly('engramEnv("ENGRAM_STORE", "GRAPHIFY_STORE");'))).toBe(false);
    expect(BARE_LEGACY_IDENTIFIER.test(codeOnly("const script = `GRAPHIFY_CMD=engram\\n`; // GRAPHIFY_NOTE"))).toBe(false);
    expect(BARE_LEGACY_IDENTIFIER.test(codeOnly("const DEFAULT_GRAPHIFY_STATE_DIR = 1;"))).toBe(false);
  });

  it("catches a template-literal bracket read, plain or interpolated", () => {
    // The identifier scan blanks template contents, so this form is covered by
    // the accessor pattern's quote class, which must include the backtick.
    expect(DIRECT_LEGACY_ENV_READ.test("env[`GRAPHIFY_STORE`]")).toBe(true);
    expect(DIRECT_LEGACY_ENV_READ.test("process.env[`GRAPHIFY_${suffix}`]")).toBe(true);
  });

  it.each(["", "credential-that-must-stay-private"])("refuses a set old key even with its replacement set", (value) => {
    const env = { GRAPHIFY_NEO4J_PASSWORD: value, ENGRAM_NEO4J_PASSWORD: "replacement-value" };
    expect(engramEnv("ENGRAM_STORE", undefined, env)).toBeUndefined();
    expect(() => engramEnv("ENGRAM_NEO4J_PASSWORD", undefined, env))
      .toThrow(/^GRAPHIFY_NEO4J_PASSWORD is set\. Use ENGRAM_NEO4J_PASSWORD instead\.$/);
    delete (env as NodeJS.ProcessEnv).GRAPHIFY_NEO4J_PASSWORD;
    expect(engramEnv("ENGRAM_NEO4J_PASSWORD", undefined, env)).toBe("replacement-value");
  });

  it("names the replacement for an old variable outside the known list", () => {
    expect(engramEnv("ENGRAM_STORE", undefined, { GRAPHIFY_UNKNOWN: "private" })).toBeUndefined();
    expect(() => engramEnv("ENGRAM_STORE", undefined, { GRAPHIFY_STORE: "" }))
      .toThrow(/^GRAPHIFY_STORE is set\. Use ENGRAM_STORE instead\.$/);
    expect(engramEnv("ENGRAM_GATE", "GRAPHIFY_GATE", { GRAPHIFY_GATE: "private" })).toBeUndefined();
  });
});
