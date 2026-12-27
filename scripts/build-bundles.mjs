import { spawnSync } from "node:child_process";
import { cpSync, lstatSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { generateSheetBrowserData } from "./gen-sheet-browser-data.mjs";

export function resolveOutDir(args, cwd) {
  const destinations = new Map();
  for (let index = 0; index < args.length; index++) {
    const arg = args[index];
    if (arg === "--") break;
    const flag = arg.split("=", 1)[0];
    if (flag !== "--out-dir" && flag !== "-d") continue;
    const inline = arg.slice(flag.length + 1);
    const value = inline || args[++index];
    if (!value || (!inline && value.startsWith("-")) || destinations.has(flag)) {
      throw new Error(`Expected a single directory for ${flag}`);
    }
    destinations.set(flag, value);
  }
  // tsup's CLI parser gives the short alias precedence when both are present.
  return resolve(cwd, destinations.get("-d") ?? destinations.get("--out-dir") ?? "dist");
}

async function buildBundles(args) {
  const require = createRequire(import.meta.url);
  const tsup = require.resolve("tsup/dist/cli-default.js");
  const separator = args.indexOf("--");
  const options = separator === -1 ? args : args.slice(0, separator);
  const informational = options.some((arg) => ["--help", "-h", "--version", "-v"].includes(arg));
  const cwd = process.cwd();
  const outDir = informational ? undefined : resolveOutDir(args, cwd);
  // P18 (M2): the input graph of every shipped bundle is build evidence, written by tsup.config.ts beside the output
  // directory. It is stale exactly when the bundles are, so it is cleaned with them and its absence after a successful
  // build is a build failure, not a missing optional file.
  const evidenceDir = outDir ? join(dirname(outDir), ".metafiles") : undefined;

  if (outDir) {
    const cwdFromOutput = relative(outDir, cwd);
    if (!cwdFromOutput || (!isAbsolute(cwdFromOutput) && cwdFromOutput !== ".." && !cwdFromOutput.startsWith(`..${sep}`))) {
      throw new Error(`Cannot clean the project directory or an ancestor: ${outDir}`);
    }
    const existingOutput = lstatSync(outDir, { throwIfNoEntry: false });
    if (existingOutput && !existingOutput.isDirectory()) {
      throw new Error(`Output path is not a directory: ${outDir}`);
    }
    rmSync(outDir, { recursive: true, force: true });
    rmSync(evidenceDir, { recursive: true, force: true });
  }

  // M1: the browser data — the inlined descriptor and the precomputed constant digests — is a prerequisite
  // of the bundles themselves, not of the npm scripts that happen to call this wrapper: `predev` and a
  // standalone `build:bundles` on a clean checkout must resolve `descriptor-inline.generated.js` too.
  console.log(await generateSheetBrowserData());

  const result = spawnSync(process.execPath, [tsup, ...args], { stdio: "inherit" });
  if (result.error) throw result.error;
  if (result.status === 0 && outDir) {
    cpSync("src/bpmn-profile/vendor", join(outDir, "vendor"), { recursive: true });
    const l04 = "tests/fixtures/corpus/l04";
    const wireAssets = join(outDir, "corpus-wire");
    mkdirSync(join(wireAssets, "schemas"), { recursive: true });
    for (const file of ["schemas/session-handoff-v1.json", "schemas/latent-query-v1.json",
      "schemas/learning-receipt-v1.json", "LICENSE-CONTRACTS"]) {
      cpSync(join(l04, file), join(wireAssets, file));
    }
    const evidence = readdirSync(evidenceDir ?? "", { withFileTypes: true }).filter((entry) => entry.isFile() && entry.name.endsWith(".json"));
    if (evidence.length === 0) throw new Error(`The build wrote no metafile evidence: ${evidenceDir} is empty`);
    console.log(`metafile evidence: ${evidence.length} builds in ${evidenceDir}`);
  }
  process.exitCode = result.status ?? 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await buildBundles(process.argv.slice(2));
}
