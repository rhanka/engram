import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as childProcess from "node:child_process";
import * as unpdf from "unpdf";
import { formatAssistantPath, quoteArgument } from "../src/assistant-extraction.js";
import { main } from "../src/cli.js";

vi.mock("node:child_process", { spy: true });
vi.mock("unpdf", { spy: true });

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
  const shell = process.platform === "win32" ? "PowerShell" : "Bash";
  expect(instructions()).toContain(`Validate the saved JSON in ${shell}.`);
  expect(instructions().trim()).toMatch(/\n~~~\nengram profile validate-extraction --profile-state .+ --input .+\n~~~$/);
});

it("validates and prepares a profile before its generated inputs exist", async () => {
  const generated = join(project, "derived", "ocr");
  rmSync(generated, { recursive: true });

  await runCli("profile", "validate", "--root", project);
  await runCli("profile", "dataprep", project);
  await runCli("extract", project, "--backend", "claude-cli");

  expect(existsSync(generated)).toBe(false);
  expect(instructions()).toContain("raw/manuals/manual.md");
});

it("refuses a file in place of a generated directory", async () => {
  const generated = join(project, "derived", "ocr");
  rmSync(generated, { recursive: true });
  writeFileSync(generated, "This is a file.");

  await expect(runCli("profile", "validate", "--root", project)).rejects.toThrow(/inputs\.generated\[0\].*ENOTDIR/);
});

it("refuses a missing corpus directory", async () => {
  rmSync(join(project, "raw", "manuals"), { recursive: true });

  await expect(runCli("profile", "validate", "--root", project)).rejects.toThrow(/inputs\.corpus\[0\].*ENOENT/);
});

it("writes the active profile prompt before handing instructions to the session", async () => {
  const { logs } = await runCli("extract", project, "--backend", "claude-cli");
  const promptPath = join(project, ".engram/profile/profile-prompt.md");
  const prompt = readFileSync(promptPath, "utf8");
  expect(prompt).toContain("equipment-maintenance-demo");
  expect(prompt).toContain("MaintenanceProcess");
  expect(prompt).toContain("requires_tool");
  expect(instructions()).toContain("`" + promptPath + "`");
  expect(instructions()).not.toContain("JSON-encoded path");
  expect(logs.trimEnd().split("\n").at(-1)).toMatch(/wrote assistant instructions to /);
  expect(logs.trimEnd().endsWith(join(project, ".engram/scratch/assistant-extract-instructions.md"))).toBe(true);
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
  expect(instructions()).toContain(join("raw", "manuals", "manual.md"));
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
  const assignment = handoff.split("\n").find((line) => line.startsWith("- ") && line.includes("new-line.md"));
  expect(assignment).toContain(JSON.stringify(source));
  expect(assignment).toContain("(JSON-encoded path)");
  expect(handoff).not.toContain(name);
  const command = handoff.trim().split("\n").at(-2);
  expect(command).toMatch(/^engram profile validate-extraction .*\\n.* --input /);
  const argumentsReceived = childProcess.execFileSync("bash", ["-c", 'engram() { printf "%s\\0" "$@"; }; ' + command], { encoding: "utf8" });
  expect(argumentsReceived.split("\0")).toEqual([
    "profile", "validate-extraction", "--profile-state", join(out, ".engram/profile/profile-state.json"),
    "--input", join(out, ".engram/.engram_semantic.json"), "",
  ]);
  expect(result.logs).not.toContain("output \x60's\nfolder");
  expect(result.logs).toContain("(JSON-encoded path)");
});

it("shows ordinary paths verbatim and labels only paths that need JSON decoding", () => {
  for (const path of [String.raw`C:\Drafts\$spec.md`, String.raw`\\server\share\manual.md`, "a 'quoted' `file`.md"]) {
    expect(formatAssistantPath(path)).toBe(path);
  }
  expect(formatAssistantPath("`spec` ", true)).toBe("`` `spec`  ``");
  expect(formatAssistantPath("spec\u007f\u2028.md", true)).toBe('`"spec\\u007f\\u2028.md"` (JSON-encoded path)');
});

