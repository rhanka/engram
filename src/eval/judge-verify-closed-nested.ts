// EM-J1b2 closed nested shapes (SPEC s5.2): judge identities, seat bindings
// and input-cache provenance entries inside bundle and registration inputs.
import { JUDGE_CLAIM_LEVELS, JUDGE_PARTITIONS } from "./judge-manifest.js";
import { checkKeys, dig, digN, need, txt } from "./judge-verify-closed-base.js";

export function checkJudgeIdentity(value: unknown, what: string): void {
  const judge = checkKeys(value, ["model", "modelVersion", "promptDigest"], ["promptId"], what);
  need(txt(judge.model), "closed_input_mismatch", `${what}.model must be trimmed non-empty`);
  need(judge.modelVersion === null || txt(judge.modelVersion),
    "closed_input_mismatch", `${what}.modelVersion must be a string or null`);
  need(dig(judge.promptDigest), "closed_input_mismatch", `${what}.promptDigest must be a digest`);
  need(judge.promptId === undefined || txt(judge.promptId),
    "closed_input_mismatch", `${what}.promptId must be trimmed non-empty`);
}

export function checkSeat(value: unknown, what: string): void {
  const seat = checkKeys(value, ["provider", "seatId", "maker", "identity"], [], what);
  need(txt(seat.provider) && txt(seat.seatId) && txt(seat.maker),
    "closed_input_mismatch", `${what} seat fields must be trimmed non-empty`);
  checkJudgeIdentity(seat.identity, `${what}.identity`);
}

export function checkInputCacheProvenance(value: unknown): void {
  if (value === undefined) {
    return;
  }
  need(Array.isArray(value), "closed_input_mismatch", "registered.inputCacheProvenance must be an array");
  for (const raw of value as unknown[]) {
    const entry = checkKeys(raw, ["manifestDigest", "primaryJudgeFileSha256", "auditPrimaryJudgeFileSha256",
      "tieBreakFileSha256", "partition", "claimLevel"], [], "inputCacheProvenance entry");
    need(dig(entry.manifestDigest) && dig(entry.primaryJudgeFileSha256),
      "closed_input_mismatch", "inputCacheProvenance entry digests malformed");
    need(digN(entry.auditPrimaryJudgeFileSha256) && digN(entry.tieBreakFileSha256),
      "closed_input_mismatch", "inputCacheProvenance entry digests malformed");
    need((JUDGE_PARTITIONS as readonly unknown[]).includes(entry.partition) && entry.partition !== "eval-sealed",
      "closed_input_mismatch", "inputCacheProvenance entry partition malformed");
    need((JUDGE_CLAIM_LEVELS as readonly unknown[]).includes(entry.claimLevel),
      "closed_input_mismatch", "inputCacheProvenance entry claimLevel malformed");
  }
}
