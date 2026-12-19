// L16 (EM-J5b, SPEC_EVAL_JUDGE_EXT_V1_1.r3 §§1-5, §7, §11): J-EQUIV event-pair adapter tests.
import { describe, expect, it } from "vitest";
import { LinkedRefusal, type RefusalCode } from "../src/retrieval/linked/refusal.js";
import { resolveExtUnit } from "../src/eval/judge-action.js";
import { extJudgeKeyFromPayload, projectPayloadToKeyUnit } from "../src/eval/judge-ext-key-unit.js";
import { EVENT_PAIR_REASON_ROWS } from "../src/eval/judge-ext-reasons.js";
import { DETERMINISTIC_UNRESOLVED_SCHEMA, type DeterministicUnresolvedRow } from "../src/eval/judge-ext-registry-types.js";
import { judgeKeyOf } from "../src/eval/judge-key.js";
import {
  JudgeEquivRefusal, buildEquivEventPairUnits as run, parseEquivEventPairVerdict as parseV,
  type EquivEventPairBatchInput, type EquivEventPairCandidate, type JudgeEquivRefusalCode,
} from "../src/eval/judge-equiv.js";

const SOURCE = "Alpha Corp acquired Beta Labs in 2025-06 for EUR 5 million.";
const SOURCE_SHA = "114d6a0a3af1a0707542413c9b3196dff859214182d73a0c14759404cd180d6e";
const [CARD, OTHER] = ["1".repeat(64), "9".repeat(64)];
const EX = { start: 0, end: 59, text: SOURCE };
const CARD_EX = "Events match iff they describe the same transaction.";
const JUDGE = { model: "fixture-a", modelVersion: "1", promptDigest: "2".repeat(64), rubricVersion: "r1" };
const LIT = { items: "e543e514119d5d1b2ab65f78cc39481ea777297b1917fb209639876380e6ec7c",
  ex: "23c14d59604d957a5a6891529ac0c9baa40799a51f2dc6d4ec2899ff53f65510",
  cardEx: "f417d70665ea307f4897977bbdbb4d5d2a818ff58184ae332963f247c382bc63",
  key: "a72aa51c199c042f375534cfce82d3af9ecae2ab2bfe142e16a77709bcbda98a" };
const [Q1, Q2, Q3] = [
  { start: 0, end: 10, quote: "Alpha Corp" }, { start: 0, end: 29, quote: "Alpha Corp acquired Beta Labs" },
  { start: 11, end: 29, quote: "acquired Beta Labs" },
];
const evA = () => ({ tx_locus_id: "C1#T1", eventType: "acquisition", mentionRole: "primary", entity: "Alpha Corp",
  anchors: { buyer_norm: "Alpha Corp", raised_amount_eur: 5000000, round_norm: "series_a" }, evidence: [Q1, Q2] });
const evB = () => ({ tx_locus_id: "C1#T2", eventType: "acquisition", mentionRole: "primary", entity: "Beta Labs",
  anchors: { buyer_norm: "Alpha Corp", event_month_iso: "2025-06", target_norm: "Beta Labs" }, evidence: [Q3] });
const pair = (over: Partial<EquivEventPairCandidate> = {}): EquivEventPairCandidate => (
  { unitId: "u-pair-1", itemA: evA(), itemB: evB(), sourceExcerpt: EX, cardExcerpt: CARD_EX, ...over }
);
const uRow = (over: Record<string, unknown> = {}): DeterministicUnresolvedRow => ({
  schema: DETERMINISTIC_UNRESOLVED_SCHEMA, cardDigest: CARD, sourceSha256: SOURCE_SHA, unitId: "u-pair-1",
  kind: "event-pair", code: "AMBIGUOUS_MULTI_TX", loci: ["C1#T1", "C1#T2"], endpointIds: ["e1", "e2"], ...over,
} as DeterministicUnresolvedRow);
const batch = (over: Partial<EquivEventPairBatchInput> = {}): EquivEventPairBatchInput => ({
  source: SOURCE, sourceSha256: SOURCE_SHA, cardDigest: CARD, registeredCardDigests: new Set([CARD]),
  pairs: [pair()], unresolvedRows: [], roundLabels: new Set(["series_a"]), judge: JUDGE, ...over,
});
const pA = (over: Record<string, unknown>) => batch({ pairs: [pair({ itemA: { ...evA(), ...over } as ReturnType<typeof evA> })] });
type Fields = { conflicts?: readonly string[]; missing?: readonly string[]; subCause?: "malformed_output" };
function ref(res: unknown, code: RefusalCode, reason: JudgeEquivRefusalCode, f: Fields = {}): void {
  expect(res).toBeInstanceOf(LinkedRefusal);
  expect(res).toBeInstanceOf(JudgeEquivRefusal);
  const r = res as JudgeEquivRefusal;
  expect({ ok: r.ok, code: r.code, reason: r.reason, conflicts: r.conflicts, missing: r.missing, subCause: r.subCause })
    .toEqual({ ok: false, code, reason, conflicts: f.conflicts ?? [], missing: f.missing ?? [], subCause: f.subCause });
}

