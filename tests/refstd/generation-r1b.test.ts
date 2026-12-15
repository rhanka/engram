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
