// L08c fix r3 (M1): whether a body runs where it is written. The invocation ancestry
// of `fn.call(this)` and `fn.apply(null)` is the member access that holds the body,
// not the call — reading one level up from the body is how an immediate execution
// gets reported as deferred. The eager rule is the conductor's conservative one: a
// declaration the module references outside any function body can still run during
// module initialisation (a call, a callback, an `.call`, an assignment), so every
// reference inside that declaration is eager. Inter-procedural propagation is a
// known limit of this test helper: a loader reached through another function is not
// traced, and the report records that limit.
import ts from "typescript";

/** The 1-based line of a node. */
export const lineOf = (source: ts.SourceFile, node: ts.Node): number =>
  source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;

/** The text of a string-literal-like node, else null. */
export const literalOf = (node: ts.Node | undefined): string | null =>
  node !== undefined && ts.isStringLiteralLike(node) ? node.text : null;

/** True for a member read: `x.name` or `x["name"]`. */
export const isMemberAccess = (node: ts.Node): node is ts.PropertyAccessExpression | ts.ElementAccessExpression => {
  return ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node);
};

/** The member name of a member read, in both spellings; null when it is computed. */
export const memberNameOf = (node: ts.Node): string | null => {
  if (ts.isPropertyAccessExpression(node)) {
    return node.name.text;
  }
  return ts.isElementAccessExpression(node) ? literalOf(node.argumentExpression) : null;
};

/** The expression a member read reads from. */
export const memberOwnerOf = (node: ts.Node): ts.Node | null => (isMemberAccess(node) ? node.expression : null);

/** Parenthesized, asserted and satisfied wrappers: they do not change what runs. */
export const isTransparentWrapper = (node: ts.Node): boolean => {
  return ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isNonNullExpression(node)
    || ts.isSatisfiesExpression(node) || ts.isTypeAssertionExpression(node);
};

/** The innermost function-like node above `node`, if any. */
export function enclosingFunctionLike(node: ts.Node): ts.Node | null {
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

/** `.call` and `.apply`, and their element-access spellings, invoke their holder in place. */
const IN_PLACE_INVOCATIONS: ReadonlySet<string> = new Set(["call", "apply"]);

/**
 * True when a function body runs where it is written: an immediately invoked function
 * expression (`fn(...)`, `fn.call(...)`, `fn.apply(...)`, `fn["call"](...)`), a `new`
 * target, or the tag of a tagged template. The member spellings put the member access,
 * not the call, directly above the body, so the call is read from that access.
 */
export function runsInPlace(fn: ts.Node): boolean {
  let target: ts.Node = fn;
  let parent = fn.parent as ts.Node | undefined;
  while (parent !== undefined && isTransparentWrapper(parent)) {
    target = parent;
    parent = parent.parent as ts.Node | undefined;
  }
  if (parent === undefined) {
    return false;
  }
  if (isMemberAccess(parent)) {
    const invocation = parent.parent as ts.Node;
    const called = ts.isCallExpression(invocation) && invocation.expression === parent;
    return called && memberOwnerOf(parent) === target && IN_PLACE_INVOCATIONS.has(memberNameOf(parent) ?? "");
  }
  if (ts.isNewExpression(parent)) {
    return parent.expression === target;
  }
  if (ts.isTaggedTemplateExpression(parent)) {
    return parent.tag === target;
  }
  return ts.isCallExpression(parent) && parent.expression === target;
}

/** A declared name or a member name is not a reference to the binding. */
const isDeclarationName = (node: ts.Identifier): boolean => {
  const parent = node.parent as ts.Node & { readonly name?: ts.Node };
  if (ts.isShorthandPropertyAssignment(parent)) {
    return false;
  }
  return parent.name === node;
};

/**
 * The names the module references outside any function body, i.e. declarations that
 * module initialisation can run. Conservative by ruling: the reference may be a call,
 * an argument, a receiver, an assignment or a `.call`, and any of them makes every
 * reference inside that declaration eager.
 */
export function moduleScopeEagerNames(source: ts.SourceFile): ReadonlySet<string> {
  const named = new Set<string>();
  const visit = (node: ts.Node): void => {
    if (ts.isIdentifier(node) && !isDeclarationName(node) && enclosingFunctionLike(node) === null) {
      named.add(node.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return named;
}

/** How a reference placed at one node executes. */
export interface ExecutionContext {
  /** True when the reference loads on call, from a body that does not run where it is written. */
  readonly lazy: boolean;
  /** The name of the innermost enclosing function-like declaration; null at module scope. */
  readonly enclosingFunction: string | null;
}

/** The execution context of a reference placed at `node`. */
export function executionContextOf(node: ts.Node, eagerNames: ReadonlySet<string>): ExecutionContext {
  const fn = enclosingFunctionLike(node);
  if (fn === null) {
    return { lazy: false, enclosingFunction: null };
  }
  const name = functionNameOf(fn);
  const eager = runsInPlace(fn) || (name !== null && eagerNames.has(name));
  return { lazy: !eager, enclosingFunction: name };
}
