import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const filename = "engram-sparx-verify.mjs";
const outDir = process.argv[2] ?? "build/sparx-verify-runner";
const { outputFiles, metafile } = await build({
  absWorkingDir: fileURLToPath(new URL("../", import.meta.url)),
  entryPoints: ["src/sparx-verify-runner.ts"],
  outfile: filename,
  platform: "node",
  target: "node24",
  format: "esm",
  bundle: true,
  minify: true,
  legalComments: "inline",
  metafile: true,
  write: false,
});

if (outputFiles.length !== 1) throw new Error("Expected one standalone verifier");
for (const { path } of metafile.outputs[filename].imports) {
  if (path !== "node:fs" && path !== "node:crypto") throw new Error("Unexpected runtime import " + path);
}
const bytes = outputFiles[0].contents;
if (bytes.length > 512 * 1024) throw new Error("Verifier exceeds the 512 KiB budget");
const sha256 = createHash("sha256").update(bytes).digest("hex");
const file = join(outDir, filename);
mkdirSync(outDir, { recursive: true });
writeFileSync(file, bytes);
writeFileSync(file + ".sha256", sha256 + "  " + filename + "\n");
console.log(file, bytes.length, "bytes", sha256);
