import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Language as Grammar, Parser } from "web-tree-sitter";
import { afterAll, beforeAll, expect, test } from "vitest";
import { bindArrowProfile } from "../../src/corpus/arrow.js";
import { projectAssertionRows, type SupportInput } from "../../src/corpus/assertion-rows.js";
import { configurationPins } from "../../src/corpus/fragment-input.js";
import { assemblePilot } from "../../src/corpus/pilot-assembly.js";
import { capturePilotAst } from "../../src/corpus/pilot-ast.js";
import type { SealedRelease } from "../../src/corpus/manifest.js";
import { decodeCorpusTables } from "../../src/corpus/verify-row-tables.js";
import { verifyCorpusRows } from "../../src/corpus/verify-rows.js";
import { PLAN_OPTIONS, pilotRepos, sha } from "../fixtures/corpus/pilot-repos.js";

const parsers = new Map<string, Parser>();
beforeAll(async () => {
  await Parser.init();
  for (const language of ["typescript", "rust"]) {
    const pkg = `tree-sitter-${language}`;
    const parser = new Parser();
    parser.setLanguage(await Grammar.load(fileURLToPath(import.meta.resolve(`${pkg}/${pkg}.wasm`))));
    parsers.set(language, parser);
  }
});
afterAll(() => { for (const parser of parsers.values()) parser.delete(); });

function literalRows(language: "typescript" | "rust", text: string, path = language === "rust" ? "src/lib.rs" : "src/index.ts") {
  const bytes = Buffer.from(text);
  const source = { bytes, path, language, source_ref: "fixture:source", repository: "fixture", view: "base" as const,
    start: 0, end: bytes.length, tree: "a".repeat(40), blob: "b".repeat(40) };
  const { fragment } = capturePilotAst(source, "scope", { parser: parsers.get(language)!,
    pins: { extractor: sha("extractor"), grammar: sha("grammar"), ...configurationPins({ fixture: "pilot-literals" }), model: null, prompt: null } });
  const supports = (fragment.payload.extensions!.pilot_calls as SupportInput[]).filter(({ object }) => object?.kind === "literal");
  const rows = projectAssertionRows(supports, { scope_ref: "scope", single_valued: [], fragments: [fragment],
    sources: [{ ...source, raw_sha256: sha(bytes), source_version: sha("version") }] });
  const labels = new Map(fragment.payload.nodes.map(({ id, label }) => [id, label]));
  return rows.assertions.map((row) => {
    const value = Buffer.from(row.literal_bytes as string, "base64url");
    expect(row).toMatchObject({ object_kind: "literal", object_entity_id: null, literal_datatype: "xsd:string",
      literal_unit: null, literal_language: null });
    const links = rows.assertion_evidence.filter(({ assertion_id }) => assertion_id === row.assertion_id);
    expect(links.length).toBeGreaterThan(0);
    for (const link of links) {
      const evidence = rows.evidence.find(({ evidence_id }) => evidence_id === link.evidence_id)!;
      expect(evidence.source_ref).toBe(source.source_ref);
      expect(bytes.subarray(Number(evidence.start), Number(evidence.end))).toEqual(value);
      expect(evidence.slice_sha256).toBe(sha(value));
    }
    return [row.predicate, labels.get(row.subject_id as string), value.toString()];
  });
}

function literals(...args: Parameters<typeof literalRows>) {
  return literalRows(...args).filter(([predicate]) => predicate === "const_value" || predicate === "returns_literal");
}

test("TypeScript signature literals use exact tokens and suppress conflicting overload values", () => {
  const rows = literalRows("typescript", `
    // 🦊
    export function* iterate(this: Reader, café?: number): /* comment */ Iterable<number> {}
    function check(value: unknown): asserts value is string {}
    function split({ text }: Input, ignored: boolean): void {}
    function inferred(value = 1) {}
    function overloaded(a: string): string;
    function overloaded(b: string): string { return b; }
    const arrow = (...items: string[]): string[] => items;
    class Example { read(this: Example, n: number): string { return ""; } }
    interface Reader { read(this: Reader, item: string): void }
  `).filter(([predicate]) => predicate === "declares" || predicate === "returns");
  expect(new Set(rows.map((row) => JSON.stringify(row)))).toEqual(new Set([
    ["declares", "iterate", "café"], ["returns", "iterate", "Iterable<number>"],
    ["declares", "check", "value"], ["returns", "check", "asserts value is string"],
    ["returns", "split", "void"], ["declares", "inferred", "value"],
    ["returns", "overloaded", "string"],
    ["declares", "arrow", "items"], ["returns", "arrow", "string[]"],
    ["declares", "Example.read", "n"], ["returns", "Example.read", "string"],
    ["declares", "Reader.read", "item"], ["returns", "Reader.read", "void"],
  ].map((row) => JSON.stringify(row))));
});

