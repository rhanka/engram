import { execFileSync, spawnSync } from "node:child_process";
import {
  chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync,
  statSync, symlinkSync, writeFileSync,
} from "node:fs";
import os, { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Command } from "commander";
import ts from "typescript";
import { afterEach, expect, it, vi } from "vitest";

import { registerLegacyStateCommand } from "../src/legacy-state-cli.js";
import { migrateLegacyState, legacyMigrationToText } from "../src/migrate-state.js";

const fixture = (file: string) => readFileSync(new URL(`./fixtures/legacy-state/${file}`, import.meta.url), "utf8");

const roots: string[] = [];
function project() {
  const root = mkdtempSync(join(realpathSync(tmpdir()), "engram-convert-"));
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
  for (const root of roots.splice(0)) {
    for (const parent of readdirSync(root)) {
      const path = join(root, parent, "readonly");
      if (existsSync(path)) chmodSync(path, 0o755);
    }
    rmSync(root, { recursive: true, force: true });
  }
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
  put(root, ".git/hooks/post-merge", "#!/bin/sh\necho custom\n" + fixture("post-merge.txt"), 0o755);
  put(root, "AGENTS.md", "# Project\n\n" + fixture("agents.md") + "\n## Other\nMention graphify.\n");
  put(root, ".cursor/rules/graphify.mdc", fixture("cursor.mdc"));
  put(root, ".gemini/settings.json", JSON.stringify({ mcpServers: {
    graphify: { command: "graphify", args: ["serve", ".graphify/graph.json"], trust: false, description: "graphify knowledge graph MCP server" },
    other: { command: "custom", args: ["graphify"] },
  } }));

  migrateLegacyState({ root, apply: true });
  expect(read(root, ".engram/graph.json")).toBe("{}");
  expect(read(root, ".gitattributes")).toBe("src/** text\n.engram/graph.json merge=engram-json\n");
  expect(git(root, "config", "--local", "--get", "merge.engram-json.driver")).toBe("engram merge-driver %O %A %B");
  expect(read(root, ".git/hooks/post-merge")).toContain("echo custom\n# engram-post-merge");
  expect(read(root, ".git/hooks/post-merge")).toContain('command -v engram');
  expect(read(root, ".git/hooks/post-merge")).toContain('GRAPHIFY_CMD="engram"');
  expect(read(root, ".git/hooks/post-merge")).toContain("$GRAPHIFY_CMD hook-rebuild");
  expect(read(root, ".git/hooks/post-merge")).toContain("export GRAPHIFY_CHANGED");
  expect(statSync(join(root, ".git/hooks/post-merge")).mode & 0o111).toBeTruthy();
  expect(read(root, "AGENTS.md")).toContain("## engram\n");
  expect(read(root, "AGENTS.md")).toContain("$engram");
  expect(read(root, "AGENTS.md")).toContain("## Other\nMention graphify.");
  expect(read(root, ".cursor/rules/engram.mdc")).toContain("engram query");
  expect(json(root, ".gemini/settings.json").mcpServers).toEqual({
    engram: { command: "engram", args: ["serve", ".engram/graph.json"], trust: false, description: "engram knowledge graph MCP server" },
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
  put(userDirectory, ".config/git/hooks/post-commit", "#!/bin/sh\n" + fixture("post-commit.txt"), 0o755);
  migrateLegacyState({ root, apply: true });
  expect(existsSync(join(userDirectory, ".graphify"))).toBe(true);
  expect(read(userDirectory, ".config/git/hooks/post-commit")).toContain("command -v graphify");
  migrateLegacyState({ root, userDirectory, apply: true });
  expect(read(userDirectory, ".engram/repos/acme/graph.json")).toBe("{}");
  expect(read(userDirectory, ".config/git/hooks/post-commit")).toContain('GRAPHIFY_CMD="engram"');
  expect(read(userDirectory, ".config/git/hooks/post-commit")).toContain("$GRAPHIFY_CMD hook-rebuild");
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

it.each([".graphify/hooks", "graphify-out", ".engram-migration-preparing-other/hooks"])(
  "blocks an overlapping hooks path before writing (%s)", (hooks) => {
    const root = project();
    git(root, "init", "-q");
    const config = read(root, ".git/config") + `[core]\n\thooksPath = "${hooks}"\n`;
    put(root, ".git/config", config);
    put(root, ".graphify/graph.json", "{}");
    put(root, ".git/hooks/post-commit", "# graphify-hook-start\ngraphify hook-rebuild\n# graphify-hook-end\n");
    expect(() => migrateLegacyState({ root, apply: true })).toThrow(/hooksPath/i);
    expect(readdirSync(root)).toEqual([".git", ".graphify"]);
    expect(read(root, ".git/config")).toBe(config);
  },
);

it("preserves custom assistant entries and reports their locations", () => {
  const root = project();
  const inputs = {
    ".gemini/settings.json": '{"mcpServers":{"graphify":{"command":"my-graphify-wrapper","env":{"GRAPHIFY_CACHE_DIR":"token","ENGRAM_CACHE_DIR":"https://host/graphify"}}}}',
    ".codex/config.toml": '[mcp_servers.graphify]\ncommand = "graphify"\nargs = [\n "serve"\n]\n[mcp_servers.graphify.env]\nTOKEN = "graphify"\n',
    "AGENTS.md": '# Project\n\n```md\n## graphify\n# comment\n/graphify\n```\n',
    ".opencode/plugins/graphify.js": '// customized graphify plugin\n',
    ".claude/settings.json": '{"hooks":{"PreToolUse":[{"matcher":"Bash","hooks":[{"type":"command","command":"graphify hook-check --token graphify"}]}]}}',
  };
  for (const [path, data] of Object.entries(inputs)) put(root, path, data);
  const result = migrateLegacyState({ root, apply: true });
  expect(result.changes).toEqual([]);
  for (const [path, data] of Object.entries(inputs)) {
    expect(read(root, path)).toBe(data);
    expect(result.reports.join("\n")).toContain(path);
  }
  expect(result.reports.join("\n")).not.toContain("token");
});

it("scans siblings and assistant pin manifests, preserving bytes when coverage is uncertain", () => {
  const root = project();
  const artifact = '{"schema":"graphify_graph_v1"}';
  put(root, ".graphify/graph.json", artifact);
  put(root, ".claude/SHA256SUMS.txt", "a".repeat(64) + "  ../.graphify/graph.json\n");
  symlinkSync("missing", join(root, ".claude/00-link"));
  const result = migrateLegacyState({ root, apply: true });
  expect(read(root, ".engram/graph.json")).toBe(artifact);
  expect(result.reports.join("\n")).toMatch(/uncertain/i);
  expect(result.reports.join("\n")).toMatch(/graph\.json.*pinned/i);
});

it("reports only exact known variable identifiers in declarations and shell expansions", () => {
  const root = project();
  put(root, ".engram/.env", "GRAPHIFY_STORE=GRAPHIFY_NEO4J_PASSWORD\nGRAPHIFY_LAYOUT_CUSTOM=private\nOTHER=GRAPHIFY_SPANNER_DATABASE\n");
  put(root, ".engram/manual.sh", '#!/bin/sh\necho "$GRAPHIFY_LAYOUT" GRAPHIFY_POSTGRES_URL\n');
  const { reports } = migrateLegacyState({ root, env: { NOT_GRAPHIFY_STORE: "secret", GRAPHIFY_GATE: "secret" } });
  const output = reports.join("\n");
  for (const name of ["GRAPHIFY_STORE", "GRAPHIFY_LAYOUT", "GRAPHIFY_GATE", ".engram/.env", ".engram/manual.sh"]) {
    expect(output).toContain(name);
  }
  for (const name of ["GRAPHIFY_NEO4J_PASSWORD", "GRAPHIFY_SPANNER_DATABASE", "GRAPHIFY_POSTGRES_URL", "GRAPHIFY_LAYOUT_CUSTOM", "secret"]) {
    expect(output).not.toContain(name);
  }
});

it("converts working directories and known path arrays without rewriting arbitrary JSON values", () => {
  const root = project();
  put(root, ".graphify_cache/graph.json", '{"paths":[".graphify/x"],"token":"graphify_graph_v1","url":"graphify://report"}');
  migrateLegacyState({ root, apply: true });
  expect(json(root, ".engram_cache/graph.json")).toEqual({
    paths: [".engram/x"], token: "graphify_graph_v1", url: "graphify://report",
  });
});

it("copies invalid UTF-8 and duplicate JSON keys unchanged", () => {
  const root = project();
  const damaged = Buffer.concat([Buffer.from('{"schema":"graphify_graph_v1","label":"'), Buffer.from([0xff]), Buffer.from('"}')]);
  put(root, ".graphify/duplicate.json", '{"label":"graphify","label":"custom"}');
  writeFileSync(join(root, ".graphify/graph.json"), damaged);
  const result = migrateLegacyState({ root, apply: true });
  expect(read(root, ".engram/duplicate.json")).toBe('{"label":"graphify","label":"custom"}');
  expect(readFileSync(join(root, ".engram/graph.json"))).toEqual(damaged);
  expect(result.reports.join("\n")).toMatch(/invalid UTF-8/i);
});

it("rejects a tampered pending journal and gives rollback instructions", () => {
  const root = project();
  put(root, "graphify.yaml", "state_dir: .graphify\n");
  const fs = require("node:fs") as typeof import("node:fs");
  const spy = vi.spyOn(fs, "renameSync").mockImplementation((from, to) => {
    if (String(to).endsWith("/originals/graphify.yaml")) throw new Error("interrupted");
    renameSync(from, to);
  });
  try {
    expect(() => migrateLegacyState({ root, apply: true })).toThrow(/interrupted[\s\S]*Rollback/);
  } finally {
    spy.mockRestore();
  }
  const journal = ".engram-migration-pending/plan.json";
  const changed = json(root, journal);
  changed.reports.push("injected");
  put(root, journal, JSON.stringify(changed));
  expect(() => migrateLegacyState({ root, apply: true })).toThrow(/journal/i);
  expect(read(root, "graphify.yaml")).toBe("state_dir: .graphify\n");
});

it("does not let a reused PID block recovery", () => {
  const root = project();
  put(root, "graphify.yaml", "state_dir: .graphify\n");
  const fs = require("node:fs") as typeof import("node:fs");
  const spy = vi.spyOn(fs, "renameSync").mockImplementation((from, to) => {
    if (String(to).endsWith("/originals/graphify.yaml")) throw new Error("interrupted");
    renameSync(from, to);
  });
  try {
    expect(() => migrateLegacyState({ root, apply: true })).toThrow("interrupted");
  } finally {
    spy.mockRestore();
  }
  const pending = ".engram-migration-pending";
  const owner = json(root, pending + "/claim-initial");
  put(root, pending + "/claim-initial", JSON.stringify({ ...owner, identity: "previous-boot:0" }));
  rmSync(join(root, pending, "released-" + owner.token));
  migrateLegacyState({ root, apply: true });
  expect(read(root, "engram.yaml")).toBe("state_dir: .engram\n");
});

function crashRunner() {
  const runtime = project();
  put(runtime, "package.json", '{"type":"module"}');
  for (const part of ["converter", "content", "names", "transaction"]) {
    const filename = `legacy-state-${part}`;
    const source = readFileSync(new URL(`../src/${filename}.ts`, import.meta.url), "utf8");
    const { outputText } = ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    });
    put(runtime, filename + ".js", outputText);
  }
  const runner = fileURLToPath(new URL("./fixtures/legacy-state/crash-runner.mjs", import.meta.url));
  return (root: string, step: number | "readonly" = 0, raceTarget?: string,
    platform?: "darwin" | "win32" | "linux-eio" | "win32-file-eio", raceKind?: "nonempty" | "file") =>
    spawnSync(process.execPath, [runner, join(runtime, "legacy-state-converter.js"), root, String(step),
      raceTarget ?? "", platform ?? "", raceKind ?? ""], { encoding: "utf8", env: { ...process.env, PATH: "" } });
}

function interruptedProject() {
  const root = project();
  put(root, ".graphify/graph.json", '{"schema":"graphify_graph_v1"}');
  put(root, "graphify.yaml", "state_dir: .graphify\n");
  return root;
}

it.each(["darwin", "win32"] as const)("applies with %s directory sync and process identity limitations", (platform) => {
  const run = crashRunner();
  const applied = run(interruptedProject(), 0, undefined, platform);
  expect(applied.stderr).toBe("");
  expect(applied.status).toBe(0);
  const { steps } = JSON.parse(applied.stdout) as { steps: string[] };
  const claimStep = steps.indexOf("linkSync") + 1;
  expect(claimStep).toBeGreaterThan(0);
  const root = interruptedProject();
  expect(run(root, claimStep, undefined, platform).signal).toBe("SIGKILL");
  const pending = ".engram-migration-pending";
  const claim = `${pending}/claim-initial`;
  const owner = json(root, claim);
  expect(owner.identity).toBeUndefined();
  put(root, claim, JSON.stringify({ ...owner, pid: process.pid }));
  const uncertain = run(root, 0, undefined, platform);
  expect(uncertain.stderr).toContain(`released-${owner.token}`);
  put(root, `${pending}/released-${owner.token}`, "");
  const resumed = run(root, 0, undefined, platform);
  expect(resumed.stderr).toBe("");
  expect(resumed.status).toBe(0);
  const { result } = JSON.parse(resumed.stdout);
  expect(read(root, ".engram/graph.json")).toBe('{"schema":"engram_graph_v1"}');
  expect(read(root, "engram.yaml")).toBe("state_dir: .engram\n");
  expect(read(result.backups[0], "originals/.graphify/graph.json")).toBe('{"schema":"graphify_graph_v1"}');
});

it("fails safely when directory fsync reports an I/O error", () => {
  const root = interruptedProject();
  const applied = crashRunner()(root, 0, undefined, "linux-eio");
  expect(applied.stderr).toMatch(/injected EIO[\s\S]*Rollback/);
  expect(readdirSync(root).sort()).toEqual([".graphify", "graphify.yaml"]);
});

it("still requires file fsync when directory fsync is unavailable", () => {
  const root = interruptedProject();
  const applied = crashRunner()(root, 0, undefined, "win32-file-eio");
  expect(applied.stderr).toMatch(/injected EIO[\s\S]*Rollback/);
  expect(readdirSync(root).sort()).toEqual([".graphify", "graphify.yaml"]);
});

it("inspects ordinary Git configuration and converts installed hooks with only Node on PATH", () => {
  const root = interruptedProject();
  git(root, "init", "-q");
  put(root, ".git/config", read(root, ".git/config") + '[core]\n\thooksPath = ".hooks with spaces" # comment\n');
  put(root, ".hooks with spaces/post-commit", "#!/bin/sh\n" + fixture("post-commit.txt"));
  const applied = crashRunner()(root);
  expect(applied.stderr).toBe("");
  expect(applied.status).toBe(0);
  expect(read(root, ".hooks with spaces/post-commit")).toContain("command -v engram");
});

it("stops before writing when Git configuration uses a continuation", () => {
  const root = interruptedProject();
  put(root, ".git/config", ['[core]', 'hooksPath = .graphify/\\', 'hooks'].join("\n"));
  expect(() => migrateLegacyState({ root, apply: true })).toThrow(/could not read Git configuration safely/);
  expect(readdirSync(root).sort()).toEqual([".git", ".graphify", "graphify.yaml"]);
});

it.each(["darwin", "win32"] as const)("rejects a case variant of a state directory as hooksPath on %s", (platform) => {
  const root = interruptedProject();
  put(root, ".git/config", "[core]\n  hooksPath = .GRAPHIFY/hooks\n");
  expect(crashRunner()(root, 0, undefined, platform).stderr).toMatch(/hooksPath overlaps a state or migration directory/);
  expect(readdirSync(root).sort()).toEqual([".git", ".graphify", "graphify.yaml"]);
});

it("recovers the same state and originals after SIGKILL at each write and switch boundary", () => {
  const run = crashRunner();
  const baseline = run(interruptedProject());
  expect(baseline.stderr).toBe("");
  const { steps } = JSON.parse(baseline.stdout) as { steps: string[] };
  expect(steps).toEqual(expect.arrayContaining([
    "mkdtempSync", "mkdirSync", "writeFileSync", "chmodSync", "fchmodSync", "fsyncSync", "renameSync", "linkSync", "unlinkSync",
  ]));
  function verify(root: string) {
    expect(read(root, ".engram/graph.json")).toBe('{"schema":"engram_graph_v1"}');
    expect(read(root, "engram.yaml")).toBe("state_dir: .engram\n");
    expect(existsSync(join(root, ".graphify"))).toBe(false);
    expect(existsSync(join(root, "graphify.yaml"))).toBe(false);
    const backups = readdirSync(root).filter((path) => path.startsWith(".engram-migration-backup-"));
    expect(backups).toHaveLength(1);
    expect(read(root, join(backups[0]!, "originals/.graphify/graph.json"))).toBe('{"schema":"graphify_graph_v1"}');
    expect(read(root, join(backups[0]!, "originals/graphify.yaml"))).toBe("state_dir: .graphify\n");
  }
  for (const [index, name] of steps.entries()) {
    const root = interruptedProject();
    const cut = run(root, index + 1);
    expect(cut.signal, `${index + 1}: ${name}\n${cut.stderr}`).toBe("SIGKILL");
    const resumed = migrateLegacyState({ root, apply: true });
    expect(resumed.dryRun).toBe(false);
    verify(root);
    expect(migrateLegacyState({ root }).changes).toEqual([]);
  }
}, 30_000);

it("refuses a directory created concurrently at publication and can resume after it is moved aside", () => {
  const root = interruptedProject();
  const target = join(root, ".engram");
  const race = crashRunner()(root, 0, target);
  expect(race.status).toBe(1);
  expect(race.stderr).toMatch(/collision.*\.engram[\s\S]*Rollback/i);
  expect(readdirSync(target)).toEqual([]);
  rmSync(target, { recursive: true });
  migrateLegacyState({ root, apply: true });
  expect(json(root, ".engram/graph.json").schema).toBe("engram_graph_v1");
});

it.each(["nonempty", "file"] as const)("preserves a concurrent %s destination created after the final check", (kind) => {
  const root = interruptedProject();
  const target = join(root, kind === "nonempty" ? ".engram" : "engram.yaml");
  const path = kind === "nonempty" ? join(target, "other-process") : target;
  const race = crashRunner()(root, 0, target, undefined, kind);
  expect(race.status).toBe(1);
  expect(race.stderr).toMatch(/collision[\s\S]*Rollback/i);
  expect(readFileSync(path, "utf8")).toBe("concurrent bytes");
  rmSync(target, { recursive: true });
  const result = migrateLegacyState({ root, apply: true });
  expect(json(root, ".engram/graph.json").schema).toBe("engram_graph_v1");
  expect(read(result.backups[0]!, "originals/graphify.yaml")).toBe("state_dir: .graphify\n");
});

it("uses the last ordinary core section and refuses included Git config before any write", () => {
  const root = project();
  git(root, "init", "-q");
  put(root, ".git/config", read(root, ".git/config") + '[core]\n\thooksPath = ".hooks" # comment\n');
  put(root, ".hooks/post-commit", "#!/bin/sh\n" + fixture("post-commit.txt"));
  put(root, ".git/hooks/post-commit", "#!/bin/sh\n" + fixture("post-commit.txt"));
  migrateLegacyState({ root, apply: true });
  expect(read(root, ".hooks/post-commit")).toContain("command -v engram");
  expect(read(root, ".git/hooks/post-commit")).toContain("command -v graphify");
  put(root, "graphify.yaml", "state_dir: .graphify\n");
  put(root, ".git/config", read(root, ".git/config") + '[include]\n\tpath = "private-reference"\n');
  const before = readdirSync(root);
  expect(() => migrateLegacyState({ root, apply: true })).toThrow(/included Git configuration/);
  expect(readdirSync(root)).toEqual(before);
});

it("preserves ambiguous merge drivers and recognizes whitespace in a destination section", () => {
  const root = project();
  git(root, "init", "-q");
  const base = read(root, ".git/config");
  const legacy = '[merge "graphify-json"]\n\tdriver = graphify merge-driver %O %A %B\n';
  const ambiguous = base + legacy + "\tdriver = custom-private\n";
  put(root, ".git/config", ambiguous);
  expect(migrateLegacyState({ root, apply: true }).reports.join("\n")).toMatch(/custom legacy merge driver/);
  expect(read(root, ".git/config")).toBe(ambiguous);
  put(root, ".git/config", base + legacy + '[merge   "engram-json"]\n\tdriver = engram merge-driver %O %A %B\n');
  expect(() => migrateLegacyState({ root, apply: true })).toThrow(/collision/i);
});

it("keeps local state YAML defaults local and preserves CRLF when adding root defaults", () => {
  const root = project();
  put(root, ".graphify/config.yaml", "profile:\r\n  path: .graphify/profile.yaml\r\n");
  put(root, "graphify.yaml", "profile:\r\n  path: profile.yaml\r\n");
  migrateLegacyState({ root, apply: true });
  expect(read(root, ".engram/config.yaml")).toBe("profile:\r\n  path: .engram/profile.yaml\r\n");
  const config = read(root, "engram.yaml");
  expect(config).toContain("  state_dir: .engram\r\n");
  expect(config).toContain("      output_dir: .engram/image-dataprep/batch\r\n");
  expect(config).not.toMatch(/\r\r\n|(?<!\r)\n/);
});

it("preserves a JSON pin map and its target as well as a sigstore sidecar", () => {
  const root = project();
  const artifact = '{"schema":"graphify_graph_v1"}';
  const manifest = JSON.stringify({ schema: "graphify_pins_v1", "pinned.json": "a".repeat(64) });
  put(root, ".graphify/bundle.json", manifest);
  put(root, ".graphify/pinned.json", artifact);
  put(root, ".graphify/also-pinned.json", artifact);
  put(root, ".graphify/also-pinned.json.sigstore.json", "{}");
  put(root, ".graphify/unpinned.json", artifact);
  migrateLegacyState({ root, apply: true });
  expect(read(root, ".engram/bundle.json")).toBe(manifest);
  expect(read(root, ".engram/pinned.json")).toBe(artifact);
  expect(read(root, ".engram/also-pinned.json")).toBe(artifact);
  expect(json(root, ".engram/unpinned.json").schema).toBe("engram_graph_v1");
});

it("converts exact assistant hooks and keeps unrelated entries in place", () => {
  const root = project();
  put(root, ".claude/settings.json", fixture("claude.json"));
  put(root, ".codex/hooks.json", JSON.stringify({ hooks: { PreToolUse: [
    { matcher: "Bash", hooks: [{ type: "command", command: "graphify hook-check" }] },
    { matcher: "Read", hooks: [{ type: "command", command: "graphify hook-check" }] },
  ] } }));
  const result = migrateLegacyState({ root, apply: true });
  const claude = json(root, ".claude/settings.json").hooks.PreToolUse;
  expect(claude.map((entry: { matcher: string }) => entry.matcher)).toEqual(["Bash", "Read|Glob"]);
  expect(claude.every((entry: { hooks: { command: string }[] }) => entry.hooks[0]?.command.includes("engram query"))).toBe(true);
  const codex = json(root, ".codex/hooks.json").hooks.PreToolUse;
  expect(codex[0].hooks[0].command).toBe("engram hook-check");
  expect(codex[1].hooks[0].command).toBe("graphify hook-check");
  expect(result.reports.join("\n")).toContain("hooks.PreToolUse[1]");
});

it("migrates a verified OpenCode plugin and keeps hand-authored MCP array or argv entries", () => {
  const root = project();
  put(root, ".opencode/plugins/graphify.js", fixture("opencode.txt"));
  put(root, ".opencode/opencode.json", JSON.stringify({
    plugin: [".opencode/plugins/graphify.js", "https://example.test/graphify"],
    mcp: { graphify: { type: "local", command: ["npx", "graphify", "serve"] } },
  }));
  const mcp = '{"mcpServers":{"graphify":{"command":"node","args":["graphify","serve"]}}}';
  put(root, ".mcp.json", mcp);
  migrateLegacyState({ root, apply: true });
  expect(read(root, ".opencode/plugins/engram.js")).toContain("export const EngramPlugin");
  expect(json(root, ".opencode/opencode.json")).toEqual({
    plugin: [".opencode/plugins/engram.js", "https://example.test/graphify"],
    mcp: { graphify: { type: "local", command: ["npx", "graphify", "serve"] } },
  });
  expect(read(root, ".mcp.json")).toBe(mcp);
});

it("refuses overlapping changes across project and user scopes", () => {
  const userDirectory = project();
  const root = join(userDirectory, ".graphify", "repos", "project");
  put(root, "graphify.yaml", "state_dir: .graphify\n");
  expect(() => migrateLegacyState({ root, userDirectory, apply: true })).toThrow(/overlapping/);
  expect(readdirSync(userDirectory)).toEqual([".graphify"]);
  expect(readdirSync(root)).toEqual(["graphify.yaml"]);
});

it("wires dry run, apply, user scope and JSON through the Commander command", async () => {
  const root = project();
  const userDirectory = project();
  put(root, "graphify.yaml", "state_dir: .graphify\n");
  put(userDirectory, ".graphify/graph.json", "{}");
  const command = (...options: string[]) => {
    const program = new Command().exitOverride().configureOutput({ writeErr: () => {} });
    registerLegacyStateCommand(program);
    return program.parseAsync(["migrate-state", "--root", root, ...options], { from: "user" });
  };
  const output = vi.spyOn(console, "log").mockImplementation(() => {});
  const home = vi.spyOn(os, "homedir").mockReturnValue(userDirectory);
  try {
    await expect(command("--apply", "--dry-run")).rejects.toThrow(/choose either/i);
    await expect(command("--force")).rejects.toThrow(/unknown option/i);
    await command("--json");
    const dryRun = JSON.parse(String(output.mock.lastCall?.[0]));
    expect(dryRun.dryRun).toBe(true);
    expect(dryRun.changes).toEqual([{ root, source: "graphify.yaml", target: "engram.yaml" }]);
    expect(existsSync(join(root, "engram.yaml"))).toBe(false);
    await command("--apply", "--user", "--json");
    const applied = JSON.parse(String(output.mock.lastCall?.[0]));
    expect(applied.dryRun).toBe(false);
    expect(applied.backups).toHaveLength(2);
    expect(existsSync(join(userDirectory, ".engram", "graph.json"))).toBe(true);
  } finally {
    home.mockRestore();
    output.mockRestore();
  }
});

it("cleans a failed preparation with a read-only staged directory", () => {
  const root = project();
  put(root, ".graphify/readonly/graph.json", "{}");
  chmodSync(join(root, ".graphify/readonly"), 0o555);
  const failed = crashRunner()(root, "readonly");
  expect(failed.status).toBe(1);
  expect(failed.stderr).toMatch(/injected failure after staging a read-only directory[\s\S]*Rollback/);
  expect(readdirSync(root)).toEqual([".graphify"]);
  expect(statSync(join(root, ".graphify/readonly")).mode & 0o777).toBe(0o555);
});

it("does not rewrite a pinned artifact on a second pass after moving its state tree", () => {
  const root = project();
  const artifact = '{"schema":"graphify_graph_v1"}';
  put(root, ".graphify/.graphify_pinned.json", artifact);
  put(root, ".graphify/graph.json", artifact);
  put(root, "checksums.txt", "a".repeat(64) + "  .graphify/.graphify_pinned.json\n");
  migrateLegacyState({ root, apply: true });
  expect(read(root, ".engram/.graphify_pinned.json")).toBe(artifact);
  expect(json(root, ".engram/graph.json").schema).toBe("engram_graph_v1");
  expect(migrateLegacyState({ root, apply: true }).changes).toEqual([]);
});

it("keeps scanning siblings after an unreadable entry and leaves moved data stable", () => {
  const root = project();
  const artifact = '{"schema":"graphify_graph_v1"}';
  put(root, "skills/00-unreadable", "unknown pin metadata", 0o000);
  put(root, "skills/pins.json", JSON.stringify({ ".graphify/pinned.json": "a".repeat(64) }));
  put(root, ".graphify/.graphify_cache.json", artifact);
  put(root, ".graphify/pinned.json", artifact);
  const result = migrateLegacyState({ root, apply: true });
  expect(result.reports.join("\n")).toMatch(/00-unreadable.*pin coverage uncertain/);
  expect(result.reports.join("\n")).toMatch(/pinned\.json.*digest-pinned/);
  expect(read(root, ".engram/.graphify_cache.json")).toBe(artifact);
  expect(migrateLegacyState({ root, apply: true }).changes).toEqual([]);
});

it("moves a known skill and version marker while reporting custom skill directories", () => {
  const root = project();
  put(root, ".kiro/skills/graphify/SKILL.md", fixture("kiro.md"));
  put(root, ".kiro/skills/graphify/.graphify_version", "0.18.0");
  put(root, ".aider/graphify/SKILL.md", "# Private graphify skill\n");
  put(root, ".copilot/skills/graphify", "unexpected file");
  const result = migrateLegacyState({ root, apply: true });
  expect(read(root, ".kiro/skills/engram/.engram_version")).toBe("0.18.0");
  expect(read(root, ".kiro/skills/engram/SKILL.md")).toContain("engram query");
  expect(read(root, ".aider/graphify/SKILL.md")).toBe("# Private graphify skill\n");
  expect(result.reports.join("\n")).toContain(".aider/graphify");
  expect(result.reports.join("\n")).toContain(".copilot/skills/graphify");
});

it("reports linked Git metadata and custom hook references without leaking values", () => {
  const root = project();
  git(root, "init", "-q");
  put(root, ".git/hooks/reference-transaction", 'GRAPHIFY_GATE=GRAPHIFY_NEO4J_PASSWORD\ngraphify query\n');
  put(root, ".git/hooks/post-commit", 'export GRAPHIFY_LAYOUT=private\ngraphify hook-rebuild --custom\n');
  const hooks = migrateLegacyState({ root, apply: true }).reports.join("\n");
  expect(hooks).toMatch(/reference-transaction.*GRAPHIFY_GATE/);
  expect(hooks).toMatch(/post-commit.*GRAPHIFY_LAYOUT/);
  expect(hooks).not.toMatch(/GRAPHIFY_NEO4J_PASSWORD|private/);
  expect(read(root, ".git/hooks/post-commit")).toContain("graphify hook-rebuild --custom");

  const linked = project();
  put(linked, ".git", "gitdir: ../missing-private-directory\n");
  const metadata = migrateLegacyState({ root: linked }).reports.join("\n");
  expect(metadata).toMatch(/\.git: linked Git metadata/);
  expect(metadata).not.toContain("missing-private-directory");
});

it.each(["staged", "original", "published"])("refuses resume when the %s bytes are modified", (kind) => {
  const root = project();
  put(root, "graphify.yaml", "state_dir: .graphify\n");
  put(root, "graphify.yml", "state_dir: .graphify\n");
  const fs = require("node:fs") as typeof import("node:fs");
  const spy = vi.spyOn(fs, "renameSync").mockImplementation((from, to) => {
    if (String(to).endsWith("/originals/graphify.yml")) throw new Error("interrupted");
    renameSync(from, to);
  });
  try {
    expect(() => migrateLegacyState({ root, apply: true })).toThrow("interrupted");
  } finally {
    spy.mockRestore();
  }
  const pending = ".engram-migration-pending";
  const path = kind === "staged" ? `${pending}/staged/engram.yml`
    : kind === "original" ? `${pending}/originals/graphify.yaml` : "engram.yaml";
  put(root, path, "unverified bytes");
  expect(() => migrateLegacyState({ root, apply: true })).toThrow(/verification failed/i);
  expect(read(root, path)).toBe("unverified bytes");
  expect(existsSync(join(root, "engram.yml"))).toBe(false);
});

it("checks an active owner before preparing changes in a different scope", () => {
  const root = project();
  const userDirectory = project();
  put(root, "graphify.yaml", "state_dir: .graphify\n");
  put(userDirectory, "graphify.yaml", "state_dir: .graphify\n");
  const fs = require("node:fs") as typeof import("node:fs");
  const spy = vi.spyOn(fs, "renameSync").mockImplementation((from, to) => {
    if (String(to).endsWith(join("originals", "graphify.yaml"))) throw new Error("interrupted");
    renameSync(from, to);
  });
  try {
    expect(() => migrateLegacyState({ root: userDirectory, apply: true })).toThrow("interrupted");
  } finally {
    spy.mockRestore();
  }
  const pending = ".engram-migration-pending";
  const owner = json(userDirectory, pending + "/claim-initial");
  rmSync(join(userDirectory, pending, "released-" + owner.token));
  expect(() => migrateLegacyState({ root, userDirectory, apply: true })).toThrow(/owner cannot be verified|migration is active/i);
  expect(readdirSync(root)).toEqual(["graphify.yaml"]);
});
