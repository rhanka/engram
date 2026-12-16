import { canonicalBytes, sha256Hex } from "../src/ontology-guardian/canonical.js";
import { EXT_INPUT_MANIFEST_SCHEMA, EXT_INPUT_REFUSAL_CODES, EXT_INPUT_SCHEMA, readExtInput } from "../src/eval/judge-ext-input.js";
import type { ExtDigest, ExtInputRefusal, ExtInputResult, ExtInputUnit, ReadExtInputOptions } from "../src/eval/judge-ext-input.js";
import { RefusalError } from "../src/eval/judge-ext-input-payload.js";
import type { ExtJudgePayload } from "../src/eval/judge-ext-payload-types.js";

export const D = (c: string) => c.repeat(64);
export const CARD = D("1"), U1 = D("a"), U2 = D("b"), U3 = D("c"), U4 = D("d");
export const SRC = "Alpha Corp raised EUR 5000000 in Seed round during 2025-03.";
export const SRC_SHA = sha256Hex(SRC);
export const EX = { start: 0, end: SRC.length, text: SRC };
export const Q1 = { start: 0, end: 10, quote: "Alpha Corp" };
export const Q2 = { start: 18, end: 29, quote: "EUR 5000000" };
export const EV1 = { tx_locus_id: "C1#T1", eventType: "E", mentionRole: "P", entity: "Alpha Corp", anchors: { buyer_norm: "Alpha Corp" }, evidence: [Q1] };
export const EV2 = { tx_locus_id: "C1#T2", eventType: "E", mentionRole: "P", entity: "Beta Ltd", anchors: {}, evidence: [Q2] };
// The eight closed refusal codes, abbreviated for the mutation table only.
export const B = "INVALID_EXT_INPUT_BYTES", S = "INVALID_EXT_INPUT_SCHEMA", G = "INVALID_EXT_INPUT_DIGEST", N = "INVALID_EXT_INPUT_UNIT";
export const E = "INVALID_EXT_INPUT_EVIDENCE", R = "INVALID_EXT_INPUT_ORDER", T = "INVALID_EXT_INPUT_TOKEN", M = "INVALID_EXT_INPUT_MANIFEST";
export const TOKENS = new Set(["ABS_NO_EVIDENCE"]);
export const RES = (s: string) => (s === SRC_SHA ? SRC : undefined);
export const OPTS = { absenceTokens: TOKENS, resolveSource: RES };
export const O = (o: Partial<ReadExtInputOptions> = {}) => ({ ...OPTS, ...o });
export const MAN_VALUE = { schema: EXT_INPUT_MANIFEST_SCHEMA, cardDigest: CARD, units: [U1, U2, U3, U4], diagnosticOnly: [U3] };
export const lf = (value: unknown) => canonicalBytes(value) + "\n";
export const MAN = lf(MAN_VALUE);
export const readUntrustedManifest = (jsonl: string, manifest: unknown, opts: ReadExtInputOptions) => readExtInput(jsonl, manifest as string, opts);
export const ENV = (unitId: string, kind: string, payload: unknown, cardDigest = CARD, sourceSha256 = SRC_SHA) =>
  ({ schema: EXT_INPUT_SCHEMA, unitId, kind, sourceSha256, cardDigest, payload });
export const raw = (unitId: string, kind: string, payload: unknown, cardDigest = CARD, sourceSha256 = SRC_SHA) =>
  canonicalBytes(ENV(unitId, kind, payload, cardDigest, sourceSha256));
export const wrap = (unitId: string, kind: string, payload: unknown, cardDigest = CARD, sourceSha256 = SRC_SHA) =>
  `${raw(unitId, kind, payload, cardDigest, sourceSha256)}\n`;
export const P_CLS = { kind: "class", item: EV1, sourceExcerpt: EX, cardExcerpt: "Rule A" };
export const P_PAIR = { kind: "event-pair", itemX: EV1, itemY: EV2, sourceExcerpt: EX, cardExcerpt: "Rule B" };
export const AMT = { value: 5000000, currency: "EUR" };
export const P_FLD = { kind: "field-value", fieldPath: "raised_amount", valueX: AMT, valueY: AMT,
  tx_locus_ids: ["C1#T1", "C1#T1"], quotes: [Q2, Q2], sourceExcerpt: EX, cardExcerpt: "Rule C" };
export const P_ABS = { kind: "absence", token: "ABS_NO_EVIDENCE", scope: "whole-source", checkedRegion: EX };
export const cls = (over: Record<string, unknown>) => wrap(U1, "class", { ...P_CLS, ...over });
export const ev = (over: Record<string, unknown>) => ({ ...EV1, ...over });
export const fld = (over: Record<string, unknown>) => wrap(U3, "field-value", { ...P_FLD, ...over });
export const LINES = [wrap(U1, "class", P_CLS), wrap(U2, "event-pair", P_PAIR), wrap(U3, "field-value", P_FLD), wrap(U4, "absence", P_ABS)];
export const VALID_JSONL = LINES.join("");

export type Case = [string, string, unknown, ReadExtInputOptions, string[]];
export const CASES: Case[] = [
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

