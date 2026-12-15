// EM-J2b split (SPEC s5.1, s9.4): seat dispatch over the encapsulated execution port —
// environment-only credentials, the one verdict-blind payload builder, cache-first primary
// outcomes. Split from the engine by responsibility under the per-file ceiling ruling.
import { directProviderCredentialEnv, isDirectLlmProvider } from "../llm-execution.js";
import {
  availabilityOf,
  dispatchOfOutcome,
  type Dispatch,
  type ExecutionPort,
  type JudgePromptPayload,
  type JudgeRunUnit,
  type SeatRequest,
} from "./judge-run-closed.js";
import type { JudgeIdentity, JudgeReasonCode, JudgeSeat, Sha256Hex } from "./judge-types.js";

/** A provenance-verified cached verdict, adapted by the public entry from a custody entry. */
export interface CacheVerdict {
  readonly acceptable: boolean;
  readonly reasonCode?: JudgeReasonCode;
  readonly sourceManifestDigest: Sha256Hex;
}
export type CacheLookup = (judgeKey: Sha256Hex) => CacheVerdict | null;

/** SPEC s9.4: credentials come only from the environment, at call time. */
function credentialOf(seat: JudgeSeat): { readonly required: boolean; readonly value: string | null } {
  if (!isDirectLlmProvider(seat.provider)) {
    return { required: false, value: null };
  }
  const names = directProviderCredentialEnv(seat.provider);
  const candidates = names.map((name) => process.env[name]?.trim() ?? "");
  return { required: names.length > 0, value: candidates.find((candidate) => candidate.length > 0) ?? null };
}

/** One payload builder for all three seats: the third tie-break judge is verdict-blind by construction. */
const payloadFor = (unit: JudgeRunUnit, judge: JudgeIdentity): JudgePromptPayload =>
  Object.freeze({
    judgeType: "J-CITE" as const,
    judge,
    value: unit.citation.value,
    fieldPath: unit.citation.fieldPath,
    quote: unit.citation.quote,
    sourceSha256: unit.citation.sourceSha256,
    excerpt: unit.excerpt,
  });

export interface DispatchPort<R, A> {
  availability(request: R): ReturnType<ExecutionPort["availability"]>;
  call(request: R): A | Promise<A>;
}
/** Probe without credentials before at most one call to the pinned seat. */
export async function dispatchRequest<R extends { credential: string | null }, A>(
  port: DispatchPort<R, A>, request: R): Promise<{ called: true; outcome: A } | { called: false }> {
  return availabilityOf(await port.availability({ ...request, credential: null })) === "available"
    ? { called: true, outcome: await port.call(request) } : { called: false };
}
export async function dispatchSeat(port: ExecutionPort, seat: JudgeSeat, unit: JudgeRunUnit): Promise<Dispatch> {
  const credential = credentialOf(seat);
  const request: SeatRequest = { seat, payload: payloadFor(unit, seat.identity), credential: credential.value };
  if (credential.required && credential.value === null) {
    return { kind: "unavailable" };
  }
  const attempt = await dispatchRequest(port, request);
  return attempt.called ? dispatchOfOutcome(attempt.outcome) : { kind: "unavailable" };
}

export function verdictDispatch(verdict: CacheVerdict): Dispatch {
  if (verdict.reasonCode === undefined) {
    return { kind: "verdict", acceptable: verdict.acceptable };
  }
  return { kind: "verdict", acceptable: verdict.acceptable, reasonCode: verdict.reasonCode };
}

export const verdictOf = (dispatch: Dispatch): boolean | null => (dispatch.kind === "verdict" ? dispatch.acceptable : null);
export const reasonCodeOf = (dispatch: Dispatch | null): JudgeReasonCode | undefined =>
  dispatch?.kind === "verdict" ? dispatch.reasonCode : undefined;

export interface PrimaryOutcome {
  readonly dispatch: Dispatch;
  readonly sourceManifestDigest: Sha256Hex | null;
}

/** Cache-first primary resolution: a verified hit never reaches the port. */
export async function primaryOutcomeOf(
  lookup: CacheLookup | null,
  judgeKey: Sha256Hex,
  live: boolean,
  port: ExecutionPort,
  seat: JudgeSeat,
  unit: JudgeRunUnit,
): Promise<PrimaryOutcome> {
  const cached = lookup === null ? null : lookup(judgeKey);
  if (cached !== null) {
    return { dispatch: verdictDispatch(cached), sourceManifestDigest: cached.sourceManifestDigest };
  }
  if (!live) {
    return { dispatch: { kind: "missing" }, sourceManifestDigest: null };
  }
  const dispatch = await dispatchSeat(port, seat, unit);
  return { dispatch, sourceManifestDigest: null };
}
