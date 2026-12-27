import { execFileSync } from "node:child_process";
import {
  existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync,
  statSync, symlinkSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";

import { migrateLegacyState, legacyMigrationToText } from "../src/migrate-state.js";

const roots: string[] = [];
function project() {
  const root = mkdtempSync(join(tmpdir(), "engram-convert-"));
  roots.push(root);
  return root;
}

function put(root: string, path: string, content: string, mode?: number) {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), content, { mode });
}

const read = (root: string, path: string) => readFileSync(join(root, path), "utf8");
const json = (root: string, path: string) => JSON.parse(read(root, path));
const git = (root: string, ...args: string[]) => execFileSync("git", ["-C", root, ...args], { encoding: "utf8" }).trim();

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

it("does nothing on a new project", () => {
  const root = project();
  put(root, ".engram/graph.json", '{"schema":"engram_graph_v1"}');
  expect(migrateLegacyState({ root, apply: true }).changes).toEqual([]);
  expect(readdirSync(root)).toEqual([".engram"]);
});

it("plans by default, converts legacy state, backs it up, and applies only once", () => {
  const root = project();
  const original = '{"schema":"graphify_graph_v1","graphify_source_url":"https://example.test","label":"graphify"}';
  put(root, ".graphify/graph.json", original);
  put(root, ".graphify/.graphify_cache.json", "{}");
  put(root, ".graphify/providers.json", '{"providers":{}}');
  put(root, ".graphify/config.yml", "output: .graphify/images\n");
  put(root, ".graphifyignore", "*.log\n");
  put(root, "graphify.yaml", "state_dir: .graphify\n");
  put(root, ".graphify_runtime.json", "{}");

  expect(legacyMigrationToText(migrateLegacyState({ root }))).toContain(".graphify -> .engram");
  expect(existsSync(join(root, ".engram"))).toBe(false);
  const result = migrateLegacyState({ root, apply: true });
  expect(json(root, ".engram/graph.json")).toEqual({
    schema: "engram_graph_v1", engram_source_url: "https://example.test", label: "graphify",
  });
  expect(read(root, ".engram/config.yml")).toBe("output: .engram/images\n");
  expect(read(root, "engram.yaml")).toBe("state_dir: .engram\n");
  expect(read(root, ".engramignore")).toBe("*.log\n");
  for (const file of [".engram/.engram_cache.json", ".engram/providers.json", ".engram_runtime.json"]) {
    expect(existsSync(join(root, file))).toBe(true);
  }
  expect(read(result.backups[0]!, "originals/.graphify/graph.json")).toBe(original);
  expect(result.backups[0]).toMatch(/\d{4}-\d{2}-\d{2}/);
  expect(existsSync(join(root, ".graphify"))).toBe(false);
  expect(migrateLegacyState({ root, apply: true }).changes).toEqual([]);
});

it("converts old output and updates mixed installations without touching unrelated settings", () => {
  const root = project();
  git(root, "init", "-q");
  git(root, "config", "--local", "merge.graphify-json.driver", "graphify merge-driver %O %A %B");
  put(root, "graphify-out/graph.json", "{}");
  put(root, ".gitattributes", "src/** text\ngraphify-out/graph.json merge=graphify-json\n");
  put(root, ".git/hooks/post-merge", "#!/bin/sh\necho custom\n# graphify-post-merge-hook-start\ngraphify hook-rebuild\n# graphify-post-merge-hook-end\n", 0o755);
  put(root, "AGENTS.md", "# Project\n\n## graphify\nRun `$graphify`.\n\n## Other\nMention graphify.\n");
  put(root, ".cursor/rules/graphify.mdc", "Run `graphify query`.\n");
  put(root, ".gemini/settings.json", JSON.stringify({ mcpServers: {
    graphify: { command: "graphify", args: ["serve", ".graphify/graph.json"] },
    other: { command: "custom", args: ["graphify"] },
  } }));

  migrateLegacyState({ root, apply: true });
  expect(read(root, ".engram/graph.json")).toBe("{}");
  expect(read(root, ".gitattributes")).toBe("src/** text\n.engram/graph.json merge=engram-json\n");
  expect(git(root, "config", "--local", "--get", "merge.engram-json.driver")).toBe("engram merge-driver %O %A %B");
  expect(read(root, ".git/hooks/post-merge")).toContain("echo custom\n# engram-post-merge");
  expect(read(root, ".git/hooks/post-merge")).toContain("engram hook-rebuild");
  expect(statSync(join(root, ".git/hooks/post-merge")).mode & 0o111).toBeTruthy();
  expect(read(root, "AGENTS.md")).toContain("## engram\nRun `$engram`.\n\n## Other\nMention graphify.");
  expect(read(root, ".cursor/rules/engram.mdc")).toContain("engram query");
  expect(json(root, ".gemini/settings.json").mcpServers).toEqual({
    engram: { command: "engram", args: ["serve", ".engram/graph.json"] },
    other: { command: "custom", args: ["graphify"] },
  });
});

