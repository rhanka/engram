import { canonicalBytes, sha256Hex } from "../src/ontology-guardian/canonical.js";
import { describe, expect, expectTypeOf, it, vi } from "vitest";
import { isWellFormed } from "../src/eval/judge-text.js";
import { EXT_INPUT_MANIFEST_SCHEMA, EXT_INPUT_REFUSAL_CODES, EXT_INPUT_SCHEMA, readExtInput } from "../src/eval/judge-ext-input.js";
import type { ExtDigest, ExtInputRefusal, ExtInputResult, ExtInputUnit, ReadExtInputOptions } from "../src/eval/judge-ext-input.js";
import { RefusalError, validatePayload } from "../src/eval/judge-ext-input-payload.js";
import type { ExtJudgePayload } from "../src/eval/judge-ext-payload-types.js";
import { D, CARD, U1, U2, U3, U4, SRC, SRC_SHA, EX, Q1, Q2, EV1, EV2, B, S, G, N, E, R, T, M, TOKENS, RES, OPTS, O, MAN_VALUE, lf, MAN, readUntrustedManifest, ENV, raw, wrap, P_CLS, P_PAIR, AMT, P_FLD, P_ABS, cls, ev, fld, LINES, VALID_JSONL, Case, CASES } from "./eval-judge-ext-input-cases.js";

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
  it("refuses lone-surrogate trimmed text with the existing unit and token codes", () => {
    const code = (kind: "class" | "absence", raw: unknown) => { try { validatePayload(kind, raw, { absenceTokens: new Set(["ABS_NO_EVIDENCE", "ABS_\ud800"]) }); return "ok"; } catch (e) { return (e as RefusalError).code; } };
    expect([code("class", P_CLS), code("absence", P_ABS)]).toEqual(["ok", "ok"]);
    expect(code("class", { ...P_CLS, item: { ...EV1, mentionRole: "P\ud800" } })).toBe("INVALID_EXT_INPUT_UNIT");
    expect(code("absence", { ...P_ABS, token: "ABS_\ud800" })).toBe("INVALID_EXT_INPUT_TOKEN");
    expect(code("class", { ...P_CLS, cardExcerpt: "Rule \ud800" })).toBe("INVALID_EXT_INPUT_UNIT");
    expect(code("class", { ...P_CLS, sourceExcerpt: { start: 0, end: SRC.length + 1, text: `${SRC}\ud800` } })).toBe("INVALID_EXT_INPUT_EVIDENCE");
  });
  it("refuses a resolved source with a lone surrogate even when its digest matches", () => {
    const bad = `${SRC}\ud800`;
    expect(readExtInput(wrap(U1, "class", P_CLS, CARD, sha256Hex(bad)), MAN, O({ resolveSource: () => bad })))
      .toMatchObject({ ok: false, refusals: [{ line: 1, code: E }] });
  });
  // Observes String.prototype.slice only: LF framing (startsWith/endsWith/split) may still read the raw JSONL before the guard,
  // accepted because line and code equal main's (NOTE-wf-classification, clarification after #1023 r2).
  it("never slices ill-formed manifest or JSONL text, keeping main's line and code (#1021 r3)", () => {
    const probe = (jsonl: string, manifest: string) => {
      const slice = vi.spyOn(String.prototype, "slice");
      try {
        const res = readExtInput(jsonl, manifest, OPTS);
        return { res, illFormedSlices: slice.mock.contexts.filter((t) => !isWellFormed(String(t))).length };
      } finally { slice.mockRestore(); }
    };
    const badMan = MAN.replace(EXT_INPUT_MANIFEST_SCHEMA, `${EXT_INPUT_MANIFEST_SCHEMA}\ud800`);
    expect(probe(VALID_JSONL, badMan)).toMatchObject({ res: { ok: false, refusals: [{ line: 0, code: S }] }, illFormedSlices: 0 });
    expect(probe(`\ud800${VALID_JSONL}`, MAN)).toMatchObject({ res: { ok: false, refusals: [{ line: 1, code: B }] }, illFormedSlices: 0 });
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
