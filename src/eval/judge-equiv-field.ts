import { digestOfPreimage, sha256Hex } from "../ontology-guardian/canonical.js";
import { isDigest } from "../ontology-guardian/types.js";
import { fail, JudgeEquivRefusal, snapArray, snapRecord, snapSet } from "./judge-equiv-closed.js";
import {
  closedFieldResult, fieldDigest, fieldPathOf, isFieldText, readFieldBindings, readFieldCandidate,
  requireVisibleClause, routeField, type FieldBindings, type FieldCheckStatus,
} from "./judge-equiv-field-check.js";
import { fieldUnresolvedIndex, matchFieldUnresolved } from "./judge-equiv-field-registry.js";
import { parseExtJudgeIdentity } from "./judge-ext-identity.js";
import { extJudgeKey } from "./judge-ext-key.js";
import { projectOrderedFieldOperands } from "./judge-ext-order.js";
import type { FieldOperand, FieldValuePayload, SourceExcerpt } from "./judge-ext-payload-types.js";
import {
  FIELD_VALUE_REASON_ROWS, type FieldValueAction, type FieldValueReason,
} from "./judge-ext-reasons.js";
import type { DeterministicUnresolvedCode, DeterministicUnresolvedRow } from "./judge-ext-registry-types.js";
import type { Digest, ExtJudgeIdentity, FieldValueKeyUnit } from "./judge-ext-types.js";

export { deterministicFieldCheck, type FieldBindings, type FieldCheckStatus } from "./judge-equiv-field-check.js";

export interface EquivFieldValueCandidate {
  readonly unitId: string;
  readonly eventPairUnitId: string;
  readonly fieldPath: string;
  readonly ref?: FieldOperand;
  readonly pred?: FieldOperand;
  readonly sourceExcerpt: SourceExcerpt;
  readonly cardExcerpt: string;
}
export interface EquivFieldValueBatchInput {
  readonly bindings: FieldBindings;
  readonly sourceSha256: Digest;
  readonly cardDigest: Digest;
  readonly registeredCardDigests: ReadonlySet<Digest>;
  readonly pairs: readonly EquivFieldValueCandidate[];
  /** Pre-queue dispositions from registered obligation enumeration and serialization verification. */
  readonly unresolvedRows: readonly DeterministicUnresolvedRow[];
  readonly judge?: ExtJudgeIdentity;
}
export interface EquivFieldValueUnit {
  readonly unitId: string;
  readonly payload: FieldValuePayload;
  readonly keyUnit: FieldValueKeyUnit;
  readonly judgeKey?: Digest;
}
type FieldDisposition =
  | { readonly unitId: string; readonly status: Exclude<FieldCheckStatus, "needs_judge"> }
  | { readonly unitId: string; readonly status: "unresolved"; readonly code: DeterministicUnresolvedCode };
export type EquivFieldValueBatchResult = JudgeEquivRefusal | {
  readonly ok: true; readonly units: readonly EquivFieldValueUnit[]; readonly skipped: readonly FieldDisposition[];
};

const SCHEMA = "INVALID_JUDGE_EXT_SCHEMA" as const;
const UNIT = "INVALID_JUDGE_EXT_UNIT" as const;
const IDENTITY = "INVALID_JUDGE_EXT_IDENTITY" as const;

function readJudge(raw: unknown): ExtJudgeIdentity {
  const identity = snapRecord(raw, ["model", "promptDigest", "rubricVersion"], ["modelVersion"], IDENTITY);
  const parsed = parseExtJudgeIdentity(identity);
  if (!parsed.ok) { fail(IDENTITY); }
  if (Object.values(parsed.identity).some((value) => !value.isWellFormed())) { fail(IDENTITY); }
  return parsed.identity;
}

function makeUnit(
  unitId: string, fieldPath: string, ref: FieldOperand, pred: FieldOperand, sourceExcerpt: SourceExcerpt,
  cardExcerpt: string, sourceSha256: Digest, cardDigest: Digest, judge: ExtJudgeIdentity | undefined,
): EquivFieldValueUnit {
  return fieldDigest(() => {
    const { values: [valueX, valueY], tx_locus_ids, quotes } = projectOrderedFieldOperands(ref, pred);
    const payload: FieldValuePayload = Object.freeze({
      kind: "field-value", fieldPath, valueX, valueY, tx_locus_ids: Object.freeze(tx_locus_ids),
      quotes: Object.freeze(quotes), sourceExcerpt, cardExcerpt,
    });
    const keyUnit: FieldValueKeyUnit = Object.freeze({
      kind: payload.kind, sourceSha256, cardDigest, fieldPath, valueX, valueY, tx_locus_ids: payload.tx_locus_ids,
      quotesDigest: digestOfPreimage(payload.quotes), excerptDigest: digestOfPreimage(sourceExcerpt),
      cardExcerptDigest: digestOfPreimage(cardExcerpt),
    });
    return judge === undefined ? Object.freeze({ unitId, payload, keyUnit })
      : Object.freeze({ unitId, payload, keyUnit, judgeKey: extJudgeKey(keyUnit, judge) });
  });
}

