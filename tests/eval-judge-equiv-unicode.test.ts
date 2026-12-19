// L16 fix r1: UTF-16 well-formedness (M1/M2), astral code-unit offsets, excerpt binding (M3),
// explicit judge: undefined (Minor 8), and closed orphan event-pair unresolved rows (Minor 5).
import { describe, expect, it } from "vitest";
import { sha256Hex } from "../src/ontology-guardian/canonical.js";
import { LinkedRefusal, type RefusalCode } from "../src/retrieval/linked/refusal.js";
import { extJudgeKeyFromPayload, projectPayloadToKeyUnit } from "../src/eval/judge-ext-key-unit.js";
import { DETERMINISTIC_UNRESOLVED_SCHEMA, type DeterministicUnresolvedRow } from "../src/eval/judge-ext-registry-types.js";
import {
  JudgeEquivRefusal, buildEquivEventPairUnits as run, parseEquivEventPairVerdict as parseV,
  type EquivEventPairBatchInput, type EquivEventPairCandidate, type JudgeEquivRefusalCode,
} from "../src/eval/judge-equiv.js";

const SOURCE = "Alpha Corp acquired Beta Labs in 2025-06 for EUR 5 million.";
const SOURCE_SHA = sha256Hex(SOURCE);
const [CARD, OTHER] = ["1".repeat(64), "9".repeat(64)];
const EX = { start: 0, end: SOURCE.length, text: SOURCE };
const CARD_EX = "Events match iff they describe the same transaction.";
const JUDGE = { model: "fixture-a", modelVersion: "1", promptDigest: "2".repeat(64), rubricVersion: "r1" };
const [Q1, Q3] = [{ start: 0, end: 10, quote: "Alpha Corp" }, { start: 11, end: 29, quote: "acquired Beta Labs" }];
const evA = () => ({ tx_locus_id: "C1#T1", eventType: "acquisition", mentionRole: "primary", entity: "Alpha Corp",
  anchors: { buyer_norm: "Alpha Corp", round_norm: "series_a" }, evidence: [Q1] });
const evB = () => ({ tx_locus_id: "C1#T2", eventType: "acquisition", mentionRole: "primary", entity: "Beta Labs",
  anchors: { buyer_norm: "Alpha Corp", target_norm: "Beta Labs" }, evidence: [Q3] });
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
type Fields = { conflicts?: readonly string[]; missing?: readonly string[]; subCause?: "malformed_output" };
function ref(res: unknown, code: RefusalCode, reason: JudgeEquivRefusalCode, f: Fields = {}): void {
  expect(res).toBeInstanceOf(LinkedRefusal);
  expect(res).toBeInstanceOf(JudgeEquivRefusal);
  const r = res as JudgeEquivRefusal;
  expect({ ok: r.ok, code: r.code, reason: r.reason, conflicts: r.conflicts, missing: r.missing, subCause: r.subCause })
    .toEqual({ ok: false, code, reason, conflicts: f.conflicts ?? [], missing: f.missing ?? [], subCause: f.subCause });
}

