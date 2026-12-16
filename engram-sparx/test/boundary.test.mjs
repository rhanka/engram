// node --test scripts/sparx/test/boundary.test.mjs
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

// The extraction contract of scripts/sparx (README, "Extraction"): the directory moves as is into another repository.
const ROOT = fileURLToPath(new URL("..", import.meta.url));
// Installed packages (node_modules) are not part of the directory; links are not followed.
const walk = (dir) => readdirSync(dir, { withFileTypes: true }).filter((e) => e.name !== "node_modules" && !e.isSymbolicLink())
  .flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));
const FILES = walk(ROOT).sort();
const MODULES = FILES.filter((f) => f.endsWith(".mjs"));
const PACKAGES = ["yaml", "acorn", "saxes"];
const counted = (text) => {
  let n = 0, block = false;
  for (const raw of text.split("\n")) {
    const l = raw.trim();
    if (block) { if (l.includes("*/")) block = false; continue; }
    if (!l || l.startsWith("//")) continue;
    if (l.startsWith("/*")) { if (!l.includes("*/")) block = true; continue; }
    n++;
  }
  return n;
};
// Client and repository names, held base64-encoded so that this file does not name them either. Case-insensitive,
// on every file of the directory (code, tests, fixtures, documentation); no allowlist.
const NAMES = ["YmVuZXZh", "ZXhiZQ==", "by1iZQ==", "by1yZWY=", "cmZwbWRt", "c2N2Yg==", "aW5kaXZpZHU=", "aXRtMzYw", "ZG1jcg==", "c2hhcmVwb2ludA=="]
  .map((b) => Buffer.from(b, "base64").toString("utf8"));
const pattern = (name) => new RegExp(`(?<![a-z0-9])${name.replace(/[-]/g, "\\-")}`, "i");

test("no client or repository name in any file of the directory", () => {
  const hits = [];
  for (const f of FILES) {
    const text = readFileSync(f, "utf8");
    for (const name of NAMES) if (pattern(name).test(text) || pattern(name).test(relative(ROOT, f))) hits.push(`${relative(ROOT, f)}: ${name.length}-letter name`);
  }
  assert.deepEqual(hits, []);
});

test("imports: relative ones stay inside the directory, packages are node: built-ins and the three pinned ones", () => {
  for (const f of MODULES) {
    for (const [, spec] of readFileSync(f, "utf8").matchAll(/^\s*(?:import|export)\s[^;]*?\sfrom\s+"([^"]+)"/gm)) {
      if (spec.startsWith(".")) assert.ok(!relative(ROOT, resolve(dirname(f), spec)).startsWith(".."), `${relative(ROOT, f)} imports ${spec}`);
      else assert.ok(spec.startsWith("node:") || PACKAGES.includes(spec), `${relative(ROOT, f)} imports ${spec}`);
    }
  }
  const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
  assert.deepEqual(Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).sort(), [...PACKAGES].sort());
});

test("every Node module holds at most 150 counted lines; every non-test module is @ts-check", () => {
  for (const f of MODULES) {
    const text = readFileSync(f, "utf8");
    assert.ok(counted(text) <= 150, `${relative(ROOT, f)}: ${counted(text)} counted lines`);
    if (!f.includes(`${join(ROOT, "test")}`)) assert.match(text, /^(#!.*\n)?\/\/ @ts-check\n/, relative(ROOT, f));
  }
});

// The former prefix and the deployment wording of the first deliveries (README, "Extraction"), base64-encoded too:
// the former prefix named nowhere (the proven runs say « under its former prefix »); no operator machine name, no index of
// the first repository, no drive-letter lot path (a letter, a colon, separators, then v and a digit).
const FORMER = ["YmUtc3Bhcng=", "YmVfc3Bhcng="].map((b) => Buffer.from(b, "base64").toString("utf8"));
const WORDING = ["bGFwdG9w", "dmlld3Mgb2YgdGhlIGluZGV4"].map((b) => Buffer.from(b, "base64").toString("utf8"));
test("no former prefix outside its quoted record, no deployment wording, no drive-letter lot path", () => {
  const hits = [];
  for (const f of FILES) {
    const text = readFileSync(f, "utf8"), at = relative(ROOT, f);
    for (const name of FORMER) if (text.toLowerCase().includes(name)) hits.push(`${at}: former prefix`);
    for (const word of WORDING) if (text.toLowerCase().includes(word)) hits.push(`${at}: ${word.length}-letter deployment word`);
    if (/(?<![A-Za-z])[A-Za-z]:(\\|\/)+v\d/.test(text)) hits.push(`${at}: drive-letter lot path`);
  }
  assert.deepEqual(hits, []);
});
