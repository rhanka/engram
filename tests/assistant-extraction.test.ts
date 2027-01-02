import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { main } from "../src/cli.js";

let project: string;
beforeEach(() => {
  project = resolve(mkdtempSync(".tmp/assistant-extraction-"));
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
  expect(instructions()).toContain(JSON.stringify(promptPath));
});

it("assigns page-marked fragments and routes images to the assistant first", async () => {
  writeFileSync(join(project, "raw/manuals/fragment.md"), "<!-- engram-page: 2 -->\nOpen the valve.\n\n<!-- engram-page: 5 -->\nClose the valve.\n");
  cpSync(join(project, "derived/full-page-screenshots/page-001.png"), join(project, "raw/manuals/diagram.png"));
  await runCli("extract", project, "--backend", "claude-cli");
  expect(instructions()).toMatch(/fragment\.md.*pages 2, 5/);
  expect(instructions()).toMatch(/diagram\.png.*page 1/);
  expect(instructions()).toContain("Read images and PDF pages directly");
  expect(instructions()).toContain("Use OCR only");
});

it("omits the project config and ontology even when the corpus includes them", async () => {
  const configPath = join(project, "engram.yaml");
  writeFileSync(configPath, readFileSync(configPath, "utf8").replace("- raw/manuals", "- ."));
  await runCli("extract", project, "--backend", "claude-cli");
  expect(instructions()).toContain("raw/manuals/manual.md");
  expect(instructions()).not.toContain("engram.yaml");
  expect(instructions()).not.toContain("ontology-profile.yaml");
  const detection = JSON.parse(readFileSync(join(project, ".engram/profile/semantic-detection.json"), "utf8"));
  expect(detection.files.document).not.toContainEqual(expect.stringMatching(/(?:engram|ontology-profile)\.yaml$/));
});

it("warns on invalid profile imports and accepts valid imports without a warning", async () => {
  const source = "raw/manuals/manual.md";
  const semanticPath = join(project, "answer.json");
  const node = { id: "procedure", label: "Valve procedure", file_type: "document", source_file: source, node_type: "Procedure" };
  const extraction = { nodes: [node], edges: [], hyperedges: [], input_tokens: 0, output_tokens: 0 };
  writeFileSync(semanticPath, JSON.stringify(extraction));

  const invalid = await runCli("extract", project, "--semantic", semanticPath, "--no-cluster");
  expect(invalid.warnings).toContain("missing_citation_source_file");
  expect(invalid.logs).toContain("no clustering");

  writeFileSync(semanticPath, JSON.stringify({ ...extraction, nodes: [{ ...node, citations: [{ source_file: source, page: 2 }] }] }));
  const valid = await runCli("extract", project, "--semantic", semanticPath, "--no-cluster");
  expect(valid.warnings).not.toContain("profile validation findings");
  expect(valid.logs).toContain("no clustering");
});

it("points a project Antigravity workflow to its installed skill and keeps the default global", async () => {
  const home = join(project, "home");
  mkdirSync(home);
  vi.stubEnv("HOME", home);
  vi.stubEnv("USERPROFILE", home);
  const cwd = process.cwd();
  const workflowPath = join(project, ".agents/workflows/engram.md");
  const globalSkill = ".gemini/config/skills/engram/SKILL.md";
  try {
    process.chdir(project);
    await runCli("install", "--platform", "antigravity", "--project");
    const workflow = readFileSync(workflowPath, "utf8");
    const projectSkill = workflow.match(/installed at (\S+)/)?.[1];
    expect(projectSkill).toBe(".agents/skills/engram/SKILL.md");
    expect(existsSync(join(project, projectSkill!))).toBe(true);
    expect(existsSync(join(home, globalSkill))).toBe(false);

    await runCli("install", "--platform", "antigravity");
    expect(readFileSync(workflowPath, "utf8")).toBe(workflow);
    expect(existsSync(join(home, globalSkill))).toBe(true);
  } finally {
    process.chdir(cwd);
    vi.unstubAllEnvs();
  }
});

it("uses the prepared profile JSON contract in the skill and documents the citation shape", async () => {
  await runCli("extract", project, "--backend", "claude-cli");
  const skill = readFileSync("src/skills/skill.md", "utf8");
  const prompt = readFileSync(join(project, ".engram/profile/profile-prompt.md"), "utf8");
  const handoff = skill.indexOf("assistant-extract-instructions.md");
  expect(handoff).toBeGreaterThan(0);
  expect(handoff).toBeLessThan(skill.indexOf("### Step 2 - Detect files"));
  expect(skill).toContain("node_type, relation, and citations");
  expect(instructions()).toContain('"citations": [{"source_file": "manual.pdf", "page": 2}]');
  expect(prompt).not.toContain('"citations": [{"source_file": "manual.pdf", "page": 2}]');
});

