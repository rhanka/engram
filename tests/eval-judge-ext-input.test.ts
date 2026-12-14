import { describe, expect, it } from "vitest";
import { EXT_INPUT_MANIFEST_SCHEMA, EXT_INPUT_REFUSAL_CODES, EXT_INPUT_SCHEMA, readExtInput } from "../src/eval/judge-ext-input.js";

const D = (c: string) => `sha256:${c.repeat(64)}`;
const CARD = D("1"), SRC_SHA = D("2"), U1 = D("a"), U2 = D("b"), U3 = D("c"), U4 = D("d");
const SRC = "Alpha Corp raised EUR 5000000 in Seed round during 2025-03.";
const EX = { start: 0, end: SRC.length, text: SRC };
const Q1 = { start: 0, end: 10, quote: "Alpha Corp" };
const Q2 = { start: 18, end: 29, quote: "EUR 5000000" };
const EV1 = { tx_locus_id: "C1#T1", eventType: "FUNDING", mentionRole: "PRIMARY", entity: "Alpha Corp", anchors: { buyer_norm: "Alpha Corp" }, evidence: [Q1] };
const EV2 = { tx_locus_id: "C1#T2", eventType: "FUNDING", mentionRole: "PRIMARY", entity: "Beta Ltd", anchors: {}, evidence: [Q2] };
const TOKENS = new Set(["ABS_NO_EVIDENCE"]);
const OPTS = { absenceTokens: TOKENS, resolveSource: (s: string) => (s === SRC_SHA ? SRC : undefined) };
const MAN = { schema: EXT_INPUT_MANIFEST_SCHEMA, cardDigest: CARD, units: [U1, U2, U3, U4], diagnosticOnly: [U3] };
const wrap = (unitId: string, kind: string, payload: unknown, cardDigest = CARD, sourceSha256 = SRC_SHA) =>
  JSON.stringify({ schema: EXT_INPUT_SCHEMA, unitId, kind, sourceSha256, cardDigest, payload });
const P_CLS = { kind: "class", item: EV1, sourceExcerpt: EX, cardExcerpt: "Rule A" };
const P_PAIR = { kind: "event-pair", itemX: EV1, itemY: EV2, sourceExcerpt: EX, cardExcerpt: "Rule B" };
const P_FLD = {
  kind: "field-value", fieldPath: "raised_amount", valueX: { value: 5000000, currency: "EUR" },
  valueY: { value: 5000000, currency: "EUR" }, tx_locus_ids: ["C1#T1", "C1#T1"], quotes: [Q2, Q2], sourceExcerpt: EX, cardExcerpt: "Rule C",
};
const P_ABS = { kind: "absence", token: "ABS_NO_EVIDENCE", scope: "whole-source", checkedRegion: EX };
const VALID_JSONL = [wrap(U1, "class", P_CLS), wrap(U2, "event-pair", P_PAIR), wrap(U3, "field-value", P_FLD), wrap(U4, "absence", P_ABS)].join("\n") + "\n";

