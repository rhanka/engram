import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  COUNTED_LINE_LIMIT,
  countedLines,
  refstdRoots,
  scanOk,
  scanRefstd,
  scanRoots,
} from "../../src/refstd/line-count.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const PROJECT = join(HERE, "..", "..");
const FIXTURES = join(PROJECT, "tests", "fixtures", "refstd", "line-count");

function counted(file: string): number {
  return countedLines(readFileSync(join(FIXTURES, file), "utf8"));
}

describe("counted line", () => {
  it("bounds a file at 150 counted lines", () => {
    expect(COUNTED_LINE_LIMIT).toBe(150);
    expect(counted("at-limit.ts")).toBe(150);
    expect(counted("over-limit.ts")).toBe(151);
  });

  it("counts no blank and no wholly comment line", () => {
    expect(counted("comments-only.ts")).toBe(0);
    expect(counted("mixed.ts")).toBe(4);
    expect(countedLines("")).toBe(0);
    expect(countedLines("\n  \n\t\n")).toBe(0);
  });

  it("counts code that carries a comment", () => {
    expect(countedLines('const a = "//";\n')).toBe(1);
    expect(countedLines("a; /* b */\n")).toBe(1);
    expect(countedLines("a;\n/* b\nc */\nd;\n")).toBe(2);
  });

  it("does not let a string open a comment", () => {
    expect(countedLines('const open = "/*";\nconst after = 1;\n')).toBe(2);
  });

  it("r1_regex_slash_star_does_not_open_block_comment", () => {
    const body = Array.from({ length: 150 }, (_, i) => `const v${i} = ${i};`).join("\n");
    expect(countedLines(`const re = /[/*]/;\n${body}\n`)).toBe(151);
    expect(countedLines("const x = a / b /* c\nd */ / e;\nconst y = 1;\n")).toBe(3);
  });

  it("r1_counts_imports_types_and_standalone_braces", () => {
    expect(countedLines('import { a } from "./a.js";\nimport type { B } from "./b.js";\n')).toBe(2);
    expect(countedLines("type T = number;\ninterface I {\n  x: T;\n}\n")).toBe(4);
    expect(countedLines("{\n}\n")).toBe(2);
    expect(countedLines("function f() {\n  return 1;\n}\n")).toBe(3);
  });

  it("r1_counts_cr_and_unicode_line_separators", () => {
    expect(countedLines("const a = 1;\rconst b = 2;")).toBe(2);
    expect(countedLines("// note\rconst a = 1;")).toBe(1);
    expect(countedLines("const a = 1;\u2028const b = 2;\u2029const c = 3;")).toBe(3);
    expect(countedLines("// note\u2028const a = 1;\u2029// tail\u2029const b = 2;")).toBe(2);
  });
});

describe("the refstd tree", () => {
  it("scans src/refstd and its tests, nothing else", () => {
    expect(refstdRoots(PROJECT)).toEqual([join(PROJECT, "src", "refstd"), join(PROJECT, "tests", "refstd")]);
  });

  it("fails a tree holding a 151-counted-line file", () => {
    const scan = scanRoots([FIXTURES]);
    expect(scanOk(scan)).toBe(false);
    expect(scan.over.map((entry) => entry.counted)).toEqual([151]);
    expect(scan.over[0]?.file.endsWith(join("line-count", "over-limit.ts"))).toBe(true);
  });

  it("reports a root it cannot read", () => {
    const scan = scanRoots([join(PROJECT, "src", "no-such-refstd")]);
    expect(scan.unreadable).toHaveLength(1);
    expect(scanOk(scan)).toBe(false);
  });

  it("passes when every file stays within the limit", () => {
    const scan = scanRefstd(PROJECT);
    expect(scan.unreadable).toEqual([]);
    expect(scan.over).toEqual([]);
    expect(scanOk(scan)).toBe(true);
    const files = scan.files.map((entry) => entry.file);
    expect(files.some((file) => file.endsWith(join("src", "refstd", "line-count.ts")))).toBe(true);
    expect(files.some((file) => file.endsWith(join("tests", "refstd", "line-count.test.ts")))).toBe(true);
    expect(files.some((file) => file.includes("fixtures"))).toBe(false);
  });
});
