/**
 * The counted line (r4 §6, erratum r4.1 §4): a physical line of a `.ts` file
 * that is neither blank nor wholly comment — a `//` line, or a line inside or
 * delimiting a `/* *\/` block. Imports, types and braces count. Source and test
 * files are counted alike, 150 at most each; a file past the limit is split
 * before merge. Fixtures are not counted, so only `src/refstd/` and
 * `tests/refstd/` are scanned.
 *
 * Every entry point is closed: a directory or file that cannot be read is
 * reported in `unreadable`, never thrown.
 */
import { readdirSync, readFileSync } from "node:fs";
import type { Dirent } from "node:fs";
import { join } from "node:path";
import ts from "typescript";

export const COUNTED_LINE_LIMIT = 150;

export type FileCount = { file: string; counted: number };

/** One scan of a tree: every `.ts` file found, those over the limit, those unread. */
export type CountScan = { files: FileCount[]; over: FileCount[]; unreadable: string[] };

const PARSE_OPTIONS: ts.CreateSourceFileOptions = {
  languageVersion: ts.ScriptTarget.Latest,
  jsDocParsingMode: ts.JSDocParsingMode.ParseNone,
};

/**
 * Counted lines of one file text via TypeScript's parser: only physical lines
 * carrying non-whitespace token text are counted, so comments (including JSDoc)
 * are excluded while regexes, strings, templates, imports, types and braces
 * count, across LF, CRLF, CR, LS and PS line breaks.
 */
export function countedLines(text: string): number {
  const source = ts.createSourceFile("file.ts", text, PARSE_OPTIONS, false, ts.ScriptKind.TS);
  const lineStarts = source.getLineStarts();
  const counted = new Set<number>();
  const stack: ts.Node[] = [source];
  while (stack.length > 0) {
    const node = stack.pop()!;
    const children = node.getChildren(source);
    if (children.length > 0) {
      for (let i = children.length - 1; i >= 0; i -= 1) {
        const child = children[i];
        if (child) stack.push(child);
      }
      continue;
    }
    if (node.kind === ts.SyntaxKind.SyntaxList || node.kind === ts.SyntaxKind.EndOfFileToken) continue;
    const start = node.getStart(source);
    const end = node.end;
    if (end <= start) continue;
    const first = source.getLineAndCharacterOfPosition(start).line;
    const last = source.getLineAndCharacterOfPosition(end - 1).line;
    if (first === last) {
      counted.add(first);
      continue;
    }
    for (let line = first; line <= last; line += 1) {
      const from = line === first ? start : (lineStarts[line] ?? start);
      const to = line === last ? end : (lineStarts[line + 1] ?? end);
      if (text.slice(from, to).trim() !== "") counted.add(line);
    }
  }
  return counted.size;
}

function walk(dir: string, into: FileCount[], unreadable: string[]): void {
  let entries: Dirent[];
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    unreadable.push(dir);
    return;
  }
  for (const entry of entries) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(path, into, unreadable);
      continue;
    }
    if (!entry.isFile() || !entry.name.endsWith(".ts")) continue;
    try {
      into.push({ file: path, counted: countedLines(readFileSync(path, "utf8")) });
    } catch {
      unreadable.push(path);
    }
  }
}

/** Scan every `.ts` file of the given roots. Order is code-point order on the path. */
export function scanRoots(roots: string[]): CountScan {
  const files: FileCount[] = [];
  const unreadable: string[] = [];
  for (const root of roots) walk(root, files, unreadable);
  files.sort((left, right) => (left.file < right.file ? -1 : left.file > right.file ? 1 : 0));
  unreadable.sort();
  return { files, over: files.filter((entry) => entry.counted > COUNTED_LINE_LIMIT), unreadable };
}

/** The two trees the limit binds: `src/refstd/` and its tests. */
export function refstdRoots(projectRoot: string): string[] {
  return [join(projectRoot, "src", "refstd"), join(projectRoot, "tests", "refstd")];
}

export function scanRefstd(projectRoot: string): CountScan {
  return scanRoots(refstdRoots(projectRoot));
}

/** A scan passes when no file is over the limit and every root was readable. */
export function scanOk(scan: CountScan): boolean {
  return scan.over.length === 0 && scan.unreadable.length === 0;
}
