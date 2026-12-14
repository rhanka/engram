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
const isPlain = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value) &&
  (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
const trimmed = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0 && value === value.trim();
const closed = (value: unknown, keys: readonly string[]): value is Record<string, unknown> =>
  isPlain(value) && Object.keys(value).every((key) => keys.includes(key));
const fail = (reason: string): ExtIdentityResult => ({ ok: false, reason: `eval-judge-ext-identity: ${reason}` });
const ok = (identity: ExtJudgeIdentity): ExtIdentityResult => ({ ok: true, identity: Object.freeze(identity) });
const byCodeUnit = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

export function parseExtJudgeIdentity(value: unknown): ExtIdentityResult {
  if (!closed(value, IDENTITY_KEYS)) { return fail(`judge identity must be closed {${IDENTITY_KEYS.join(", ")}}: promptId is registration-only`); }
  const model = value.model;
  const promptDigest = value.promptDigest;
  const rubricVersion = value.rubricVersion;
  if (!trimmed(model)) { return fail("judge identity model must be a trimmed non-empty string"); }
  if (!isDigest(promptDigest)) { return fail("judge identity promptDigest must be 64 lowercase hexadecimal digits"); }
  if (!trimmed(rubricVersion)) { return fail("judge identity rubricVersion must be a trimmed non-empty string"); }
  if (!Object.hasOwn(value, "modelVersion")) { return ok({ model, promptDigest, rubricVersion }); }
  const modelVersion = value.modelVersion;
  if (!trimmed(modelVersion)) { return fail("judge identity modelVersion must be a trimmed non-empty string: null is refused"); }
  return ok({ model, modelVersion, promptDigest, rubricVersion });
}

export function projectRegisteredSeat(seat: unknown): ExtIdentityResult {
  if (!closed(seat, SEAT_KEYS)) { return fail(`registered seat must be closed {${SEAT_KEYS.join(", ")}}`); }
  if (!trimmed(seat.promptId)) { return fail("registered seat promptId must be a trimmed non-empty string"); }
  if (!Object.hasOwn(seat, "modelVersion")) { return fail("registered seat must own modelVersion: a registered null or a string"); }
  const { model, modelVersion, promptDigest, rubricVersion } = seat;
  if (modelVersion === null) { return parseExtJudgeIdentity({ model, promptDigest, rubricVersion }); }
  if (!trimmed(modelVersion)) { return fail("registered seat modelVersion must be a registered null or a trimmed non-empty string"); }
  return parseExtJudgeIdentity({ model, modelVersion, promptDigest, rubricVersion });
}

/** SPEC §1.4: (model, promptDigest, modelVersion ?? "", rubricVersion), UTF-16 code units, ascending. */
export function compareExtJudgeIdentity(a: ExtJudgeIdentity, b: ExtJudgeIdentity): number {
  const head = byCodeUnit(a.model, b.model) || byCodeUnit(a.promptDigest, b.promptDigest);
  const tail = byCodeUnit(a.modelVersion ?? "", b.modelVersion ?? "");
  return head || tail || byCodeUnit(a.rubricVersion, b.rubricVersion);
}
