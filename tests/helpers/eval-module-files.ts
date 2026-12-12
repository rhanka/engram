// L08c fix r3 (M1): file traversal and the global egress surfaces, split from
// eval-module-scan.ts to keep every helper file under the 150 counted-line ceiling.
// The globals are found on the AST, not by text, so `fetch(` in a string or a comment
// is not a hit.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { lineOf } from "./eval-module-invocation.js";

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

const GLOBAL_EGRESS = new Set(["fetch", "WebSocket", "EventSource"]);

/** Lines where a global egress surface is called or constructed, found on the AST rather than by text. */
export function globalEgressReferencesOf(relPath: string): string[] {
  const text = readFileSync(join(process.cwd(), relPath), "utf8");
  const source = ts.createSourceFile(relPath, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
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