export function buildEquivFieldValueUnits(input: unknown): EquivFieldValueBatchResult {
  return closedFieldResult(() => {
    const batch = snapRecord(input, ["bindings", "sourceSha256", "cardDigest", "registeredCardDigests", "pairs", "unresolvedRows"], ["judge"], SCHEMA);
    const ctx = readFieldBindings(batch.bindings);
    const sourceSha256 = fieldDigest(() => sha256Hex(ctx.source));
    if (sourceSha256 !== batch.sourceSha256 || !isDigest(batch.cardDigest)) {
      fail("INVALID_JUDGE_EXT_DIGEST", {}, "integrity_failure");
    }
    const cardDigest = batch.cardDigest;
    if (!snapSet(batch.registeredCardDigests, isDigest, SCHEMA).has(cardDigest)) {
      fail("JUDGE_EXT_REGISTERED_INPUT_MISMATCH", { missing: [cardDigest] }, "integrity_failure");
    }
    const judge = Object.hasOwn(batch, "judge") ? readJudge(batch.judge) : undefined;
    const unresolved = fieldUnresolvedIndex(batch.unresolvedRows, cardDigest);
    const seen = new Set<string>();
    const units: EquivFieldValueUnit[] = [];
    const skipped: FieldDisposition[] = [];
    for (const raw of snapArray(batch.pairs, SCHEMA)) {
      const pair = snapRecord(raw, ["unitId", "eventPairUnitId", "fieldPath", "sourceExcerpt", "cardExcerpt"], ["ref", "pred"], UNIT);
      const { unitId, eventPairUnitId } = pair;
      if (!isFieldText(unitId) || !isFieldText(eventPairUnitId)) { fail(UNIT); }
      if (seen.has(unitId)) { fail(UNIT, { conflicts: [unitId] }); }
      seen.add(unitId);
      const path = fieldPathOf(pair.fieldPath);
      const { ref, pred, ex, cardExcerpt } = readFieldCandidate(pair, path, ctx);
      const event = matchFieldUnresolved(unresolved, eventPairUnitId, sourceSha256, "event-pair", path);
      const field = matchFieldUnresolved(unresolved, unitId, sourceSha256, "field-value", path);
      const skip = event ?? field;
      if (skip) {
        skipped.push(Object.freeze({ unitId, status: "unresolved", code: skip.code }));
        continue;
      }
      if (!ref || !pred) {
        skipped.push(Object.freeze({ unitId, status: "missing" }));
        continue;
      }
      const status = routeField(path, ref, pred, ctx);
      if (status !== "needs_judge") {
        skipped.push(Object.freeze({ unitId, status }));
        continue;
      }
      requireVisibleClause(ref, ctx, ex);
      requireVisibleClause(pred, ctx, ex);
      units.push(makeUnit(unitId, path, ref, pred, ex, cardExcerpt, sourceSha256, cardDigest, judge));
    }
    return Object.freeze({ ok: true as const, units: Object.freeze(units), skipped: Object.freeze(skipped) });
  });
}

export interface EquivFieldValueVerdict {
  readonly acceptable: boolean;
  readonly reasonCode: FieldValueReason;
  readonly actionCategory: FieldValueAction;
}
export function parseEquivFieldValueVerdict(raw: unknown): { readonly ok: true; readonly verdict: EquivFieldValueVerdict } | JudgeEquivRefusal {
  return closedFieldResult(() => {
    const reason = "INVALID_JUDGE_EXT_VERDICT";
    const detail = { subCause: "malformed_output" } as const;
    const rec = snapRecord(raw, ["acceptable", "reasonCode", "actionCategory"], [], reason, detail);
    const verdict = FIELD_VALUE_REASON_ROWS.find((row) =>
      row.acceptable === rec.acceptable && row.reasonCode === rec.reasonCode && row.actionCategory === rec.actionCategory);
    if (!verdict) { fail(reason, detail); }
    return Object.freeze({ ok: true as const, verdict });
  });
}
