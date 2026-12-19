// L16a2 (EM-J5b, SPEC_EVAL_JUDGE_EXT_V1_1.r3 §§1-5, §7, §11): J-EQUIV event-pair adapter.
// Pure, offline, deterministic, closed-refusal (never throws).
import { digestOfPreimage, sha256Hex } from "../ontology-guardian/canonical.js";
import { isDigest } from "../ontology-guardian/types.js";
import { parseExtJudgeIdentity } from "./judge-ext-identity.js";
import { extJudgeKey } from "./judge-ext-key.js";
import { orderEventPair } from "./judge-ext-order.js";
import type { EventPairPayload, MaskedAnchors, MaskedEvent, SourceExcerpt } from "./judge-ext-payload-types.js";
import { EVENT_PAIR_REASON_ROWS, type EventPairAction, type EventPairReason } from "./judge-ext-reasons.js";
import type { DeterministicUnresolvedRow, UnresolvedEventPairCode } from "./judge-ext-registry-types.js";
import type { Digest, EventPairKeyUnit, ExtJudgeIdentity, Pair } from "./judge-ext-types.js";
import {
  ANCHOR_KEYS, JUDGE_EQUIV_REFUSAL_CODES, JudgeEquivRefusal, checkEvent, checkSpan, fail, indexUnresolved,
  isNonBlank, isTrimmed, isWellFormed, snapArray, snapRecord, snapSet, type JudgeEquivRefusalCode, type JudgeEquivRefusalDetail,
} from "./judge-equiv-closed.js";

export { JUDGE_EQUIV_REFUSAL_CODES, JudgeEquivRefusal, type JudgeEquivRefusalCode, type JudgeEquivRefusalDetail };
export * from "./judge-equiv-field.js";

export interface EquivEventPairCandidate {
  readonly unitId: string;
  readonly itemA: MaskedEvent;
  readonly itemB: MaskedEvent;
  readonly sourceExcerpt: SourceExcerpt;
  readonly cardExcerpt: string;
}

export interface EquivEventPairBatchInput {
  readonly source: string;
  readonly sourceSha256: Digest;
  readonly cardDigest: Digest;
  readonly registeredCardDigests: ReadonlySet<Digest>;
  readonly pairs: readonly EquivEventPairCandidate[];
  readonly unresolvedRows: readonly DeterministicUnresolvedRow[];
  readonly roundLabels?: ReadonlySet<string>;
  readonly judge?: ExtJudgeIdentity;
}

export interface EquivEventPairUnit {
  readonly unitId: string;
  readonly payload: EventPairPayload;
  readonly keyUnit: EventPairKeyUnit;
  readonly judgeKey?: Digest;
}

export interface EquivSkippedUnresolved {
  readonly unitId: string;
  readonly code: UnresolvedEventPairCode;
}

export type EquivEventPairBatchResult =
  | { readonly ok: true; readonly units: readonly EquivEventPairUnit[]; readonly skippedUnresolved: readonly EquivSkippedUnresolved[] }
  | JudgeEquivRefusal;

export interface EquivEventPairVerdict {
  readonly acceptable: boolean;
  readonly reasonCode: EventPairReason;
  readonly actionCategory: EventPairAction;
}

export type EquivEventPairVerdictResult =
  | { readonly ok: true; readonly verdict: EquivEventPairVerdict }
  | JudgeEquivRefusal;

const BATCH_REQ = ["source", "sourceSha256", "cardDigest", "registeredCardDigests", "pairs", "unresolvedRows"] as const;
const BATCH_OPT = ["roundLabels", "judge"] as const;
const PAIR_KEYS = ["unitId", "itemA", "itemB", "sourceExcerpt", "cardExcerpt"] as const;
const VERDICT_KEYS = ["acceptable", "reasonCode", "actionCategory"] as const;
const JUDGE_REQ = ["model", "promptDigest", "rubricVersion"] as const;
const JUDGE_OPT = ["modelVersion"] as const;

function maskJointAnchors(a: MaskedAnchors, b: MaskedAnchors): Pair<MaskedAnchors> {
  const outA: Record<string, unknown> = {};
  const outB: Record<string, unknown> = {};
  for (const k of ANCHOR_KEYS) {
    if (Object.hasOwn(a, k) && Object.hasOwn(b, k)) {
      outA[k] = a[k];
      outB[k] = b[k];
    }
  }
  return [Object.freeze(outA) as MaskedAnchors, Object.freeze(outB) as MaskedAnchors];
}

