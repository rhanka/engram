import { fileURLToPath } from "node:url";
import { Language as Grammar, Parser } from "web-tree-sitter";
import { afterAll, beforeAll, expect, test } from "vitest";
import { projectAssertionRows, type SupportInput } from "../../src/corpus/assertion-rows.js";
import { configurationPins } from "../../src/corpus/fragment-input.js";
import { capturePilotAst } from "../../src/corpus/pilot-ast.js";
import { sha, type Language } from "../../src/corpus/pilot-plan.js";

const parsers = new Map<Language, Parser>();
beforeAll(async () => {
  await Parser.init();
  for (const language of ["typescript", "rust"] as const) {
    const pkg = language === "rust" ? "tree-sitter-rust" : "tree-sitter-typescript";
    const parser = new Parser();
    parser.setLanguage(await Grammar.load(fileURLToPath(import.meta.resolve(`${pkg}/${pkg}.wasm`))));
    parsers.set(language, parser);
  }
});
afterAll(() => { for (const parser of parsers.values()) parser.delete(); });

function capture(language: Language, text: string, path = language === "rust" ? "src/lib.rs" : "src/index.ts") {
  const bytes = Buffer.from(text);
  const source = { bytes, path, language, source_ref: "fixture:source", repository: "fixture", view: "base" as const,
    start: 0, end: bytes.length, tree: "a".repeat(40), blob: "b".repeat(40) };
  const { fragment } = capturePilotAst(source, "scope", { parser: parsers.get(language)!,
    pins: { extractor: sha("extractor"), grammar: sha("grammar"), ...configurationPins({ fixture: "pilot-calls" }), model: null, prompt: null } });
  const supports = fragment.payload.extensions!.pilot_calls as SupportInput[];
  const labels = new Map(fragment.payload.nodes.map(({ id, label }) => [id, label]));
  const edges = supports.flatMap(({ predicate, subject_id, object, evidence }) => {
    if (object.kind !== "entity") return [];
    const { start, end } = evidence[0]!;
    return [[predicate, labels.get(subject_id), labels.get(object.id), bytes.subarray(start!, end!).toString()]];
  });
  return { source, fragment, supports, edges };
}

test("TypeScript this calls stay in the same owner and distinguish static methods", () => {
  const { edges } = capture("typescript", `
    class A { run() { this.hit(); } hit() {} static hit() {} static start() { this.hit(); } }
    class B { hit() {} run() { this.hit(); } }
    class C extends A { run() { this.hit(); } }
  `);
  expect(edges).toEqual([
    ["calls", "A.run", "A.hit", "hit"],
    ["calls", "A.start", "A.hit", "hit"],
    ["calls", "B.run", "B.hit", "hit"],
  ]);
  const { supports } = capture("typescript", "class A { run() { this.hit(); } hit() {} static hit() {} static start() { this.hit(); } }");
  expect(supports[0]!.object).not.toEqual(supports[1]!.object);
});

test("Rust self and Self resolve unique methods of the same type across impl blocks", () => {
  const { edges } = capture("rust", `
    struct A;
    struct B;
    impl A { fn run(&self) { self.hit(); Self::make(); } }
    impl A { fn hit(&self) {} fn make() {} }
    impl B { fn run(&self) { self.hit(); Self::make(); } fn hit(&self) {} }
  `);
  expect(edges).toEqual([
    ["calls", "A.run", "A.hit", "hit"],
    ["calls", "A.run", "A.make", "make"],
    ["calls", "B.run", "B.hit", "hit"],
  ]);
});

test("ambiguous, shadowed, optional, and nested calls are withheld", () => {
  expect(capture("typescript", `
    function hidden() {}
    function entry(hidden: () => void) { hidden(); }
    class A { hit() {} hit() {} run() { this.hit(); } }
    class B { hit() {} run() { this.hit = () => {}; this.hit(); } }
    class C { hit() {} run() { (() => this.hit())(); this.hit?.(); this?.hit(); } }
  `).edges).toEqual([]);
  expect(capture("rust", `
    struct A;
    trait T { fn hit(&self); }
    impl T for A { fn hit(&self) {} }
    impl A { fn hit(&self) {} fn run(&self) { self.hit(); } }
  `).edges).toEqual([]);
});

test("test paths and Rust test definitions are excluded", () => {
  for (const path of ["src/index.test.ts", "src/__tests__/index.ts", "tests/index.ts", "src/index.spec.ts"]) {
    expect(capture("typescript", "function hit() {} function run() { hit(); }", path).edges).toEqual([]);
  }
  expect(capture("rust", "fn hit() {} fn run() { hit(); }", "tests/integration.rs").edges).toEqual([]);
  expect(capture("rust", `
    fn helper() {}
    #[cfg(test)]
    mod tests { fn run() { super::helper(); } }
    #[test]
    fn test_run() { helper(); }
    #[cfg(test)]
    fn test_only() {}
    fn run() { helper(); test_only(); }
  `).edges).toEqual([["calls", "run", "helper", "helper"]]);
});

test("top-level object members have key evidence and method calls are scoped to the object", () => {
  const { edges } = capture("typescript", `
    export const config = { port: 123, start() { this.open(); }, open() {} };
    const ambiguous = { port: 1, port: 2 };
    function local() { const nested = { port: 1 }; }
  `);
  expect(edges).toEqual([
    ["has_member", "config", "config.port", "port"],
    ["has_member", "config", "config.start", "start"],
    ["has_member", "config", "config.open", "open"],
    ["calls", "config.start", "config.open", "open"],
  ]);
});

test("existing function-call assertion IDs remain stable", () => {
  const { source, fragment, supports } = capture("typescript", "// 😀\nfunction hit() {} function run() { hit(); }");
  const { assertions } = projectAssertionRows(supports, { scope_ref: "scope", single_valued: [], fragments: [fragment],
    sources: [{ ...source, raw_sha256: sha(source.bytes), source_version: sha("version") }] });
  expect(assertions.map(({ assertion_id }) => assertion_id)).toEqual(["sha256:48b4069290736bb62d21773a3b1d3945cc7cc3c4ebafbacd1aba760b0f28a8da"]);
});
