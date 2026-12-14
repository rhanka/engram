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

export const COUNTED_LINE_LIMIT = 150;

export type FileCount = { file: string; counted: number };

/** One scan of a tree: every `.ts` file found, those over the limit, those unread. */
export type CountScan = { files: FileCount[]; over: FileCount[]; unreadable: string[] };

/**
 * Counted lines of one file text. Comment state crosses physical lines: a
 * block comment opened on one line hides the lines it spans, delimiters
 * included. A string literal is never a comment, and its delimiters never open
 * one.
 */
export function countedLines(text: string): number {
  let counted = 0;
  let inBlockComment = false;
  let quote: '"' | "'" | "`" | null = null;
  for (const line of text.split(/\r?\n/)) {
    let code = false;
    let index = 0;
    while (index < line.length) {
      const char = line.charAt(index);
      const next = line.charAt(index + 1);
      if (inBlockComment) {
        if (char === "*" && next === "/") {
          inBlockComment = false;
          index += 2;
        } else {
          index += 1;
        }
        continue;
      }
      if (quote !== null) {
        if (char.trim() !== "") code = true;
        if (char === "\\") {
          index += 2;
          continue;
        }
        if (char === quote) quote = null;
        index += 1;
        continue;
      }
      if (char === "/" && next === "/") break;
      if (char === "/" && next === "*") {
        inBlockComment = true;
        index += 2;
        continue;
      }
      if (char === '"' || char === "'" || char === "`") {
        quote = char;
        code = true;
        index += 1;
        continue;
      }
      if (char.trim() !== "") code = true;
      index += 1;
    }
    // A single-quoted or double-quoted literal ends with its line; a template
    // may keep its state across lines.
    if (quote !== null && quote !== "`") quote = null;
    if (code) counted += 1;
  }
  return counted;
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