it("preflights collisions across all requested roots and JSON keys", () => {
  const root = project();
  const userDirectory = project();
  put(root, "graphify.yaml", "original");
  put(userDirectory, ".graphify/providers.json", "{}");
  put(userDirectory, ".engram/providers.json", "{}");
  expect(() => migrateLegacyState({ root, userDirectory, apply: true })).toThrow(/collision.*\.engram/i);
  expect(readdirSync(root)).toEqual(["graphify.yaml"]);
  expect(readdirSync(userDirectory)).toEqual([".engram", ".graphify"]);
  put(root, ".graphify/graph.json", '{"graphify_source_url":"old","engram_source_url":"new"}');
  expect(() => migrateLegacyState({ root, apply: true })).toThrow(/collision.*engram_source_url/i);
  expect(readdirSync(root)).toEqual([".graphify", "graphify.yaml"]);
});

it("resumes after the original was moved to its dated backup", () => {
  const root = project();
  put(root, "graphify.yaml", "state_dir: .graphify\n");
  // Interrupt precisely after the original is moved, before the replacement is published.
  const fs = require("node:fs") as typeof import("node:fs");
  const originalRename = renameSync;
  const spy = vi.spyOn(fs, "renameSync").mockImplementation((from, to) => {
    originalRename(from, to);
    if (String(to).endsWith("/originals/graphify.yaml")) throw new Error("interrupted");
  });
  try {
    expect(() => migrateLegacyState({ root, apply: true })).toThrow("interrupted");
  } finally {
    spy.mockRestore();
  }
  expect(existsSync(join(root, "engram.yaml"))).toBe(false);
  const result = migrateLegacyState({ root, apply: true });
  expect(read(root, "engram.yaml")).toBe("state_dir: .engram\n");
  expect(read(result.backups[0]!, "originals/graphify.yaml")).toBe("state_dir: .graphify\n");
});

it("reports symlinks, shell and environment references, remote storage and protected artifacts", () => {
  const root = project();
  const outside = project();
  put(outside, "graph.json", "{}");
  symlinkSync(outside, join(root, ".graphify_working"), "dir");
  put(root, ".env", "GRAPHIFY_STORE=neo4j\nGRAPHIFY_NEO4J_PASSWORD=secret\n");
  put(root, "scripts/example.sh", "#!/bin/sh\ngraphify query\n");
  put(root, ".engram/signed.json", '{"schema":"graphify_graph_v1","signature":"example"}');
  put(root, ".engram/pinned.json", '{"schema":"graphify_graph_v1"}');
  put(root, ".engram/pinned.json.sha256", "example");
  const plan = legacyMigrationToText(migrateLegacyState({ root, apply: true, env: { GRAPHIFY_STORE: "neo4j" } }));
  for (const expected of ["symlink", "scripts/example.sh", "GRAPHIFY_NEO4J_PASSWORD", "Neo4j", "Postgres", "Spanner", "signed.json", "pinned.json"]) {
    expect(plan).toContain(expected);
  }
  expect(plan).not.toContain("secret");
  expect(read(outside, "graph.json")).toBe("{}");
  expect(json(root, ".engram/signed.json").schema).toBe("graphify_graph_v1");
  expect(json(root, ".engram/pinned.json").schema).toBe("graphify_graph_v1");
});