test("Rust signature literals include named trait methods and skip receivers and destructuring", () => {
  const rows = literalRows("rust", `
    trait Reader { fn read(&self, input: u8) -> bool; }
    impl<T> Reader for State<T> {
      fn read(self: Box<Self>, ref entrée: u8) -> /* comment */ bool { true }
    }
    mod inner { fn run((a, b): (u8, u8), ignored: bool) -> () {} }
    #[cfg(test)] mod tests { fn hidden(value: u8) -> bool { true } }
  `);
  expect(rows).toEqual(expect.arrayContaining([
    ["declares", "Reader.read", "input"], ["returns", "Reader.read", "bool"],
    ["declares", "State<T>.read", "entrée"], ["returns", "State<T>.read", "bool"],
    ["returns", "inner.run", "()"],
  ]));
  expect(rows).toHaveLength(5);
});

test("TypeScript literal rows carry exact UTF-8 payload evidence at each occurrence", () => {
  const rows = literals("typescript", `
    // 🦊
    export const greeting = "été";
    const settings = { theme: "dark", read() { return "ready"; } };
    function greet(flag: boolean) {
      function nested() { return "different"; }
      if (flag) return "café🦊";
      return 'café🦊';
    }
  `);
  expect(rows).toHaveLength(5);
  expect(rows).toEqual(expect.arrayContaining([
    ["const_value", "greeting", "été"], ["const_value", "settings.theme", "dark"],
    ["returns_literal", "settings.read", "ready"], ["returns_literal", "greet", "café🦊"],
  ]));
});

test("Rust constants, explicit returns and tail literals carry exact UTF-8 payload evidence", () => {
  expect(literals("rust", `
    pub const GREETING: &str = "été🦊";
    fn greet() -> &'static str { return "bonjour"; }
    struct A;
    impl A { fn greet(&self) -> &'static str { "salut" } }
  `)).toEqual(expect.arrayContaining([
    ["const_value", "GREETING", "été🦊"], ["returns_literal", "greet", "bonjour"],
    ["returns_literal", "A.greet", "salut"],
  ]));
});

test("dynamic, escaped, mutable, local and empty values emit no literal supports", () => {
  expect(literals("typescript", String.raw`
    const escaped = "line\n", concatenated = "a" + "b", empty = "";
    let mutable = "value";
    const duplicate = "first", duplicate = "second";
    function f() { const local = "local"; return make(); }
    function g() { return "\u0061"; }
    function h() { return ""; }
  `)).toEqual([]);
  expect(literals("rust", String.raw`
    const ESCAPED: &str = "line\n";
    const BYTES: &[u8] = b"bytes";
    #[cfg(test)] const TEST: &str = "hidden";
    fn dynamic() -> &'static str { make() }
  `)).toEqual([]);
  expect(literals("typescript", 'const fixture = "hidden";', "src/example.test.ts")).toEqual([]);
});

test("limits literal evidence to 4096 UTF-8 bytes", () => {
  const atLimit = "é".repeat(2048);
  expect(literals("typescript", `
    const allowed = "${atLimit}", tooLong = "${atLimit}x";
    function oversized() { return "${atLimit}x"; }
  `)).toEqual([["const_value", "allowed", atLimit]]);
});

test("distinct or non-literal own returns suppress supports, including a conflicting Rust tail", () => {
  expect(literals("typescript", `
    function mixed(flag: boolean) { if (flag) return "a"; return "b"; }
    function dynamic(flag: boolean) { if (flag) return make(); return "a"; }
    function bare(flag: boolean) { if (flag) return; return "a"; }
  `)).toEqual([]);
  expect(literals("rust", `
    fn mixed(flag: bool) -> &'static str { if flag { return "a"; } "b" }
    fn dynamic(flag: bool) -> &'static str { if flag { return "a"; } make() }
  `)).toEqual([]);
});

