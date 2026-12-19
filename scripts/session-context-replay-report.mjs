#!/usr/bin/env node
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..");
const DEFAULT_FIXTURE = join(ROOT, "tests/fixtures/session-replay/claude-code-retry.jsonl");

async function loadReplayHelper() {
  const builtEngine = join(ROOT, "engram-memory/dist/session-front-engine.js");
  if (!existsSync(builtEngine)) {
    throw new Error("engram-memory build missing: run `npm --prefix engram-memory run build` first");
  }
  const { outputFiles } = await build({
    entryPoints: [join(ROOT, "tests/helpers/claude-code-replay.ts")],
    bundle: true,
    write: false,
    platform: "node",
    // Native addons are loaded lazily by the SQLite store only; never bundle them into the replay helper.
    external: ["fs-ext", "*.node"],
    format: "esm",
    banner: {
      js: `import { createRequire as __createRequire } from "node:module"; const require = __createRequire(${JSON.stringify(pathToFileURL(join(ROOT, "package.json")).href)});`,
    },
  });
  const encoded = Buffer.from(outputFiles[0].contents).toString("base64");
  return import(`data:text/javascript;base64,${encoded}`);
}

export async function formatReplayReport(fixturePath) {
  const resolved = resolve(fixturePath ?? DEFAULT_FIXTURE);
  const rawBytes = readFileSync(resolved);
  const { replayClaudeCodeSession } = await loadReplayHelper();
  const run = await replayClaudeCodeSession(rawBytes);

  const lines = [
    `# Session Context Replay Report`,
    `Fixture: ${resolved}`,
    `Fixture digest: ${run.fixtureSha256}`,
    `Fixture size: ${run.fixtureBytes} bytes (${run.fixtureLines} lines)`,
    `Claude Code version: ${run.claudeCodeVersion}`,
    `Session ID: ${run.sessionId}`,
    `Session pseudo ID: ${run.sessionPseudoId}`,
    `Model calls: ${run.modelCalls}`,
    ``,
    `| Step | Line | Event | Noted | Mode | Injected slices | Injected size |`,
    `| --- | ---: | --- | --- | --- | --- | ---: |`,
  ];

  for (const step of run.steps) {
    const slices = step.injectedSlices.length > 0 ? step.injectedSlices.join(", ") : "-";
    const noted = step.notedSummary.replace(/\|/g, "\\|");
    lines.push(
      `| ${step.stepIndex} | ${step.sourceLine} | ${step.kind} | ${noted} | ${step.injectedMode} | ${slices} | ${step.injectedBytes} B |`,
    );
  }

  if (run.compactionCheck) {
    const c = run.compactionCheck;
    lines.push(
      ``,
      `Compaction boundary (step ${c.stepIndex}):`,
      `- Check 1 (no request or decision missing): ${c.pinnedRequestPresent && c.decisionsPresent ? "proven on the recording" : "FAILED"}`,
      `- Check 2 (view under default viewMaxTokens=${run.viewMaxTokens}): ${c.viewBytes} B (${c.viewTokens} tokens at 3 B/token; within ceiling=${c.withinDefaultCeiling}, measured and not enforced by row 6)`,
      `- Check 3 (model-authored item cites raw event): not exercised (model calls = ${run.modelCalls})`,
      `- Same sessionPseudoId across compaction: ${c.sameSessionPseudoId}`,
    );
  }

  return `${lines.join("\n")}\n`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const target = process.argv[2] ?? DEFAULT_FIXTURE;
    process.stdout.write(await formatReplayReport(target));
  } catch (error) {
    console.error(`FAIL: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
