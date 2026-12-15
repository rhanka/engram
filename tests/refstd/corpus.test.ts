import { describe, expect, it } from "vitest";
import { canon } from "../../src/refstd/canon.js";
import { decode } from "../../src/refstd/decode.js";
import { encode } from "../../src/refstd/encode.js";
import { digestOf } from "../../src/refstd/oracle.js";
import type { DeclarationRecord } from "../../src/refstd/record.js";
import { buildCorpus } from "../../src/refstd/corpus.js";
import { codecOracle, NS, oracleCtx, qn, SYNTH_RECORDS, synthCodec } from "./gen-fixtures.js";

const enc = (s: string) => new TextEncoder().encode(s);
const dec = (b: Uint8Array) => new TextDecoder().decode(b);

describe("N5d corpus: RED criteria and oracle filtering", () => {
  it("r1_corpus_without_bound uses a deterministic bound", () => {
    const codec = synthCodec();
    const oracle = oracleCtx(codecOracle(codec));
    const result = buildCorpus({ codec, oracle });
    expect(result).toMatchObject({ ok: true, value: { bound: 2 } });
    expect(result).toEqual(buildCorpus({ codec, oracle, bound: 2 }));
  });

  it("refuses when bound N is non-positive, non-integer, or below min", () => {
    const codec = synthCodec();
    const oracle = oracleCtx(codecOracle(codec));
    for (const bad of [0, -2, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 999]) {
      expect(buildCorpus({ codec, oracle, bound: bad })).toMatchObject({ ok: false, code: "refstd-corpus-bound-invalid" });
    }
    const minThree: DeclarationRecord[] = SYNTH_RECORDS.map((r) =>
      r.kind === "element" && r.path.endsWith("/1/1") && r.name === qn("item") ? { ...r, min: 3, max: "unbounded" } : r,
    );
    const c3 = synthCodec(minThree);
    expect(buildCorpus({ codec: c3, oracle: oracleCtx(codecOracle(c3)), bound: 2 })).toMatchObject({
      ok: false, code: "refstd-corpus-bound-invalid",
    });
  });

  it("refuses when a record in the registry is reached by no corpus message", () => {
    const withOrphan: DeclarationRecord[] = [
      ...SYNTH_RECORDS,
      { kind: "type", path: `T{${NS}}Orphan`, content: "simple", datatype: "string" },
      { kind: "element", path: `E${qn("orphan")}`, name: qn("orphan"), type: `T{${NS}}Orphan`, min: "", max: "", nillable: false },
    ];
    const codec = synthCodec(withOrphan);
    const res = buildCorpus({ codec, oracle: oracleCtx(codecOracle(codec)), bound: 3 });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.code).toBe("refstd-corpus-uncovered");
      expect(res.uncovered?.some((u) => u.includes(`T{${NS}}Orphan`))).toBe(true);
    }
  });

  it("drops and does not count a generated message without a valid verdict", () => {
    const codec = synthCodec();
    const portNoVerdict = codecOracle(codec, (xml) => (xml.includes("B2") ? "none" : "valid"));
    const res1 = buildCorpus({ codec, oracle: oracleCtx(portNoVerdict), bound: 3 });
    expect(res1.ok).toBe(false);
    if (!res1.ok) {
      expect(res1.code).toBe("refstd-corpus-uncovered");
      expect(res1.dropped?.some((d) => d.code === "refstd-oracle-no-verdict" && d.candidate.includes("B2"))).toBe(true);
      expect(res1.messages?.some((m) => m.xml.includes("B2"))).toBe(false);
      expect(res1.keptCount).toBe(res1.messages?.length);
      expect(res1.uncovered?.some((u) => u.includes("#2"))).toBe(true);
    }
    const portInvalid = codecOracle(codec, (xml) => (xml.includes("s:mark") ? "invalid" : "valid"));
    const res2 = buildCorpus({ codec, oracle: oracleCtx(portInvalid), bound: 3 });
    expect(res2.ok).toBe(false);
    if (!res2.ok) {
      expect(res2.code).toBe("refstd-corpus-uncovered");
      expect(res2.dropped?.some((d) => d.code === "refstd-oracle-candidate-dropped")).toBe(true);
      expect(res2.messages?.some((m) => m.xml.includes("s:mark"))).toBe(false);
    }
  });

  it("drops an unverified pinned sample without counting it and checks sample sha256 pin", () => {
    const codec = synthCodec();
    const sampleXml =
      `<s:packet xmlns:s="${NS}"><s:item id="ab" opt="sample"><s:ref xmlns:v="urn:family-x">v:k</s:ref></s:item>` +
      `<s:code>A1</s:code><s:tag>v1</s:tag></s:packet>`;
    const port = codecOracle(codec, (xml) => (xml.includes('opt="sample"') ? "none" : "valid"));
    const res = buildCorpus({
      codec, oracle: oracleCtx(port), bound: 3,
      samples: [{ id: "sample-1", bytes: sampleXml, sha256: digestOf(sampleXml) }],
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.dropped).toHaveLength(1);
      expect(res.value.dropped[0]?.code).toBe("refstd-oracle-no-verdict");
      expect(res.value.messages.some((m) => m.xml.includes('opt="sample"'))).toBe(false);
      expect(res.value.count).toBe(res.value.messages.length);
    }
    expect(buildCorpus({
      codec, oracle: oracleCtx(codecOracle(codec)), bound: 3,
      samples: [{ id: "bad-pin", bytes: sampleXml, sha256: digestOf("other") }],
    })).toMatchObject({ ok: false, code: "refstd-corpus-sample-mismatch" });
  });

  it("covers min, min+1, max/bound N, choices, sibling pairs, enums, optional attrs and passes G3", () => {
    const codec = synthCodec();
    const res = buildCorpus({ codec, oracle: oracleCtx(codecOracle(codec)), bound: 3 });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const { value } = res;
    expect(value.bound).toBe(3);
    expect(value.dropped).toEqual([]);
    expect(value.count).toBe(value.messages.length);
    expect(value.covered).toEqual(value.criteria);
    expect(value.summary).toContain(`behaviour: ${value.count} of ${value.count} corpus messages`);
    expect(value.summary).toContain("bound 3");
    expect(value.summary).not.toContain("%");
    expect(value.summary).not.toContain("lossless");
    expect(value.covered).toEqual(expect.arrayContaining([
      `occur:T{${NS}}Doc/1/1:1`, `occur:T{${NS}}Doc/1/1:2`, `occur:T{${NS}}Doc/1/1:3`,
      `occur:T{${NS}}Doc/1/3:0`, `occur:T{${NS}}Doc/1/3:1`, `occur:T{${NS}}Doc/1/3:2`,
      `choice:T{${NS}}Doc/1/2:T{${NS}}Doc/1/2/1`, `choice:T{${NS}}Doc/1/2:T{${NS}}Doc/1/2/2`,
      `enum:T{${NS}}Code/#1`, `enum:T{${NS}}Code/#2`,
      `attr-present:T{${NS}}Item/@{}opt`, `attr-absent:T{${NS}}Item/@{}opt`,
    ]));
    for (const msg of value.messages) {
      const raw = enc(msg.xml);
      const d = decode(raw, codec);
      expect(d.ok).toBe(true);
      if (!d.ok) continue;
      const e = encode(d.value, codec);
      const c = canon(raw, codec);
      expect(e.ok && c.ok).toBe(true);
      if (e.ok && c.ok) {
        expect(dec(e.value)).toBe(dec(c.value));
        expect(decode(e.value, codec)).toEqual(d);
      }
    }
    const second = buildCorpus({ codec, oracle: oracleCtx(codecOracle(codec)), bound: 3 });
    expect(second.ok && second.value.messages.map((m) => m.xml)).toEqual(value.messages.map((m) => m.xml));
  });
});
