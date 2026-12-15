import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { buildCorpus } from "../../src/refstd/corpus.js";
import { buildMutations } from "../../src/refstd/mutations.js";
import { digestOf } from "../../src/refstd/oracle.js";
import type { DeclarationRecord } from "../../src/refstd/record.js";
import { codecOracle, el, NS, oracleCtx, qn, synthCodec } from "./gen-fixtures.js";

const rootPath = `E${qn("packet")}`;
const box = `T${qn("Box")}`;
const seq = `${box}/1`;
const root = (type: string): DeclarationRecord => ({
  kind: "element", path: rootPath, name: qn("packet"), type, min: "", max: "", nillable: false,
});

function boxCodec(children: DeclarationRecord[], min = 1, max = min) {
  return synthCodec([
    root(box),
    { kind: "type", path: box, content: "element-only", datatype: "" },
    { kind: "compositor", path: seq, model: "sequence", min, max },
    ...children,
  ]);
}

it("r1_builtin_root_includes_lexical_mutation", () => {
  const codec = synthCodec([root("integer")]);
  const result = buildMutations({ codec, oracle: oracleCtx(codecOracle(codec)), bound: 2 });
  expect(result).toMatchObject({ ok: true, value: {
    constraints: expect.arrayContaining([`${rootPath}::datatype-lexical`]),
    mutations: expect.arrayContaining([expect.objectContaining({
      recordPath: rootPath, constraint: "datatype-lexical", receipt: expect.objectContaining({ verdict: "invalid" }),
    })]),
  } });
});

it("r1_lexical_constraint_remains_when_oracle_accepts_its_candidate", () => {
  const codec = synthCodec([root("integer")]);
  const port = codecOracle(codec, (xml, valid) => xml.includes("not-a-number") || valid ? "valid" : "invalid");
  const result = buildMutations({ codec, oracle: oracleCtx(port), bound: 2 });
  expect(result).toMatchObject({
    ok: false, code: "refstd-mutation-uncovered", uncovered: [`${rootPath}::datatype-lexical`],
    dropped: [expect.objectContaining({ target: `${rootPath}::datatype-lexical`, code: "refstd-oracle-candidate-dropped" })],
  });
});

it("r1_optional_sequence_order_includes_both_children", () => {
  const codec = boxCodec([el(`${seq}/1`, "alpha", "string", 0), el(`${seq}/2`, "beta", "string")]);
  const result = buildMutations({ codec, oracle: oracleCtx(codecOracle(codec)), bound: 2 });
  expect(result).toMatchObject({ ok: true, value: { mutations: expect.arrayContaining([
    expect.objectContaining({ recordPath: seq, constraint: "sequence-order", xml: expect.stringMatching(/<s:beta>.*<s:alpha>/) }),
  ]) } });
});

it("r1_nullable_compositor_observes_all_required_empty_repetitions", () => {
  const codec = boxCodec([el(`${seq}/1`, "alpha", "string", 0)], 2);
  const result = buildCorpus({ codec, oracle: oracleCtx(codecOracle(codec)), bound: 2 });
  expect(result).toMatchObject({ ok: true, value: { messages: expect.arrayContaining([
    expect.objectContaining({ xml: expect.not.stringContaining("<s:alpha>"), criteria: expect.arrayContaining([`occur:${seq}:2`]) }),
  ]) } });
});

it("r1_shared_enum_covers_values_through_unrestricted_usage", () => {
  const kind = `T${qn("Kind")}`;
  const codec = boxCodec([
    el(`${seq}/1`, "alpha", kind, 1, 1, { fixed: "X1" }),
    el(`${seq}/2`, "beta", kind),
    { kind: "type", path: kind, content: "simple", datatype: "token" },
    { kind: "enum-value", path: `${kind}/#1`, value: "X1" },
    { kind: "enum-value", path: `${kind}/#2`, value: "X2" },
  ]);
  const result = buildCorpus({ codec, oracle: oracleCtx(codecOracle(codec)), bound: 2 });
  expect(result).toMatchObject({ ok: true, value: { messages: expect.arrayContaining([
    expect.objectContaining({
      xml: expect.stringContaining("<s:beta>X2</s:beta>"),
      criteria: expect.arrayContaining([`enum:${kind}/#2`]),
    }),
  ]) } });
});

