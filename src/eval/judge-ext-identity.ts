// L13ae (SPEC §1.4, §13.1): registered-seat projection of the extension judge identity, closed
// structural validation of a persisted identity, and the exact extension comparator. promptId is
// registration-only: validated here, never projected. No rubric default exists: a registration
// without a rubric is refused, never widened by a caller-chosen value.
import { isDigest } from "../ontology-guardian/types.js";
import type { Digest, ExtJudgeIdentity } from "./judge-ext-types.js";

/** Registration record a card/config side hands over: v1 seat identity plus its prompt/rubric pin. */
export interface RegisteredSeat {
  readonly model: string;
  readonly modelVersion: string | null;
  readonly promptId: string;
  readonly promptDigest: Digest;
  readonly rubricVersion: string;
}
export type ExtIdentityResult =
  | { readonly ok: true; readonly identity: ExtJudgeIdentity }
  | { readonly ok: false; readonly reason: string };

const SEAT_KEYS: readonly string[] = ["model", "modelVersion", "promptId", "promptDigest", "rubricVersion"];
const IDENTITY_KEYS: readonly string[] = ["model", "modelVersion", "promptDigest", "rubricVersion"];
const IDENTITY_REQUIRED: readonly string[] = ["model", "promptDigest", "rubricVersion"];
const SEAT_CLOSED = "registered seat must be closed and own {model, modelVersion, promptId, promptDigest, rubricVersion}";
const IDENTITY_CLOSED = "judge identity must be closed and own {model, promptDigest, rubricVersion}: promptId is registration-only";
const isPlain = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value) &&
  (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
/** §1.4: every required string is non-empty. §1.3 forbids trimming or repair, so the bytes are kept verbatim. */
const nonEmpty = (value: unknown): value is string => typeof value === "string" && value.length > 0;
const owns = (value: Record<string, unknown>, keys: readonly string[]): boolean => keys.every((key) => Object.hasOwn(value, key));
/** §1.3 closedness: only the listed own keys — no hidden, symbol or prototype-inherited member. */
const closed = (value: unknown, keys: readonly string[]): value is Record<string, unknown> =>
  isPlain(value) && Reflect.ownKeys(value).every((key) => typeof key === "string" && keys.includes(key));
const closedOwn = (value: unknown, keys: readonly string[]): value is Record<string, unknown> => closed(value, keys) && owns(value, keys);
const fail = (reason: string): ExtIdentityResult => ({ ok: false, reason: `eval-judge-ext-identity: ${reason}` });
const ok = (identity: ExtJudgeIdentity): ExtIdentityResult => ({ ok: true, identity: Object.freeze(identity) });
const byCodeUnit = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * SPEC §1.4 extension identity at the structural layer only: a well-shaped record is not a registered
 * one. The caller MUST independently verify the registered rubric, seat mapping and registration-only
 * `promptId` (§1.4 registered verification) before execution.
 */
export function parseExtJudgeIdentity(value: unknown): ExtIdentityResult {
  if (!closed(value, IDENTITY_KEYS) || !owns(value, IDENTITY_REQUIRED)) { return fail(IDENTITY_CLOSED); }
  const model = value.model;
  const promptDigest = value.promptDigest;
  const rubricVersion = value.rubricVersion;
  if (!nonEmpty(model)) { return fail("judge identity model must be a non-empty string"); }
  if (!isDigest(promptDigest)) { return fail("judge identity promptDigest must be 64 lowercase hexadecimal digits"); }
  if (!nonEmpty(rubricVersion)) { return fail("judge identity rubricVersion must be a non-empty string"); }
  if (!Object.hasOwn(value, "modelVersion")) { return ok({ model, promptDigest, rubricVersion }); }
  const modelVersion = value.modelVersion;
  if (!nonEmpty(modelVersion)) { return fail("judge identity modelVersion must be a non-empty string: null is refused"); }
  return ok({ model, modelVersion, promptDigest, rubricVersion });
}

/**
 * SPEC §1.4 registered-seat projection at the structural layer only. Registration provenance is a
 * caller obligation: establish the registered row, its `judges.judgeConfigs` rubric, the seat mapping
 * and the registration-only `promptId`, then verify the persisted identity maps back to that seat.
 */
export function projectRegisteredSeat(seat: unknown): ExtIdentityResult {
  if (!closedOwn(seat, SEAT_KEYS)) { return fail(SEAT_CLOSED); }
  if (!nonEmpty(seat.promptId)) { return fail("registered seat promptId must be a non-empty string"); }
  const { model, modelVersion, promptDigest, rubricVersion } = seat;
  if (modelVersion === null) { return parseExtJudgeIdentity({ model, promptDigest, rubricVersion }); }
  if (!nonEmpty(modelVersion)) { return fail("registered seat modelVersion must be a registered null or a non-empty string"); }
  return parseExtJudgeIdentity({ model, modelVersion, promptDigest, rubricVersion });
}

/** SPEC §1.4: (model, promptDigest, modelVersion ?? "", rubricVersion), UTF-16 code units, ascending. */
export function compareExtJudgeIdentity(a: ExtJudgeIdentity, b: ExtJudgeIdentity): number {
  const head = byCodeUnit(a.model, b.model) || byCodeUnit(a.promptDigest, b.promptDigest);
  const tail = byCodeUnit(a.modelVersion ?? "", b.modelVersion ?? "");
  return head || tail || byCodeUnit(a.rubricVersion, b.rubricVersion);
}
