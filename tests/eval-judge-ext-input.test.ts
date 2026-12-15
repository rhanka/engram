import { canonicalBytes, sha256Hex } from "../src/ontology-guardian/canonical.js";
import { describe, expect, expectTypeOf, it } from "vitest";
import { EXT_INPUT_MANIFEST_SCHEMA, EXT_INPUT_REFUSAL_CODES, EXT_INPUT_SCHEMA, readExtInput } from "../src/eval/judge-ext-input.js";
import type { ExtDigest, ExtInputRefusal, ExtInputResult, ExtInputUnit, ReadExtInputOptions } from "../src/eval/judge-ext-input.js";
import { RefusalError } from "../src/eval/judge-ext-input-payload.js";
import type { ExtJudgePayload } from "../src/eval/judge-ext-payload-types.js";

const D = (c: string) => c.repeat(64);
const CARD = D("1"), U1 = D("a"), U2 = D("b"), U3 = D("c"), U4 = D("d");
const SRC = "Alpha Corp raised EUR 5000000 in Seed round during 2025-03.";
const SRC_SHA = sha256Hex(SRC);
const EX = { start: 0, end: SRC.length, text: SRC };
const Q1 = { start: 0, end: 10, quote: "Alpha Corp" };
const Q2 = { start: 18, end: 29, quote: "EUR 5000000" };
const EV1 = { tx_locus_id: "C1#T1", eventType: "E", mentionRole: "P", entity: "Alpha Corp", anchors: { buyer_norm: "Alpha Corp" }, evidence: [Q1] };
const EV2 = { tx_locus_id: "C1#T2", eventType: "E", mentionRole: "P", entity: "Beta Ltd", anchors: {}, evidence: [Q2] };
// The eight closed refusal codes, abbreviated for the mutation table only.
const B = "INVALID_EXT_INPUT_BYTES", S = "INVALID_EXT_INPUT_SCHEMA", G = "INVALID_EXT_INPUT_DIGEST", N = "INVALID_EXT_INPUT_UNIT";
const E = "INVALID_EXT_INPUT_EVIDENCE", R = "INVALID_EXT_INPUT_ORDER", T = "INVALID_EXT_INPUT_TOKEN", M = "INVALID_EXT_INPUT_MANIFEST";
const TOKENS = new Set(["ABS_NO_EVIDENCE"]);
const RES = (s: string) => (s === SRC_SHA ? SRC : undefined);
const OPTS = { absenceTokens: TOKENS, resolveSource: RES };
const O = (o: Partial<ReadExtInputOptions> = {}) => ({ ...OPTS, ...o });
const MAN_VALUE = { schema: EXT_INPUT_MANIFEST_SCHEMA, cardDigest: CARD, units: [U1, U2, U3, U4], diagnosticOnly: [U3] };
const lf = (value: unknown) => canonicalBytes(value) + "\n";
const MAN = lf(MAN_VALUE);
const readUntrustedManifest = (jsonl: string, manifest: unknown, opts: ReadExtInputOptions) => readExtInput(jsonl, manifest as string, opts);
const ENV = (unitId: string, kind: string, payload: unknown, cardDigest = CARD, sourceSha256 = SRC_SHA) =>
  ({ schema: EXT_INPUT_SCHEMA, unitId, kind, sourceSha256, cardDigest, payload });
const raw = (unitId: string, kind: string, payload: unknown, cardDigest = CARD, sourceSha256 = SRC_SHA) =>
  canonicalBytes(ENV(unitId, kind, payload, cardDigest, sourceSha256));
const wrap = (unitId: string, kind: string, payload: unknown, cardDigest = CARD, sourceSha256 = SRC_SHA) =>
  `${raw(unitId, kind, payload, cardDigest, sourceSha256)}\n`;
const P_CLS = { kind: "class", item: EV1, sourceExcerpt: EX, cardExcerpt: "Rule A" };
const P_PAIR = { kind: "event-pair", itemX: EV1, itemY: EV2, sourceExcerpt: EX, cardExcerpt: "Rule B" };
const AMT = { value: 5000000, currency: "EUR" };
const P_FLD = { kind: "field-value", fieldPath: "raised_amount", valueX: AMT, valueY: AMT,
  tx_locus_ids: ["C1#T1", "C1#T1"], quotes: [Q2, Q2], sourceExcerpt: EX, cardExcerpt: "Rule C" };
