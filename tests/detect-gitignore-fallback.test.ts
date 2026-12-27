import { migrateLegacyState } from "../src/migrate-state.js";
/** Detection falls back to .gitignore and skips sibling worktrees. */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { detect } from "../src/detect.js";

describe("detect .gitignore fallback", () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = join(tmpdir(), `graphify-detect-gitignore-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
    mkdirSync(tmpDir, { recursive: true });
  });

  afterEach(() => {
    rmSync(tmpDir, { recursive: true, force: true });
  });

  it("honors .gitignore when no .engramignore exists", () => {
    // Mark this as a repo root so loadGraphifyignore walks stop here
    mkdirSync(join(tmpDir, ".git"));
    writeFileSync(join(tmpDir, ".gitignore"), "vendor/\n*.generated.py\n");
    mkdirSync(join(tmpDir, "vendor"));
    writeFileSync(join(tmpDir, "vendor", "lib.py"), "x = 1");
    writeFileSync(join(tmpDir, "main.py"), "print('hi')");
    writeFileSync(join(tmpDir, "schema.generated.py"), "x = 1");

    const result = detect(tmpDir);
    const code = result.files.code;

    expect(code.some((f) => f.endsWith("main.py"))).toBe(true);
    expect(code.some((f) => f.includes("vendor"))).toBe(false);
    expect(code.some((f) => f.includes("generated"))).toBe(false);
  });

  it("requires conversion of ignore rules and gives the converted rules precedence", () => {
    mkdirSync(join(tmpDir, ".git"));
    // .gitignore would exclude main.py; .graphifyignore excludes only other.py
    writeFileSync(join(tmpDir, ".gitignore"), "main.py\n");
    writeFileSync(join(tmpDir, ".graphifyignore"), "other.py\n");
    writeFileSync(join(tmpDir, "main.py"), "x = 1");
    writeFileSync(join(tmpDir, "other.py"), "x = 2");
    expect(() => detect(tmpDir)).toThrow(/engram migrate-state/);
    migrateLegacyState({ root: tmpDir, apply: true });

    const result = detect(tmpDir);
    const code = result.files.code;

    // The converted ignore file takes precedence over .gitignore.
    expect(code.some((f) => f.endsWith("main.py"))).toBe(true);
    expect(code.some((f) => f.endsWith("other.py"))).toBe(false);
  });

  it("does nothing extra when neither ignore file exists", () => {
    mkdirSync(join(tmpDir, ".git"));
    writeFileSync(join(tmpDir, "main.py"), "x = 1");
    writeFileSync(join(tmpDir, "other.py"), "x = 2");

    const result = detect(tmpDir);

    expect(result.files.code).toHaveLength(2);
    expect(result.engramignore_patterns).toBe(0);
  });

  it("requires conversion of empty ignore rules and preserves their precedence", () => {
    // User intent: empty .graphifyignore explicitly disables fallback.
    mkdirSync(join(tmpDir, ".git"));
    writeFileSync(join(tmpDir, ".graphifyignore"), "");
    writeFileSync(join(tmpDir, ".gitignore"), "main.py\n");
    writeFileSync(join(tmpDir, "main.py"), "x = 1");

    expect(() => detect(tmpDir)).toThrow(/engram migrate-state/);
    migrateLegacyState({ root: tmpDir, apply: true });
    const result = detect(tmpDir);

    expect(result.files.code.some((f) => f.endsWith("main.py"))).toBe(true);
    expect(result.engramignore_patterns).toBe(0);
  });

  it("names the directory where an ancestor ignore file can be migrated", () => {
    mkdirSync(join(tmpDir, ".git"));
    const child = join(tmpDir, "subdir");
    mkdirSync(child);
    writeFileSync(join(tmpDir, ".graphifyignore"), "ignored.ts\n");
    expect(() => detect(child)).toThrow(expect.objectContaining({
      message: expect.stringContaining(`Run engram migrate-state from ${tmpDir}`),
    }));
  });

  it("skips files under .worktrees/", () => {
    mkdirSync(join(tmpDir, ".worktrees", "feature-branch"), { recursive: true });
    writeFileSync(join(tmpDir, ".worktrees", "feature-branch", "main.py"), "x = 1");
    writeFileSync(join(tmpDir, "app.py"), "y = 2");

    const result = detect(tmpDir);
    const code = result.files.code;

    expect(code.some((f) => f.endsWith("app.py"))).toBe(true);
    expect(code.some((f) => f.includes(".worktrees"))).toBe(false);
  });
});
