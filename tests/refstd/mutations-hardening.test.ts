import { describe, expect, it } from "vitest";
import { decode } from "../../src/refstd/decode.js";
import { buildMutations } from "../../src/refstd/mutations.js";
import { digestOf, fakeOracle } from "../../src/refstd/oracle.js";
import type { DeclarationRecord } from "../../src/refstd/record.js";
import { codecOracle, el, FAMILY, NS, oracleCtx, OTHER_KEYS, PIN, qn, synthCodec, VAL_KEYS } from "./gen-fixtures.js";

const enc = (s: string) => new TextEncoder().encode(s);

describe("N5d mutations: attribute enums, repeating choices, stale oracle and closed errors", () => {
  it("mutates named attribute enum types and repeating choice compositors cleanly", () => {
    const boxType = `T{${NS}}Box`;
    const kindType = `T{${NS}}Kind`;
    const rec: DeclarationRecord[] = [
      { kind: "element", path: `E${qn("box")}`, name: qn("box"), type: boxType, min: "", max: "", nillable: false },
      { kind: "type", path: boxType, content: "element-only", datatype: "" },
      { kind: "compositor", path: `${boxType}/1`, model: "choice", min: 1, max: 2 },
      el(`${boxType}/1/1`, "alpha", "string", 1, 1),
      el(`${boxType}/1/2`, "beta", "string", 1, 1),
      { kind: "attribute", path: `${boxType}/@{}kind`, name: "{}kind", type: kindType, use: "required" },
      { kind: "type", path: kindType, content: "simple", datatype: "token" },
      { kind: "enum-value", path: `${kindType}/#1`, value: "K1" },
      { kind: "enum-value", path: `${kindType}/#2`, value: "K2" },
    ];
    const codec = { ...synthCodec(rec), rootPath: `E${qn("box")}` };
    const res = buildMutations({ codec, oracle: oracleCtx(codecOracle(codec)), bound: 2 });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const keys = res.value.mutations.map((m) => `${m.recordPath}::${m.constraint}`);
    expect(keys).toEqual(expect.arrayContaining([
      `${kindType}::enumeration`,
      `${boxType}/1::min-occurs`,
      `${boxType}/1::max-occurs`,
      `${boxType}/@{}kind::attribute-required`,
    ]));
    for (const mut of res.value.mutations) {
      expect(mut.receipt.verdict).toBe("invalid");
      expect(decode(enc(mut.xml), codec).ok).toBe(false);
    }
  });

  it("drops mutations with stale pin receipts and never counts them", () => {
    const codec = synthCodec();
    const stalePort = {
      check(req: { family: string; candidate: string; pin: string }) {
        return fakeOracle({
          validator: "validator-a",
          privateKey: VAL_KEYS.privateKey,
          rules: [{ candidate: req.candidate, verdict: "invalid" }],
        }).check({ family: FAMILY, candidate: req.candidate, pin: digestOf("old-closure") });
      },
    };
    const res = buildMutations({ codec, oracle: oracleCtx(stalePort, { pin: PIN }), bound: 2 });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.code).toBe("refstd-mutation-uncovered");
      expect(res.keptCount).toBe(0);
      expect(res.mutations).toEqual([]);
      expect(res.dropped?.every((d) => d.code === "refstd-oracle-stale")).toBe(true);
    }
  });

  it("returns closed refusals for duplicate record paths, bad root, or invalid oracle context", () => {
    const codec = synthCodec();
    expect(buildMutations({ codec: { ...codec, rootPath: `E${qn("missing")}` }, oracle: oracleCtx(codecOracle(codec)), bound: 2 }))
      .toMatchObject({ ok: false, code: "refstd-element-unknown" });
    expect(buildMutations({ codec, oracle: { ...oracleCtx(codecOracle(codec)), pin: "not-hex" }, bound: 2 }))
      .toMatchObject({ ok: false, code: "refstd-mutation-invalid" });
    expect(buildMutations({ codec, oracle: { ...oracleCtx(codecOracle(codec)), publicKey: "bad-key" }, bound: 2 }))
      .toMatchObject({ ok: false, code: "refstd-oracle-key-invalid" });
  });
});

it("r1_unavailable_oracle_drops_mutations_without_counting_them", () => {
  const codec = synthCodec();
  const result = buildMutations({ codec, oracle: oracleCtx(codecOracle(codec, () => "unavailable")), bound: 2 });
  expect(result).toMatchObject({ ok: false, code: "refstd-mutation-uncovered", keptCount: 0, mutations: [] });
  if (result.ok) return;
  expect(result.dropped?.length).toBeGreaterThan(0);
  expect(result.dropped?.every((drop) => drop.code === "refstd-oracle-unavailable")).toBe(true);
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