describe("J-EQUIV event-pair adapter (L16, SPEC §§1-5, §7, §11)", () => {
  it("equiv_anchor_masking_requires_joint_presence and equiv_pair_key_is_order_independent", () => {
    const fwd = run(batch());
    const swp = run(batch({ pairs: [pair({ itemA: evB(), itemB: evA() })] }));
    expect(fwd.ok && swp.ok).toBe(true);
    if (!fwd.ok || !swp.ok) { return; }
    const uF = fwd.units[0]!;
    expect([uF.payload.itemX.anchors, uF.payload.itemY.anchors]).toEqual([{ buyer_norm: "Alpha Corp" }, { buyer_norm: "Alpha Corp" }]);
    const base = { sourceSha256: SOURCE_SHA, cardDigest: CARD };
    expect(uF.keyUnit).toEqual({ ...base, kind: "event-pair", tx_locus_ids: ["C1#T1", "C1#T2"],
      itemsDigest: LIT.items, excerptDigest: LIT.ex, cardExcerptDigest: LIT.cardEx });
    expect([uF.judgeKey, swp.units[0]]).toEqual([LIT.key, uF]);
    expect(projectPayloadToKeyUnit(uF.payload, base, new Set([CARD]))).toEqual({ ok: true, unit: uF.keyUnit });
    expect(extJudgeKeyFromPayload(uF.payload, base, new Set([CARD]), JUDGE)).toEqual({ ok: true, key: LIT.key });
    const bare = run({ ...base, source: SOURCE, registeredCardDigests: new Set([CARD]), pairs: [pair({ itemA: evB(), itemB: evB() })], unresolvedRows: [] });
    expect(bare.ok && bare.units[0]!.judgeKey === undefined && Object.keys(bare.units[0]!.payload.itemX.anchors).length === 3).toBe(true);
  });

  it("udet_pairs_emit_zero_payloads and keeps unrelated class rows legal", () => {
    const cls = uRow({ unitId: "u-cls-1", kind: "class", code: "UNBOUND_NO_NUCLEUS", loci: [], endpointIds: ["e1"] });
    const res = run(batch({ pairs: [pair(), pair({ unitId: "u-pair-2" })], unresolvedRows: [uRow(), cls] }));
    expect(res.ok && res.units.map((u) => u.unitId).join(",") === "u-pair-2").toBe(true);
    if (res.ok) { expect(res.skippedUnresolved).toEqual([{ unitId: "u-pair-1", code: "AMBIGUOUS_MULTI_TX" }]); }
  });

  it("parses EVENT_PAIR_REASON_ROWS, composes with resolveExtUnit, and preserves v1 J-CITE golden", () => {
    for (const row of EVENT_PAIR_REASON_ROWS) { expect(parseV({ ...row })).toEqual({ ok: true, verdict: row }); }
    const [vA, vB, vU] = [parseV({ ...EVENT_PAIR_REASON_ROWS[2] }), parseV({ ...EVENT_PAIR_REASON_ROWS[3] }), parseV({ ...EVENT_PAIR_REASON_ROWS[4] })];
    expect(vA.ok && vB.ok && vU.ok).toBe(true);
    if (vA.ok && vB.ok && vU.ok) {
      const vote = (v: typeof vA.verdict) => ({ acceptable: v.acceptable, actionCategory: v.actionCategory });
      expect(resolveExtUnit("majority_2of3", vote(vA.verdict), vote(vB.verdict), vote(vA.verdict)))
        .toEqual({ ok: true, unit: { booleanAccepted: false, actionCategory: "ACTION_EQUIV_DISTINCT_EVENT" } });
      expect(resolveExtUnit("majority_2of3", vote(vA.verdict), vote(vU.verdict), vote(vA.verdict)))
        .toEqual({ ok: true, unit: { booleanAccepted: false, actionCategory: "ACTION_ABSTAIN_UNRESOLVED" } });
    }
    expect(judgeKeyOf({ citationId: "cit-1", quote: "12 rue Exemple", sourceSha256: "b".repeat(64), value: "12 rue Exemple", fieldPath: "office.street" },
      { model: "model-a", modelVersion: null, promptDigest: "a".repeat(64), promptId: "rubric-1" }))
      .toBe("c511213743a40936a4d6b91e92d86ad50763d751cfb0b8d743132e34eaa71812");
  });

  it("refuses malformed verdicts with subCause malformed_output and never invents abstention", () => {
    const bad: Array<[unknown, Fields]> = [
      [null, {}], [{ acceptable: true, reasonCode: "SAME_TRANSACTION" }, { missing: ["actionCategory"] }],
      [{ ...EVENT_PAIR_REASON_ROWS[0], extra: 1 }, { conflicts: ["extra"] }], [{ ...EVENT_PAIR_REASON_ROWS[0], acceptable: false }, {}],
      [{ acceptable: true, reasonCode: "SAME_VALUE", actionCategory: "ACTION_FIELD_SAME_VALUE" }, {}],
      [{ acceptable: true, reasonCode: "SAME_TRANSACTION_EQUIVALENT", actionCategory: "ACTION_EQUIV_SAME_EVENT" }, {}],
    ];
    for (const [raw, f] of bad) { ref(parseV(raw), "invalid_input", "INVALID_JUDGE_EXT_VERDICT", { ...f, subCause: "malformed_output" }); }
  });

  it("refuses closed-shape, host-object, registration, digest, identity, and U_det violations", () => {
    const noCard = Object.fromEntries(Object.entries(batch()).filter(([k]) => k !== "cardDigest"));
    class SubArr extends Array {}
    class SubSet extends Set<string> {}
    const setOf = (v: unknown) => batch({ registeredCardDigests: v as Set<string> });
    const pOf = (v: unknown) => batch({ pairs: v as EquivEventPairCandidate[] });
    let setTrap = false;
    const proxySet = new Proxy(new Set([CARD]), { getPrototypeOf() { setTrap = true; return Set.prototype; } });
    const schemaBad: unknown[] = [
      42, [], new Proxy(batch(), {}), Object.assign(Object.create({ p: 1 }), batch()), { ...batch(), [Symbol("s")]: 1 },
      Object.defineProperty({ ...batch() }, "source", { enumerable: true, get: () => SOURCE }),
      Object.defineProperty({ ...batch() }, "h", { enumerable: false, value: 1 }),
      setOf([CARD]), setOf(proxySet), setOf(new SubSet([CARD])), setOf(Object.assign(new Set([CARD]), { tag: 1 })), setOf(new Set(["bad"])),
      pOf("no"), pOf(Object.assign(Object.create(Array.prototype), { length: 0 })), pOf(new Proxy([pair()], {})),
      pOf(Object.assign(new SubArr(), [pair()])), pOf(Object.assign([pair()], { foo: 1 })),
      pOf(Object.defineProperty([pair()], "0", { enumerable: true, get: () => pair() })),
      pOf(Object.defineProperty([pair()], "0", { enumerable: false, value: pair() })),
    ];
    for (const inp of schemaBad) { ref(run(inp), "invalid_input", "INVALID_JUDGE_EXT_SCHEMA"); }
    expect(setTrap).toBe(false);
    ref(run({ ...batch(), extra: 1 }), "invalid_input", "INVALID_JUDGE_EXT_SCHEMA", { conflicts: ["extra"] });
    ref(run(noCard), "invalid_input", "INVALID_JUDGE_EXT_SCHEMA", { missing: ["cardDigest"] });
    const dBad = [batch({ sourceSha256: "bad" }), batch({ sourceSha256: "0".repeat(64) }), batch({ cardDigest: "bad" })];
    for (const d of dBad) { ref(run(d), "integrity_failure", "INVALID_JUDGE_EXT_DIGEST"); }
    ref(run(batch({ registeredCardDigests: new Set([OTHER]) })), "integrity_failure", "JUDGE_EXT_REGISTERED_INPUT_MISMATCH", { missing: [CARD] });
    ref(run(batch({ judge: { ...JUDGE, modelVersion: null as unknown as string } })), "invalid_input", "INVALID_JUDGE_EXT_IDENTITY");
    ref(run(batch({ unresolvedRows: [{ bad: true } as unknown as DeterministicUnresolvedRow] })), "invalid_input", "INVALID_DETERMINISTIC_UNRESOLVED");
    const uBad = [[uRow({ cardDigest: OTHER })], [uRow(), uRow()], [uRow({ sourceSha256: OTHER })],
      [uRow({ kind: "class", code: "UNBOUND_NO_NUCLEUS", loci: [], endpointIds: ["e1"] })]];
    for (const rows of uBad) { ref(run(batch({ unresolvedRows: rows })), "invalid_input", "INVALID_DETERMINISTIC_UNRESOLVED", { conflicts: ["u-pair-1"] }); }
  });

  it("refuses pair, provenance, span, anchor, and evidence-order violations", () => {
    ref(run(batch({ pairs: [pair(), pair()] })), "invalid_input", "INVALID_JUDGE_EXT_UNIT", { conflicts: ["u-pair-1"] });
    ref(run(pA({ role: "gold" })), "invalid_input", "INVALID_JUDGE_EXT_UNIT", { conflicts: ["role"] });
    const unitBad: EquivEventPairBatchInput[] = [
      batch({ source: "" }), batch({ source: 123 as unknown as string }), batch({ roundLabels: new Set(["  "]) }),
      batch({ roundLabels: Object.create(Set.prototype) as Set<string> }), batch({ pairs: [pair({ unitId: " " })] }),
      batch({ pairs: [pair({ cardExcerpt: "   " })] }), batch({ pairs: [pair({ cardExcerpt: 123 as unknown as string })] }),
      batch({ pairs: [pair({ sourceExcerpt: { start: 0, end: 60, text: SOURCE } })] }),
      batch({ pairs: [pair({ sourceExcerpt: { start: 11, end: 29, text: "acquired Beta Labs" },
        itemA: { ...evA(), evidence: [{ start: 0, end: 10, quote: "d Beta Lab" }] } })] }),
      pA({ anchors: null }), pA({ anchors: undefined }), pA({ evidence: Object.assign(new Array(1), { foo: 1 }) }),
      pA({ evidence: [{ start: 0.5, end: 5, quote: "Alpha" }] }), pA({ evidence: [{ start: 0, end: 5.5, quote: "Alpha" }] }),
      pA({ evidence: [{ start: 5, end: 5, quote: "" }] }), pA({ evidence: [{ start: 0, end: 5, quote: "Wrong" }] }),
      pA({ tx_locus_id: "C01#T1" }), pA({ eventType: " " }), pA({ mentionRole: " " }), pA({ entity: " " }), pA({ anchors: { buyer_norm: " " } }),
      pA({ anchors: { round_norm: "series_z" } }), pA({ anchors: { raised_amount_eur: "5" } }), pA({ anchors: { raised_amount_eur: Number.NaN } }),
      pA({ anchors: { raised_amount_eur: -1 } }), pA({ anchors: { raised_amount_eur: -0 } }), pA({ anchors: { event_month_iso: "2025-13" } }),
      pA({ anchors: { event_month_iso: ["2025-06"] } }), pA({ evidence: [] }), pA({ evidence: [Q3, Q1] }), pA({ evidence: [Q2, Q1] }),
      pA({ evidence: [Q1, Q1] }),
    ];
    for (const inp of unitBad) { ref(run(inp), "invalid_input", "INVALID_JUDGE_EXT_UNIT"); }
  });
});
