import { spawnSync } from "node:child_process";
import { cpSync, lstatSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";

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

function buildBundles(args) {
  const require = createRequire(import.meta.url);
  const tsup = require.resolve("tsup/dist/cli-default.js");
  const separator = args.indexOf("--");
  const options = separator === -1 ? args : args.slice(0, separator);
  const informational = options.some((arg) => ["--help", "-h", "--version", "-v"].includes(arg));
  const cwd = process.cwd();
  const outDir = informational ? undefined : resolveOutDir(args, cwd);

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
  }

  const result = spawnSync(process.execPath, [tsup, ...args], { stdio: "inherit" });
  if (result.error) throw result.error;
  if (result.status === 0 && outDir) {
    cpSync("src/bpmn-profile/vendor", join(outDir, "vendor"), { recursive: true });
  }
  process.exitCode = result.status ?? 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  buildBundles(process.argv.slice(2));
}
