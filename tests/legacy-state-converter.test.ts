import { execFileSync, spawnSync } from "node:child_process";
import {
  chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync,
  statSync, symlinkSync, writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import os, { tmpdir } from "node:os";
import { basename, dirname, join, sep, win32 } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gunzipSync } from "node:zlib";
import { Command } from "commander";
import ts from "typescript";
import { afterEach, expect, it, vi } from "vitest";

import { registerLegacyStateCommand } from "../src/legacy-state-cli.js";
import { migrateText } from "../src/legacy-state-content.js";
import { caseInsensitive } from "../src/legacy-state-transaction.js";
import { migrateLegacyState, legacyMigrationToText } from "../src/migrate-state.js";

const fixture = (file: string) => readFileSync(new URL(`./fixtures/legacy-state/${file}`, import.meta.url), "utf8");

// Rendered from src/cli.ts at the v0.36.0 release tag. The second Codex
// variant and the compressed assistant fixtures are from pre-lot-5 360b03e12.
const releasedMarkdown: Record<string, string> = JSON.parse(fixture("engram-v0.36.0.json"));
const preLotTemplates: {
  skills: Record<string, string>;
  files: Record<string, string>;
} = JSON.parse(gunzipSync(readFileSync(
  new URL("./fixtures/legacy-state/engram-pre-lot5.json.gz", import.meta.url),
)).toString("utf8"));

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
const portable = (path: string) => path.split(sep).join("/");

function expectConverted(root: string, scope: string, path: string, original: string, userDirectory?: string) {
  const options = { root, userDirectory, apply: true, env: {} };
  const result = migrateLegacyState(options);
  expect(result.changes).toContainEqual({ root: scope, source: join(path), target: join(path) });
  const converted = read(scope, path);
  expect(converted).not.toBe(original);
  expect(converted).not.toMatch(/graphify/i);
  expect(migrateLegacyState(options)).toMatchObject({ changes: [], backups: [], reports: [] });
  expect(read(scope, path)).toBe(converted);
  return converted;
}

it.each([
  ["claude-global", ".claude/CLAUDE.md"],
  ["claude-project", ".claude/CLAUDE.md"],
  ["claude", "CLAUDE.md"],
  ["gemini", "GEMINI.md"],
  ["copilot", ".github/copilot-instructions.md"],
  ["agents", "AGENTS.md"],
  ["codex", "AGENTS.md"],
  ["codex-pre-lot", "AGENTS.md"],
])("converts the released %s Markdown template in %s once", (template, path) => {
  const root = project();
  const userDirectory = template === "claude-global" ? project() : undefined;
  const scope = userDirectory ?? root;
  const before = "# Personal instructions\n\nKeep this text.\n";
  const after = "\n## Other instructions\n\nKeep this section too.\n";
  const original = before + releasedMarkdown[template]! + after;
  put(scope, path, original);
  const converted = expectConverted(root, scope, path, original, userDirectory);
  expect(converted.startsWith(before)).toBe(true);
  expect(converted.endsWith(after)).toBe(true);
  if (path === "AGENTS.md") expect(converted).toContain("\n- For older projects, preview the conversion");
});