it("r1_generation_entry_points_fit_their_line_budgets", () => {
  for (const file of ["../../src/refstd/corpus.ts", "./mutations.test.ts"]) {
    const source = readFileSync(new URL(file, import.meta.url), "utf8");
    const counted = source.replace(/\/\*[\s\S]*?\*\//g, "").split("\n").filter((line) => line.trim() && !line.trimStart().startsWith("//"));
    expect(counted.length, file).toBeLessThanOrEqual(120);
  }
  expect(readFileSync(new URL("../../src/refstd/corpus-plan.ts", import.meta.url), "utf8")).toContain("function collectPlan(");
});

it("r1_noop_mutation_cannot_credit_a_constraint", () => {
  const codec = synthCodec([root("string|pattern=a")]);
  const result = buildMutations({
    codec, bound: 2, oracle: oracleCtx(codecOracle(codec, () => "invalid")),
    values: { valid: () => "a", invalid: () => "a" },
  });
  expect(result).toMatchObject({
    ok: false, code: "refstd-mutation-uncovered", uncovered: [`${rootPath}::pattern`],
  });
});

it("r1_oracle_check_getter_is_captured_once", () => {
  const codec = synthCodec([root("integer")]);
  const inner = codecOracle(codec);
  let reads = 0;
  const oracle = oracleCtx({ get check() { reads++; return inner.check; } });
  expect(buildMutations({ codec, oracle, bound: 2 }).ok).toBe(true);
  expect(reads).toBe(1);
});

it("r1_rejects_hidden_and_symbol_sample_byte_fields", () => {
  const codec = synthCodec([root("integer")]);
  const xml = `<s:packet xmlns:s="${NS}">1</s:packet>`;
  for (const key of ["hidden", Symbol("extra")]) {
    const bytes = Object.defineProperty(new TextEncoder().encode(xml), key, { value: 1 });
    expect(buildCorpus({
      codec, bound: 2, oracle: oracleCtx(codecOracle(codec)),
      samples: [{ id: "sample-a", bytes, sha256: digestOf(xml) }],
    })).toMatchObject({ ok: false, code: "refstd-corpus-invalid" });
  }
});

it("r1_optional_attribute_record_has_a_name_witness", () => {
  const attrPath = `${box}/@{}note`;
  const codec = synthCodec([
    root(box),
    { kind: "type", path: box, content: "simple-content", datatype: "string" },
    { kind: "attribute", path: attrPath, name: "{}note", type: "string", use: "optional" },
  ]);
  const result = buildMutations({ codec, oracle: oracleCtx(codecOracle(codec)), bound: 2 });
  expect(result).toMatchObject({ ok: true, value: {
    constraints: expect.arrayContaining([`${attrPath}::attribute-name`]),
    mutations: expect.arrayContaining([expect.objectContaining({
      recordPath: attrPath, constraint: "attribute-name", xml: expect.stringContaining('note_unexpected="a"'),
    })]),
  } });
});

it("r1_optional_sequence_group_order_emits_a_child", () => {
  const codec = boxCodec([
    { kind: "compositor", path: `${seq}/1`, model: "sequence", min: 0, max: 1 },
    el(`${seq}/1/1`, "alpha", "string", 0),
    el(`${seq}/2`, "beta", "string"),
  ]);
  const result = buildMutations({ codec, oracle: oracleCtx(codecOracle(codec)), bound: 2 });
  const mutations = result.ok ? result.value.mutations : result.mutations;
  expect(mutations).toEqual(expect.arrayContaining([
    expect.objectContaining({ recordPath: seq, constraint: "sequence-order", xml: expect.stringMatching(/<s:beta>.*<s:alpha>/) }),
  ]));
});
