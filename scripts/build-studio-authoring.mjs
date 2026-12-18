// Offline handoff. Only raw file hashes here. Structured preimages belong to Core.
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { build } from "esbuild";

const entry = "src/studio-authoring/index.ts";
const contracts = "contracts/studio";
const output = ".tmp/studio-authoring-v1";
const asset = name => join(output, name);
const fileDigest = bytes => createHash("sha256").update(bytes).digest("hex");
const hash = name => fileDigest(readFileSync(name));
const pins = JSON.parse(readFileSync(join(contracts, "sha256.json"), "utf8"));
mkdirSync(asset("fixtures"), { recursive: true });
const inputs = ["ontology-authoring-v1.json", "fixtures/scene.json", "fixtures/neutral.json",
  "fixtures/vectors.json", "fixtures/refusals.json"];
const built = await build({ entryPoints: [entry], platform: "neutral", target: "es2022", format: "esm",
  bundle: true, minify: true, write: false });
const moduleBytes = built.outputFiles[0].contents;
const { verifyAsset } = await import("data:text/javascript;base64," + Buffer.from(moduleBytes).toString("base64"));
for (const name of inputs) {
  const path = join(contracts, name);
  const bytes = readFileSync(path);
  verifyAsset(fileDigest(bytes), pins[name]);
  writeFileSync(asset(name), bytes);
}
writeFileSync(asset("index.mjs"), moduleBytes);
copyFileSync("LICENSE", asset("LICENSE"));
execFileSync("nice", ["-n", "19", process.execPath, "node_modules/typescript/bin/tsc", "--ignoreConfig",
  "--target", "es2022", "--module", "esnext", "--moduleResolution", "bundler", "--lib", "es2022",
  "--strict", "--skipLibCheck", "--declaration", "--emitDeclarationOnly", "--rootDir", "src",
  "--outDir", asset("types"), entry], { stdio: "inherit" });
writeFileSync(asset("index.d.mts"), 'export * from "./types/studio-authoring/index.js";\n');
const files = ["index.mjs", "index.d.mts", "LICENSE", ...inputs,
  ...readdirSync(asset("types"), { recursive: true }).filter(n => n.endsWith(".d.ts")).map(n => "types/" + n)];
const manifest = Object.fromEntries(files.sort().map(name => [name, hash(asset(name))]));
writeFileSync(asset("manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
