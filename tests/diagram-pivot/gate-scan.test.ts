// RED `gate-pivot` import guard, scanner half (REVIEW-P8-fixr1 M4): the guard is
// only as good as the forms its scanner knows, so the forms are tested against
// planted sources — a side-effect import, a dynamic import, an export-from and a
// require must each yield the module they name, and a denied one must be caught
// (NOTE-diagram-pivot.r2.md §6 P8).
import { describe, expect, it } from "vitest";
import { denied, hasUnresolvedImport, relative, requiresModule, specifiers, withoutComments } from "./gate-scan.js";

type Fixture = readonly [label: string, text: string, wanted: string];

const CAUGHT: readonly Fixture[] = [
  ["a side-effect import", 'import "node:fs";', "node:fs"],
  ["a default import", 'import fs from "node:fs";', "node:fs"],
  ["a namespace import", 'import * as fs from "node:fs";', "node:fs"],
  ["a named import", 'import { readFileSync } from "node:fs";', "node:fs"],
  ["a type import", 'import type { PathLike } from "node:fs";', "node:fs"],
  ["a multi-line import", 'import {\n  readFileSync,\n  readdirSync,\n} from "node:fs";', "node:fs"],
  ["a dynamic import", 'const fs = await import("node:fs");', "node:fs"],
  ["a spaced dynamic import", 'import ("node:fs")', "node:fs"],
  ["an export-from", 'export * from "node:fs";', "node:fs"],
  ["a named export-from", 'export { readFileSync } from "node:fs";', "node:fs"],
  ["a type export-from", 'export type { Stats } from "node:fs";', "node:fs"],
  ["a require", 'const fs = require("node:fs");', "node:fs"],
  ["a spaced require", 'require ("node:fs")', "node:fs"],
  ["a design-system package", 'import { Button } from "@sentropic/ui";', "@sentropic/ui"],
  ["a dossier host", 'import { host } from "../dossier/host.js";', "../dossier/host.js"],
  ["a network client", 'import got from "got";', "got"],
  ["an https module", 'import x from "https://esm.example/x.js";', "https://esm.example/x.js"],
];

describe("gate-pivot: the scanner sees every import form (M4)", () => {
  it("yields the module each planted source names", () => {
    for (const [label, text, wanted] of CAUGHT) expect(specifiers(text), label).toContain(wanted);
  });

  it("catches every denied module the fixtures plant", () => {
    for (const [label, , wanted] of CAUGHT) expect(denied(wanted), label).toBe(true);
  });

  it("denies no relative specifier and names the require form", () => {
    for (const one of ["./gate.js", "../ontology-guardian/canonical.js"]) expect(denied(one), one).toBe(false);
    expect(relative("node:fs")).toBe(false);
    expect(relative("./gate.js")).toBe(true);
    expect(requiresModule('const fs = require("node:fs");')).toBe(true);
    expect(requiresModule('import { a } from "./a.js";')).toBe(false);
  });

  it("ignores a specifier a comment names", () => {
    const text = withoutComments('// import fs from "node:fs";\n/* import "node:path"; */\nimport ok from "./ok.js";\n');
    expect(specifiers(text)).toEqual(["./ok.js"]);
  });

  it("yields a specifier once however often it is named", () => {
    expect(specifiers('import a from "./a.js";\nimport b from "./a.js";\n')).toEqual(["./a.js"]);
  });
});

const UNRESOLVED: readonly (readonly [string, string])[] = [
  ["a template-literal dynamic import", "const m = await import(`node:fs`);"],
  ["a dynamic import with a substitution", "const m = await import(`node:${name}`);"],
  ["a dynamic import of a variable", "const m = await import(spec);"],
  ["a concatenated require", 'const m = require("node:" + "fs");'],
  ["a require of a variable", "const m = require(spec);"],
  ["a template-literal require", "const m = require(`node:fs`);"],
];

describe("gate-pivot: a dynamic specifier that is not one plain string is refused (M4)", () => {
  it("refuses every unresolved dynamic import and require the fixtures plant", () => {
    for (const [label, text] of UNRESOLVED) expect(hasUnresolvedImport(text), label).toBe(true);
  });

  it("yields no plain specifier for an unresolved form", () => {
    for (const [label, text] of UNRESOLVED) expect(specifiers(text), label).not.toContain("node:fs");
    expect(requiresModule('const m = require("node:" + "fs");')).toBe(true);
    expect(hasUnresolvedImport('const m = await import("node:fs");')).toBe(false);
    expect(hasUnresolvedImport('const m = require("node:fs");')).toBe(false);
  });

  it("creates no hit from a comment or from string contents", () => {
    const commented = '// import("node:fs")\n/* require("node:path") */\nconst s = "import(\\"node:fs\\")";\nconst t = \'require("node:path")\';\nimport ok from "./ok.js";\n';
    expect(hasUnresolvedImport(commented)).toBe(false);
    expect(requiresModule(commented)).toBe(false);
    expect(specifiers(commented)).toEqual(["./ok.js"]);
    expect(specifiers('// import fs from "node:fs";\nimport ok from "./ok.js";\n')).toEqual(["./ok.js"]);
  });
});
