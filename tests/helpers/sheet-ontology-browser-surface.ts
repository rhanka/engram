// B1: the public surface of the browser entry, derived from source rather than named by hand.
//
// The entry (`src/sheet-ontology-browser.ts`) ships one validated host port. An operation that reaches
// that port is public only through `createSheetOntologyBrowser`, which proves the port once before every
// call carries it. Two export shapes break that rule, and both are derived here instead of listed:
//
//  - a FACTORY TWIN: an operation the factory binds is also re-exported raw, so a caller can pick the
//    unvalidated copy (`exportDiagramToSheetRows`, `importSheetRowsToDiagram`, `validateWorkbookTabs`);
//  - an UNBOUND HASHER: an exported operation whose own body calls `sha256Hex` or falls back to
//    `NODE_SHEET_CRYPTO_PORT`, i.e. hash code reachable without any port validation.
//
// The derivation reads the entry's value re-exports and the members of `SheetOntologyBrowser` with the
// TypeScript AST, then follows each name to its declaration, one re-export or import at a time.
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import ts from "typescript";

/** A hashing call site: `.sha256Hex(...)` or the Node default port, the two ways an unbound hash appears. */
const HASH_CALL = /\.sha256Hex\s*\(|\bNODE_SHEET_CRYPTO_PORT\b/;

interface Unit {
  readonly file: string;
  readonly source: ts.SourceFile;
}

interface Declaration {
  readonly unit: Unit;
  readonly name: string;
  readonly node: ts.Node;
}

function unitOf(file: string): Unit {
  return { file, source: ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.ES2020, true) };
}

/** The project file a relative specifier names, or null when it is not a relative project module. */
function targetOf(from: string, specifier: ts.Expression | undefined): string | null {
  if (specifier === undefined || !ts.isStringLiteral(specifier) || !specifier.text.startsWith(".")) return null;
  const file = resolve(dirname(from), specifier.text).replace(/\.js$/, ".ts");
  try {
    readFileSync(file);
    return file;
  } catch {
    return null;
  }
}

/** Where `name` is declared: locally, through a re-export, or through an import. */
function declarationOf(unit: Unit, name: string, seen = new Set<string>()): Declaration | null {
  const key = `${unit.file}:${name}`;
  if (seen.has(key)) return null;
  seen.add(key);
  for (const statement of unit.source.statements) {
    const named = ts.isFunctionDeclaration(statement) || ts.isInterfaceDeclaration(statement) || ts.isTypeAliasDeclaration(statement) || ts.isClassDeclaration(statement);
    if (named && (statement as ts.FunctionDeclaration).name?.text === name) return { unit, name, node: statement };
    if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        if (ts.isIdentifier(declaration.name) && declaration.name.text === name) return { unit, name, node: declaration };
      }
    }
    if (!ts.isImportDeclaration(statement) && !ts.isExportDeclaration(statement)) continue;
    const clause = ts.isImportDeclaration(statement) ? statement.importClause?.namedBindings : statement.exportClause;
    if (clause === undefined || !(ts.isNamedImports(clause) || ts.isNamedExports(clause))) continue;
    for (const element of clause.elements) {
      if (element.name.text !== name) continue;
      const original = (element.propertyName ?? element.name).text;
      const file = targetOf(unit.file, statement.moduleSpecifier);
      // A bare `export { x }` re-exports a local binding; a specifier names another module.
      if (file === null) return declarationOf(unit, original, seen);
      return declarationOf(unitOf(file), original, seen);
    }
  }
  return null;
}

/** An operation: a function declaration, or a const bound to a function or arrow. */
const isOperation = (node: ts.Node): boolean =>
  ts.isFunctionDeclaration(node)
  || (ts.isVariableDeclaration(node) && node.initializer !== undefined && (ts.isArrowFunction(node.initializer) || ts.isFunctionExpression(node.initializer)));

const entryOf = (root: string): Unit => unitOf(resolve(root, "src/sheet-ontology-browser.ts"));

/** The names the entry re-exports as values: a `type` re-export reaches no port. */
function valueExports(entry: Unit): string[] {
  const names: string[] = [];
  for (const statement of entry.source.statements) {
    if (!ts.isExportDeclaration(statement) || statement.isTypeOnly) continue;
    if (statement.exportClause === undefined || !ts.isNamedExports(statement.exportClause)) continue;
    for (const element of statement.exportClause.elements) if (!element.isTypeOnly) names.push(element.name.text);
  }
  return names;
}

/** The members of `SheetOntologyBrowser`: every operation the factory binds. */
function interfaceMembers(entry: Unit): string[] {
  const names: string[] = [];
  for (const statement of entry.source.statements) {
    if (!ts.isInterfaceDeclaration(statement) || statement.name.text !== "SheetOntologyBrowser") continue;
    for (const member of statement.members) if (member.name !== undefined && ts.isIdentifier(member.name)) names.push(member.name.text);
  }
  return names;
}

export interface BrowserEntrySurface {
  /** Operations the factory binds: the interface members that are functions. */
  readonly factory: readonly string[];
  /** Names the entry re-exports as values. */
  readonly exports: readonly string[];
  /** Exported operations that hash on their own: unreachable after B1, derived so a new one cannot hide. */
  readonly hashing: readonly string[];
}

/** The browser entry's surface: what the factory binds, what the module exports, which exports hash. */
export function browserEntrySurface(root: string): BrowserEntrySurface {
  const entry = entryOf(root);
  const exported = valueExports(entry);
  const factory = interfaceMembers(entry).filter((name) => {
    const declaration = declarationOf(entry, name);
    return declaration !== null && isOperation(declaration.node);
  });
  const hashing = exported.filter((name) => {
    const declaration = declarationOf(entry, name);
    return declaration !== null && isOperation(declaration.node) && HASH_CALL.test(declaration.node.getText());
  });
  return { factory, exports: exported, hashing };
}