it.skipIf(process.platform === "win32" || process.getuid?.() === 0)("keeps unreadable sources in the handoff with fallback assignments", async () => {
  const { chmodSync } = await import("node:fs");
  for (const file of ["closed.md", "closed.pdf"]) {
    const path = join(project, "raw/manuals", file);
    writeFileSync(path, "Placeholder");
    chmodSync(path, 0o000);
  }
  await runCli("extract", project, "--backend", "claude-cli");
  expect(instructions()).toMatch(/closed\.md.*whole file/);
  expect(instructions()).toMatch(/closed\.pdf.*page count unavailable/);
});

it("excludes config and ontology detected through a folder symlink", async () => {
  const { symlinkSync } = await import("node:fs");
  const target = join(project, "fixture");
  cpSync("tests/fixtures/profile-demo", target, { recursive: true });
  const link = join(project, "linked");
  symlinkSync(target, link, "junction");
  const config = join(link, "engram.yaml");
  writeFileSync(config, readFileSync(config, "utf8").replace("- raw/manuals", "- ."));
  await runCli("extract", link, "--backend", "claude-cli");
  const detection = readFileSync(join(link, ".engram/profile/semantic-detection.json"), "utf8");
  expect(detection).toContain("manual.md");
  expect(detection).not.toMatch(/(?:engram|ontology-profile)\.yaml/);
});

it("keeps the ordinary extract artifacts for a mixed project with a profile", async () => {
  const { readdirSync } = await import("node:fs");
  const config = join(project, "engram.yaml");
  const authored = readFileSync(config, "utf8");
  writeFileSync(join(project, "valve.ts"), "export function openValve() { return 'open'; }\n");
  writeFileSync(config, authored.replace("profile:\n  path: profile/ontology-profile.yaml\n", ""));
  const state = join(project, ".engram");
  await runCli("extract", project, "--backend", "claude-cli");
  const before = readdirSync(state);
  const ast = readFileSync(join(state, ".engram_ast.json"), "utf8");
  expect(ast).toContain("openValve");
  rmSync(state, { recursive: true });
  writeFileSync(config, authored);
  await runCli("extract", project, "--backend", "claude-cli");
  expect(readdirSync(state)).toEqual([...before, "profile"].sort());
  expect(readFileSync(join(state, ".engram_ast.json"), "utf8")).toBe(ast);
  expect(readFileSync(join(state, ".engram_detect.json"), "utf8")).toContain("valve.ts");
  expect(readFileSync(join(state, "manifest.json"), "utf8")).toContain("valve.ts");
});

it("uses the normal extract paths when project configuration is malformed", async () => {
  writeFileSync(join(project, "engram.yaml"), "{broken");
  await runCli("extract", project, "--backend", "claude-cli");
  expect(instructions()).not.toContain("prepared profile prompt");
  const input = join(project, "answer.json");
  writeFileSync(input, '{"nodes":[],"edges":[]}');
  expect((await runCli("extract", project, "--semantic", input, "--no-cluster")).logs).toContain("no clustering");
});

it("validates partial semantic imports with missing generated directories", async () => {
  rmSync(join(project, "derived/ocr"), { recursive: true });
  const input = join(project, "answer.json");
  const node = { id: "valve", label: "Valve", file_type: "document", source_file: "manual.pdf" };
  writeFileSync(input, JSON.stringify({ nodes: [{ ...node, node_type: "Procedure" }] }));
  const args = ["extract", project, "--semantic", input, "--no-cluster"];
  const invalid = await runCli(...args);
  expect(invalid.warnings).toContain("missing_citation_source_file");
  expect(invalid.warnings).not.toMatch(/base_schema|citation_minimum|Could not validate/);
  writeFileSync(input, JSON.stringify({ nodes: [{ ...node, node_type: "Component", status: "needs_review", citations: [{ source_file: "manual.pdf", page: 2 }] }] }));
  expect((await runCli(...args)).warnings).not.toMatch(/profile validation findings|citation_minimum/);
  writeFileSync(input, JSON.stringify({
    nodes: [node, { ...node, id: "pump" }],
    edges: [{ source: "valve", target: "pump", relation: "references", confidence: "EXTRACTED", source_file: "manual.pdf", citations: [{ source_file: "manual.pdf" }] }],
  }));
  const generic = await runCli(...args);
  expect(generic.warnings).toContain("no items use the profile");
  expect(generic.warnings).not.toContain("unknown_relation");
});

