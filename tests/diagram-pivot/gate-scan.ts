// The static import scanner of the gate's purity test (P8, REVIEW-P8-r2 M4).
// It walks the typescript AST (the compiler is a devDependency, used only by
// this test scanner, never imported from `src`), so a comment or a string
// contents names no module, and it fails closed: a dynamic `import(` or a
// `require(` whose argument is not exactly one plain quoted string literal —
// a template literal, a concatenation, an identifier — is unresolved and
// refused. One denied table names the design system, the host surfaces and
// the network clients (NOTE-diagram-pivot.r2.md §6 P8 import guard).
import * as ts from "typescript";

export const DENIED: readonly RegExp[] = [
  /^node:/,
  /^@sentropic\//,
  /^@h2a\//,
  /^h2a/,
  /dossier/,
  /^https?:/,
  /^(?:undici|axios|ws|node-fetch|got)$/,
];

/** Stateless: `.test` on a global pattern would carry `lastIndex` between calls. */
export const DENIED_PATTERN = new RegExp(DENIED.map((one) => one.source).join("|"));

interface Scan {
  readonly specifiers: readonly string[];
  readonly unresolved: boolean;
  readonly requires: boolean;
}

function scan(text: string): Scan {
  const found: string[] = [];
  let unresolved = false;
  let requires = false;
  const plain = (node: ts.Node): string | null => (ts.isStringLiteral(node) ? node.text : null);
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) || (ts.isExportDeclaration(node) && node.moduleSpecifier !== undefined)) {
      const specifier = plain(node.moduleSpecifier);
      if (specifier !== null) found.push(specifier);
    } else if (ts.isCallExpression(node)) {
      const dynamic = node.expression.kind === ts.SyntaxKind.ImportKeyword;
      const requireCall = ts.isIdentifier(node.expression) && node.expression.text === "require";
      if (requireCall) requires = true;
      if (dynamic || requireCall) {
        const specifier = node.arguments.length === 1 ? plain(node.arguments[0]!) : null;
        if (specifier === null) unresolved = true;
        else found.push(specifier);
      }
    } else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) {
      const specifier = plain(node.moduleReference.expression);
      if (specifier === null) unresolved = true;
      else found.push(specifier);
    }
    ts.forEachChild(node, visit);
  };
  const source = ts.createSourceFile("gate-scan.ts", text, ts.ScriptTarget.Latest, true);
  visit(source);
  const broken = (source as unknown as { parseDiagnostics?: readonly unknown[] }).parseDiagnostics?.length ?? 0;
  return { specifiers: [...new Set(found)], unresolved: unresolved || broken > 0, requires };
}

/** Every module specifier a source names, whatever form it imports it in. */
export function specifiers(text: string): readonly string[] {
  return scan(text).specifiers;
}

/** True when a dynamic import or require hides behind a non-literal argument. */
export function hasUnresolvedImport(text: string): boolean {
  return scan(text).unresolved;
}

/** A comment names no module: a denied specifier in prose is not an import. */
export function withoutComments(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^[ \t]*\/\/.*$/gm, "");
}

export function denied(specifier: string): boolean {
  return DENIED_PATTERN.test(specifier);
}

/** A bare specifier is denied too: the lot reaches nothing but its own files. */
export function relative(specifier: string): boolean {
  return specifier.startsWith("./") || specifier.startsWith("../");
}

export function requiresModule(text: string): boolean {
  return scan(text).requires;
}
