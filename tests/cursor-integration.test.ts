import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { afterEach, describe, expect, it } from "vitest";

import { cursorInstall, cursorUninstall } from "../src/cli.js";

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("Cursor integration contract", () => {
  it("writes a project-scoped Cursor rule", () => {
    const dir = mkdtempSync(join(tmpdir(), "engram-cursor-"));
    tempDirs.push(dir);

    cursorInstall(dir);

    const rule = readFileSync(join(dir, ".cursor", "rules", "engram.mdc"), "utf-8");
    expect(rule).toContain("alwaysApply: true");
    expect(rule).toContain(".engram/GRAPH_REPORT.md");
    expect(rule).toContain("run `engram hook-rebuild` once using the installed CLI");
    expect(rule).toContain("keep the memory limits set by the operator");
  });

  it("is idempotent and does not overwrite an existing rule", () => {
    const dir = mkdtempSync(join(tmpdir(), "engram-cursor-idem-"));
    tempDirs.push(dir);

    cursorInstall(dir);
    const rulePath = join(dir, ".cursor", "rules", "engram.mdc");
    const original = readFileSync(rulePath, "utf-8");

    cursorInstall(dir);

    expect(readFileSync(rulePath, "utf-8")).toBe(original);
  });

  it("removes the Cursor rule on uninstall", () => {
    const dir = mkdtempSync(join(tmpdir(), "engram-cursor-uninstall-"));
    tempDirs.push(dir);

    cursorInstall(dir);
    cursorUninstall(dir);

    expect(existsSync(join(dir, ".cursor", "rules", "engram.mdc"))).toBe(false);
  });

  it("is a no-op when the Cursor rule is absent", () => {
    const dir = mkdtempSync(join(tmpdir(), "engram-cursor-noop-"));
    tempDirs.push(dir);

    expect(() => cursorUninstall(dir)).not.toThrow();
  });
});
