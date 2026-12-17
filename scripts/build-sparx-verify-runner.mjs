import { createHash } from "node:crypto";
import { lstatSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const filename = "engram-sparx-verify.mjs";
const root = fileURLToPath(new URL("../", import.meta.url));
const buildRoot = resolve(root, "build");
const outDir = resolve(root, process.argv[2] ?? "build/sparx-verify-runner");
const file = join(outDir, filename);

if (outDir !== buildRoot && !outDir.startsWith(buildRoot + sep)) {
  throw new Error("Refusing output outside build/: " + outDir);
}
// Check the targets and their ancestors before recursive mkdir can follow a link.
function rejectLink(path) {
  if (lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink()) {
    throw new Error("Refusing possible output outside build/ via symbolic link: " + path);
  }
}
for (let dir = outDir; ; dir = dirname(dir)) {
  rejectLink(dir);
  if (dir === buildRoot) break;
}
rejectLink(file);
rejectLink(file + ".sha256");

const { outputFiles, metafile } = await build({
  absWorkingDir: root,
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
mkdirSync(outDir, { recursive: true });
writeFileSync(file, bytes);
writeFileSync(file + ".sha256", sha256 + "  " + filename + "\n");
console.log(file, bytes.length, "bytes", sha256);