it("only converts home data when a user directory is explicitly selected", () => {
  const root = project();
  const userDirectory = project();
  put(userDirectory, ".graphify/repos/acme/graph.json", "{}");
  put(userDirectory, ".config/git/hooks/post-commit", "#!/bin/sh\n# graphify-hook-start\ngraphify hook-rebuild\n# graphify-hook-end\n", 0o755);
  migrateLegacyState({ root, apply: true });
  expect(existsSync(join(userDirectory, ".graphify"))).toBe(true);
  expect(read(userDirectory, ".config/git/hooks/post-commit")).toContain("graphify hook-rebuild");
  migrateLegacyState({ root, userDirectory, apply: true });
  expect(read(userDirectory, ".engram/repos/acme/graph.json")).toBe("{}");
  expect(read(userDirectory, ".config/git/hooks/post-commit")).toContain("engram hook-rebuild");
});

it("makes legacy project-config defaults explicit in the converted config", () => {
  const root = project();
  put(root, "graphify.yml", "profile:\n  path: profile.yaml\n");
  migrateLegacyState({ root, apply: true });
  expect(read(root, "engram.yml")).toContain("state_dir: .engram");
  expect(read(root, "engram.yml")).toContain("output_dir: .engram/image-dataprep/batch");
  expect(migrateLegacyState({ root, apply: true }).changes).toEqual([]);
});

it("does not merge two sources for the same target, even when their contents differ", () => {
  const root = project();
  put(root, ".graphify/graph.json", "{}");
  put(root, "graphify-out/report.md", "report");
  expect(() => migrateLegacyState({ root, apply: true })).toThrow(/collision.*\.engram/i);
  expect(readdirSync(root)).toEqual([".graphify", "graphify-out"]);
});

it("preserves pinned bytes and shell contents when moving a legacy state tree", () => {
  const root = project();
  const artifact = '{"schema":"graphify_graph_v1","counter":9007199254740993123}';
  const script = "#!/bin/sh\ngraphify query\n";
  put(root, ".graphify/pinned.json", artifact);
  put(root, ".graphify/pins.json", JSON.stringify({ artifacts: [{ path: "pinned.json", sha256: "a".repeat(64) }] }));
  put(root, ".graphify/run", script);
  put(root, ".graphify/graph.json", artifact);
  const plan = migrateLegacyState({ root, apply: true });
  expect(read(root, ".engram/pinned.json")).toBe(artifact);
  expect(read(root, ".engram/run")).toBe(script);
  expect(read(root, ".engram/graph.json")).toBe(artifact.replace("graphify", "engram"));
  expect(plan.reports).toEqual(expect.arrayContaining([expect.stringContaining("pinned.json"), expect.stringContaining("shell script")]));
});

it("refuses a destination symlink and reports a Git hook path outside the project", () => {
  const root = project();
  const outside = project();
  put(root, "graphify.yaml", "state_dir: .graphify\n");
  put(outside, "engram.yaml", "untouched");
  symlinkSync(join(outside, "engram.yaml"), join(root, "engram.yaml"));
  expect(() => migrateLegacyState({ root, apply: true })).toThrow(/collision.*engram.yaml/i);
  expect(read(outside, "engram.yaml")).toBe("untouched");
  rmSync(join(root, "engram.yaml"));
  git(root, "init", "-q");
  git(root, "config", "--local", "core.hooksPath", outside);
  put(outside, "post-commit", "# graphify-hook-start\ngraphify hook-rebuild\n# graphify-hook-end\n");
  const plan = migrateLegacyState({ root, apply: true });
  expect(plan.reports.join("\n")).toContain("custom Git hooks path outside the project");
  expect(read(outside, "post-commit")).toContain("graphify hook-rebuild");
});
