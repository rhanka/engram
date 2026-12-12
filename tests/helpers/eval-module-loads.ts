// L08c fix r3 (M1): the module-loading call forms. `require("x")`, `module.require("x")`,
// `require.resolve("x")`, `require.resolve("x", { paths })`, `createRequire(url)("x")` and
// a `createRequire` result stored in a binding before it is called, plus the element-access
// spellings `x["require"]("y")` and `require["resolve"]("y")` that a property-name-only
// reader misses. Each form carries its first argument as the specifier, or null when the
// specifier is computed — a computed loader is visible, so the invariant can refuse it.
import ts from "typescript";
import { literalOf, memberNameOf, memberOwnerOf } from "./eval-module-invocation.js";
import type { ModuleReferenceKind } from "./eval-module-scan.js";

/** One module load expressed by a call expression. */
export interface ModuleLoad {
  readonly kind: ModuleReferenceKind;
  /** The specifier text, or null when it is computed instead of a string literal. */
  readonly specifier: string | null;
}

/** True when a call expression is `createRequire(...)` or `module.createRequire(...)`. */
const isCreateRequireCall = (node: ts.Node): boolean => {
  if (!ts.isCallExpression(node)) {
    return false;
  }
  const factory = ts.isIdentifier(node.expression) ? node.expression.text : memberNameOf(node.expression);
  return factory === "createRequire";
};

/** The names bound to a `createRequire(...)` result, i.e. `const requireOf = createRequire(url)`. */
export function storedRequireNames(source: ts.SourceFile): ReadonlySet<string> {
  const names = new Set<string>();
  const visit = (node: ts.Node): void => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer !== undefined
      && isCreateRequireCall(node.initializer)) {
      names.add(node.name.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return names;
}

/**
 * The module load a call expression performs, if any. `storedRequires` carries the
 * bindings a `createRequire(...)` result was assigned to in the same file.
 */
export function moduleLoadingCall(node: ts.CallExpression, storedRequires: ReadonlySet<string>): ModuleLoad | null {
  if (node.arguments.length === 0) {
    return null;
  }
  const specifier = literalOf(node.arguments[0]);
  const callee = node.expression;
  if (ts.isIdentifier(callee)) {
    if (callee.text === "require") {
      return { kind: "require", specifier };
    }
    return storedRequires.has(callee.text) ? { kind: "create-require", specifier } : null;
  }
  const name = memberNameOf(callee);
  if (name === null) {
    // `createRequire(import.meta.url)("x")`: the callee is the factory call itself.
    return isCreateRequireCall(callee) ? { kind: "create-require", specifier } : null;
  }
  const owner = memberOwnerOf(callee);
  if (name === "require") {
    return { kind: "require-property", specifier };
  }
  if (name !== "resolve" || owner === null) {
    return null;
  }
  if (ts.isIdentifier(owner) && owner.text === "require") {
    return { kind: "require-resolve", specifier };
  }
  const importMeta = ts.isMetaProperty(owner) && owner.keywordToken === ts.SyntaxKind.ImportKeyword;
  return importMeta ? { kind: "import-meta-resolve", specifier } : null;
}
