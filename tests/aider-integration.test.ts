import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { afterEach, describe, expect, it } from "vitest";

import { migrateLegacyState } from "../src/migrate-state.js";
import { agentsInstall, getAgentsMdSection, getInvocationExample } from "../src/cli.js";

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("Aider integration contract", () => {
  it("uses /engram as the explicit Aider invocation hint", () => {
    expect(getInvocationExample("aider")).toBe("/engram .");
  });

  it("writes AGENTS.md rules without hook-specific Codex/OpenCode details", () => {
    const section = getAgentsMdSection("aider");

    expect(section).toContain("use the installed `engram` skill");
    expect(section).toContain(".engram/cache/");
    expect(section).toContain(
      "git rm --cached .engram/branch.json .engram/worktree.json .engram/needs_update",
    );
    expect(section).not.toContain("$graphify");
    expect(section).not.toContain(".codex/hooks.json");
    expect(section).not.toContain(".opencode/plugins");
  });

  it("installs project-scoped Aider instructions via AGENTS.md only", () => {
    const dir = mkdtempSync(join(tmpdir(), "graphify-aider-"));
    tempDirs.push(dir);

    agentsInstall(dir, "aider");

    const agents = readFileSync(join(dir, "AGENTS.md"), "utf-8");
    expect(agents).toContain("## engram");
    expect(agents).toContain("use the installed `engram` skill");
    expect(existsSync(join(dir, ".codex", "hooks.json"))).toBe(false);
    expect(existsSync(join(dir, "opencode.json"))).toBe(false);
  });

  it("installs Aider snippets that resume semantic extraction after converting legacy state", async () => {
    const home = mkdtempSync(join(tmpdir(), "graphify-aider-home-"));
    tempDirs.push(home);

    const previousHome = process.env.HOME;
    const previousArgv = process.argv;
    process.env.HOME = home;

    try {
      const { main } = await import("../src/cli.js");
      process.argv = ["node", "graphify", "install", "--platform", "aider"];
      await main();

      const skillPath = join(home, ".aider", "engram", "SKILL.md");
      const skill = readFileSync(skillPath, "utf-8");
      expect(skill).toContain("sequential extraction on Aider");
      expect(skill).toContain("Semantic extraction: N files (sequential - Aider)");
      expect(skill).toContain("Scrap annotation in assistant mode");
      expect(skill).not.toContain("MANDATORY: You MUST use the Agent tool here.");

      const semanticSection = skill.slice(
        skill.indexOf("#### Part B - Semantic extraction (sequential extraction on Aider)"),
        skill.indexOf("#### Part C - Merge AST + semantic into final extraction"),
      );
      const snippets = Array.from(semanticSection.matchAll(/```bash\n([\s\S]*?)```/g), (match) => match[1]);
      expect(snippets).toHaveLength(3);
      const run = (snippet: string) => execFileSync("bash", ["-c", snippet], { cwd: home, encoding: "utf-8" });

      const state = join(home, ".engram");
      mkdirSync(state);
      writeFileSync(join(home, "package.json"), "{}");
      const fakeEngram = join(home, "node_modules", "@sentropic", "engram");
      mkdirSync(fakeEngram, { recursive: true });
      writeFileSync(join(fakeEngram, "index.js"), [
        "exports.checkSemanticCache = files => [[], [], [], files];",
        "exports.saveSemanticCache = nodes => nodes.length;",
      ].join("\n"));
      const writeState = (name: string, value: unknown) => writeFileSync(join(state, name), JSON.stringify(value));
      writeState(".graphify_detect.json", { files: { documents: ["legacy.md"] } });
      writeState(".graphify_cached.json", { nodes: [{ id: "cached" }], edges: [] });
      writeState(".graphify_semantic_new.json", { nodes: [{ id: "legacy" }], edges: [] });
      writeState(".graphify_uncached.txt", "legacy.md");

      migrateLegacyState({ root: home, apply: true, env: {} });
      expect(existsSync(join(state, ".graphify_detect.json"))).toBe(false);
      run(snippets[0]);
      expect(readFileSync(join(state, ".engram_uncached.txt"), "utf-8")).toBe("legacy.md");
      expect(run(snippets[1])).toContain("Cached 1 files");
      run(snippets[2]);
      const merged = () => JSON.parse(readFileSync(join(state, ".engram_semantic.json"), "utf-8"));
      expect(merged().nodes).toEqual([{ id: "cached" }, { id: "legacy" }]);

      writeState(".engram_detect.json", { files: { documents: ["current.md"] } });
      writeState(".engram_cached.json", { nodes: [{ id: "current-cache" }], edges: [] });
      writeState(".engram_semantic_new.json", { nodes: [{ id: "current" }, { id: "second" }], edges: [] });
      run(snippets[0]);
      expect(readFileSync(join(state, ".engram_uncached.txt"), "utf-8")).toBe("current.md");
      expect(run(snippets[1])).toContain("Cached 2 files");
      run(snippets[2]);
      expect(merged().nodes).toEqual([{ id: "current-cache" }, { id: "current" }, { id: "second" }]);

      const cleanup = semanticSection.match(/Clean up temp files: `([^`]+)`/)?.[1];
      expect(cleanup).toBeDefined();
      run(cleanup!);
      for (const prefix of [".engram_", ".graphify_"]) {
        for (const name of ["cached.json", "uncached.txt", "semantic_new.json"]) {
          expect(existsSync(join(state, prefix + name))).toBe(false);
        }
      }
      expect(existsSync(join(state, ".engram_semantic.json"))).toBe(true);
    } finally {
      process.argv = previousArgv;
      if (previousHome === undefined) {
        delete process.env.HOME;
      } else {
        process.env.HOME = previousHome;
      }
    }
  });
});
