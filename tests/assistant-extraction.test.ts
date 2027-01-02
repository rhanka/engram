import { cpSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { main } from "../src/cli.js";

let project: string;
beforeEach(() => {
  project = mkdtempSync(".tmp/assistant-extraction-");
  cpSync("tests/fixtures/profile-demo", project, { recursive: true });
});

afterEach(() => {
  rmSync(project, { recursive: true, force: true });
});

async function runCli(...args: string[]) {
  const argv = process.argv;
  const logs = vi.spyOn(console, "log").mockImplementation(() => {});
  const warnings = vi.spyOn(console, "warn").mockImplementation(() => {});
  const exit = vi.spyOn(process, "exit").mockImplementation((code) => {
    throw new Error(`Unexpected CLI exit ${code}`);
  });
  try {
    process.argv = ["node", "engram", ...args];
    await main();
    return { logs: logs.mock.calls.flat().join("\n"), warnings: warnings.mock.calls.flat().join("\n") };
  } finally {
    process.argv = argv;
    logs.mockRestore();
    warnings.mockRestore();
    exit.mockRestore();
  }
}

function instructions(): string {
  return readFileSync(join(project, ".engram/scratch/assistant-extract-instructions.md"), "utf8");
}

it("names the active profile, explains citations and ends with validation", async () => {
  await runCli("extract", project, "--backend", "claude-cli");
  const state = JSON.parse(readFileSync(join(project, ".engram/profile/profile-state.json"), "utf8"));
  expect(instructions()).toContain(`Profile: ${state.profile_id} ${state.profile_version}`);
  expect(instructions()).toContain("source_file");
  expect(instructions()).toContain("page");
  expect(instructions().trim().split("\n").at(-1)).toMatch(/^\x60engram profile validate-extraction --profile-state .+ --input .+\x60$/);
});

it("writes the active profile prompt before handing instructions to the session", async () => {
  await runCli("extract", project, "--backend", "claude-cli");
  const promptPath = join(project, ".engram/profile/profile-prompt.md");
  const prompt = readFileSync(promptPath, "utf8");
  expect(prompt).toContain("equipment-maintenance-demo");
  expect(prompt).toContain("MaintenanceProcess");
  expect(prompt).toContain("requires_tool");
  expect(instructions()).toContain(promptPath);
});
