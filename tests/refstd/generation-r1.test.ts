import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { buildCorpus } from "../../src/refstd/corpus.js";
import { buildMutations } from "../../src/refstd/mutations.js";
import type { DeclarationRecord } from "../../src/refstd/record.js";
import { codecOracle, el, oracleCtx, qn, synthCodec } from "./gen-fixtures.js";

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
  const budgets: ReadonlyArray<readonly [string, number]> = [
    ["../../src/refstd/corpus.ts", 120], ["../../src/refstd/corpus-plan.ts", 120],
    ["../../src/refstd/mutations.ts", 110], ["../../src/refstd/mutation-targets.ts", 150],
    ["../../src/refstd/gen-match.ts", 150], ["../../src/refstd/mutation-verify.ts", 150], ["../../src/refstd/mutation-denominator.ts", 150],
    ["./mutations.test.ts", 120],
    ["./corpus.test.ts", 150], ["./generation-r1.test.ts", 120],
    ["./generation-r1b.test.ts", 120], ["./generation-r3.test.ts", 150],
  ];
  for (const [file, limit] of budgets) {
    const source = readFileSync(new URL(file, import.meta.url), "utf8");
    const counted = source.replace(/\/\*[\s\S]*?\*\//g, "").split("\n").filter((line) => line.trim() && !line.trimStart().startsWith("//"));
    expect(counted.length, file).toBeLessThanOrEqual(limit);
  }
  expect(readFileSync(new URL("../../src/refstd/corpus-plan.ts", import.meta.url), "utf8")).toContain("function collectPlan(");
});