const P_ABS = { kind: "absence", token: "ABS_NO_EVIDENCE", scope: "whole-source", checkedRegion: EX };
const cls = (over: Record<string, unknown>) => wrap(U1, "class", { ...P_CLS, ...over });
const ev = (over: Record<string, unknown>) => ({ ...EV1, ...over });
const fld = (over: Record<string, unknown>) => wrap(U3, "field-value", { ...P_FLD, ...over });
const LINES = [wrap(U1, "class", P_CLS), wrap(U2, "event-pair", P_PAIR), wrap(U3, "field-value", P_FLD), wrap(U4, "absence", P_ABS)];
const VALID_JSONL = LINES.join("");

type Case = [string, string, unknown, ReadExtInputOptions, string[]];
const CASES: Case[] = [
  ["bom", `\uFEFF${wrap(U1, "class", P_CLS)}`, MAN, OPTS, [B]],
  ["missing-terminal-lf", VALID_JSONL.slice(0, -1), MAN, OPTS, [B]],
  ["crlf", `${raw(U1, "class", P_CLS)}\r\n`, MAN, OPTS, [B]],
  ["blank-line", `${wrap(U1, "class", P_CLS)}\n`, MAN, OPTS, [B]],
  ["bad-json", "{not-json\n", MAN, OPTS, [B]],
  ["spaced-json", `${raw(U1, "class", P_CLS).replace("\"cardDigest\":", "\"cardDigest\": ")}\n`, MAN, OPTS, [B]],
  ["unsorted-keys", `${JSON.stringify(ENV(U1, "class", P_CLS))}\n`, MAN, OPTS, [B]],
  ["dup-json-key", `${raw(U1, "class", P_CLS).replace("\"kind\":\"class\"", "\"kind\":\"class\",\"kind\":\"class\"")}\n`, MAN, OPTS, [B]],
  ["lone-surrogate", `${raw(U1, "class", { ...P_CLS, cardExcerpt: "bad" }).replace("\"bad\"", "\"bad\ud800\"")}\n`, MAN, OPTS, [B]],
  ["bad-env-schema", LINES[0]!.replace(EXT_INPUT_SCHEMA, "wrong/v0"), MAN, OPTS, [S]],
  ["extra-env-key", lf({ ...ENV(U1, "class", P_CLS), x: 1 }), MAN, OPTS, [S]],
  ["manifest-not-canonical", wrap(U1, "class", P_CLS), `${JSON.stringify(MAN_VALUE)}\n`, OPTS, [S]],
  ["manifest-missing-lf", wrap(U1, "class", P_CLS), canonicalBytes(MAN_VALUE), OPTS, [S]],
  ["manifest-dup-member", wrap(U1, "class", P_CLS), `${canonicalBytes(MAN_VALUE).replace("\"schema\":", "\"schema\":\"x\",\"schema\":")}\n`, OPTS, [S]],
  ["bad-manifest-key", LINES[0]!, lf({ ...MAN_VALUE, extra: true }), OPTS, [S]],
  ["sparse-manifest-units", wrap(U1, "class", P_CLS), { ...MAN_VALUE, units: new Array(2) }, OPTS, [S]],
  ["prefixed-digest", wrap(`sha256:${U1}`, "class", P_CLS), MAN, OPTS, [G]],
  ["bad-unit-digest", wrap("abc", "class", P_CLS), MAN, OPTS, [G]],
  ["uppercase-digest", wrap(U1.toUpperCase(), "class", P_CLS), MAN, OPTS, [G]],
  ["prefixed-source-digest", wrap(U1, "class", P_CLS, CARD, `sha256:${SRC_SHA}`), MAN, OPTS, [G]],
  ["kind-mismatch", cls({ kind: "absence" }), MAN, OPTS, [N]],
  ["extra-anchor", cls({ item: ev({ anchors: { unknown: "x" } }) }), MAN, OPTS, [S]],
  ["null-anchor", cls({ item: ev({ anchors: { buyer_norm: null } }) }), MAN, OPTS, [N]],
  ["coercible-anchor", cls({ item: ev({ anchors: { raised_amount_eur: "5000000" } }) }), MAN, OPTS, [N]],
  ["bad-anchor-month", cls({ item: ev({ anchors: { event_month_iso: "2025-13" } }) }), MAN, OPTS, [N]],
  ["anchor-round-codec", cls({ item: ev({ anchors: { round_norm: "unreg" } }) }), MAN, O({ roundLabels: new Set(["seed"]) }), [T]],
  ["bad-locus", cls({ item: ev({ tx_locus_id: "C01#T1" }) }), MAN, OPTS, [N]],
  ["unsafe-locus", cls({ item: ev({ tx_locus_id: "C9007199254740992#T1" }) }), MAN, OPTS, [N]],
  ["nested-extra-event-key", cls({ item: ev({ extra: 1 }) }), MAN, OPTS, [S]],
  ["empty-evidence", cls({ item: ev({ evidence: [] }) }), MAN, OPTS, [E]],
  ["unsorted-evidence", cls({ item: ev({ evidence: [Q2, Q1] }) }), MAN, OPTS, [E]],
  ["dup-evidence", cls({ item: ev({ evidence: [Q1, Q1] }) }), MAN, OPTS, [E]],
  ["quote-outside-excerpt", cls({ sourceExcerpt: { start: 0, end: 5, text: "Alpha" } }), MAN, OPTS, [E]],
  ["quote-text-mismatch", cls({ item: ev({ evidence: [{ start: 0, end: 10, quote: "Alpha Xorp" }] }) }), MAN, OPTS, [E]],
  ["source-slice-mismatch", cls({ sourceExcerpt: { start: 0, end: 10, text: "Alpha Xorp" },
    item: ev({ evidence: [{ start: 0, end: 10, quote: "Alpha Xorp" }] }) }), MAN, OPTS, [E]],
  ["start-ge-end", cls({ item: ev({ evidence: [{ start: 5, end: 5, quote: "" }] }) }), MAN, OPTS, [E]],
  ["negative-offset", cls({ item: ev({ evidence: [{ start: -1, end: 1, quote: "ab" }] }) }), MAN, OPTS, [E]],
  ["fabricated-source-digest", wrap(U1, "class", P_CLS, CARD, D("9")), MAN, O({ resolveSource: () => SRC }), [E]],
  ["missing-source", wrap(U1, "class", P_CLS), MAN, O({ resolveSource: () => undefined }), [E]],
  ["throwing-resolver", wrap(U1, "class", P_CLS), MAN, O({ resolveSource: () => { throw new Error("boom"); } }), [E]],
  ["resolver-omitted", wrap(U1, "class", P_CLS), MAN, { absenceTokens: TOKENS } as unknown as ReadExtInputOptions, [S]],
  ["unsorted-pair", wrap(U2, "event-pair", { ...P_PAIR, itemX: EV2, itemY: EV1 }), MAN, OPTS, [R]],
  ["bad-pair-arity", fld({ tx_locus_ids: ["C1#T1"] }), MAN, OPTS, [N]],
  ["quotes-arity", fld({ quotes: [Q2] }), MAN, OPTS, [N]],
  ["unsorted-field-val", fld({ valueX: { value: 99, currency: "EUR" }, valueY: { value: 50, currency: "EUR" } }), MAN, OPTS, [R]],
  ["unsorted-field-tie", fld({ tx_locus_ids: ["C1#T2", "C1#T1"] }), MAN, OPTS, [R]],
  ["bad-amount-float", fld({ valueX: { value: 1.5, currency: "EUR" } }), MAN, OPTS, [N]],
  ["bad-amount-extra-member", fld({ valueX: { value: 5, currency: "EUR", x: 1 } }), MAN, OPTS, [S]],
  ["bad-currency", fld({ valueX: { value: 5, currency: "eur" } }), MAN, OPTS, [N]],
  ["bad-event-month", fld({ fieldPath: "event_month", valueX: "2025-13", valueY: "2025-13" }), MAN, OPTS, [N]],
  ["unknown-fieldPath", fld({ fieldPath: "other", valueX: { value: 1, currency: "EUR" }, valueY: { value: 2, currency: "EUR" } }), MAN, OPTS, [N]],
  ["bad-round-codec", fld({ fieldPath: "round", valueX: "unreg", valueY: "unreg" }), MAN, O({ roundLabels: new Set(["seed"]) }), [T]],
  ["bad-currency-codec", wrap(U3, "field-value", P_FLD), MAN, O({ currencies: new Set(["USD"]) }), [T]],
  ["unknown-abs-token", wrap(U4, "absence", { ...P_ABS, token: "ABS_OTHER" }), MAN, OPTS, [T]],
  ["partial-whole-source", wrap(U4, "absence", { ...P_ABS, checkedRegion: { start: 0, end: 10, text: "Alpha Corp" } }), MAN, OPTS, [E]],
  ["unlisted-unitId", wrap(D("e"), "class", P_CLS), MAN, OPTS, [M]],
  ["cardDigest-mismatch", wrap(U1, "class", P_CLS, D("9")), MAN, OPTS, [M]],
  ["dup-line-unitId", `${wrap(U1, "class", P_CLS)}${wrap(U1, "class", P_CLS)}`, MAN, OPTS, [M]],
  ["diag-not-subset", wrap(U1, "class", P_CLS), lf({ ...MAN_VALUE, diagnosticOnly: [D("f")] }), OPTS, [M]],
  ["dup-manifest-unit", wrap(U1, "class", P_CLS), lf({ ...MAN_VALUE, units: [U1, U1], diagnosticOnly: [] }), OPTS, [M]],
  ["dup-manifest-diag", wrap(U1, "class", P_CLS), lf({ ...MAN_VALUE, diagnosticOnly: [U3, U3] }), OPTS, [M]],
];