it("quotes arguments for Bash and PowerShell on any host", () => {
  const quote = quoteArgument;
  expect(quote("a'b $`c", "Bash")).toBe("'a'\\''b $`c'");
  expect(quote("a'b\\c\n\r\u0085\u2028\u2029", "Bash")).toBe(String.raw`$'a\'b\\c\n\r\xc2\x85\xe2\x80\xa8\xe2\x80\xa9'`);
  expect(quote("a'b‘c’d‚e‛f\n\r\u0085\u2028\u2029", "PowerShell")).toBe("('a''b‘‘c’’d‚‚e‛‛f'+[char]10+''+[char]13+''+[char]133+''+[char]8232+''+[char]8233+'')");
  expect(quote(String.raw`C:\O’Brien\$` + "`draft", "PowerShell")).toBe("'C:\\O’’Brien\\$`draft'");
});

it("counts PDF pages without reading the text layer or running pdftotext", async () => {
  writeFileSync(join(project, "raw/manuals/two-pages.pdf"), "%PDF-1.4\n");
  const spawn = vi.mocked(childProcess.spawnSync);
  const { spawnSync: spawnOriginal } = await vi.importActual<typeof childProcess>("node:child_process");
  const getDocument = vi.mocked(unpdf.getDocumentProxy);
  const extractText = vi.mocked(unpdf.extractText);
  const destroy = vi.fn();
  spawn.mockClear();
  spawn.mockImplementation((command, ...args) => command === "pdfinfo"
    ? { pid: 0, output: [], stdout: "", stderr: "", status: 1, signal: null }
    : spawnOriginal(command, ...args));
  getDocument.mockResolvedValue({ numPages: 2, destroy } as unknown as Awaited<ReturnType<typeof unpdf.getDocumentProxy>>);
  extractText.mockClear();
  try {
    await runCli("extract", project, "--backend", "claude-cli");
    expect(instructions()).toMatch(/two-pages\.pdf.*pages 1–2/);
    expect(getDocument).toHaveBeenCalled();
    expect(destroy).toHaveBeenCalled();
    expect(extractText).not.toHaveBeenCalled();
    expect(spawn.mock.calls.map(([command]) => command)).not.toContain("pdftotext");
  } finally {
    spawn.mockRestore();
    getDocument.mockRestore();
  }
});

it("short-circuits prepared profile handoffs in every skill variant", async () => {
  const { readdirSync } = await import("node:fs");
  const handoff = "If the prepared assistant-extract-instructions.md exists, follow it and run nothing else. The generic extraction JSON is for projects without a profile.";
  const inlineJsonSkills = new Set(["skill.md", "skill-codex.md", "skill-droid.md", "skill-opencode.md", "skill-windows.md"]);
  for (const file of readdirSync("src/skills").filter((file) => /^skill.*\.(md|toml)$/.test(file))) {
    const skill = readFileSync(join("src/skills", file), "utf8");
    if (!skill.includes("## Configured Project Profiles")) continue;
    const [invocation, profiles] = skill.split("## Configured Project Profiles");
    expect(invocation, file).toContain(handoff);
    expect(profiles, file).toContain(handoff);
    if (inlineJsonSkills.has(file)) {
      expect(invocation, file).toContain("For projects without a profile, output exactly this JSON");
    } else if (file === "skill-gemini.toml") {
      expect(invocation, file).toContain("using the schema below for projects without a profile");
    }
  }
});

it("prioritizes the prepared handoff in Aider and limits the inline schema to projects without a profile", async () => {
  const cwd = process.cwd();
  try {
    process.chdir(project);
    await runCli("install", "--platform", "aider", "--project");
  } finally {
    process.chdir(cwd);
  }
  const skill = readFileSync(join(project, ".aider/engram/SKILL.md"), "utf8");
  const section = skill.split("#### Part B - Semantic extraction (sequential extraction on Aider)")[1];
  expect(section).toMatch(/^\s*If the prepared assistant-extract-instructions\.md exists, follow it and run nothing else\./);
  expect(section).toContain("using this exact schema for projects without a profile:");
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
  expect(instructions()).toMatch(/generate transcripts in (Bash|PowerShell):\n\n~~~\nengram profile dataprep .+\n~~~/);
});
