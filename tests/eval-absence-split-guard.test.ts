// EM-M2a1 split guard (SPEC §4 lines 221-255, §7 abstention/failure bias): the absence validator's
// purity has to survive the sub-lot split. tests/eval-absence.test.ts keeps the frozen boundary
// assertions on src/eval/absence.ts; this file pins every module edge of the trio — imports and
// re-exports alike — by reading the TypeScript AST, so a single-quoted specifier, a side-effect
// import, a re-export, a dynamic `import()` or a `require()` cannot slip past a text pattern. The
// allow-list is an equality, so an ADDED dependency is refused, not only a missing export, and the
// types edge must stay type-only. The module graph stays the DAG
// absence-types.ts -> absence-tokens.ts -> absence.ts.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const TYPES = "src/eval/absence-types.ts";
const TOKENS = "src/eval/absence-tokens.ts";
const BARREL = "src/eval/absence.ts";
type EdgeKind =
  | "import"
  | "type-import"
  | "reexport"
  | "type-reexport"
  | "import-type"
  | "dynamic"
  | "require";
interface Edge {
  readonly kind: EdgeKind;
  readonly module: string;
}
interface AllowedFile {
  readonly file: string;
  readonly edges: readonly Edge[];
}
// Complete dependency contract of the trio: every import and every re-export, with its kind.
const ALLOWED: readonly AllowedFile[] = [
  {
    file: TYPES,
    edges: [],
  },
  {
    file: TOKENS,
    edges: [
      {
        kind: "type-import",
        module: "./absence-types.js",
      },
    ],
  },
  {
    file: BARREL,
    edges: [
      {
        kind: "reexport",
        module: "./absence-tokens.js",
      },
      {
        kind: "type-reexport",
        module: "./absence-types.js",
      },
    ],
  },
];
const sourceOf = (file: string): string => readFileSync(join(ROOT, file), "utf8");
const literalText = (node: ts.Node | undefined): string | null => {
  if (node === undefined) return null;
  if (!ts.isStringLiteralLike(node)) return null;
  return node.text;
};
// ImportDeclaration covers `import…from`, `import "x"`, `import type…from`; ExportDeclaration covers
// `export * from`, `export * as ns from`, `export {…} from` and the type-only form; the remaining
// arms cover `import x = require()`, `import("x")` in value and in type position, and `require()`.
const edgesOf = (source: string): readonly Edge[] => {
  const file = ts.createSourceFile("guard.ts", source, ts.ScriptTarget.ESNext, true, ts.ScriptKind.TS);
  const edges: Edge[] = [];
  const add = (kind: EdgeKind, module: string | null): void => {
    if (module === null) return;
    edges.push(Object.freeze({ kind, module }));
  };
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node)) {
      add(node.importClause?.isTypeOnly === true ? "type-import" : "import", literalText(node.moduleSpecifier));
    } else if (ts.isExportDeclaration(node)) {
      add(node.isTypeOnly ? "type-reexport" : "reexport", literalText(node.moduleSpecifier));
    } else if (ts.isImportEqualsDeclaration(node)) {
      if (ts.isExternalModuleReference(node.moduleReference)) add("import", literalText(node.moduleReference.expression));
    } else if (ts.isImportTypeNode(node)) {
      if (ts.isLiteralTypeNode(node.argument)) add("import-type", literalText(node.argument.literal));
    } else if (ts.isCallExpression(node)) {
      if (node.expression.kind === ts.SyntaxKind.ImportKeyword) add("dynamic", literalText(node.arguments[0]));
      else if (ts.isIdentifier(node.expression) && node.expression.text === "require") add("require", literalText(node.arguments[0]));
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return edges;
};
const keyOf = (edge: Edge): string => `${edge.kind}:${edge.module}`;
const keysOf = (edges: readonly Edge[]): readonly string[] => edges.map(keyOf).sort();
const allowedFor = (file: string): readonly string[] => {
  const entry = ALLOWED.find((candidate) => candidate.file === file);
  if (entry === undefined) throw new Error(`no allow-list entry for ${file}`);
  return keysOf(entry.edges);
};

