import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

export function isPilotPlan(path) {
  const text = readFileSync(path, "utf8");
  try { return JSON.parse(text)?.schema === "graphlm_source_plan_v1"; }
  catch { return /"schema"\s*:\s*"graphlm_source_plan_v1"/.test(text); }
}
export async function packPilot(args) {
  const { build } = await import("esbuild");
  const scratch = join(args.root, ".tmp");
  mkdirSync(scratch, { recursive: true });
  const folder = mkdtempSync(join(scratch, "c07-writer-"));
  const entry = join(folder, "writer.mjs");
  try {
    await build({ absWorkingDir: args.root, entryPoints: ["src/corpus/pilot-assembly.ts"], outfile: entry,
      bundle: true, packages: "external", platform: "node", format: "esm", target: "node20" });
    const extractor = "sha256:" + createHash("sha256").update(readFileSync(entry)).digest("hex");
    const { assemblePilot } = await import(pathToFileURL(entry).href);
    return await assemblePilot({ ...args, extractor });
  } finally { rmSync(folder, { recursive: true, force: true }); }
}
