import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { afterAll, expect, test } from "vitest";
import * as grammars from "../../src/corpus/pilot-grammar.js";
import { sha } from "../fixtures/corpus/pilot-repos.js";

const producer = (JSON.parse(readFileSync("engram-live/grammar-manifest.json", "utf8")) as
  { languages: Record<string, { sha256: string }> }).languages;
const pinned = (language: string) => `sha256:${producer[language]!.sha256}`;
const planRust = "sha256:" + "0dac14947cb04d94466e3df659f80a4e264c216a60b3eda175eae4cf12ed7a8d";
const rustBytes = Buffer.from("a small stand-in for the plan's rust grammar\n");
const wrongBytes = Buffer.from("some other rust grammar\n");
const tmp = resolve(".tmp");
mkdirSync(tmp, { recursive: true });
const root = mkdtempSync(join(tmp, "c07b-grammar-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

const file = (name: string, bytes: Buffer) => { const path = join(root, name); writeFileSync(path, bytes); return path; };
const lock = (pins: Record<string, string>, name = "grammars.lock.json") => {
  const bytes = Buffer.from(`${JSON.stringify({ schema: "graphlm_grammars_v1", grammars:
    Object.fromEntries(Object.entries(pins).map(([language, digest]) => [language, digest.slice("sha256:".length)])) }, null, 2)}\n`);
  return { bytes, path: file(name, bytes) };
};

function resolveWith(pins: Record<string, string>, options: { grammarFiles?: string[]; lock?: string; lockSha256?: string } = {}) {
  const sealed = lock(pins, `lock-${Object.values(pins).join("").slice(7, 15)}-${options.grammarFiles?.length ?? 0}.json`);
  const args = { root: process.cwd(), languages: Object.keys(pins).sort() as ("typescript" | "rust")[], grammars: pins,
    lockSha256: options.lockSha256 ?? sha(sealed.bytes), grammarLockFile: options.lock ?? sealed.path, grammarFiles: options.grammarFiles };
  return grammars.resolvePilotGrammars(args);
}

test("refuse a language whose producer grammar is not the plan pin, naming the language and both digests", () => {
  expect(() => resolveWith({ rust: planRust })).toThrow(new RegExp(`rust.*${planRust.slice(7)}.*${producer.rust!.sha256}.*corpus-pilot-grammar`));
});

test("refuse a supplied grammar whose bytes are not the plan pin, naming the supplied digest", () => {
  const supplied = file("other-rust.wasm", wrongBytes);
  expect(() => resolveWith({ rust: planRust }, { grammarFiles: [`rust=${supplied}`] }))
    .toThrow(new RegExp(`rust.*${planRust.slice(7)}.*${sha(wrongBytes).slice(7)}.*corpus-pilot-grammar`));
});

test("accept a supplied grammar whose bytes are the plan pin and record its source", () => {
  const supplied = file("plan-rust.wasm", rustBytes), plan = `sha256:${sha(rustBytes).slice(7)}`;
  const resolved = resolveWith({ rust: plan }, { grammarFiles: [`rust=${supplied}`] });
  expect([...resolved].map(([language, grammar]) => [language, grammar.source, grammar.digest]))
    .toEqual([["rust", "supplied-file", plan]]);
  expect(resolved.get("rust")!.bytes.equals(rustBytes)).toBe(true);
});

test("use the producer manifest when its grammar equals the plan pin", () => {
  const resolved = resolveWith({ typescript: pinned("typescript") });
  expect(resolved.get("typescript")!.source).toBe("producer-manifest");
  expect(resolved.get("typescript")!.bytes.equals(readFileSync(join("node_modules/tree-sitter-typescript/tree-sitter-typescript.wasm")))).toBe(true);
});

test("prefer the producer manifest over an equally correct supplied file", () => {
  const supplied = file("also-typescript.wasm", readFileSync(join("node_modules/tree-sitter-typescript/tree-sitter-typescript.wasm")));
  expect(resolveWith({ typescript: pinned("typescript") }, { grammarFiles: [`typescript=${supplied}`] }).get("typescript")!.source)
    .toBe("producer-manifest");
});

test("require the grammar lock and cross-check every pinned grammar against it", () => {
  const pins = { rust: pinned("rust") };
  expect(() => resolveWith(pins, { lock: join(root, "absent.lock.json") })).toThrow(/absent\.lock\.json.*corpus-pilot-grammar/);
  expect(() => resolveWith(pins, { lockSha256: sha("another lock") })).toThrow(/grammars\.lock\.json.*pins .*corpus-pilot-grammar/);
  const bytes = Buffer.from(`${JSON.stringify({ schema: "graphlm_grammars_v1", grammars: { typescript: producer.typescript!.sha256 } })}\n`);
  const partial = file("typescript-only.lock.json", bytes);
  expect(() => resolveWith(pins, { lock: partial, lockSha256: sha(bytes) }))
    .toThrow(new RegExp(`rust.*${pins.rust.slice(7)}.*corpus-pilot-grammar`));
});

test("refuse a malformed supplied grammar option instead of guessing the language", () => {
  expect(() => resolveWith({ rust: pinned("rust") }, { grammarFiles: ["typescript"] })).toThrow(/typescript: --grammar expects.*corpus-pilot-grammar/);
  const supplied = file("twice.wasm", rustBytes);
  expect(() => resolveWith({ rust: pinned("rust") }, { grammarFiles: [`rust=${supplied}`, `rust=${supplied}`] })).toThrow(/rust.*twice.*corpus-pilot-grammar/);
});
