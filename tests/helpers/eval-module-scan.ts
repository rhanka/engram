// L08c fix r1 (M1): module-boundary inspection by parsing, not by pattern
// matching. Every module reference is read from the TypeScript AST — static
// import, re-export, `import =`, `import(...)` type, dynamic `import()` and
// `require(...)` — with its specifier, whether it is type-only (erased at
// runtime), and whether it sits inside a function body (loaded on call). The
// builtin and mesh-host predicates below then work on normalized specifiers, so
// `node:net`, `net` and `../scrap/mesh-host.js` are recognized however they are
// written and however the statement is formatted.
import { readFileSync, readdirSync } from "node:fs";
import { join, posix } from "node:path";
import ts from "typescript";

/** The process and network builtins that may not appear anywhere in the offline surface. */
const DOOR_BUILTINS: ReadonlySet<string> = new Set([
  "child_process", "cluster", "worker_threads", "dns", "net", "tls", "http", "https", "http2", "dgram",
]);

/** The host module the judge reaches through exactly one lazy door. */
const MESH_HOST_TARGET = "src/scrap/mesh-host.ts";
const MESH_PACKAGE = "@sentropic/llm-mesh";

export type ModuleReferenceKind =
  | "import" | "export" | "import-equals" | "import-type" | "dynamic-import" | "require";

export interface ModuleReference {
  readonly kind: ModuleReferenceKind;
  /** The specifier text, or null when it is computed instead of a string literal. */
  readonly specifier: string | null;
  /** True when the reference is erased by the compiler and reaches no module at runtime. */
  readonly typeOnly: boolean;
  /** True when the reference sits inside a function body, so it loads on call, not on import. */
  readonly lazy: boolean;
  readonly line: number;
}

const lineOf = (source: ts.SourceFile, node: ts.Node): number =>
  source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;

/** L08 imports may be type-only as a whole (`import type`), per binding (`import { type X }`) or not at all. */
function isTypeOnlyImport(node: ts.ImportDeclaration): boolean {
  const clause = node.importClause;
  if (clause === undefined) {
    return false;
  }
  if (clause.isTypeOnly) {
    return true;
  }
  if (clause.name !== undefined || clause.namedBindings === undefined) {
    return false;
  }
  const bindings = clause.namedBindings;
  return ts.isNamedImports(bindings) && bindings.elements.length > 0 && bindings.elements.every((el) => el.isTypeOnly);
}

const literalOf = (node: ts.Node | undefined): string | null =>
  node !== undefined && ts.isStringLiteralLike(node) ? node.text : null;

/** True when the nearest enclosing function-like body exists above the node. */
function isInsideFunction(node: ts.Node): boolean {
  for (let current = node.parent as ts.Node | undefined; current !== undefined; current = current.parent) {
    if (ts.isFunctionLike(current)) {
      return true;
    }
  }
  return false;
}

/** Every module reference of one source text, in source order. */
export function parseModuleReferences(relPath: string, text: string): ModuleReference[] {
  const source = ts.createSourceFile(relPath, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const found: ModuleReference[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      found.push({ kind: "import", specifier: node.moduleSpecifier.text, typeOnly: isTypeOnlyImport(node), lazy: false, line: lineOf(source, node) });
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier !== undefined) {
      found.push({ kind: "export", specifier: literalOf(node.moduleSpecifier), typeOnly: node.isTypeOnly, lazy: false, line: lineOf(source, node) });
    } else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) {
      found.push({ kind: "import-equals", specifier: literalOf(node.moduleReference.expression), typeOnly: node.isTypeOnly, lazy: false, line: lineOf(source, node) });
    } else if (ts.isImportTypeNode(node)) {
      const argument = node.argument;
      found.push({ kind: "import-type", specifier: ts.isLiteralTypeNode(argument) ? literalOf(argument.literal) : null, typeOnly: true, lazy: false, line: lineOf(source, node) });
    } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      found.push({ kind: "dynamic-import", specifier: literalOf(node.arguments[0]), typeOnly: false, lazy: isInsideFunction(node), line: lineOf(source, node) });
    } else if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "require" && node.arguments.length === 1) {
      found.push({ kind: "require", specifier: literalOf(node.arguments[0]), typeOnly: false, lazy: isInsideFunction(node), line: lineOf(source, node) });
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

/** Every module reference of one repo-relative source file. */
export const referencesOf = (relPath: string): ModuleReference[] =>
  parseModuleReferences(relPath, readFileSync(join(process.cwd(), relPath), "utf8"));

/** Every `.ts` file under one repo-relative directory, sorted. */
export function sourceFilesUnder(relDir: string): string[] {
  const root = join(process.cwd(), relDir);
  const files: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(path);
      } else if (entry.name.endsWith(".ts")) {
        files.push(path.slice(process.cwd().length + 1));
      }
    }
  };
  walk(root);
  return files.sort();
}

/** The bare process or network builtin a specifier names — `node:net`, `net` and `dns/promises` all normalize. */
export function doorBuiltinOf(specifier: string | null): string | null {
  if (specifier === null) {
    return null;
  }
  const bare = specifier.startsWith("node:") ? specifier.slice("node:".length) : specifier;
  const head = bare.split("/")[0] ?? bare;
  return DOOR_BUILTINS.has(head) ? head : null;
}

/** True when a specifier names the mesh host, whatever the extension and however it is spelled. */
export function isMeshHostSpecifier(relPath: string, specifier: string | null): boolean {
  if (specifier === null) {
    return false;
  }
  const bare = specifier.replace(/\.(?:js|ts)$/, "");
  if (/(?:^|\/)scrap\/mesh-host$/.test(bare)) {
    return true;
  }
  if (!specifier.startsWith(".")) {
    return false;
  }
  return posix.normalize(posix.join(posix.dirname(relPath), `${bare}.ts`)) === MESH_HOST_TARGET;
}

/** True when a specifier names the optional mesh peer, with or without a subpath. */
export const isMeshPackageSpecifier = (specifier: string | null): boolean =>
  specifier === MESH_PACKAGE || (specifier ?? "").startsWith(`${MESH_PACKAGE}/`);

const GLOBAL_EGRESS = new Set(["fetch", "WebSocket", "EventSource"]);

/** Lines where a global egress surface is called or constructed, found on the AST rather than by text. */
export function globalEgressReferencesOf(relPath: string): string[] {
  const source = ts.createSourceFile(relPath, readFileSync(join(process.cwd(), relPath), "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const hits: string[] = [];
  const calleeName = (expression: ts.Expression): string | null => {
    if (ts.isIdentifier(expression)) {
      return expression.text;
    }
    return ts.isPropertyAccessExpression(expression) ? expression.name.text : null;
  };
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
      const name = calleeName(node.expression as ts.Expression);
      if (name !== null && GLOBAL_EGRESS.has(name)) {
        hits.push(`${name}@${lineOf(source, node)}`);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return hits;
}