it.each([
  ["skill.md", ".claude/skills/engram/SKILL.md"],
  ["skill-codex.md", ".agents/skills/engram/SKILL.md"],
  ["skill-windows.md", ".claude/skills/engram/SKILL.md"],
  ["skill-claw.md", ".claw/skills/engram/SKILL.md"],
  ["skill-droid.md", ".factory/skills/engram/SKILL.md"],
  ["skill-gemini.toml", ".gemini/commands/engram.toml"],
  ["skill-kiro.md", ".kiro/skills/engram/SKILL.md"],
  ["skill-opencode.md", ".opencode/skills/engram/SKILL.md"],
  ["skill-trae.md", ".trae/skills/engram/SKILL.md"],
  ["skill-vscode.md", ".copilot/skills/engram/SKILL.md"],
  ["aider.md", ".aider/engram/SKILL.md"],
])("converts the pre-lot-5 %s skill once", (template, path) => {
  const root = project();
  const original = preLotTemplates.skills[template]!;
  put(root, path, original);
  const converted = expectConverted(root, root, path, original);
  expect(converted).not.toContain(".engram -> .engram");
  expect(converted).not.toMatch(/\.engram\/["`]? or ["`]?\.engram\//);
});

it.each(Object.entries(preLotTemplates.files))("converts the pre-lot-5 integration %s once", (path, original) => {
  const root = project();
  if (path.startsWith(".git/")) git(root, "init", "-q");
  put(root, path, original);
  expectConverted(root, root, path, original);
});

it("plans and applies verified Claude settings and skills in the selected config directory only with user scope", () => {
  const root = project();
  const userDirectory = project();
  const claude = join(userDirectory, "custom-claude");
  const path = "skills/engram/SKILL.md";
  const settings = "settings.json";
  const original = preLotTemplates.skills["skill.md"]!;
  const originalSettings = preLotTemplates.files[".claude/settings.json"]!;
  put(claude, path, original);
  put(claude, settings, originalSettings);
  put(claude, "CLAUDE.md", releasedMarkdown["claude-global"]!);
  put(claude, "graphify.yaml", "state_dir: .graphify\n");
  const env = { CLAUDE_CONFIG_DIR: claude };
  expect(migrateLegacyState({ root, env }).changes).toEqual([]);
  const preview = migrateLegacyState({ root, userDirectory, env });
  expect(preview.changes.map(({ root, source }) => join(root, source)).sort()).toEqual(
    ["CLAUDE.md", settings, path].map((file) => join(claude, file)).sort(),
  );
  expect(read(claude, path)).toBe(original);
  const result = migrateLegacyState({ root, userDirectory, env, apply: true });
  expect(result.changes).toEqual(preview.changes);
  expect(result.backups).toHaveLength(1);
  expect(read(claude, path)).not.toMatch(/graphify/i);
  expect(read(claude, settings)).not.toMatch(/graphify/i);
  expect(read(claude, "CLAUDE.md")).not.toMatch(/graphify/i);
  expect(read(claude, "graphify.yaml")).toBe("state_dir: .graphify\n");
  expect(migrateLegacyState({ root, userDirectory, env, apply: true }).changes).toEqual([]);
});

it("uses the existing home scope when CLAUDE_CONFIG_DIR selects the default directory", () => {
  const root = project();
  const userDirectory = project();
  const path = ".claude/settings.json";
  put(userDirectory, path, preLotTemplates.files[path]!);
  const env = { CLAUDE_CONFIG_DIR: join(userDirectory, ".claude") };
  const result = migrateLegacyState({ root, userDirectory, env, apply: true });
  expect(result.changes).toEqual([{ root: userDirectory, source: join(path), target: join(path) }]);
  expect(result.backups).toHaveLength(1);
  expect(read(userDirectory, path)).not.toMatch(/graphify/i);
});

let simulatedFilesystem: { root: string; ignoreCase: boolean } | undefined;
let simulatedInodes: Map<string, bigint> | undefined;
vi.mock("node:fs", async (importOriginal) => {
  const fs = await importOriginal<typeof import("node:fs")>();
  const lstatSync = ((path: Parameters<typeof fs.lstatSync>[0], options?: Parameters<typeof fs.lstatSync>[1]) => {
    if (simulatedFilesystem && typeof path === "string" && dirname(path) === simulatedFilesystem.root) {
      const names = fs.readdirSync(simulatedFilesystem.root);
      const requested = basename(path);
      const name = simulatedFilesystem.ignoreCase ?
        names.find((name) => name.toLowerCase() === requested.toLowerCase()) :
        names.find((name) => name === requested);
      path = join(simulatedFilesystem.root, name ?? "nonexistent-test-entry");
    }
    const info = fs.lstatSync(path, options);
    const inode = typeof path === "string" ? simulatedInodes?.get(path) : undefined;
    if (info && inode !== undefined) Object.assign(info, { ino: options?.bigint ? inode : Number(inode) });
    return info;
  }) as typeof fs.lstatSync;
  return { ...fs, lstatSync };
});

function expectInterrupted(child: ReturnType<typeof spawnSync>, message?: string) {
  if (process.platform === "win32") expect(child.status, message).toBe(73);
  else expect(child.signal, message).toBe("SIGKILL");
}

it.each([
  [".kiro/skills/graphify/SKILL.md", "kiro.md", "assistant", "engram query"],
  [".cursor/rules/graphify.mdc", "cursor.mdc", "assistant", "engram query"],
  [".claude/settings.json", "claude.json", "client-json", "engram query"],
] as const)("recognizes verified assistant material at Windows path %s", (path, file, kind, expected) => {
  expect(migrateText(fixture(file), kind, path, () => {}, undefined, win32.normalize(path))).toContain(expected);
});

it("keeps home conversion enabled around unrelated links, but refuses uncertain pin manifests", () => {
  const root = project();
  const userDirectory = project();
  const otherDirectory = project();
  symlinkSync(otherDirectory, join(userDirectory, "Downloads"), "junction");
  const artifact = '{"schema":"graphify_graph_v1"}';
  put(userDirectory, ".graphify/graph.json", artifact);
  const applied = migrateLegacyState({ root, userDirectory, apply: true });
  expect(applied.reports.join("\n")).not.toContain("pin coverage uncertain");
  expect(json(userDirectory, ".engram/graph.json").schema).toBe("engram_graph_v1");

  symlinkSync(otherDirectory, join(userDirectory, "pins.json"), "junction");
  put(userDirectory, ".engram/other.json", artifact);
  expect(migrateLegacyState({ root, userDirectory, apply: true }).reports.join("\n")).toMatch(/pins\.json.*pin coverage uncertain/);
  expect(read(userDirectory, ".engram/other.json")).toBe(artifact);
});

const checksumPins = "a".repeat(64) + "  .graphify/pinned.json\n";
it.each([
  { name: "pins.json", manifest: JSON.stringify({ ".graphify/pinned.json": "a".repeat(64) }) },
  { name: "SHA256SUMS.txt", manifest: checksumPins },
  { name: "SHA256SUMS.txt", manifest: checksumPins, roundedIds: true },
])("preserves home artifacts pinned by skills/$name (rounded IDs: $roundedIds)", ({ name, manifest, roundedIds }) => {
  const root = project();
  const userDirectory = project();
  if (roundedIds) {
    const inode = 1n << 55n;
    simulatedInodes = new Map([[root, inode], [userDirectory, inode + 1n]]);
  }
  const artifact = '{"schema":"graphify_graph_v1"}';
  put(userDirectory, `skills/${name}`, manifest);
  put(userDirectory, ".graphify/pinned.json", artifact);
  put(userDirectory, ".graphify/unpinned.json", artifact);

  const result = migrateLegacyState({ root, userDirectory, apply: true });
  expect(result.changes.map(({ root }) => root), result.reports.join("\n")).toEqual([userDirectory]);

  expect(read(userDirectory, ".engram/pinned.json")).toBe(artifact);
  expect(json(userDirectory, ".engram/unpinned.json").schema).toBe("engram_graph_v1");
});

it("converts drive-absolute path fields and preserves URI and drive-relative strings", () => {
  const root = project();
  const paths = ["C:\\.graphify\\graph.json", "D:/graphify-out/graph.json", "file:///C:/.graphify/graph.json", "C:.graphify/graph.json"];
  put(root, "graph.json", JSON.stringify({ paths }));
  migrateLegacyState({ root, apply: true });
  expect(json(root, "graph.json").paths).toEqual(["C:\\.engram\\graph.json", "D:/.engram/graph.json", ...paths.slice(2)]);
});

it("merges root and home only when their directory identities match", () => {
  const parent = project();
  const root = join(parent, "CaseScope");
  const userDirectory = join(parent, "casescope");
  put(root, "graphify.yaml", "state_dir: .graphify\n");
  const sameDirectory = existsSync(userDirectory);
  if (!sameDirectory) put(userDirectory, "graphify.yaml", "state_dir: .graphify\n");
  put(userDirectory, ".gitconfig", '[merge "graphify-json"]\n  driver = graphify merge-driver %O %A %B\n');
  const result = migrateLegacyState({ root, userDirectory, apply: true });
  expect(result.backups).toHaveLength(sameDirectory ? 1 : 2);
  expect(read(root, "engram.yaml")).toBe("state_dir: .engram\n");
  expect(read(userDirectory, "engram.yaml")).toBe("state_dir: .engram\n");
  expect(read(userDirectory, ".gitconfig")).toContain('merge "engram-json"');
});

it("preflights nested destination names that differ only by case on a case-insensitive filesystem", () => {
  const root = project();
  put(root, ".graphify/.graphify_cache.json", "{}");
  put(root, ".graphify/.ENGRAM_CACHE.json", "{}");
  if (existsSync(join(root, ".GRAPHIFY"))) {
    expect(() => migrateLegacyState({ root, apply: true })).toThrow(/collision/i);
    expect(readdirSync(root)).toEqual([".graphify"]);
  } else {
    const result = migrateLegacyState({ root, apply: true });
    expect(result.backups).toHaveLength(1);
    expect(readdirSync(join(root, ".engram")).sort()).toEqual([".ENGRAM_CACHE.json", ".engram_cache.json"]);
  }
});

it("refuses a hooks directory that contains a migration entry", () => {
  const root = project();
  put(root, ".git/config", "[core]\n  hooksPath = .kiro\n");
  put(root, ".kiro/skills/graphify/SKILL.md", fixture("kiro.md"));
  expect(() => migrateLegacyState({ root, apply: true })).toThrow(/hooksPath overlaps a migration entry/);
  expect(read(root, ".kiro/skills/graphify/SKILL.md")).toBe(fixture("kiro.md"));
  expect(readdirSync(root)).toEqual([".git", ".kiro"]);
});

afterEach(() => {
  simulatedFilesystem = undefined;
  simulatedInodes = undefined;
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
  for (const artifact of ["ontology_citations", "ontology_outputs", "ontology_patch", "search_index", "extraction"]) {
    const content = JSON.stringify({ schema: `engram_${artifact}_v1`, label: "About graphify" });
    put(root, `.engram/${artifact}.json`, content);
  }
  expect(migrateLegacyState({ root, apply: true, env: {} })).toMatchObject({ changes: [], reports: [], backups: [] });
  expect(readdirSync(root)).toEqual([".engram"]);
});

it.each([false, true])("classifies mixed-case root files once (case-insensitive lookup: %s)", (ignoreCase) => {
  const root = project();
  simulatedFilesystem = { root, ignoreCase };
  put(root, "Graphify.YAML", "schema: graphify_image_routing_rules_v1\noutput: .graphify/images\n");
  put(root, ".Graphify_custom.JSON", '{"schema":"graphify_graph_v1","output":".graphify/images"}');
  expect(caseInsensitive(root)).toBe(ignoreCase);
  const result = migrateLegacyState({ root, apply: true, env: {} });
  expect(result.changes).toEqual([
    { root, source: ".Graphify_custom.JSON", target: ".engram_custom.JSON" },
    { root, source: "Graphify.YAML", target: "engram.yaml" },
  ]);
  expect(read(root, "engram.yaml")).toBe("schema: engram_image_routing_rules_v1\noutput: .engram/images\n");
  expect(read(root, ".engram_custom.JSON")).toBe('{"schema":"engram_graph_v1","output":".engram/images"}');
  expect(migrateLegacyState({ root, env: {} })).toMatchObject({ changes: [], reports: [] });
});

it.each([false, true])("reports a mixed-case unclassified root config once (case-insensitive lookup: %s)", (ignoreCase) => {
  const root = project();
  simulatedFilesystem = { root, ignoreCase };
  const raw = "schema: graphify_ontology_patch_v1\noutput: .graphify/images\n";
  put(root, "Graphify.YAML", raw);
  const result = migrateLegacyState({ root, apply: true, env: {} });
  expect(result.changes).toEqual([]);
  expect(result.reports).toEqual([expect.stringContaining(`${join(root, "Graphify.YAML")}: durable`)]);
  expect(read(root, "Graphify.YAML")).toBe(raw);
});

it.each([join(".engram", "config.yaml"), join(".engram", "routing.yaml"), "routing.yaml"])(
  "converts a routing schema and a legacy YAML output together in %s", (file) => {
    const root = project();
    put(root, file, "schema: graphify_image_routing_rules_v1 # preserve\noutput: '.graphify/images'\n");
    const result = migrateLegacyState({ root, apply: true, env: {} });
    expect(result.changes).toEqual([{ root, source: file, target: file }]);
    expect(read(root, file)).toBe("schema: engram_image_routing_rules_v1 # preserve\noutput: '.engram/images'\n");
    expect(migrateLegacyState({ root, apply: true, env: {} })).toMatchObject({ changes: [], reports: [], backups: [] });
  },
);

it.each([
  '{"graphifyignore_patterns":2}',
  '{"graphifyignore_patterns":2,"engramignore_patterns":2}',
  '{"engramignore_patterns":2,"files":{"code":[]},"graphifyignore_patterns":2}',
])("leaves only the current detection count after migration: %s", (raw) => {
  const root = project();
  const file = ".engram_detect.json";
  put(root, file, raw);
  expect(migrateLegacyState({ root, apply: true, env: {} }).changes).toEqual([{ root, source: file, target: file }]);
  expect(json(root, file).engramignore_patterns).toBe(2);
  if (raw.includes('"files"')) expect(json(root, file).files).toEqual({ code: [] });
  expect(read(root, file)).not.toContain("graphifyignore_patterns");
  expect(migrateLegacyState({ root, env: {} })).toMatchObject({ changes: [], reports: [] });
});

it("preserves conflicting detection counts and reports a collision", () => {
  const root = project();
  const raw = '{"engramignore_patterns":1,"graphifyignore_patterns":2}';
  const file = ".engram_detect.json";
  put(root, file, raw);
  expect(() => migrateLegacyState({ root, apply: true })).toThrow(/collision.*engramignore_patterns/i);
  expect(read(root, file)).toBe(raw);
});

it.each([
  ["contract", "graphify_entity_normalizer_v1"],
  ["schema", "graphify_ontology_discovery_proposals_v1"],
  ["schema", "graphify_wiki_description_v1"],
  ["schema", "graphify_ontology_patch_v1"],
  ["schema", "engram_ontology_patch_v1"],
  ["contract_id", "graphify_all_extracted_entity_citations_v1"],
  ["artifact_schema", "graphify_ontology_outputs_v1"],
  ["schema", "graphify_unclassified_v1"],
  ["schema", "graphify_a.b_v1"],
  ["schema", "GRAPHIFY_graph_V1"],
  ["schema", "ENGRAM_ONTOLOGY_PATCH_V1"],
  ["store_id", "graphify-memory/fenced-store"],
  ["producer", "graphify-git/1"],
  ["normalizer", "graphify_entity_normalizer_v1"],
  ["id", "graphify-gh/1"],
  ["ref", "graphify-memory:capitalise:v1"],
  ["registry", "registry:graphify-assertions"],
])("preserves durable or unclassified %s %s without requiring an in-file digest", (key, id) => {
  const root = project();
  const raw = JSON.stringify({ [key]: id, source_file: ".graphify/corpus.json" });
  put(root, ".engram/unpinned.json", raw);
  const result = migrateLegacyState({ root, apply: true });
  expect(read(root, ".engram/unpinned.json")).toBe(raw);
  expect(result.reports.join("\n")).toMatch(/schema.*retain/i);
});

it.each([
  [".engram/routing.YAML", "schema: graphify_a.b_v1\n", /unclassified/],
  ["routing.JSON", '{"schema":"graphify_ontology_patch_v1"}', /durable/],
  ["routing.json", '{"schema":', /invalid/],
  [".engram/routing.json", '{"schema":', /invalid/],
  ["routing.yaml", "schema: [graphify_image_routing_rules_v1\n", /invalid/],
  ["routing.yml", "name: &s graphify_image_routing_labels_v1\nschema: *s\n", /alias/],
  [".engram/routing.yaml", "defaults: &d {schema: graphify_image_routing_rules_v1}\n<<: *d\n", /alias/],
  [".engram/config.yaml", "schema: graphify_ontology_patch_v1\noutput: .graphify/images\n", /durable/],
  ["routing.yaml", "schema: graphify_image_routing_rules_v1\ncontent_digest: pending\n", /integrity/],
  [".engram/routing.JSON", '{"schema":"graphify_image_routing_labels_v1","pinned_digest":"pending"}', /digest-pinned/],
  [join(".engram", "routing.yaml"), 'name: &s graphify_graph_v1\nschema: *s\n"signature": "example"\n', /digest-pinned/],
  ["routing.yaml", "schema: graphify_image_routing_rules_v1\nproducer: graphify-git/1\n", /identity/],
] as const)("reports and preserves %s (%s)", (file, raw, diagnostic) => {
  const root = project();
  put(root, file, raw);
  const result = migrateLegacyState({ root, apply: true });
  expect(result.reports.find((message) => message.includes(join(root, file) + ":"))).toMatch(diagnostic);
  expect(read(root, file)).toBe(raw);
});

it.each([".engram/Labels.JSON", ".engram/Labels.YAML", "Labels.JSON", "Labels.YAML", ".engram/config.YAML"])(
  "converts a routing artifact with an uppercase extension: %s", (file) => {
    const root = project();
    const raw = '{"schema":"graphify_image_routing_labels_v1"}';
    put(root, file, raw);
    migrateLegacyState({ root, apply: true });
    expect(read(root, file)).toBe(raw.replace("graphify_", "engram_"));
  },
);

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

  const applied = migrateLegacyState({ root, apply: true });
  expect(applied.changes).toEqual(expect.arrayContaining([
    { root, source: join(".cursor", "rules", "graphify.mdc"), target: join(".cursor", "rules", "engram.mdc") },
    { root, source: join(".gemini", "settings.json"), target: join(".gemini", "settings.json") },
  ]));
  expect(read(root, ".engram/graph.json")).toBe("{}");
  expect(read(root, ".gitattributes")).toBe("src/** text\n.engram/graph.json merge=engram-json\n");
  expect(git(root, "config", "--local", "--get", "merge.engram-json.driver")).toBe("engram merge-driver %O %A %B");
  expect(read(root, ".git/hooks/post-merge")).toContain("echo custom\n# engram-post-merge");
  expect(read(root, ".git/hooks/post-merge")).toContain('command -v engram');
  expect(read(root, ".git/hooks/post-merge")).toContain('ENGRAM_CMD="engram"');
  expect(read(root, ".git/hooks/post-merge")).toContain("$ENGRAM_CMD hook-rebuild");
  expect(read(root, ".git/hooks/post-merge")).toContain("export ENGRAM_CHANGED");
  if (process.platform === "win32") {
    // Make the generated block exit before it can start a graph rebuild.
    mkdirSync(join(root, ".git/rebase-merge"));
    const hook = spawnSync("git", ["-C", root, "-c", "core.hooksPath=.git/hooks", "hook", "run", "post-merge", "--", "0"], { encoding: "utf8" });
    expect(hook.status, hook.stderr).toBe(0);
    expect((hook.stdout + hook.stderr).trim()).toBe("custom");
  } else {
    expect(statSync(join(root, ".git/hooks/post-merge")).mode & 0o111).toBeTruthy();
  }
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

it("renames only the state directory in parallel graph links, preserving their order and topology signature", () => {
  const root = project();
  const nodes = [{ id: "a" }, { id: "b" }];
  const links = [
    { source: "a", target: "b", relation: "uses", source_file: ".graphify/z.ts", confidence: "EXTRACTED",
      citations: [{ source_file: ".graphify/citation.ts", quote: "original" }], path: ".graphify/metadata" },
    { source: "a", target: "b", relation: "uses", source_file: ".graphify/a.ts", confidence: "EXTRACTED" },
    { source: "a", target: "b", relation: "defines", source_file: "graphify-out/b.ts", confidence: "INFERRED" },
    { source: "a", target: "b", relation: "mentions", source_file: "graphify.yaml" },
  ];
  const topology_signature = 'topo/2;n=2;e=4;["a","b"]|["a","b","defines"];["a","b","mentions"];["a","b","uses"];["a","b","uses"]';
  const graph = { nodes, links, topology_signature };
  put(root, ".graphify/graph.json", JSON.stringify(graph, null, 2));

  migrateLegacyState({ root, apply: true });

  const migrated = json(root, ".engram/graph.json");
  expect(migrated).toEqual({ ...graph, links: [
    { ...links[0], source_file: ".engram/z.ts" },
    { ...links[1], source_file: ".engram/a.ts" },
    { ...links[2], source_file: ".engram/b.ts" },
    links[3],
  ] });
});

it("identifies colliding parallel link rows before writing anywhere", () => {
  const root = project();
  const userDirectory = project();
  const link = { source: "a", target: "b", relation: "uses", confidence: "EXTRACTED" };
  const graph = JSON.stringify({ nodes: [{ id: "a" }, { id: "b" }], links: [
    { ...link, source_file: ".graphify/a.ts" },
    { ...link, source_file: ".graphify/a.ts", relation: "defines" },
    { source_file: ".engram/a.ts", ...link },
  ] });
  put(root, "graphify.yaml", "state_dir: .graphify\n");
  put(userDirectory, ".graphify/graph.json", graph);

  expect(() => migrateLegacyState({ root, userDirectory, apply: true }))
    .toThrow(/collision.*graph\.json.*links\[0\].*\.graphify\/a\.ts.*links\[2\].*\.engram\/a\.ts/i);
  expect(readdirSync(root)).toEqual(["graphify.yaml"]);
  expect(read(root, "graphify.yaml")).toBe("state_dir: .graphify\n");
  expect(readdirSync(userDirectory)).toEqual([".graphify"]);
  expect(read(userDirectory, ".graphify/graph.json")).toBe(graph);
});

it.each([
  { key: 'jcs:{"confidence":"EXTRACTED","source_file":".graphify/a.ts"}' },
  { linkId: "source-file-dependent-id" },
  { source_file_digest: "sha256:abc123" },
  { evidence_observations: [{ source_file: ".graphify/a.ts", confidence: "EXTRACTED" }] },
])("reports a graph with path-dependent evidence or an unverifiable stored key and preserves its bytes", (fields) => {
  const root = project();
  const link = { source: "a", target: "b", relation: "uses", source_file: ".graphify/a.ts", confidence: "EXTRACTED" };
  const graph = JSON.stringify({ schema: "graphify_graph_v1", nodes: [{ id: "a" }, { id: "b" }], links: [
    { ...link, ...fields }, { ...link, relation: "defines" },
  ] }, null, 2);
  put(root, ".engram/graph.json", graph);

  const result = migrateLegacyState({ root, apply: true });

  expect(result.reports.join("\n")).toMatch(/graph\.json.*links\[0\].*preserve bytes/);
  expect(result.changes).toEqual([]);
  expect(read(root, ".engram/graph.json")).toBe(graph);
});

it("resumes after the original was moved to its dated backup", () => {
  const root = project();
  put(root, "graphify.yaml", "state_dir: .graphify\n");
  // Interrupt precisely after the original is moved, before the replacement is published.
  const fs = require("node:fs") as typeof import("node:fs");
  const originalRename = renameSync;
  const spy = vi.spyOn(fs, "renameSync").mockImplementation((from, to) => {
    originalRename(from, to);
    if (String(to).endsWith(join("originals", "graphify.yaml"))) throw new Error("interrupted");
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
  symlinkSync(outside, join(root, ".graphify_working"), "junction");
  put(root, ".env", "GRAPHIFY_STORE=neo4j\nGRAPHIFY_NEO4J_PASSWORD=secret\n");
  put(root, "scripts/example.sh", "#!/bin/sh\ngraphify query\n");
  put(root, ".engram/signed.json", '{"schema":"graphify_graph_v1","signature":"example"}');
  put(root, ".engram/pinned.json", '{"schema":"graphify_graph_v1"}');
  put(root, ".engram/pinned.json.sha256", "example");
  const plan = legacyMigrationToText(migrateLegacyState({ root, apply: true, env: { GRAPHIFY_STORE: "neo4j" } }));
  for (const expected of ["symlink", join("scripts", "example.sh"), "GRAPHIFY_NEO4J_PASSWORD", "Neo4j", "Postgres", "Spanner", "signed.json", "pinned.json"]) {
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
  expect(read(userDirectory, ".config/git/hooks/post-commit")).toContain('ENGRAM_CMD="engram"');
  expect(read(userDirectory, ".config/git/hooks/post-commit")).toContain("$ENGRAM_CMD hook-rebuild");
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
  if (process.platform === "win32") symlinkSync(outside, join(root, "engram.yaml"), "junction");
  else symlinkSync(join(outside, "engram.yaml"), join(root, "engram.yaml"));
  expect(() => migrateLegacyState({ root, apply: true })).toThrow(/collision.*engram.yaml/i);
  expect(read(outside, "engram.yaml")).toBe("untouched");
  rmSync(join(root, "engram.yaml"));
  git(root, "init", "-q");
  git(root, "config", "--local", "core.hooksPath", portable(outside));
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
    expect(result.reports.join("\n")).toContain(join(root, path));
  }
  expect(result.reports.join("\n")).not.toContain("token");
});

it("scans siblings and assistant pin manifests, preserving bytes when coverage is uncertain", () => {
  const root = project();
  const artifact = '{"schema":"graphify_graph_v1"}';
  put(root, ".graphify/graph.json", artifact);
  put(root, ".engram/pinned.json", artifact);
  put(root, ".claude/SHA256SUMS.txt", "a".repeat(64) + "  ../.engram/pinned.json\n");
  if (process.platform === "win32") symlinkSync(project(), join(root, ".claude/00-link"), "junction");
  else symlinkSync("missing", join(root, ".claude/00-link"));
  const result = migrateLegacyState({ root, apply: true });
  expect(read(root, ".graphify/graph.json")).toBe(artifact);
  expect(read(root, ".engram/pinned.json")).toBe(artifact);
  expect(result.reports.join("\n")).toMatch(/uncertain/i);
  expect(result.reports.join("\n")).toMatch(/pinned\.json.*digest-pinned/i);
});

it("reports only exact known variable identifiers in declarations and shell expansions", () => {
  const root = project();
  put(root, ".engram/.env", "GRAPHIFY_STORE=GRAPHIFY_NEO4J_PASSWORD\nGRAPHIFY_LAYOUT_CUSTOM=private\nOTHER=GRAPHIFY_SPANNER_DATABASE\n");
  put(root, ".engram/manual.sh", '#!/bin/sh\necho "$GRAPHIFY_LAYOUT" GRAPHIFY_POSTGRES_URL\n');
  const { reports } = migrateLegacyState({ root, env: { NOT_GRAPHIFY_STORE: "secret", GRAPHIFY_GATE: "secret" } });
  const output = reports.join("\n");
  for (const name of ["GRAPHIFY_STORE", "GRAPHIFY_LAYOUT", "GRAPHIFY_GATE", join(".engram", ".env"), join(".engram", "manual.sh")]) {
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

const legacyStateDir = ".graphify";
it("copies invalid UTF-8 and duplicate JSON keys unchanged", () => {
  const root = project();
  const damaged = Buffer.concat([Buffer.from('{"schema":"graphify_graph_v1","label":"'), Buffer.from([0xff]), Buffer.from('"}')]);
  put(root, join(legacyStateDir, "duplicate.json"), '{"label":"graphify","label":"custom"}');
  writeFileSync(join(root, legacyStateDir, "damaged.json"), damaged);
  const result = migrateLegacyState({ root, apply: true });
  expect(read(root, ".engram/duplicate.json")).toBe('{"label":"graphify","label":"custom"}');
  expect(readFileSync(join(root, ".engram/damaged.json"))).toEqual(damaged);
  expect(result.reports.join("\n")).toMatch(/invalid UTF-8/i);
});

it("retains the legacy state tree when graph.json contains invalid UTF-8", () => {
  const root = project();
  const graph = join(root, legacyStateDir, "graph.json");
  const damaged = Buffer.from([0xff]);
  mkdirSync(dirname(graph));
  writeFileSync(graph, damaged);

  const result = migrateLegacyState({ root, apply: true, env: {} });
  expect(result).toMatchObject({ changes: [], backups: [] });
  expect(result.reports.join("\n")).toContain(`${graph}: pin coverage uncertain`);
  expect(readFileSync(graph)).toEqual(damaged);
  expect(existsSync(join(root, ".engram"))).toBe(false);
});

it("rejects a tampered pending journal and gives rollback instructions", () => {
  const root = project();
  put(root, "graphify.yaml", "state_dir: .graphify\n");
  const fs = require("node:fs") as typeof import("node:fs");
  const spy = vi.spyOn(fs, "renameSync").mockImplementation((from, to) => {
    if (String(to).endsWith(join("originals", "graphify.yaml"))) throw new Error("interrupted");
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

it.each(["/", "\\"])("rejects nested backup names in a version 1 journal (%s)", (separator) => {
  const root = project();
  const pending = ".engram-migration-pending";
  put(root, `${pending}/plan.json`, JSON.stringify({
    version: 1,
    backup: `.engram-migration-backup-invalid${separator}nested`,
    changes: [{ source: "graphify.yaml", target: "engram.yaml", before: "a".repeat(64), after: "b".repeat(64) }],
    reports: [],
  }));
  expect(() => migrateLegacyState({ root, apply: true })).toThrow(/invalid migration journal/i);
  expect(readdirSync(root)).toEqual([pending]);
});

// Only Linux can distinguish a reused live PID via /proc.
it.runIf(process.platform === "linux")("does not let a reused PID block recovery", () => {
  const root = project();
  put(root, "graphify.yaml", "state_dir: .graphify\n");
  const fs = require("node:fs") as typeof import("node:fs");
  const spy = vi.spyOn(fs, "renameSync").mockImplementation((from, to) => {
    if (String(to).endsWith(join("originals", "graphify.yaml"))) throw new Error("interrupted");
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
  const yamlUrl = pathToFileURL(createRequire(import.meta.url).resolve("yaml")).href;
  const parse5Url = import.meta.resolve("parse5");
  for (const filename of ["legacy-state-converter", "legacy-state-content", "legacy-state-names",
    "legacy-state-transaction", "studio-bundle-key"]) {
    const source = readFileSync(new URL(`../src/${filename}.ts`, import.meta.url), "utf8");
    const { outputText } = ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    });
    // Resolve dependencies at the checkout before handing the modules to Node.
    put(runtime, filename + ".js", outputText
      .replace('from "yaml"', `from ${JSON.stringify(yamlUrl)}`)
      .replace('from "parse5"', `from ${JSON.stringify(parse5Url)}`));
  }
  const runner = fileURLToPath(new URL("./fixtures/legacy-state/crash-runner.mjs", import.meta.url));
  return (root: string, step: number | "readonly" = 0, raceTarget?: string,
    platform?: "darwin" | "win32" | "directory-eio" | "win32-file-eio" | "win32-readonly" | "unreadable" | "unreadable-opencode",
    raceKind?: "nonempty" | "file", userDirectory?: string) =>
    spawnSync(process.execPath, [runner, join(runtime, "legacy-state-converter.js"), root, String(step),
      raceTarget ?? "", platform ?? "", raceKind ?? "", userDirectory ?? ""], { encoding: "utf8", env: { ...process.env, PATH: "" } });
}

it("reports an extensionless shell script without POSIX execute bits on Windows", () => {
  const root = project();
  const script = "#!/bin/sh\r\ngraphify query\r\n";
  put(root, "scripts/example", script, 0o644);

  const applied = crashRunner()(root, 0, undefined, "win32");

  expect(applied.stderr).toBe("");
  expect(applied.status).toBe(0);
  const { result } = JSON.parse(applied.stdout) as { result: ReturnType<typeof migrateLegacyState> };
  expect(result.reports.join("\n")).toContain(`${join(root, "scripts", "example")}: legacy shell script reference`);
  expect(read(root, "scripts/example")).toBe(script);
});

it.each(["skills", "AGENTS.md"])("preserves home artifact paths and contents around unreadable entries under %s", (directory) => {
  const root = project();
  const userDirectory = project();
  const artifact = '{"schema":"graphify_graph_v1"}';
  put(userDirectory, `${directory}/00-unreadable`, "unknown pin metadata", 0o000);
  put(userDirectory, ".graphify/graph.json", artifact);

  const applied = crashRunner()(root, 0, undefined, "unreadable", undefined, userDirectory);

  expect(applied.stderr).toBe("");
  expect(JSON.parse(applied.stdout).result.reports.join("\n")).toMatch(/00-unreadable.*pin coverage uncertain/);
  expect(read(userDirectory, ".graphify/graph.json")).toBe(artifact);
  expect(existsSync(join(userDirectory, ".engram"))).toBe(false);
});

it("resumes a published read-only file with a leftover staging link", () => {
  const run = crashRunner();
  const pending = ".engram-migration-pending";
  function readOnlyProject() {
    const root = project();
    put(root, "graphify.yaml", "state_dir: .graphify\n");
    chmodSync(join(root, "graphify.yaml"), 0o444);
    return root;
  }
  const baseline = run(readOnlyProject(), 0, undefined, "win32-readonly");
  expect(baseline.stderr).toBe("");
  const { steps } = JSON.parse(baseline.stdout) as { steps: string[] };
  const publication = steps.lastIndexOf("linkSync");
  const writable = steps.indexOf("chmodSync", publication);
  const unlink = steps.lastIndexOf("unlinkSync");
  expect(publication).toBeGreaterThan(0);
  expect(writable).toBeGreaterThan(publication);
  expect(unlink).toBeGreaterThan(writable);
  for (const step of [publication, writable, unlink]) {
    const root = readOnlyProject();
    const staged = join(root, pending, "staged", "engram.yaml");
    const target = join(root, "engram.yaml");
    expectInterrupted(run(root, step + 1, undefined, "win32-readonly"), steps[step]);
    if (step < unlink) expect(statSync(staged).ino).toBe(statSync(target).ino);
    else expect(existsSync(staged)).toBe(false);
    expect(Boolean(statSync(target).mode & 0o222)).toBe(step !== publication);
    const resumed = run(root, 0, undefined, "win32-readonly");
    expect(resumed.stderr).toBe("");
    const { result } = JSON.parse(resumed.stdout);
    expect(existsSync(join(result.backups[0], "staged", "engram.yaml"))).toBe(false);
    expect(statSync(target).mode & 0o222).toBe(0);
    expect(read(root, "engram.yaml")).toBe("state_dir: .engram\n");
    expect(read(result.backups[0], "originals/graphify.yaml")).toBe("state_dir: .graphify\n");
  }
});

it("keeps the OpenCode plugin when an alternate registration cannot be read", () => {
  const root = project();
  put(root, ".opencode/plugins/graphify.js", fixture("opencode.txt"));
  put(root, ".config/opencode/opencode.json", "{}");
  const applied = crashRunner()(root, 0, undefined, "unreadable-opencode");
  expect(applied.stderr).toBe("");
  expect(applied.status).toBe(0);
  expect(JSON.parse(applied.stdout).result.reports.join("\n")).toContain("review alternate OpenCode plugin registration");
  expect(read(root, ".opencode/plugins/graphify.js")).toBe(fixture("opencode.txt"));
  expect(existsSync(join(root, ".opencode/plugins/engram.js"))).toBe(false);
});

function interruptedProject() {
  const root = project();
  put(root, ".graphify/graph.json", '{"schema":"graphify_graph_v1"}');
  put(root, "graphify.yaml", "state_dir: .graphify\n");
  return root;
}

for (const platform of ["darwin", "win32"] as const) {
  // Emulating a failing directory fsync needs Node to open a directory first.
  it.runIf(platform !== "darwin" || process.platform !== "win32")(
    `applies with ${platform} directory sync and process identity limitations`, () => {
      const run = crashRunner();
      const applied = run(interruptedProject(), 0, undefined, platform);
      expect(applied.stderr).toBe("");
      expect(applied.status).toBe(0);
      const { steps } = JSON.parse(applied.stdout) as { steps: string[] };
      const claimStep = steps.indexOf("linkSync") + 1;
      expect(claimStep).toBeGreaterThan(0);
      const root = interruptedProject();
      expectInterrupted(run(root, claimStep, undefined, platform));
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
    },
  );
}

// Windows has no directory fsync in Node. Its file fsync is tested below.
it.runIf(process.platform !== "win32")("fails safely when directory fsync reports an I/O error", () => {
  const root = interruptedProject();
  const applied = crashRunner()(root, 0, undefined, "directory-eio");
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

it("recovers the same state and originals after abrupt exit at each write and switch boundary", () => {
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
    expectInterrupted(cut, `${index + 1}: ${name}\n${cut.stderr}`);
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
  const outside = project();
  git(root, "init", "-q");
  put(root, ".git/config", read(root, ".git/config") +
    `[core]\n\thooksPath = "${portable(outside)}"\n[core]\n\thooksPath = ".hooks" # comment\n`);
  put(root, ".hooks/post-commit", "#!/bin/sh\n" + fixture("post-commit.txt"));
  put(root, ".git/hooks/post-commit", "#!/bin/sh\n" + fixture("post-commit.txt"));
  expect(migrateLegacyState({ root, apply: true }).reports.join("\n")).not.toContain("custom Git hooks path outside the project");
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

it.each([
  "---\nprofile:\n  path: profile.yaml\n...\n",
  "profile:\n  path: profile.yaml\noutputs: {}\ndataprep: {}\n",
])("renames a valid project config when implicit path defaults require review", (raw) => {
  const root = project();
  put(root, "graphify.yaml", raw);
  const result = migrateLegacyState({ root, apply: true, env: {} });
  expect(result.changes).toEqual([{ root, source: "graphify.yaml", target: "engram.yaml" }]);
  expect(result.reports.filter(message => message.startsWith(`${join(root, "graphify.yaml")}:`))).toEqual([
    expect.stringContaining("verify the implicit outputs.state_dir path manually"),
    expect.stringContaining("verify the implicit dataprep.image_analysis.batch.output_dir path manually"),
  ]);
  expect(existsSync(join(root, "graphify.yaml"))).toBe(false);
  expect(read(root, "engram.yaml")).toBe(raw);
  expect(migrateLegacyState({ root, env: {} })).toMatchObject({ changes: [], reports: [], backups: [] });
});

it.each([
  ["profile: [\n", /invalid YAML/],
  ["output: .graphify/images\nsignature: example\n", /integrity fields/],
  ['output: .graphify/images\n"signature": "example"\n', /signed or digest-pinned/],
])("reports and retains an unsafe project config at its original path", (raw, diagnostic) => {
  const root = project();
  put(root, "graphify.yaml", raw);
  const result = migrateLegacyState({ root, apply: true, env: {} });
  expect(result).toMatchObject({ changes: [], backups: [], reports: [expect.stringMatching(diagnostic)] });
  expect(read(root, "graphify.yaml")).toBe(raw);
  expect(existsSync(join(root, "engram.yaml"))).toBe(false);
});

it.each([
  ["graphify.yaml", "engram.yaml", "profile:\n  path: profile.yaml\n"],
  [".graphifyignore", ".engramignore", "*.log\n"],
  [".graphify_runtime.json", ".engram_runtime.json", "{}"],
])("retains the project file %s when pin coverage is uncertain", (source, destination, raw) => {
  const root = project();
  put(root, source, raw);
  put(root, "pins.json", "{");
  const result = migrateLegacyState({ root, apply: true, env: {} });
  expect(result).toMatchObject({ changes: [], backups: [] });
  expect(result.reports.join("\n")).toContain(`${source}: pin coverage uncertain`);
  expect(read(root, source)).toBe(raw);
  expect(existsSync(join(root, destination))).toBe(false);
});

it("reports and retains the legacy state tree when pin coverage is uncertain", () => {
  const root = project();
  const original = '{"schema":"graphify_graph_v1"}';
  const file = ".graphify/.graphify_pinned.json";
  put(root, file, original);
  put(root, "pins.json", "{");
  const options = { root, apply: true, env: {} };
  const result = migrateLegacyState(options);
  expect(result).toMatchObject({ changes: [], backups: [] });
  expect(result.reports.join("\n")).toContain(`${join(root, ".graphify")}: pin coverage uncertain`);
  expect(read(root, file)).toBe(original);
  expect(existsSync(join(root, ".engram"))).toBe(false);
  expect(migrateLegacyState(options)).toEqual(result);
});

it("preserves the name and bytes of state YAML with an unquoted signature", () => {
  const root = project();
  const file = ".engram/.graphify_rules.yaml";
  const raw = "schema: graphify_image_routing_rules_v1\nsignature: example\n";
  put(root, file, raw);
  const result = migrateLegacyState({ root, apply: true, env: {} });
  expect(result).toMatchObject({ changes: [], backups: [] });
  expect(result.reports.join("\n")).toMatch(/YAML integrity fields/);
  expect(read(root, file)).toBe(raw);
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
    expect(program.commands[0]?.helpInformation()).toContain("Apply the verified migration and retain a dated backup\n");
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
  const originalMode = statSync(join(root, ".graphify/readonly")).mode & 0o777;
  if (process.platform !== "win32") expect(originalMode).toBe(0o555);
  const failed = crashRunner()(root, "readonly");
  expect(failed.status).toBe(1);
  expect(failed.stderr).toMatch(/injected failure after staging a read-only directory[\s\S]*Rollback/);
  expect(readdirSync(root)).toEqual([".graphify"]);
  expect(statSync(join(root, ".graphify/readonly")).mode & 0o777).toBe(originalMode);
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

it("keeps scanning siblings after an unreadable entry and leaves retained data stable", () => {
  const root = project();
  const artifact = '{"schema":"graphify_graph_v1"}';
  const windows = process.platform === "win32";
  put(root, "skills/00-unreadable", "unknown pin metadata", windows ? 0o644 : 0o000);
  put(root, "skills/pins.json", JSON.stringify({ ".engram/pinned.json": "a".repeat(64) }));
  put(root, ".graphify/.graphify_cache.json", artifact);
  put(root, ".engram/pinned.json", artifact);
  const run = windows ? crashRunner() : undefined;
  const apply = (): ReturnType<typeof migrateLegacyState> => {
    if (!run) return migrateLegacyState({ root, apply: true });
    const applied = run(root, 0, undefined, "unreadable");
    expect(applied.stderr).toBe("");
    expect(applied.status).toBe(0);
    return JSON.parse(applied.stdout).result;
  };
  const result = apply();
  expect(result.reports.join("\n")).toMatch(/00-unreadable.*pin coverage uncertain/);
  expect(result.reports.join("\n")).toMatch(/pinned\.json.*digest-pinned/);
  expect(read(root, ".graphify/.graphify_cache.json")).toBe(artifact);
  expect(read(root, ".engram/pinned.json")).toBe(artifact);
  expect(apply().changes).toEqual([]);
});

it("moves a known skill and version marker while reporting custom skill directories", () => {
  const root = project();
  put(root, ".kiro/skills/graphify/SKILL.md", fixture("kiro.md"));
  put(root, ".kiro/skills/graphify/.graphify_version", "0.18.0");
  put(root, ".aider/graphify/SKILL.md", "# Private graphify skill\n");
  put(root, ".aider/graphify/.graphify_version", "0.18.0");
  put(root, ".copilot/skills/graphify", "unexpected file");
  const result = migrateLegacyState({ root, apply: true });
  expect(read(root, ".kiro/skills/engram/.engram_version")).toBe("0.18.0");
  expect(read(root, ".kiro/skills/engram/SKILL.md")).toContain("engram query");
  expect(read(root, ".aider/graphify/SKILL.md")).toBe("# Private graphify skill\n");
  expect(read(root, ".aider/graphify/.graphify_version")).toBe("0.18.0");
  expect(existsSync(join(root, ".aider/engram"))).toBe(false);
  expect(result.reports.join("\n")).toContain(join(root, ".aider", "graphify"));
  expect(result.reports.join("\n")).toContain(join(root, ".copilot", "skills", "graphify"));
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

it("reports a former Whisper model cache only when its user directory is selected", () => {
  const root = project();
  const userDirectory = project();
  const cache = join(userDirectory, "cache");
  mkdirSync(join(cache, "graphify", "faster-whisper"), { recursive: true });
  const env = { XDG_CACHE_HOME: cache, LOCALAPPDATA: cache };
  expect(migrateLegacyState({ root, env }).reports).toEqual([]);
  const result = migrateLegacyState({ root, userDirectory, env });
  expect(result.changes).toEqual([]);
  expect(result.reports).toContain(
    "Legacy Whisper model cache detected. Set ENGRAM_WHISPER_CACHE_DIR to reuse it or use the current default cache.",
  );
});

it("migrates the verified repository gate without touching an unrelated hook", () => {
  const root = project();
  git(root, "init", "-q");
  const file = ".git/hooks/reference-transaction";
  const original = fixture("reference-transaction.txt");
  put(root, file, original, 0o755);
  put(root, ".git/hooks/commit-msg", "#!/bin/sh\nexit 0\n", 0o755);

  const result = migrateLegacyState({ root, apply: true, env: {} });
  expect(result.changes).toEqual([{ root, source: join(file), target: join(file) }]);
  expect(read(root, file)).toBe(original.replaceAll("GRAPHIFY_GATE", "ENGRAM_GATE"));
  expect(read(root, ".git/hooks/commit-msg")).toBe("#!/bin/sh\nexit 0\n");
  expect(migrateLegacyState({ root, env: {} }).changes).toEqual([]);
});

it.each(["staged", "original", "published"])("refuses resume when the %s bytes are modified", (kind) => {
  const root = project();
  put(root, "graphify.yaml", "state_dir: .graphify\n");
  put(root, "graphify.yml", "state_dir: .graphify\n");
  const fs = require("node:fs") as typeof import("node:fs");
  const spy = vi.spyOn(fs, "renameSync").mockImplementation((from, to) => {
    if (String(to).endsWith(join("originals", "graphify.yml"))) throw new Error("interrupted");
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
