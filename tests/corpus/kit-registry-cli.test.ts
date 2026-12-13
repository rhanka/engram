import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, expect, it } from "vitest";

const cli = fileURLToPath(new URL("../../scripts/pack-corpus.mjs", import.meta.url));
const version = "1.2.3";
const fixture = readFileSync(new URL("../fixtures/corpus/kit-registry/engram-1.2.3.tgz", import.meta.url));
const metadata = {
  version,
  "dist.integrity": `sha512-${createHash("sha512").update(fixture).digest("base64")}`,
  "dist.shasum": createHash("sha1").update(fixture).digest("hex"),
};

let work: string;
beforeEach(() => {
  const scratch = join(process.cwd(), ".tmp");
  mkdirSync(scratch, { recursive: true });
  work = mkdtempSync(join(scratch, "kit-registry-cli-"));
});
afterEach(() => rmSync(work, { recursive: true, force: true }));

function pack(selector: string[], registry = metadata, tarball = fixture) {
  const npm = join(work, "npm-fixture.mjs");
  const log = join(work, "npm.log");
  const out = join(work, "out");
  writeFileSync(join(work, "fixture.tgz"), tarball);
  writeFileSync(join(work, "metadata.json"), JSON.stringify(registry));
  writeFileSync(npm, `#!${process.execPath}
import { appendFileSync, copyFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
const args = process.argv.slice(2);
const work = import.meta.dirname;
appendFileSync(join(work, "npm.log"), JSON.stringify(args) + "\\n");
if (args[0] === "pack") {
  const destination = args[args.indexOf("--pack-destination") + 1];
  copyFileSync(join(work, "fixture.tgz"), join(destination, "fixture.tgz"));
  console.log("fixture.tgz");
} else if (args[0] === "view") {
  console.log(readFileSync(join(work, "metadata.json"), "utf8"));
} else {
  throw new Error("unexpected npm command: " + args[0]);
}
`, { mode: 0o755 });
  const result = spawnSync(process.execPath, [cli, "--kit", "--out", out, "--engram-version", ...selector], {
    encoding: "utf8",
    env: { ...process.env, SUBSTRATE_NPM_BIN: npm },
  });
  expect(result.error).toBeUndefined();
  expect(result.status).toBe(1);
  const commands: string[][] = existsSync(log)
    ? readFileSync(log, "utf8").trimEnd().split("\n").map((line) => JSON.parse(line))
    : [];
  return { stderr: result.stderr, commands, kitExists: existsSync(join(out, "engram-corpus-writer-v1")) };
}

it.each([version, "9007199254740991.0.0-rc.1+build.001"])("refuses a tampered tarball for %s before writing the kit", (selector) => {
  const tampered = Buffer.from(fixture);
  tampered[0] ^= 1;
  const { stderr, kitExists, commands } = pack([selector], { ...metadata, version: selector }, tampered);
  expect(stderr).toMatch(/mismatch: dist\.integrity .*dist\.shasum/);
  expect(kitExists).toBe(false);
  expect(commands.map(([command, spec]) => [command, spec])).toEqual([
    ["pack", `@sentropic/engram@${selector}`], ["view", `@sentropic/engram@${selector}`],
  ]);
});

it.each(["1.2.4", "1.2.3+different"])("refuses registry version %s when the tarball matches both digests", (registryVersion) => {
  const { stderr, kitExists, commands } = pack([version], { ...metadata, version: registryVersion });
  expect(stderr).toMatch(/registry version mismatch/);
  expect(kitExists).toBe(false);
  expect(commands.some(([command]) => command === "install")).toBe(false);
});

it.each([
  null, "latest", "^1.2.3", "v1.2.3", "01.2.3", "1.02.3", "1.2.03",
  "9007199254740992.0.0", "0.9007199254740992.0", "0.0.9007199254740992",
  "1.2.3-01", "1.2.3-rc.01", "1.2.3-rc..1", "1.2.3+", "1.2.3+ci_1", "1.2.3\n",
  "1.2.3-rc.9007199254740992", `1.2.3+${"a".repeat(251)}`,
])("refuses selector %j before invoking npm", (selector) => {
  const { stderr, commands, kitExists } = pack(selector === null ? [] : [selector]);
  expect(stderr).toMatch(/--engram-version requires an exact/);
  expect(commands).toEqual([]);
  expect(kitExists).toBe(false);
});
