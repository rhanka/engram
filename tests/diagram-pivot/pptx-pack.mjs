// Same npm pack --json and permission-confined Node probe as live-package, without an install step.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
const root = resolve(here, "../..");
const pkg = "node_modules/@sentropic/engram";
const json = file => JSON.parse(readFileSync(file, "utf8"));
function run(cwd, cmd, args, input) {
  const env = { ...process.env, TMPDIR: cwd, NODE_PATH: "", NODE_OPTIONS: "", npm_config_offline: "true" };
  try {
    return execFileSync("nice", ["-n", "19", cmd, ...args], { cwd, env, encoding: "utf8", input, maxBuffer: 8 << 20 });
  } catch (error) {
    throw new Error(error.message + "\n" + error.stdout?.slice(0, 2000), { cause: error });
  }
}

function audit(build, installed) {
  const { inputs, outputs } = json(join(build, ".metafiles/esm-shared.json"));
  const files = new Set(["dist/codecs.js"]), sources = new Set(), external = new Set();
  for (const file of files) {
    assert.match(file, /^dist\/[\w.-]+\.js$/);
    const js = readFileSync(join(installed, file), "utf8");
    assert.equal(js, readFileSync(join(build, file), "utf8"));
    assert.doesNotMatch(js, /\b(?:fetch|require|import)\s*\(|\b(?:process|globalThis)\s*\./);
    const map = json(join(installed, file + ".map"));
    assert.doesNotMatch(JSON.stringify(map), /(?:tests\/diagram-pivot|pptx-packed-provider|pptx-port-fixture|2763f4b3d25623cf)/);
    const output = outputs[file];
    for (const source of Object.keys(output.inputs)) sources.add(source);
    for (const dep of output.imports) (dep.external ? external : files).add(dep.path);
  }
  assert.ok(files.size > 1, "expected shared chunks");
  assert.deepEqual([...external].map(id => id.replace(/^node:/, "")), ["crypto"]);
  for (const name of ["codecs", "to-pivot", "pptx/verify", "pptx/extract", "pptx/approved", "pptx/variant-shapes", "pptx/variant-geometry"]) {
    assert.ok(sources.has("src/diagram-pivot/" + name + ".ts"), name);
  }
  assert.ok(inputs["src/diagram-pivot/pptx/provider.ts"]);
  assert.equal(Object.keys(inputs).some(p => /(^|\/)tests\/|pptx-.*fixture|pptx-packed-provider/.test(p)), false);
  assert.deepEqual([...sources].filter(path => !path.startsWith("src/diagram-pivot/")).sort(), [
    "src/comment-safe.ts", "src/json-value.ts", "src/model-schemas.ts", "src/ontology-guardian/archi-archimate.ts",
    "src/ontology-guardian/archi-profile.ts", "src/ontology-guardian/canonical-core.ts", "src/ontology-guardian/canonical.ts",
    "src/ontology-guardian/diagram-matrix-data.ts", "src/ontology-guardian/diagram-schemas.ts",
    "src/ontology-guardian/digests.ts", "src/ontology-guardian/pin-0xy.ts",
    "src/ontology-guardian/types.ts", "src/sheet-ontology/format-version.ts",
    "src/sheet-ontology/version-aliases.ts",
  ]);
}

export function pack(dir, types) {
  const build = join(dir, "build"), consumer = join(dir, "consumer"), installed = join(consumer, pkg);
  mkdirSync(installed, { recursive: true });
  for (const path of ["src", "engram-memory/dist", "tsconfig.json", "package.json", "tsup.config.ts", "scripts/dts-entries.ts", "scripts/pdfjs-glyph-data.mjs"]) {
    cpSync(join(root, path), join(build, path), { recursive: true });
  }
  // Preserve real shared chunks. Only the gate suite needs the codecs-only declaration worker.
  writeFileSync(join(build, "packed.config.ts"), `
    import configs from "./tsup.config";
    const esm = configs.find(c => c.entry.codecs && c.splitting);
    const declarations = configs.find(c => c.entry.codecs && c.dts?.only);
    export default [{ ...esm, dts: false }, ...(${types} ? [declarations] : [])];
  `);
  run(build, process.execPath, [join(root, "node_modules/tsup/dist/cli-default.js"), "--config", "packed.config.ts"]);
  const [tar] = JSON.parse(run(build, "npm", ["pack", "--offline", "--ignore-scripts", "--loglevel=error", "--json", "--pack-destination", dir]));
  run(installed, "tar", ["-xzf", join(dir, tar.filename), "--strip-components=1"]);
  audit(build, installed);
  writeFileSync(join(consumer, "package.json"), '{"type":"module","private":true}');
  cpSync(join(here, "pptx-consumer.mjs"), join(consumer, "pptx-consumer.mjs"));
}

export function typeCheck(dir) {
  const cwd = join(dir, "consumer");
  cpSync(join(here, "pptx-consumer.types.ts"), join(cwd, "pptx-consumer.types.ts"));
  writeFileSync(join(cwd, "tsconfig.json"), JSON.stringify({
    compilerOptions: { module: "NodeNext", target: "ES2022", strict: true, noEmit: true, types: [] },
    files: ["pptx-consumer.types.ts"],
  }));
  const files = run(cwd, process.execPath, [join(root, "node_modules/typescript/lib/tsc.js"), "-p", ".", "--listFiles"]);
  const subpath = json(join(cwd, pkg, "package.json")).exports["./codecs"];
  assert.deepEqual(Object.entries(subpath), [["types", "./dist/codecs.d.ts"], ["import", "./dist/codecs.js"]]);
  assert.deepEqual(files.trim().split(/\r?\n/).filter(file => !file.includes("/typescript/lib/lib.")), [
    join(cwd, pkg, "dist/codecs.d.ts"), join(cwd, "pptx-consumer.types.ts"),
  ]);
}

export function consume(dir, data) {
  const cwd = join(dir, "consumer");
  const flag = process.allowedNodeEnvironmentFlags.has("--permission") ? "--permission" : "--experimental-permission";
  return JSON.parse(run(cwd, process.execPath, [flag, "--allow-fs-read=" + cwd, "pptx-consumer.mjs", root],
    JSON.stringify(data)));
}