describe("judge-ext-input (ext-input/v0)", () => {
  it("accepts all four valid kinds, empty input, verified-region and canonical manifest text", () => {
    const res = readExtInput(VALID_JSONL, MAN, OPTS);
    expect(res.ok).toBe(true);
    if (res.ok) { expect(res.units).toHaveLength(4); expect(res.diagnosticOnly).toEqual([U3]); }
    expect(readExtInput("", lf({ ...MAN_VALUE, units: [], diagnosticOnly: [] }), OPTS).ok).toBe(true);
    expect(readExtInput(VALID_JSONL, `${canonicalBytes(MAN_VALUE)}\n`, OPTS).ok).toBe(true);
    const reg = { kind: "absence", token: "ABS_NO_EVIDENCE", scope: "verified-region", checkedRegion: { start: 0, end: 10, text: "Alpha Corp" } };
    expect(readExtInput(wrap(U4, "absence", reg), lf({ ...MAN_VALUE, units: [U4], diagnosticOnly: [] }), OPTS).ok).toBe(true);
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
  it.each(CASES)("refuses %s with its exact closed code", (_label, jsonl, manifest, opts, codes) => {
    const res = readUntrustedManifest(jsonl, manifest, opts);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.refusals.map((r) => r.code)).toEqual(codes);
      for (const r of res.refusals) expect([EXT_INPUT_REFUSAL_CODES.includes(r.code), r.detail.length > 0]).toEqual([true, true]);
    }
  });
  it("never throws on throwing getters, revoked proxies and hostile thrown values", () => {
    const badMan = Object.defineProperty({ ...MAN_VALUE }, "units", { enumerable: true, get() { throw new Error("trap"); } });
    const badOpts = Object.defineProperty({ ...OPTS }, "resolveSource", { enumerable: true, get() { throw new Error("trap"); } });
    const revoked = Proxy.revocable({}, {});
    revoked.revoke();
    const hostile = new Proxy({ ...MAN_VALUE }, { getPrototypeOf() { throw revoked.proxy; } });
    const results = [readUntrustedManifest(VALID_JSONL, badMan, OPTS), readExtInput(VALID_JSONL, MAN, badOpts),
      readUntrustedManifest(VALID_JSONL, hostile, OPTS),
      readExtInput(VALID_JSONL, MAN, new Proxy(OPTS, { getPrototypeOf() { throw revoked.proxy; } })),
      readExtInput(VALID_JSONL, MAN, O({ resolveSource: () => { throw revoked.proxy; } }))];
    for (const r of results) expect([r.ok, !r.ok && r.refusals.every((x) => EXT_INPUT_REFUSAL_CODES.includes(x.code))]).toEqual([false, true]);
  });
  it("refuses a manifest object at the admission boundary", () => {
    expect(readUntrustedManifest(VALID_JSONL, MAN_VALUE, OPTS)).toMatchObject({ ok: false, refusals: [{ line: 0, code: S }] });
  });
  it.each([["unknown-code", "FORGED", "message"], ["non-string-detail", S, 42]])("refuses forged errors with %s", (_, code, message) => {
    const forged = Object.assign(Object.create(RefusalError.prototype), { code, message });
    const opts = new Proxy(OPTS, { getPrototypeOf() { throw forged; } });
    expect(readExtInput(VALID_JSONL, MAN, opts)).toEqual({ ok: false, refusals: [{ line: 0, code: S, detail: "unexpected input error" }] });
  });
  it("keeps the ext-input type invariants", () => {
    type Read = { readonly ok: true; readonly units: readonly ExtInputUnit[]; readonly diagnosticOnly: readonly ExtDigest[] };
    expectTypeOf<ExtInputResult>().toEqualTypeOf<Read | { readonly ok: false; readonly refusals: readonly ExtInputRefusal[] }>();
    expectTypeOf<ExtInputUnit["payload"]>().toEqualTypeOf<ExtJudgePayload>();
    expectTypeOf<ReadExtInputOptions["resolveSource"]>().toEqualTypeOf<(sha: ExtDigest) => string | undefined>();
    expectTypeOf<ReadExtInputOptions>().toEqualTypeOf<{ readonly absenceTokens: ReadonlySet<string>;
      readonly roundLabels?: ReadonlySet<string>; readonly currencies?: ReadonlySet<string>;
      readonly resolveSource: (sha: ExtDigest) => string | undefined }>();
    expectTypeOf(readExtInput).toEqualTypeOf<(jsonl: string, manifest: string, options: ReadExtInputOptions) => ExtInputResult>();
  });
});
