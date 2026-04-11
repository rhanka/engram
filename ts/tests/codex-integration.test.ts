import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { getAgentsMdSection, getInvocationExample } from "../src/cli.js";

describe("Codex integration contract", () => {
  it("uses $engram as the explicit Codex invocation hint", () => {
    expect(getInvocationExample("codex")).toBe("$engram .");
    expect(getInvocationExample("claude")).toBe("/engram .");
  });

  it("writes Codex-specific AGENTS instructions", () => {
    const section = getAgentsMdSection("codex");

    expect(section).toContain("use the installed `engram` skill");
    expect(section).toContain("`$engram ...`");
    expect(section).not.toContain("CLAUDE.md");
  });

  it("documents the Codex skill with Codex-native invocation and install flow", () => {
    const skill = readFileSync(new URL("../src/skills/skill-codex.md", import.meta.url), "utf-8");
    const readme = readFileSync(new URL("../../README.md", import.meta.url), "utf-8");

    expect(skill).toContain("trigger: $engram");
    expect(skill).toContain("engram codex install");
    expect(skill).toContain("codex mcp add engram");
    expect(skill).not.toContain("engram claude install");

    expect(readme).toContain("`$engram` in Codex");
    expect(readme).toContain("codex mcp add engram");
  });
});