describe("eval absence split guard (EM-M2a1, SPEC §4)", () => {
  it("split_files_keep_the_allow_listed_module_edges_only", () => {
    for (const entry of ALLOWED) {
      expect(keysOf(edgesOf(sourceOf(entry.file)))).toEqual(allowedFor(entry.file));
    }
    expect(keysOf(edgesOf(sourceOf(BARREL)))).toEqual(["reexport:./absence-tokens.js", "type-reexport:./absence-types.js"]);
  });

  it("satellite_types_dependency_stays_type_only", () => {
    expect(edgesOf(sourceOf(TOKENS))).toEqual([
      {
        kind: "type-import",
        module: "./absence-types.js",
      },
    ]);
    expect(edgesOf(sourceOf(TYPES))).toEqual([]);
    const barrel = edgesOf(sourceOf(BARREL));
    expect(barrel).toContainEqual({ kind: "reexport", module: "./absence-tokens.js" });
    expect(barrel).toContainEqual({ kind: "type-reexport", module: "./absence-types.js" });
  });

  it("ast_scan_catches_every_form_the_text_pattern_missed", () => {
    // The previous scanner: double-quoted `import … from` only. Each fixture below was invisible to it.
    const legacy = (source: string): readonly string[] =>
      [...source.matchAll(/^[ \t]*import\b[^;]*?from[ \t]*"([^"]+)"/gm)].map((match) => match[1]!);
    const fixtures: readonly { readonly source: string; readonly edge: Edge }[] = [
      {
        source: "import { a } from 'single/quote.js';\n",
        edge: { kind: "import", module: "single/quote.js" },
      },
      {
        source: "import 'side/effect.js';\n",
        edge: { kind: "import", module: "side/effect.js" },
      },
      {
        source: "import type { T } from 'single/quote-type.js';\n",
        edge: { kind: "type-import", module: "single/quote-type.js" },
      },
      {
        source: "export * from 'star/export.js';\n",
        edge: { kind: "reexport", module: "star/export.js" },
      },
      {
        source: "export * as ns from './namespace/export.js';\n",
        edge: { kind: "reexport", module: "./namespace/export.js" },
      },
      {
        source: "export { a } from './named/export.js';\n",
        edge: { kind: "reexport", module: "./named/export.js" },
      },
      {
        source: "export type { T } from './type/export.js';\n",
        edge: { kind: "type-reexport", module: "./type/export.js" },
      },
      {
        source: "const lazy = () => import('./dynamic/module.js');\n",
        edge: { kind: "dynamic", module: "./dynamic/module.js" },
      },
      {
        source: "const loaded = require('./required/module.js');\n",
        edge: { kind: "require", module: "./required/module.js" },
      },
      {
        source: "type T = typeof import('./import-type/module.js');\n",
        edge: { kind: "import-type", module: "./import-type/module.js" },
      },
    ];
    for (const fixture of fixtures) {
      expect(keysOf(edgesOf(fixture.source))).toEqual([keyOf(fixture.edge)]);
      expect(legacy(fixture.source)).toEqual([]);
      // An added edge of any of these shapes breaks the equality allow-list of every split file.
      for (const entry of ALLOWED) {
        expect(keysOf([...edgesOf(sourceOf(entry.file)), fixture.edge])).not.toEqual(allowedFor(entry.file));
      }
    }
  });

  it("split_files_stay_port_free_and_clock_free", () => {
    for (const entry of ALLOWED) {
      const source = sourceOf(entry.file);
      expect(source).not.toMatch(/\bfetch\s*\(|\bnode:|["']https?:\/\//);
      expect(source).not.toMatch(/\bDate\b|Math\.random|\bprocess\.|\brequire\s*\(/);
      expect(source).not.toMatch(/\bimport\s*\(/);
    }
  });

  it("entry_barrel_stays_key_for_key_a_re_export", () => {
    const source = sourceOf(BARREL);
    expect(source).toMatch(/export\s*\{[^}]*\bvalidateRunAbsence\b[^}]*\}\s*from\s*"\.\/absence-tokens\.js"/);
    expect(source).toMatch(/export\s*\{[^}]*\bvalidateAbsenceTokens\b[^}]*\}\s*from\s*"\.\/absence-tokens\.js"/);
    expect(source).toMatch(/export\s+type\s*\{[^}]*\bRunAbsenceValidation\b[^}]*\}\s*from\s*"\.\/absence-types\.js"/);
    expect(source).not.toMatch(/Object\.freeze|=>|\bconst\b|\bfunction\b/);
  });
});