export function buildEquivEventPairUnits(input: unknown): EquivEventPairBatchResult {
  try {
    const rec = snapRecord(input, BATCH_REQ, BATCH_OPT, "INVALID_JUDGE_EXT_SCHEMA");
    if (!isWellFormed(rec.source) || rec.source.length === 0) { fail("INVALID_JUDGE_EXT_UNIT"); }
    if (sha256Hex(rec.source) !== rec.sourceSha256) { fail("INVALID_JUDGE_EXT_DIGEST", {}, "integrity_failure"); }
    const sourceSha256 = rec.sourceSha256 as Digest;
    if (!isDigest(rec.cardDigest)) { fail("INVALID_JUDGE_EXT_DIGEST", {}, "integrity_failure"); }
    const regCards = snapSet(rec.registeredCardDigests, isDigest, "INVALID_JUDGE_EXT_SCHEMA");
    if (!regCards.has(rec.cardDigest)) { fail("JUDGE_EXT_REGISTERED_INPUT_MISMATCH", { missing: [rec.cardDigest] }, "integrity_failure"); }
    const roundLabels = Object.hasOwn(rec, "roundLabels") ? snapSet(rec.roundLabels, isTrimmed, "INVALID_JUDGE_EXT_UNIT") : undefined;
    let judge: ExtJudgeIdentity | undefined;
    if (Object.hasOwn(rec, "judge")) {
      const parsed = parseExtJudgeIdentity(snapRecord(rec.judge, JUDGE_REQ, JUDGE_OPT, "INVALID_JUDGE_EXT_IDENTITY"));
      if (!parsed.ok) { fail("INVALID_JUDGE_EXT_IDENTITY"); }
      const { model, rubricVersion, modelVersion } = parsed.identity;
      if (!isWellFormed(model) || !isWellFormed(rubricVersion) || (modelVersion !== undefined && !isWellFormed(modelVersion))) {
        fail("INVALID_JUDGE_EXT_IDENTITY");
      }
      judge = parsed.identity;
    }
    const unresolved = indexUnresolved(rec.unresolvedRows, rec.cardDigest);
    const rawPairs = snapArray(rec.pairs, "INVALID_JUDGE_EXT_SCHEMA");
    const seen = new Set<string>();
    const units: EquivEventPairUnit[] = [];
    const skipped: EquivSkippedUnresolved[] = [];
    for (const raw of rawPairs) {
      const p = snapRecord(raw, PAIR_KEYS, [], "INVALID_JUDGE_EXT_UNIT");
      if (!isTrimmed(p.unitId)) { fail("INVALID_JUDGE_EXT_UNIT"); }
      if (seen.has(p.unitId)) { fail("INVALID_JUDGE_EXT_UNIT", { conflicts: [p.unitId] }); }
      seen.add(p.unitId);
      const uRow = unresolved.get(p.unitId);
      if (uRow !== undefined) {
        if (uRow.kind !== "event-pair" || uRow.sourceSha256 !== sourceSha256) { fail("INVALID_DETERMINISTIC_UNRESOLVED", { conflicts: [p.unitId] }); }
        skipped.push(Object.freeze({ unitId: p.unitId, code: uRow.code }));
        continue;
      }
      if (!isNonBlank(p.cardExcerpt)) { fail("INVALID_JUDGE_EXT_UNIT"); }
      const ex = checkSpan(p.sourceExcerpt, "text", rec.source, 0) as SourceExcerpt;
      const evA = checkEvent(p.itemA, ex, roundLabels);
      const evB = checkEvent(p.itemB, ex, roundLabels);
      const [mA, mB] = maskJointAnchors(evA.anchors, evB.anchors);
      const [itemX, itemY] = orderEventPair(Object.freeze({ ...evA, anchors: mA }), Object.freeze({ ...evB, anchors: mB }));
      const payload: EventPairPayload = Object.freeze({ kind: "event-pair", itemX, itemY, sourceExcerpt: ex, cardExcerpt: p.cardExcerpt });
      const keyUnit: EventPairKeyUnit = Object.freeze({
        sourceSha256, cardDigest: rec.cardDigest, kind: "event-pair",
        tx_locus_ids: Object.freeze([itemX.tx_locus_id, itemY.tx_locus_id] as const),
        itemsDigest: digestOfPreimage([itemX, itemY]), excerptDigest: digestOfPreimage(ex), cardExcerptDigest: digestOfPreimage(p.cardExcerpt),
      });
      const entry: EquivEventPairUnit = judge === undefined
        ? Object.freeze({ unitId: p.unitId, payload, keyUnit })
        : Object.freeze({ unitId: p.unitId, payload, keyUnit, judgeKey: extJudgeKey(keyUnit, judge) });
      units.push(entry);
    }
    const orphans: string[] = [];
    for (const [uid, row] of unresolved) {
      if (row.kind === "event-pair" && !seen.has(uid)) { orphans.push(uid); }
    }
    if (orphans.length > 0) { fail("INVALID_DETERMINISTIC_UNRESOLVED", { conflicts: orphans }); }
    return Object.freeze({ ok: true as const, units: Object.freeze(units), skippedUnresolved: Object.freeze(skipped) });
  } catch (err) {
    return err instanceof JudgeEquivRefusal ? err : new JudgeEquivRefusal("INVALID_JUDGE_EXT_SCHEMA");
  }
}

export function parseEquivEventPairVerdict(raw: unknown): EquivEventPairVerdictResult {
  try {
    const rec = snapRecord(raw, VERDICT_KEYS, [], "INVALID_JUDGE_EXT_VERDICT", { subCause: "malformed_output" });
    const row = EVENT_PAIR_REASON_ROWS.find((r) =>
      r.acceptable === rec.acceptable && r.reasonCode === rec.reasonCode && r.actionCategory === rec.actionCategory);
    if (!row) { return new JudgeEquivRefusal("INVALID_JUDGE_EXT_VERDICT", { subCause: "malformed_output" }); }
    const verdict: EquivEventPairVerdict = Object.freeze({
      acceptable: row.acceptable, reasonCode: row.reasonCode, actionCategory: row.actionCategory,
    });
    return Object.freeze({ ok: true as const, verdict });
  } catch (err) {
    return err instanceof JudgeEquivRefusal ? err : new JudgeEquivRefusal("INVALID_JUDGE_EXT_SCHEMA");
  }
}
