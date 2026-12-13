import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

export function isOwnedCommittedPlan(path) {
  // The owned fixture emits this header. External input needs a digest before JSON decoding.
  return /^[\t\n\r ]*\{[\t\n\r ]*"schema"[\t\n\r ]*:[\t\n\r ]*"engram_corpus_committed_plan_v1"[\t\n\r ]*[,}]/.test(readFileSync(path, "utf8"));
}
export async function packPilot(args) {
  if (!args.expectedSha256) throw new Error("source-plan: --input-sha256 is required [corpus-pilot-input-digest]");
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