describe("judge-ext-input (ext-input/v0)", () => {
  it("accepts all four valid kinds, empty input, and verified-region", () => {
    const res = readExtInput(VALID_JSONL, MAN, OPTS);
    expect(res.ok).toBe(true);
    if (res.ok) { expect(res.units).toHaveLength(4); expect(res.diagnosticOnly).toEqual([U3]); }
    expect(readExtInput("", { ...MAN, units: [], diagnosticOnly: [] }, OPTS).ok).toBe(true);
    const reg = { kind: "absence", token: "ABS_NO_EVIDENCE", scope: "verified-region", checkedRegion: { start: 0, end: 10, text: "Alpha Corp" } };
    expect(readExtInput(wrap(U4, "absence", reg), { ...MAN, units: [U4], diagnosticOnly: [] }, OPTS).ok).toBe(true);
  });
  it("accepts all §2.6 fieldPath codecs with matching values", () => {
    const flds = [
      ["buyer", "Alpha", "Beta"], ["valuation_amount", { value: 10, currency: "USD" }, { value: 20, currency: "USD" }],
      ["round", "seed", "series_a"], ["event_month", "2025-01", "2025-03"], ["investors[]", "Inv A", "Inv B"],
    ] as const;
    for (const [fieldPath, valueX, valueY] of flds) {
      const p = { ...P_FLD, fieldPath, valueX, valueY };
      expect(readExtInput(wrap(U3, "field-value", p), MAN, OPTS).ok).toBe(true);
    }
  });
  it.each([
    ["bom", "\uFEFF" + wrap(U1, "class", P_CLS), MAN, OPTS],
    ["crlf", wrap(U1, "class", P_CLS) + "\r\n", MAN, OPTS],
    ["blank-line", wrap(U1, "class", P_CLS) + "\n\n", MAN, OPTS],
    ["bad-json", "{not-json", MAN, OPTS],
    ["dup-json-key", wrap(U1, "class", P_CLS).replace('{"schema":', '{"schema":"engram.eval.ext-input/v0","schema":'), MAN, OPTS],
    ["lone-surrogate", wrap(U1, "class", { ...P_CLS, cardExcerpt: "bad\\ud800" }).replace("\\\\ud800", "\\ud800"), MAN, OPTS],
    ["bad-env-schema", wrap(U1, "class", P_CLS).replace(EXT_INPUT_SCHEMA, "wrong/v0"), MAN, OPTS],
    ["extra-env-key", JSON.stringify({
      schema: EXT_INPUT_SCHEMA, unitId: U1, kind: "class", sourceSha256: SRC_SHA, cardDigest: CARD, payload: P_CLS, x: 1,
    }), MAN, OPTS],
    ["bad-unit-digest", wrap("abc", "class", P_CLS), { ...MAN, units: ["abc"] }, OPTS],
    ["kind-mismatch", wrap(U1, "absence", P_CLS), MAN, OPTS],
    ["extra-anchor", wrap(U1, "class", { ...P_CLS, item: { ...EV1, anchors: { unknown: "x" } } }), MAN, OPTS],
    ["null-anchor", wrap(U1, "class", { ...P_CLS, item: { ...EV1, anchors: { buyer_norm: null } } }), MAN, OPTS],
    ["bad-locus", wrap(U1, "class", { ...P_CLS, item: { ...EV1, tx_locus_id: "C01#T1" } }), MAN, OPTS],
    ["empty-evidence", wrap(U1, "class", { ...P_CLS, item: { ...EV1, evidence: [] } }), MAN, OPTS],
    ["unsorted-evidence", wrap(U1, "class", { ...P_CLS, item: { ...EV1, evidence: [Q2, Q1] } }), MAN, OPTS],
    ["dup-evidence", wrap(U1, "class", { ...P_CLS, item: { ...EV1, evidence: [Q1, Q1] } }), MAN, OPTS],
    ["quote-outside-excerpt", wrap(U1, "class", { ...P_CLS, sourceExcerpt: { start: 0, end: 5, text: "Alpha" } }), MAN, OPTS],
    ["quote-text-mismatch", wrap(U1, "class", { ...P_CLS, item: { ...EV1, evidence: [{ start: 0, end: 10, quote: "Alpha Xorp" }] } }), MAN, OPTS],
    ["start-ge-end", wrap(U1, "class", { ...P_CLS, item: { ...EV1, evidence: [{ start: 5, end: 5, quote: "" }] } }), MAN, OPTS],
    ["negative-offset", wrap(U1, "class", { ...P_CLS, item: { ...EV1, evidence: [{ start: -1, end: 1, quote: "ab" }] } }), MAN, OPTS],
    ["unsorted-pair", wrap(U2, "event-pair", { ...P_PAIR, itemX: EV2, itemY: EV1 }), MAN, OPTS],
    ["bad-pair-arity", wrap(U3, "field-value", { ...P_FLD, tx_locus_ids: ["C1#T1"] }), MAN, OPTS],
    ["unsorted-field-val", wrap(U3, "field-value", {
      ...P_FLD, valueX: { value: 99, currency: "EUR" }, valueY: { value: 50, currency: "EUR" },
    }), MAN, OPTS],
    ["unsorted-field-tie", wrap(U3, "field-value", { ...P_FLD, tx_locus_ids: ["C1#T2", "C1#T1"] }), MAN, OPTS],
    ["bad-amount-float", wrap(U3, "field-value", { ...P_FLD, valueX: { value: 1.5, currency: "EUR" } }), MAN, OPTS],
    ["bad-currency", wrap(U3, "field-value", { ...P_FLD, valueX: { value: 5, currency: "eur" } }), MAN, OPTS],
    ["bad-event-month", wrap(U3, "field-value", { ...P_FLD, fieldPath: "event_month", valueX: "2025-13", valueY: "2025-13" }), MAN, OPTS],
    ["unknown-fieldPath", wrap(U3, "field-value", { ...P_FLD, fieldPath: "other", valueX: "a", valueY: "b" }), MAN, OPTS],
    ["bad-round-codec", wrap(U3, "field-value", { ...P_FLD, fieldPath: "round", valueX: "unreg", valueY: "unreg" }),
      MAN, { ...OPTS, roundLabels: new Set(["seed"]) }],
    ["bad-currency-codec", wrap(U3, "field-value", P_FLD),
      MAN, { ...OPTS, currencies: new Set(["USD"]) }],
    ["unknown-abs-token", wrap(U4, "absence", { ...P_ABS, token: "ABS_OTHER" }), MAN, OPTS],
    ["partial-whole-source", wrap(U4, "absence", { ...P_ABS, checkedRegion: { start: 0, end: 10, text: "Alpha Corp" } }), MAN, OPTS],
    ["missing-source", wrap(U1, "class", P_CLS), MAN, { absenceTokens: TOKENS, resolveSource: () => undefined }],
    ["throwing-resolver", wrap(U1, "class", P_CLS), MAN, { absenceTokens: TOKENS, resolveSource: () => { throw new Error("boom"); } }],
    ["unlisted-unitId", wrap(D("e"), "class", P_CLS), MAN, OPTS],
    ["cardDigest-mismatch", wrap(U1, "class", P_CLS, D("9")), MAN, OPTS],
    ["dup-line-unitId", wrap(U1, "class", P_CLS) + "\n" + wrap(U1, "class", P_CLS), MAN, OPTS],
    ["diag-not-subset", wrap(U1, "class", P_CLS), { ...MAN, diagnosticOnly: [D("f")] }, OPTS],
    ["dup-manifest-unit", wrap(U1, "class", P_CLS), { ...MAN, units: [U1, U1] }, OPTS],
    ["dup-manifest-diag", wrap(U1, "class", P_CLS), { ...MAN, diagnosticOnly: [U3, U3] }, OPTS],
    ["bad-manifest-key", wrap(U1, "class", P_CLS), { ...MAN, extra: true }, OPTS],
  ])("refuses %s with closed code", (_label, jsonl, manifest, opts) => {
    const res = readExtInput(jsonl, manifest, opts);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.refusals.length).toBeGreaterThan(0);
      for (const r of res.refusals) expect([EXT_INPUT_REFUSAL_CODES.includes(r.code), r.detail.length > 0]).toEqual([true, true]);
    }
  });
  it("never throws on throwing getters in manifest or options", () => {
    const badMan = Object.defineProperty({ ...MAN }, "units", { enumerable: true, get() { throw new Error("trap"); } });
    const badOpts = Object.defineProperty({ ...OPTS }, "resolveSource", { enumerable: true, get() { throw new Error("trap"); } });
    const r1 = readExtInput(VALID_JSONL, badMan, OPTS);
    const r2 = readExtInput(VALID_JSONL, MAN, badOpts);
    expect(r1.ok).toBe(false);
    expect(r2.ok).toBe(false);
  });
});
