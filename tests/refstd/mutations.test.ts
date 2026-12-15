import { describe, expect, it } from "vitest";
import { decode } from "../../src/refstd/decode.js";
import type { DeclarationRecord } from "../../src/refstd/record.js";
import { buildMutations } from "../../src/refstd/mutations.js";
import { codecOracle, NS, oracleCtx, OTHER_KEYS, qn, SYNTH_RECORDS, synthCodec } from "./gen-fixtures.js";

const enc = (s: string) => new TextEncoder().encode(s);

describe("N5d mutations: RED criteria and oracle filtering", () => {
  it("refuses when bound N is missing, invalid, or below an unbounded particle min", () => {
    const codec = synthCodec();
    const oracle = oracleCtx(codecOracle(codec));
    expect(buildMutations({ codec, oracle } as never)).toMatchObject({ ok: false, code: "refstd-mutation-bound-missing" });
    for (const bad of [0, -1, 2.5, Number.NaN, 999]) {
      expect(buildMutations({ codec, oracle, bound: bad })).toMatchObject({ ok: false, code: "refstd-mutation-bound-invalid" });
    }
    const minThree: DeclarationRecord[] = SYNTH_RECORDS.map((r) =>
      r.kind === "element" && r.path.endsWith("/1/1") && r.name === qn("item") ? { ...r, min: 3, max: "unbounded" } : r,
    );
    const c3 = synthCodec(minThree);
    expect(buildMutations({ codec: c3, oracle: oracleCtx(codecOracle(c3)), bound: 2 })).toMatchObject({
      ok: false,
      code: "refstd-mutation-bound-invalid",
    });
  });

  it("drops an accepted mutation (valid verdict) and reports the uncovered constraint", () => {
    const codec = synthCodec();
    const portAcceptingOne = codecOracle(codec, (xml, decodedOk) => {
      if (xml.includes('old="')) return "valid";
      return decodedOk ? "valid" : "invalid";
    });
    const res = buildMutations({ codec, oracle: oracleCtx(portAcceptingOne), bound: 3 });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.code).toBe("refstd-mutation-uncovered");
      expect(res.dropped?.some((d) => d.code === "refstd-oracle-candidate-dropped" && d.candidate.includes('old="'))).toBe(true);
      expect(res.mutations?.some((m) => m.xml.includes('old="'))).toBe(false);
      expect(res.keptCount).toBe(res.mutations?.length);
      expect(res.uncovered?.some((u) => u.includes("@{}old") && u.includes("attribute-prohibited"))).toBe(true);
    }
  });

  it("drops and does not count a mutation with no verdict or unavailable oracle", () => {
    const codec = synthCodec();
    const portNoVerdict = codecOracle(codec, (xml, decodedOk) => {
      if (!xml.includes('id="')) return "none";
      return decodedOk ? "valid" : "invalid";
    });
    const res = buildMutations({ codec, oracle: oracleCtx(portNoVerdict), bound: 3 });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.code).toBe("refstd-mutation-uncovered");
      expect(res.dropped?.some((d) => d.code === "refstd-oracle-no-verdict")).toBe(true);
      expect(res.mutations?.some((m) => m.constraint === "attribute-required")).toBe(false);
      expect(res.keptCount).toBe(res.mutations?.length);
      expect(res.uncovered?.some((u) => u.includes("@{}id") && u.includes("attribute-required"))).toBe(true);
    }
  });

  it("refuses when a record in the registry is unreachable by any mutation", () => {
    const withOrphan: DeclarationRecord[] = [
      ...SYNTH_RECORDS,
      { kind: "type", path: `T{${NS}}Orphan`, content: "simple", datatype: "integer" },
      { kind: "element", path: `E${qn("orphan")}`, name: qn("orphan"), type: `T{${NS}}Orphan`, min: "", max: "", nillable: false },
    ];
    const codec = synthCodec(withOrphan);
    const res = buildMutations({ codec, oracle: oracleCtx(codecOracle(codec)), bound: 3 });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.code).toBe("refstd-mutation-uncovered");
      expect(res.uncovered?.some((u) => u.includes(`T{${NS}}Orphan`))).toBe(true);
    }
  });
});

describe("N5d mutations: exhaustive constraints, determinism, closed results", () => {
  it("produces one invalid mutation per (record, constraint) across all schema constraints", () => {
    const codec = synthCodec();
    const res = buildMutations({ codec, oracle: oracleCtx(codecOracle(codec)), bound: 3 });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const { value } = res;
    expect(value.dropped).toEqual([]);
    expect(value.count).toBe(value.mutations.length);
    expect(value.covered).toEqual(value.constraints);
    const keys = new Set(value.mutations.map((m) => `${m.recordPath}::${m.constraint}`));
    expect(keys.size).toBe(value.mutations.length);
    expect([...keys]).toEqual(expect.arrayContaining([
      `E${qn("packet")}::root-name`,
      `T{${NS}}Doc/1/1::min-occurs`,
      `T{${NS}}Doc/1/3::max-occurs`,
      `T{${NS}}Doc/1/3::nil-with-content`,
      `T{${NS}}Doc/1/4::fixed-value`,
      `T{${NS}}Doc/1/4::not-nillable`,
      `T{${NS}}Doc/1::sequence-order`,
      `T{${NS}}Doc/1/2::choice-both`,
      `T{${NS}}Doc::unknown-element`,
      `T{${NS}}Mark::empty-content`,
      `T{${NS}}Item/@{}id::attribute-required`,
      `T{${NS}}Item/@{}id::minLength`,
      `T{${NS}}Item/@{}id::maxLength`,
      `T{${NS}}Item/@{}old::attribute-prohibited`,
      `T{${NS}}Item::unknown-attribute`,
      `T{${NS}}Code::enumeration`,
      `T{${NS}}Count::minInclusive`,
      `T{${NS}}Count::maxInclusive`,
      `T{${NS}}Count::datatype-lexical`,
      `T{${NS}}Item/1/1::datatype-lexical`,
      `T{${NS}}Item/1/2::datatype-lexical`,
    ]));
    for (const mut of value.mutations) {
      expect(mut.receipt.verdict).toBe("invalid");
      expect(decode(enc(mut.xml), codec).ok).toBe(false);
    }
    const second = buildMutations({ codec, oracle: oracleCtx(codecOracle(codec)), bound: 3 });
    expect(second.ok && second.value.mutations.map((m) => m.xml)).toEqual(value.mutations.map((m) => m.xml));
  });

  it("returns closed refusals on bad signature, stale pin, throwing port, or hostile inputs", () => {
    const codec = synthCodec();
    expect(buildMutations({ codec, oracle: oracleCtx(codecOracle(codec), { publicKey: OTHER_KEYS.publicKey }), bound: 2 }).ok).toBe(false);
    expect(buildMutations({ codec, oracle: oracleCtx({ check: () => { throw new Error("down"); } }), bound: 2 }).ok).toBe(false);
    expect(buildMutations(null as never)).toMatchObject({ ok: false, code: "refstd-mutation-invalid" });
    expect(buildMutations({ codec, oracle: oracleCtx(codecOracle(codec)), bound: 2, bonus: true } as never)).toMatchObject({
      ok: false,
      code: "refstd-mutation-invalid",
    });
    const proxy = Proxy.revocable({}, {});
    proxy.revoke();
    expect(buildMutations(proxy.proxy as never)).toMatchObject({ ok: false, code: "refstd-mutation-invalid" });
  });
});