test("TypeScript fallthrough suppresses literal returns from functions and methods", () => {
  expect(literals("typescript", `
    function partial(flag: boolean) { if (flag) return "partial"; }
    function loop(flag: boolean) { while (flag) { return "loop"; } }
    function labelled(flag: boolean) {
      exit: { if (flag) break exit; return "labelled"; }
    }
    function overridden(flag: boolean) {
      exit: { try { return "overridden"; } finally { if (flag) break exit; } }
    }
    class Example { read(flag: boolean) { if (flag) return "method"; } }
    const settings = { read(flag: boolean) { if (flag) return "object"; } };
  `)).toEqual([]);
});

test("TypeScript matching returns in both branches carry literal evidence", () => {
  expect(literals("typescript", `
    function greet(flag: boolean) {
      if (flag) { return "bonjour"; }
      else return 'bonjour';
    }
  `)).toEqual([
    ["returns_literal", "greet", "bonjour"],
    ["returns_literal", "greet", "bonjour"],
  ]);
});

test("TypeScript named synchronous arrow expressions carry literal evidence", () => {
  const rows = literals("typescript", `
    export const greet = (): string => /* 🦊 */ "été";
    const settings = { greet: () => "salut" };
    const asyncGreet = async () => "async";
    const dynamic = () => make();
    let mutable = () => "mutable";
  `);
  expect(rows).toHaveLength(2);
  expect(rows).toEqual(expect.arrayContaining([
    ["returns_literal", "greet", "été"],
    ["returns_literal", "settings.greet", "salut"],
  ]));
});

test("verifyCorpusRows accepts the sealed release with calls and literal rows", async () => {
  const root = mkdtempSync(join(tmpdir(), "pilot-literals-"));
  try {
    const source = Buffer.from(`
      const message = "message-été";
      function answer(value: number): string { return "answer-🦊"; }
      function entry() { answer(); }
    `);
    const doc = pilotRepos(root);
    const repository = doc.repositories[0]!, row = doc.sources[0]!;
    const cwd = join(root, repository.id);
    const git = (...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8", env: {
      PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_AUTHOR_DATE: repository.committedAt, GIT_COMMITTER_DATE: repository.committedAt,
    } }).trim();
    writeFileSync(join(cwd, row.path), source);
    git("-c", "user.name=Corpus fixture", "-c", "user.email=corpus@example.invalid", "commit", "-qam", "Add literal fixture");
    repository.commit = git("rev-parse", "HEAD");
    repository.tree = git("rev-parse", "HEAD^{tree}");
    row.gitBlob = git("rev-parse", `HEAD:${row.path}`);
    row.rawSha256 = row.sliceSha256 = sha(source);
    row.byteRange = [0, source.length];
    const plan = join(root, "source-plan.json"), out = join(root, "out");
    const bytes = JSON.stringify(doc);
    writeFileSync(plan, bytes);
    await assemblePilot({ ...PLAN_OPTIONS, root: process.cwd(), input: root, plan, out,
      policy: resolve("tests/fixtures/corpus/graphlm-boilerplate-policy-v1.json"),
      grammarLockFile: join(root, "grammars.lock.json"), expectedSha256: sha(bytes), extractor: sha("extractor") });
    const directory = join(out, "releases/train/fixture-train");
    const release: SealedRelease = JSON.parse(readFileSync(join(directory, "manifest.json"), "utf8"));
    const profile = await bindArrowProfile(out);
    expect(verifyCorpusRows(profile, directory, release)).toBe(release.body.logical_state_digest);
    const tables = decodeCorpusTables(profile, directory, release.files);
    expect(tables.assertions!.map(({ predicate }) => predicate).sort()).toEqual(["calls", "const_value", "declares", "returns", "returns_literal"]);
    const target = tables.assertions!.find(({ predicate }) => predicate === "calls")!.object_entity_id;
    for (const row of tables.assertions!.filter(({ predicate }) => predicate === "declares" || predicate === "returns")) {
      expect(row.subject_id).toBe(target);
      expect(row.slot_key).toMatch(/^sha256:/);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
