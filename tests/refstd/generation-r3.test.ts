import { expect, it } from "vitest";
import { buildCorpus } from "../../src/refstd/corpus.js";
import { buildMutations } from "../../src/refstd/mutations.js";
import type { DeclarationRecord } from "../../src/refstd/record.js";
import { codecOracle, el, NS, oracleCtx, qn, synthCodec } from "./gen-fixtures.js";

const rootPath = `E${qn("packet")}`;
const box = `T${qn("Box")}`;
const seq = `${box}/1`;
const root = (type: string): DeclarationRecord => ({
  kind: "element", path: rootPath, name: qn("packet"), type, min: "", max: "", nillable: false,
});

it("r3_repeated_particle_backtracks_to_two_single_occurrences", () => {
  const codec = synthCodec([
    root(box),
    { kind: "type", path: box, content: "element-only", datatype: "" },
    { kind: "compositor", path: seq, model: "sequence", min: 1, max: 1 },
    { kind: "compositor", path: `${seq}/1`, model: "sequence", min: 2, max: 2 },
    el(`${seq}/1/1`, "alpha", "string", 1, 2),
  ]);
  const result = buildCorpus({ codec, oracle: oracleCtx(codecOracle(codec)), bound: 2 });
  expect(result).toMatchObject({ ok: true });
  const messages = result.ok ? result.value.messages : result.messages;
  expect(messages).toEqual(expect.arrayContaining([
    expect.objectContaining({
      xml: expect.stringMatching(/^<s:packet[^>]*>(<s:alpha>a<\/s:alpha>){2}<\/s:packet>$/),
      criteria: expect.arrayContaining([`occur:${seq}/1:2`, `occur:${seq}/1/1:1`]),
    }),
  ]));
});

it("r3_pattern_hint_satisfying_pattern_cannot_credit_pattern_coverage", () => {
  const codec = synthCodec([root("string|pattern=a|length=1")]);
  const port = codecOracle(codec, (xml, decodedOk) => (decodedOk && !xml.includes(">aa<") ? "valid" : "invalid"));
  const result = buildMutations({ codec, bound: 2, oracle: oracleCtx(port), values: { invalid: () => "aa" } });
  expect(result).toMatchObject({ ok: false, code: "refstd-mutation-uncovered" });
  if (result.ok) return;
  expect(result.uncovered).toContain(`${rootPath}::pattern`);
  expect(result.uncovered).not.toContain(`${rootPath}::length`);
  expect(result.mutations).toEqual(expect.arrayContaining([
    expect.objectContaining({ recordPath: rootPath, constraint: "length", xml: expect.stringContaining(">aa<") }),
  ]));
  expect(result.mutations?.some((m) => m.constraint === "pattern")).toBe(false);
  expect(result.dropped).toEqual(expect.arrayContaining([
    expect.objectContaining({ target: `${rootPath}::pattern`, code: "refstd-mutation-unverified" }),
  ]));
});

it("r3_applied_override_with_valid_result_cannot_credit_min_occurs", () => {
  const codec = synthCodec([
    root(box),
    { kind: "type", path: box, content: "element-only", datatype: "" },
    { kind: "compositor", path: seq, model: "sequence", min: 0, max: 1 },
    el(`${seq}/1`, "alpha", "string", 1, 1),
  ]);
  const result = buildMutations({ codec, bound: 2, oracle: oracleCtx(codecOracle(codec, () => "invalid")) });
  expect(result).toMatchObject({ ok: false, code: "refstd-mutation-uncovered" });
  if (result.ok) return;
  expect(result.uncovered).toContain(`${seq}/1::min-occurs`);
  expect(result.mutations?.some((m) => m.constraint === "min-occurs")).toBe(false);
  expect(result.dropped).toEqual(expect.arrayContaining([
    expect.objectContaining({ target: `${seq}/1::min-occurs`, code: "refstd-mutation-unverified" }),
  ]));
});

it("r3_pattern_hint_matching_enum_value_cannot_credit_pattern_coverage", () => {
  const kind = `T${qn("Kind")}`;
  const codec = synthCodec([
    root(kind),
    { kind: "type", path: kind, content: "simple", datatype: "token|pattern=K" },
    { kind: "enum-value", path: `${kind}/#1`, value: "K1" },
    { kind: "enum-value", path: `${kind}/#2`, value: "K2" },
  ]);
  const result = buildMutations({
    codec, bound: 2, oracle: oracleCtx(codecOracle(codec, () => "invalid")), values: { invalid: () => "K2" },
  });
  expect(result).toMatchObject({ ok: false, code: "refstd-mutation-uncovered" });
  if (result.ok) return;
  expect(result.uncovered).toContain(`${kind}::pattern`);
  expect(result.mutations?.some((m) => m.constraint === "pattern")).toBe(false);
  expect(result.dropped).toEqual(expect.arrayContaining([
    expect.objectContaining({ target: `${kind}::pattern`, code: "refstd-mutation-unverified" }),
  ]));
});

it("r3_denominator_reconciles_every_reachable_enum_record", () => {
  const codec = synthCodec();
  const result = buildMutations({ codec, oracle: oracleCtx(codecOracle(codec)), bound: 3 });
  expect(result).toMatchObject({ ok: true, value: {
    constraints: expect.arrayContaining([`T{${NS}}Code/#1::enumeration`, `T{${NS}}Code/#2::enumeration`]),
    covered: expect.arrayContaining([`T{${NS}}Code/#1::enumeration`, `T{${NS}}Code/#2::enumeration`]),
  } });
});

it("r3_reachable_record_without_target_stays_in_denominator", () => {
  const noteType = `T${qn("NoteText")}`;
  const codec = synthCodec([
    root(box),
    { kind: "type", path: box, content: "simple-content", datatype: "string" },
    { kind: "type", path: noteType, content: "simple", datatype: "string" },
    { kind: "attribute", path: `${box}/@{}note`, name: "{}note", type: noteType, use: "optional" },
  ]);
  const result = buildMutations({ codec, oracle: oracleCtx(codecOracle(codec)), bound: 2 });
  expect(result).toMatchObject({ ok: false, code: "refstd-mutation-uncovered" });
  if (result.ok) return;
  expect(result.uncovered).toContain(`${noteType}::record`);
  expect(result.mutations?.some((m) => m.recordPath === noteType)).toBe(false);
});
