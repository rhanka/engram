import { resolve } from "node:path";
import { expect, it } from "vitest";
import { resolveOutDir } from "../scripts/build-bundles.mjs";

const cwd = process.cwd();

it("resolves the default bundle cleanup directory", () => {
  expect(resolveOutDir([], cwd)).toBe(resolve(cwd, "dist"));
});

it.each([
  ["--out-dir", "scratch"],
  ["-d", "scratch"],
  ["--out-dir=scratch"],
  ["-d=scratch"],
])("selects only the alternate cleanup directory for %j %j", (...args) => {
  expect(resolveOutDir(args, cwd)).toBe(resolve(cwd, "scratch"));
});

it("preserves an absolute output path", () => {
  const output = resolve(cwd, "scratch", "bundles");
  expect(resolveOutDir(["--out-dir", output], cwd)).toBe(output);
});

it("ignores output flags after the end of options", () => {
  expect(resolveOutDir(["--", "--out-dir", "scratch"], cwd)).toBe(resolve(cwd, "dist"));
});

it("matches tsup's short alias precedence", () => {
  expect(resolveOutDir(["-d", "scratch", "--out-dir", "dist"], cwd)).toBe(resolve(cwd, "scratch"));
});

it("rejects a missing output value before selecting a cleanup directory", () => {
  expect(() => resolveOutDir(["--out-dir", "--watch"], cwd)).toThrow("Expected a single directory");
});
