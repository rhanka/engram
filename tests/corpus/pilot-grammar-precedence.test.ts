import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { afterAll, expect, test } from "vitest";
import { resolvePilotGrammars } from "../../src/corpus/pilot-grammar.js";
import { sha } from "../fixtures/corpus/pilot-repos.js";

const tmp = resolve(".tmp");
mkdirSync(tmp, { recursive: true });
const root = mkdtempSync(join(tmp, "c07b-precedence-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

const producerBytes = Buffer.from("the producer's rust grammar\n");
const otherBytes = Buffer.from("an unrelated rust grammar\n");
const producerDigest = sha(producerBytes);
const dir = (name: string) => { const path = join(root, name); mkdirSync(path, { recursive: true }); return path; };
const put = (path: string, bytes: Buffer | string) => { writeFileSync(path, bytes); return path; };
/** The `engram-live` producer manifest of a root, with the rust grammar it advertises on disk. */
function producerRoot(name: string, languages: unknown) {
  const at = dir(name);
  mkdirSync(join(at, "engram-live"), { recursive: true });
  mkdirSync(join(at, "grammars"), { recursive: true });
  put(join(at, "grammars/rust.wasm"), producerBytes);
  put(join(at, "engram-live/grammar-manifest.json"), JSON.stringify({ manifestVersion: 1, languages }));
  return at;
}
const advertises = (digest: string) => ({ rust: { sha256: digest.slice("sha256:".length), sourcePath: "grammars/rust.wasm" } });
const lockBytes = (grammars: Record<string, string>, schema = "graphlm_grammars_v1") =>
  Buffer.from(`${JSON.stringify({ schema, grammars }, null, 2)}\n`);
let seals = 0;
function attempt(at: string, pins: Record<string, string>, extra: { grammarFiles?: string[]; lock?: Buffer } = {}) {
  const bytes = extra.lock ?? lockBytes(Object.fromEntries(Object.entries(pins).map(([language, digest]) => [language, digest.slice(7)])));
  const lock = put(join(dir("locks"), `grammars-${seals++}.lock.json`), bytes);
  return resolvePilotGrammars({ root: at, languages: Object.keys(pins).sort() as ("rust" | "typescript")[], grammars: pins,
    lockSha256: sha(bytes), grammarLockFile: lock, grammarFiles: extra.grammarFiles });
}

test("B1: the matching producer grammar wins over an incorrect or unreadable supplied fallback", () => {
  const at = producerRoot("producer-first", advertises(producerDigest));
  const wrong = put(join(dir("supplied"), "wrong-rust.wasm"), otherBytes);
  const selected = attempt(at, { rust: producerDigest }, { grammarFiles: [`rust=${wrong}`] });
  expect(selected.get("rust")).toMatchObject({ source: "producer-manifest", digest: producerDigest });
  expect(selected.get("rust")!.bytes.equals(producerBytes)).toBe(true);
  const absent = join(root, "never-read.wasm");
  for (const files of [[`rust=${wrong}`], [`rust=${absent}`]])
    expect(attempt(at, { rust: producerDigest }, { grammarFiles: files }).get("rust")!.source, files[0]).toBe("producer-manifest");
});

test("B1: a supplied file is read only for the language whose producer digest misses the plan pin", () => {
  const at = producerRoot("producer-mixed", advertises(producerDigest));
  const supplied = Buffer.from("the supplied typescript grammar\n"), pin = sha(supplied);
  const path = put(join(dir("supplied"), "ts.wasm"), supplied);
  const files = [`rust=${join(root, "never-read.wasm")}`, `typescript=${path}`];
  const resolved = attempt(at, { rust: producerDigest, typescript: pin }, { grammarFiles: files });
  expect([...resolved].map(([language, grammar]) => [language, grammar.source, grammar.digest]))
    .toEqual([["rust", "producer-manifest", producerDigest], ["typescript", "supplied-file", pin]]);
});

test("B2: an absent producer manifest is an unavailable candidate that falls back to a supplied grammar", () => {
  const at = dir("no-manifest");
  const supplied = Buffer.from("a supplied rust grammar\n"), pin = sha(supplied);
  const path = put(join(dir("supplied"), "rust.wasm"), supplied);
  const resolved = attempt(at, { rust: pin }, { grammarFiles: [`rust=${path}`] });
  expect(resolved.get("rust")).toMatchObject({ source: "supplied-file", digest: pin });
  expect(resolved.get("rust")!.bytes.equals(supplied)).toBe(true);
});

test("B2: an absent producer manifest refuses in the controlled format when nothing is supplied", () => {
  const at = dir("no-manifest-empty");
  expect(() => attempt(at, { rust: producerDigest })).toThrow(new RegExp(
    `rust: the plan pins ${producerDigest}, the producer manifest has unavailable.*corpus-pilot-grammar`));
});

test("B2: an unparsable producer manifest is unavailable, never a throw", () => {
  const at = dir("broken-manifest");
  mkdirSync(join(at, "engram-live"), { recursive: true });
  put(join(at, "engram-live/grammar-manifest.json"), "{ not json");
  expect(() => attempt(at, { rust: producerDigest })).toThrow(/rust: .*the producer manifest has unavailable.*corpus-pilot-grammar/);
  const supplied = Buffer.from("a supplied rust grammar\n"), pin = sha(supplied);
  const path = put(join(dir("supplied"), "broken-rust.wasm"), supplied);
  expect(attempt(at, { rust: pin }, { grammarFiles: [`rust=${path}`] }).get("rust")!.source).toBe("supplied-file");
});

/** The message of the refusal a call produces, so a test can assert its exact text rather than a fragment. */
function refusalText(call: () => unknown) {
  try { call(); } catch (error) { return (error as Error).message; }
  return "no refusal";
}

test("B2: an unavailable producer and an unreadable supplied file refuse with the plan pin, the unavailable producer and the path", () => {
  const at = dir("b2-unreadable-supplied"), absent = join(root, "absent-supplied-rust.wasm");
  expect(refusalText(() => attempt(at, { rust: producerDigest }, { grammarFiles: [`rust=${absent}`] }))).toBe(
    `rust: the plan pins ${producerDigest}, the producer manifest has unavailable; the supplied grammar ${absent} cannot be read [corpus-pilot-grammar]`);
});

test("B2: unreadable producer grammar bytes refuse with the plan pin, the producer digest and the path", () => {
  const at = dir("b2-unreadable-producer");
  mkdirSync(join(at, "engram-live"), { recursive: true });
  put(join(at, "engram-live/grammar-manifest.json"), JSON.stringify({ manifestVersion: 1, languages: advertises(producerDigest) }));
  expect(refusalText(() => attempt(at, { rust: producerDigest }))).toBe(
    `rust: the plan pins ${producerDigest}, the producer manifest has ${producerDigest}; the producer grammar ` +
    `${join(at, "grammars/rust.wasm")} cannot be read; no supplied grammar was given [corpus-pilot-grammar]`);
});

test("Minor: the lock's schema and digest representation are validated strictly, not by suffix", () => {
  const at = dir("strict-lock"), hex = producerDigest.slice("sha256:".length);
  expect(() => attempt(at, { rust: producerDigest }, { lock: lockBytes({ rust: producerDigest }) })).toThrow(
    new RegExp(`rust: the grammar lock lists sha256:${hex}, the plan pins ${producerDigest}.*corpus-pilot-grammar`));
  expect(() => attempt(at, { rust: producerDigest }, { lock: lockBytes({ rust: hex.toUpperCase() }) })).toThrow(
    new RegExp(`rust: the grammar lock lists .*corpus-pilot-grammar`));
});

test("Minor: an unknown lock schema refuses even when the listed digests match", () => {
  const at = dir("schema-lock"), hex = producerDigest.slice("sha256:".length);
  expect(() => attempt(at, { rust: producerDigest }, { lock: lockBytes({ rust: hex }, "graphlm_grammars_v2") }))
    .toThrow(/grammars\.lock\.json: the lock schema is .*graphlm_grammars_v1.*corpus-pilot-grammar/);
});
