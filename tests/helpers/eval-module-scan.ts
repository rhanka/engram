// L08c fix r1 (M1): module-boundary inspection by parsing, not by pattern matching.
// Every module reference is read from the TypeScript AST — static import, re-export,
// `import =`, `import(...)` type, dynamic `import()`, `require(...)` and the
// property-based loading calls of the Node family (`module.require`, `require.resolve`,
// `createRequire(...)("x")`, a stored `createRequire` result, `import.meta.resolve`) —
// with its specifier, whether it is type-only (erased at runtime), and whether it is
// deferred.
//
// L08c fix r2 (M1): lexical containment is not deferred execution. A reference is lazy
// only when it sits in a function body that does not run where it is written.
//
// L08c fix r3 (M1): the invocation ancestry, the loading-call forms, the door predicates
// and the file traversal are read from sibling modules (eval-module-invocation.ts,
// eval-module-loads.ts, eval-module-doors.ts, eval-module-files.ts), each under the 150
// counted-line ceiling. This file keeps the reference shape and the walk itself.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { executionContextOf, lineOf, literalOf, moduleScopeEagerNames } from "./eval-module-invocation.js";
import { moduleLoadingCall, storedRequireNames } from "./eval-module-loads.js";

export type ModuleReferenceKind =
  | "import" | "export" | "import-equals" | "import-type" | "dynamic-import"
  | "require" | "require-property" | "require-resolve" | "create-require" | "import-meta-resolve";

export interface ModuleReference {
  readonly kind: ModuleReferenceKind;
  /** The specifier text, or null when it is computed instead of a string literal. */
  readonly specifier: string | null;
  /** True when the reference is erased by the compiler and reaches no module at runtime. */
  readonly typeOnly: boolean;
  /** True when the reference loads on call: inside a function body that does not run where it is written. */
  readonly lazy: boolean;
  /** The name of the innermost enclosing function-like declaration; null at module scope and inside an anonymous one. */
  readonly enclosingFunction: string | null;
  readonly line: number;
}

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

/** Every module reference of one source text, in source order. */
export function parseModuleReferences(relPath: string, text: string): ModuleReference[] {
  const source = ts.createSourceFile(relPath, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const found: ModuleReference[] = [];
  const eagerNames = moduleScopeEagerNames(source);
  const storedRequires = storedRequireNames(source);
  const visit = (node: ts.Node): void => {
    /** How a reference placed at this node executes: deferred only when the owning body is deferred too. */
    const context = (): Pick<ModuleReference, "lazy" | "enclosingFunction"> => executionContextOf(node, eagerNames);
    const line = lineOf(source, node);
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      found.push({ kind: "import", specifier: node.moduleSpecifier.text, typeOnly: isTypeOnlyImport(node), lazy: false, enclosingFunction: null, line });
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier !== undefined) {
      found.push({ kind: "export", specifier: literalOf(node.moduleSpecifier), typeOnly: node.isTypeOnly, lazy: false, enclosingFunction: null, line });
    } else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) {
      found.push({ kind: "import-equals", specifier: literalOf(node.moduleReference.expression), typeOnly: node.isTypeOnly, lazy: false, enclosingFunction: null, line });
    } else if (ts.isImportTypeNode(node)) {
      const argument = node.argument;
      const specifier = ts.isLiteralTypeNode(argument) ? literalOf(argument.literal) : null;
      found.push({ kind: "import-type", specifier, typeOnly: true, lazy: false, enclosingFunction: null, line });
    } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      found.push({ kind: "dynamic-import", specifier: literalOf(node.arguments[0]), typeOnly: false, ...context(), line });
    } else if (ts.isCallExpression(node)) {
      const load = moduleLoadingCall(node, storedRequires);
      if (load !== null) {
        found.push({ ...load, typeOnly: false, ...context(), line });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

/** Every module reference of one repo-relative source file. */
export const referencesOf = (relPath: string): ModuleReference[] =>
  parseModuleReferences(relPath, readFileSync(join(process.cwd(), relPath), "utf8"));