it("validates workspace-relative PDF page images from a config under .engram", async () => {
  const originalConfig = join(project, "engram.yaml");
  const stateDir = join(project, ".engram");
  mkdirSync(stateDir);
  writeFileSync(join(stateDir, "config.yaml"), readFileSync(originalConfig, "utf8")
    .replace(/(path: |- )(?=profile\/|raw\/|references\/|derived\/)/g, "$1../")
    .replace("state_dir: .engram", "state_dir: ."));
  rmSync(originalConfig);
  await runCli("extract", project, "--backend", "claude-cli");
  rmSync(join(project, "derived/ocr"), { recursive: true });

  const image = ".engram/converted/pdf/page-2.png";
  mkdirSync(join(stateDir, "converted/pdf"), { recursive: true });
  writeFileSync(join(stateDir, "converted/pdf/page-2.prep.json"), JSON.stringify({
    source_file: "raw/manuals/manual.pdf", provider: "pdftoppm", page: 2,
  }));
  const input = join(project, "answer.json");
  const save = (page: number) => writeFileSync(input, JSON.stringify({ nodes: [{
    id: "valve", label: "Valve", file_type: "image", source_file: image,
    node_type: "Figure", citations: [{ source_file: image, page }],
  }], edges: [] }));
  const strictArgs = ["profile", "validate-extraction", "--profile-state", join(stateDir, "profile/profile-state.json"), "--input", input, "--json"];
  const importArgs = ["extract", project, "--semantic", input, "--no-cluster"];
  save(2);
  expect(JSON.parse((await runCli(...strictArgs)).logs).valid).toBe(true);
  expect((await runCli(...importArgs)).warnings).not.toContain("profile validation findings");
  save(1);
  await expect(runCli(...strictArgs)).rejects.toThrow("Unexpected CLI exit 1");
  expect((await runCli(...importArgs)).warnings).toContain("invalid_citation_page");
});

it.skipIf(process.platform === "win32")("keeps special source paths and the validation command on single lines", async () => {
  const name = "spec \x60(v2)\nnew-line.md";
  const source = join(project, "raw/manuals", name);
  writeFileSync(source, "A valve.");
  const out = join(project, "output \x60's\nfolder");
  const result = await runCli("extract", project, "--backend", "claude-cli", "--out", out);
  const handoff = readFileSync(join(out, ".engram/scratch/assistant-extract-instructions.md"), "utf8");
  expect(handoff.split("\n").find((line) => line.startsWith("- ") && line.includes("new-line.md"))).toContain(JSON.stringify(source));
  expect(handoff).not.toContain(name);
  const command = handoff.trim().split("\n").at(-1);
  expect(command).toMatch(/^\x60{2}engram profile validate-extraction .*\\u000a.* --input .*\x60{2}$/);
  expect(result.logs).not.toContain("output \x60's\nfolder");
});

it("short-circuits prepared profile handoffs in every skill variant", async () => {
  const { readdirSync } = await import("node:fs");
  const handoff = "If the prepared assistant-extract-instructions.md exists, follow it and run nothing else. The generic extraction JSON is for projects without a profile.";
  for (const file of readdirSync("src/skills").filter((file) => /^skill.*\.(md|toml)$/.test(file))) {
    const skill = readFileSync(join("src/skills", file), "utf8");
    if (!skill.includes("## Configured Project Profiles")) continue;
    const [invocation, profiles] = skill.split("## Configured Project Profiles");
    expect(invocation, file).toContain(handoff);
    expect(profiles, file).toContain(handoff);
  }
});

it("compresses page ranges and points large handoffs to the full source list", async () => {
  const dir = join(project, "raw/manuals");
  writeFileSync(join(dir, "marked.md"), [1, 2, 3, 5, 7, 8].map((page) => '<!-- engram-page: ' + page + ' -->\nText.').join("\n"));
  await runCli("extract", project, "--backend", "claude-cli");
  expect(instructions()).toMatch(/marked\.md.*pages 1–3, 5, 7–8/);
  for (let index = 0; index < 201; index++) writeFileSync(join(dir, "extra-" + index + ".md"), "A valve.");
  await runCli("extract", project, "--backend", "claude-cli");
  const fullList = join(project, ".engram/profile/semantic-detection.json");
  expect(instructions()).toContain(fullList);
  expect(instructions().match(/^- .*extra-\d+\.md/gm)?.length ?? 0).toBeLessThanOrEqual(200);
  expect(JSON.parse(readFileSync(fullList, "utf8")).files.document).toContain(join(dir, "extra-200.md"));
});

it("tells the assistant how to generate a transcript when direct media reading is unavailable", async () => {
  writeFileSync(join(project, "raw/manuals/recording.mp4"), "Placeholder");
  await runCli("extract", project, "--backend", "claude-cli");
  expect(instructions()).toContain("No transcript was prepared");
  expect(instructions()).toContain("engram profile dataprep");
});