describe("J-EQUIV fix r1: UTF-16 surrogates, astral offsets, excerpt binding, and closed rulings", () => {
  it("refuses lone UTF-16 surrogates early in every string field without throwing", () => {
    const noRound = { source: SOURCE, sourceSha256: SOURCE_SHA, cardDigest: CARD, registeredCardDigests: new Set([CARD]),
      unresolvedRows: [], judge: JUDGE };
    for (const bad of ["Alpha \ud800 Corp", "Alpha \udc00 Corp", "Alpha \udc00\ud800 Corp"]) {
      ref(run(batch({ source: bad, sourceSha256: sha256Hex(bad),
        pairs: [pair({ sourceExcerpt: { start: 0, end: bad.length, text: bad } })] })), "invalid_input", "INVALID_JUDGE_EXT_UNIT");
    }
    const unitCases: EquivEventPairBatchInput[] = [
      batch({ roundLabels: new Set(["series_\ud800"]) }),
      batch({ pairs: [pair({ unitId: "u\ud800" })] }), batch({ pairs: [pair({ unitId: "u\udc00" })] }),
      batch({ pairs: [pair({ cardExcerpt: "Rules \ud800 here" })] }), batch({ pairs: [pair({ cardExcerpt: "Rules \udc00 here" })] }),
      batch({ pairs: [pair({ sourceExcerpt: { start: 0, end: 10, text: "Alpha \ud800orp" } })] }),
      batch({ pairs: [pair({ itemA: { ...evA(), entity: "Alpha \ud800" } })] }),
      batch({ pairs: [pair({ itemB: { ...evB(), entity: "Beta \udc00" } })] }),
      batch({ pairs: [pair({ itemA: { ...evA(), eventType: "acq\ud800" } })] }),
      batch({ pairs: [pair({ itemA: { ...evA(), mentionRole: "prim\ud800" } })] }),
      batch({ pairs: [pair({ itemA: { ...evA(), anchors: { buyer_norm: "Alpha \ud800" } } })] }),
      { ...noRound, pairs: [pair({ itemA: { ...evA(), anchors: { round_norm: "series_\ud800" } } })] },
      batch({ pairs: [pair({ itemB: { ...evB(), anchors: { target_norm: "Beta \ud800" } } })] }),
      batch({ pairs: [pair({ itemA: { ...evA(), evidence: [{ start: 0, end: 10, quote: "Alpha \ud800orp" }] } })] }),
    ];
    for (const inp of unitCases) { ref(run(inp), "invalid_input", "INVALID_JUDGE_EXT_UNIT"); }
    const idCases = [batch({ pairs: [], judge: { ...JUDGE, model: "m\ud800" } }),
      batch({ pairs: [], judge: { ...JUDGE, modelVersion: "v\udc00" } }), batch({ pairs: [], judge: { ...JUDGE, rubricVersion: "r\ud800" } })];
    for (const inp of idCases) { ref(run(inp), "invalid_input", "INVALID_JUDGE_EXT_IDENTITY"); }
    const uCases = [[uRow({ unitId: "u\ud800" })], [uRow({ endpointIds: ["e\ud800", "e2"] })],
      [uRow({ code: "ENDPOINT_UNRESOLVED", relatedClassUnitIds: ["c\ud800"] })],
      [uRow({ unitId: "u-fv-1", kind: "field-value", code: "SERIALIZATION_COLLISION", fieldPath: "amt\ud800" })]];
    for (const rows of uCases) { ref(run(batch({ unresolvedRows: rows })), "invalid_input", "INVALID_DETERMINISTIC_UNRESOLVED"); }
    ref(parseV({ acceptable: true, reasonCode: "SAME_TRANSACTION\ud800", actionCategory: "ACTION_EQUIV_SAME_EVENT" }),
      "invalid_input", "INVALID_JUDGE_EXT_VERDICT", { subCause: "malformed_output" });
  });

  it("accepts valid astral pairs counted in UTF-16 code units and refuses mid-pair slices", () => {
    const src = "Alpha \u{1F600} Corp acquired Beta \u{1F680} Labs.";
    expect(src.length).toBe(36);
    const sha = sha256Hex(src);
    const ex = { start: 0, end: src.length, text: src };
    const aQ = { start: 0, end: 13, quote: "Alpha \u{1F600} Corp" };
    const bQ = { start: 14, end: 35, quote: "acquired Beta \u{1F680} Labs" };
    const a = { ...evA(), entity: "Alpha \u{1F600} Corp", anchors: { buyer_norm: "Alpha \u{1F600}" }, evidence: [aQ] };
    const b = { ...evB(), entity: "Beta \u{1F680} Labs", anchors: { buyer_norm: "Alpha \u{1F600}" }, evidence: [bQ] };
    const ok = run(batch({ source: src, sourceSha256: sha, pairs: [pair({
      unitId: "u-\u{1F600}", itemA: a, itemB: b, sourceExcerpt: ex, cardExcerpt: "Match \u{1F600}.",
    })] }));
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      const u = ok.units[0]!;
      expect(u.payload.sourceExcerpt).toEqual(ex);
      expect(projectPayloadToKeyUnit(u.payload, { sourceSha256: sha, cardDigest: CARD }, new Set([CARD])))
        .toEqual({ ok: true, unit: u.keyUnit });
      expect(extJudgeKeyFromPayload(u.payload, { sourceSha256: sha, cardDigest: CARD }, new Set([CARD]), JUDGE))
        .toEqual({ ok: true, key: u.judgeKey });
    }
    const offByOne = { ...b, evidence: [{ start: 13, end: 33, quote: "acquired Beta \u{1F680} Labs" }] };
    ref(run(batch({ source: src, sourceSha256: sha, pairs: [pair({ itemA: a, itemB: offByOne, sourceExcerpt: ex })] })),
      "invalid_input", "INVALID_JUDGE_EXT_UNIT");
    const splitEx = { start: 0, end: 7, text: src.slice(0, 7) };
    ref(run(batch({ source: src, sourceSha256: sha, pairs: [pair({ itemA: a, itemB: b, sourceExcerpt: splitEx })] })),
      "invalid_input", "INVALID_JUDGE_EXT_UNIT");
    for (const badQ of [{ start: 6, end: 7, quote: src.slice(6, 7) }, { start: 7, end: 13, quote: src.slice(7, 13) }]) {
      ref(run(batch({ source: src, sourceSha256: sha, pairs: [pair({ itemA: { ...a, evidence: [badQ] }, itemB: b, sourceExcerpt: ex })] })),
        "invalid_input", "INVALID_JUDGE_EXT_UNIT");
    }
  });

  it("refuses in-range wrong-slice excerpts and accepts a non-zero-start sub-excerpt", () => {
    const subEx = { start: 11, end: 40, text: "acquired Beta Labs in 2025-06" };
    const subA = { ...evA(), evidence: [{ start: 11, end: 29, quote: "acquired Beta Labs" }] };
    const subB = { ...evB(), evidence: [{ start: 20, end: 29, quote: "Beta Labs" }, { start: 33, end: 40, quote: "2025-06" }] };
    const ok = run(batch({ pairs: [pair({ itemA: subA, itemB: subB, sourceExcerpt: subEx })] }));
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.units[0]!.payload.sourceExcerpt).toEqual(subEx);
      expect(projectPayloadToKeyUnit(ok.units[0]!.payload, { sourceSha256: SOURCE_SHA, cardDigest: CARD }, new Set([CARD])))
        .toEqual({ ok: true, unit: ok.units[0]!.keyUnit });
    }
    const wrongEx = [{ start: 6, end: 10, text: "Beta" }, { start: 0, end: 9, text: "Beta Labs" },
      { start: 11, end: 29, text: "Beta Labs in 2025-" }];
    for (const sourceExcerpt of wrongEx) {
      ref(run(batch({ pairs: [pair({ itemA: subA, itemB: subB, sourceExcerpt })] })), "invalid_input", "INVALID_JUDGE_EXT_UNIT");
    }
  });

  it("refuses explicit judge: undefined and orphan event-pair unresolved rows while skipping matched rows", () => {
    ref(run(batch({ judge: undefined })), "invalid_input", "INVALID_JUDGE_EXT_IDENTITY");
    ref(run(batch({ roundLabels: undefined })), "invalid_input", "INVALID_JUDGE_EXT_UNIT");
    ref(run(batch({ unresolvedRows: [uRow({ unitId: "u-orphan" })] })),
      "invalid_input", "INVALID_DETERMINISTIC_UNRESOLVED", { conflicts: ["u-orphan"] });
    ref(run(batch({ unresolvedRows: [uRow({ unitId: "u-orphan-src", sourceSha256: OTHER })] })),
      "invalid_input", "INVALID_DETERMINISTIC_UNRESOLVED", { conflicts: ["u-orphan-src"] });
    ref(run(batch({ unresolvedRows: [uRow({ unitId: "u-o1" }), uRow({ unitId: "u-o2" })] })),
      "invalid_input", "INVALID_DETERMINISTIC_UNRESOLVED", { conflicts: ["u-o1", "u-o2"] });
    const fv = uRow({ unitId: "u-fv-1", kind: "field-value", code: "SERIALIZATION_COLLISION", fieldPath: "raised_amount_eur" });
    const badSkipped = pair({ cardExcerpt: "   ", sourceExcerpt: { start: 0, end: 999, text: "bad" } });
    const ok = run(batch({ pairs: [badSkipped, pair({ unitId: "u-pair-2" })], unresolvedRows: [uRow(), fv] }));
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.units.map((u) => u.unitId)).toEqual(["u-pair-2"]);
      expect(ok.skippedUnresolved).toEqual([{ unitId: "u-pair-1", code: "AMBIGUOUS_MULTI_TX" }]);
    }
  });
});
