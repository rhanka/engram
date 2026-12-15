import { describe, expect, it } from "vitest";
import { buildCorpus } from "../../src/refstd/corpus.js";
import { digestOf, fakeOracle } from "../../src/refstd/oracle.js";
import type { DeclarationRecord } from "../../src/refstd/record.js";
import { codecOracle, el, NS, oracleCtx, OTHER_KEYS, qn, synthCodec, VAL_KEYS } from "./gen-fixtures.js";

describe("N5d corpus: recursion, repeating choices, attribute enums and closed errors", () => {
  it("terminates on a recursive schema type and covers 0..bound occurrences", () => {
    const nodeType = `T{${NS}}Node`;
    const rec: DeclarationRecord[] = [
      { kind: "element", path: `E${qn("node")}`, name: qn("node"), type: nodeType, min: "", max: "", nillable: false },
      { kind: "type", path: nodeType, content: "element-only", datatype: "" },
      { kind: "compositor", path: `${nodeType}/1`, model: "sequence", min: 1, max: 1 },
      el(`${nodeType}/1/1`, "label", "string", 1, 1),
      el(`${nodeType}/1/2`, "child", nodeType, 0, "unbounded"),
    ];
    const codec = { ...synthCodec(rec), rootPath: `E${qn("node")}` };
    const res = buildCorpus({ codec, oracle: oracleCtx(codecOracle(codec)), bound: 2 });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.covered).toEqual(expect.arrayContaining([
        `occur:${nodeType}/1/2:0`, `occur:${nodeType}/1/2:1`, `occur:${nodeType}/1/2:2`,
      ]));
    }
  });

  it("covers repeating choice compositor counts, choice sibling pairs, and attribute named enums", () => {
    const boxType = `T{${NS}}Box`;
    const kindType = `T{${NS}}Kind`;
    const rec: DeclarationRecord[] = [
      { kind: "element", path: `E${qn("box")}`, name: qn("box"), type: boxType, min: "", max: "", nillable: false },
      { kind: "type", path: boxType, content: "element-only", datatype: "" },
      { kind: "compositor", path: `${boxType}/1`, model: "choice", min: 1, max: "unbounded" },
      el(`${boxType}/1/1`, "alpha", "string", 1, 1),
      el(`${boxType}/1/2`, "beta", "string", 1, 1),
      { kind: "attribute", path: `${boxType}/@{}kind`, name: "{}kind", type: kindType, use: "required" },
      { kind: "type", path: kindType, content: "simple", datatype: "token" },
      { kind: "enum-value", path: `${kindType}/#1`, value: "K1" },
      { kind: "enum-value", path: `${kindType}/#2`, value: "K2" },
    ];
    const codec = { ...synthCodec(rec), rootPath: `E${qn("box")}` };
    const sampleXml = `<s:box xmlns:s="${NS}" kind="K2"><s:beta>sample</s:beta></s:box>`;
    const res = buildCorpus({
      codec,
      oracle: oracleCtx(codecOracle(codec)),
      bound: 3,
      samples: [{ id: "box-sample", bytes: sampleXml, sha256: digestOf(sampleXml) }],
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.covered).toEqual(expect.arrayContaining([
        `occur:${boxType}/1:1`, `occur:${boxType}/1:2`, `occur:${boxType}/1:3`,
        `pair:${boxType}/1:${boxType}/1/1+${boxType}/1/2`,
        `enum:${kindType}/#1`, `enum:${kindType}/#2`,
      ]));
      expect(res.value.messages.some((m) => m.source === "sample" && m.id === "box-sample")).toBe(true);
    }
  });

  it("returns closed refusals on bad oracle key, stale pin, throwing port, or hostile inputs", () => {
    const codec = synthCodec();
    expect(buildCorpus({ codec, oracle: oracleCtx(codecOracle(codec), { publicKey: OTHER_KEYS.publicKey }), bound: 2 }).ok).toBe(false);
    expect(buildCorpus({ codec, oracle: oracleCtx({ check: () => { throw new Error("boom"); } }), bound: 2 }).ok).toBe(false);
    expect(buildCorpus(null as never)).toMatchObject({ ok: false, code: "refstd-corpus-invalid" });
    expect(buildCorpus({ codec, oracle: oracleCtx(codecOracle(codec)), bound: 2, extra: 1 } as never)).toMatchObject({
      ok: false, code: "refstd-corpus-invalid",
    });
    const hostile = { get bound() { throw new Error("trap"); } };
    expect(buildCorpus(hostile as never)).toMatchObject({ ok: false, code: "refstd-corpus-invalid" });
    const badHints = buildCorpus({
      codec, oracle: oracleCtx(codecOracle(codec)), bound: 2,
      values: { valid: () => { throw new Error("hint crash"); } },
    });
    expect(badHints.ok).toBe(true);
  });
});

it("r1_stale_pin_drops_corpus_messages_without_counting_them", () => {
  const codec = synthCodec();
  const port = {
    check(request: Parameters<ReturnType<typeof codecOracle>["check"]>[0]) {
      return fakeOracle({
        validator: "validator-a", privateKey: VAL_KEYS.privateKey,
        rules: [{ candidate: request.candidate, verdict: "valid" }],
      }).check({ ...request, pin: digestOf("old-closure") });
    },
  };
  const result = buildCorpus({ codec, oracle: oracleCtx(port), bound: 2 });
  expect(result).toMatchObject({ ok: false, code: "refstd-corpus-uncovered", keptCount: 0, messages: [] });
  if (result.ok) return;
  expect(result.dropped?.length).toBeGreaterThan(0);
  expect(result.dropped?.every((drop) => drop.code === "refstd-oracle-stale")).toBe(true);
});
