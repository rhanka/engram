// L08c fix r1 (M1): module-boundary inspection by parsing, not by pattern
// matching. Every module reference is read from the TypeScript AST — static
// import, re-export, `import =`, `import(...)` type, dynamic `import()`,
// `require(...)` and the property-based loading calls of the Node family
// (`module.require`, `require.resolve`, `createRequire(...)("x")`,
// `import.meta.resolve`) — with its specifier, whether it is type-only (erased at
// runtime), and whether it is deferred. The builtin and mesh-host predicates below
// then work on normalized specifiers, so `node:net`, `net`, `dns/promises` and
// `../scrap/mesh-host.js` are recognized however they are written and however the
// statement is formatted.
//
// L08c fix r2 (M1): lexical containment is not deferred execution. A reference is
// lazy only when it sits in a function body that does not run where it is written
// — not an immediately invoked function expression, not `.call`/`.apply`, `new` or
// a tagged template, and not a named declaration this module calls at module
// scope. The whole mesh-door invariant rests on that flag, so an eager loader must
// be reported as eager.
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

/** The innermost function-like node above `node`, if any. */
function enclosingFunctionLike(node: ts.Node): ts.Node | null {
  for (let current = node.parent as ts.Node | undefined; current !== undefined; current = current.parent) {
    if (ts.isFunctionLike(current)) {
      return current;
    }
  }
  return null;
}

const declaredNameOf = (node: ts.Node | undefined): string | null => {
  if (node === undefined) {
    return null;
  }
  if (ts.isIdentifier(node) || ts.isStringLiteralLike(node)) {
    return node.text;
  }
  return null;
};

/** The name a function-like node is declared under, when it has one. */
function functionNameOf(fn: ts.Node): string | null {
  if (ts.isFunctionDeclaration(fn) || ts.isMethodDeclaration(fn) || ts.isGetAccessor(fn) || ts.isSetAccessor(fn)) {
    return declaredNameOf(fn.name);
  }
  if (ts.isConstructorDeclaration(fn)) {
    return "constructor";
  }
  const holder = fn.parent as ts.Node | undefined;
  const anonymous = ts.isFunctionExpression(fn) || ts.isArrowFunction(fn);
  if (anonymous && holder !== undefined
    && (ts.isVariableDeclaration(holder) || ts.isPropertyDeclaration(holder) || ts.isPropertyAssignment(holder))) {
    return declaredNameOf(holder.name);
  }
  return null;
}

/** Parenthesized, asserted and satisfied wrappers: they do not change what runs. */
const isTransparentWrapper = (node: ts.Node): boolean =>
  ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isNonNullExpression(node)
    || ts.isSatisfiesExpression(node) || ts.isTypeAssertionExpression(node);

/** True when a function body runs where it is written: an IIFE, `.call`/`.apply`, `new` or a tagged template. */
function runsInPlace(fn: ts.Node): boolean {
  let target = fn as ts.Node;
  let parent = fn.parent as ts.Node | undefined;
  while (parent !== undefined && isTransparentWrapper(parent)) {
    target = parent;
    parent = parent.parent as ts.Node | undefined;
  }
  if (parent === undefined) {
    return false;
  }
  if (ts.isCallExpression(parent)) {
    if (parent.expression === target) {
      return true;
    }
    const callee = parent.expression;
    return ts.isPropertyAccessExpression(callee) && callee.expression === target
      && (callee.name.text === "call" || callee.name.text === "apply");
  }
  if (ts.isNewExpression(parent)) {
    return parent.expression === target;
  }
  return ts.isTaggedTemplateExpression(parent) && parent.tag === target;
}

/** The names called at module scope in one file, i.e. functions that run on load rather than on call. */
function namesCalledAtModuleScope(source: ts.SourceFile): ReadonlySet<string> {
  const called = new Set<string>();
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && enclosingFunctionLike(node) === null) {
      called.add(node.expression.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return called;
}

/**
 * The module-loading call a call expression expresses, if any: `require("x")`,
 * `module.require("x")`, `require.resolve("x")`, `createRequire(...)("x")` and
 * `import.meta.resolve("x")`. The property forms are the ones a scan that only
 * looks for a bare `require` identifier would miss.
 */
function moduleLoadingCall(node: ts.CallExpression): { kind: ModuleReferenceKind; specifier: string | null } | null {
  const callee = node.expression;
  const specifier = literalOf(node.arguments[0]);
  const single = node.arguments.length === 1;
  if (ts.isIdentifier(callee)) {
    return callee.text === "require" && single ? { kind: "require", specifier } : null;
  }
  if (ts.isPropertyAccessExpression(callee)) {
    const owner = callee.expression;
    const calleeName = callee.name.text;
    if (calleeName === "require" && single) {
      return { kind: "require-property", specifier };
    }
    if (calleeName === "resolve" && single && ts.isIdentifier(owner) && owner.text === "require") {
      return { kind: "require-resolve", specifier };
    }
    if (calleeName === "resolve" && single && ts.isMetaProperty(owner) && owner.keywordToken === ts.SyntaxKind.ImportKeyword) {
      return { kind: "import-meta-resolve", specifier };
    }
    return null;
  }
  // `createRequire(import.meta.url)("x")`: the callee is the factory call itself.
  if (ts.isCallExpression(callee) && single) {
    const factory = callee.expression;
    const factoryName = ts.isIdentifier(factory) ? factory.text
      : ts.isPropertyAccessExpression(factory) ? factory.name.text : null;
    return factoryName === "createRequire" ? { kind: "create-require", specifier } : null;
  }
  return null;
}

/** Every module reference of one source text, in source order. */
export function parseModuleReferences(relPath: string, text: string): ModuleReference[] {
  const source = ts.createSourceFile(relPath, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const found: ModuleReference[] = [];
  const eagerCalls = namesCalledAtModuleScope(source);
  const visit = (node: ts.Node): void => {
    /** How a reference placed at this node executes: deferred only when the owning body is deferred too. */
    const context = (): Pick<ModuleReference, "lazy" | "enclosingFunction"> => {
      const fn = enclosingFunctionLike(node);
      if (fn === null) {
        return { lazy: false, enclosingFunction: null };
      }
      const name = functionNameOf(fn);
      const eager = runsInPlace(fn) || (name !== null && eagerCalls.has(name));
      return { lazy: !eager, enclosingFunction: name };
    };
    const line = lineOf(source, node);
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      found.push({ kind: "import", specifier: node.moduleSpecifier.text, typeOnly: isTypeOnlyImport(node), lazy: false, enclosingFunction: null, line });
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier !== undefined) {
      found.push({ kind: "export", specifier: literalOf(node.moduleSpecifier), typeOnly: node.isTypeOnly, lazy: false, enclosingFunction: null, line });
    } else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) {
      found.push({ kind: "import-equals", specifier: literalOf(node.moduleReference.expression), typeOnly: node.isTypeOnly, lazy: false, enclosingFunction: null, line });
    } else if (ts.isImportTypeNode(node)) {
      const argument = node.argument;
      found.push({ kind: "import-type", specifier: ts.isLiteralTypeNode(argument) ? literalOf(argument.literal) : null, typeOnly: true, lazy: false, enclosingFunction: null, line });
    } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      found.push({ kind: "dynamic-import", specifier: literalOf(node.arguments[0]), typeOnly: false, ...context(), line });
    } else if (ts.isCallExpression(node)) {
      const load = moduleLoadingCall(node);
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
