import { resolveExtUnit } from "./judge-action.js";
import { failCli } from "./judge-cite-cli-port.js";
import { isPrimaryDisagreement } from "./judge-disagree.js";
import { ABSTAIN_ACTION } from "./judge-ext-reasons.js";
import type { ExtModelVerdict } from "./judge-ext-record.js";

export const invalidAnswers = ["INVALID_ANSWER_PRIMARY_A", "INVALID_ANSWER_PRIMARY_B", "INVALID_ANSWER_TIEBREAKER"] as const;
export const attemptFailures = ["SEAT_UNAVAILABLE", "timeout", "transport_error", ...invalidAnswers] as const;
type AttemptFailure = (typeof attemptFailures)[number];
export type ExtRunVote = ExtModelVerdict & { seat: string; model: string };
export interface ExtAttempt { vote?: ExtRunVote; reason?: AttemptFailure }

const actionVote = (vote?: ExtRunVote) => vote && ({ acceptable: vote.acceptable, actionCategory: vote.actionCategory });
export const needsTiebreak = (a?: ExtRunVote, b?: ExtRunVote) => isPrimaryDisagreement(actionVote(a), actionVote(b));

export function summarizeExtAttempts(a: ExtAttempt, b: ExtAttempt, t?: ExtAttempt) {
  const votes = [a.vote, b.vote].filter((vote) => vote !== undefined);
  const tiebreak = t?.vote ?? null;
  const error = [a.reason, b.reason, t?.reason].find((reason) => reason?.startsWith("INVALID_ANSWER_"));
  const result = resolveExtUnit("majority_2of3", actionVote(a.vote), actionVote(b.vote), actionVote(t?.vote));
  if (!result.ok) { failCli(result.code, "invalid action vote"); }
  const { booleanAccepted, actionCategory } = result.unit;
  const reason = [...votes, t?.vote].find((vote) => vote?.actionCategory === actionCategory)?.reasonCode;
  return {
    status: error ? "invalid-answer" : actionCategory === ABSTAIN_ACTION ? "unresolved" : "resolved",
    verdict: !error && votes.length === 2 ? booleanAccepted : null, actionCategory: error ? null : actionCategory,
    reasonCode: error ?? a.reason ?? b.reason ?? t?.reason ?? reason ?? null, votes, tiebreak,
  } as const;
}
