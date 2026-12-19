import { sha256Hex } from "../ontology-guardian/canonical.js";
import { LinkedRefusal } from "../retrieval/linked/refusal.js";
import { ABSENT_CONFIRMED_SHAPE } from "./absence-tokens.js";
import { txt, validatePayload } from "./judge-ext-input-payload.js";
import { projectPayloadToKeyUnit } from "./judge-ext-key-unit.js";
import type { AbsencePayload, SourceExcerpt } from "./judge-ext-payload-types.js";
import type { AbsenceKeyUnit, ExtKeyBase } from "./judge-ext-types.js";

const stringIsWellFormed = (String.prototype as unknown as { isWellFormed(this: string): boolean }).isWellFormed;
const wellFormed = (value: unknown): value is string => typeof value === "string" && stringIsWellFormed.call(value);

/** Offline registration for the source, card and (when applicable) this obligation's entire verified region. */
export interface AbsenceRegistration extends ExtKeyBase {
  readonly source: string;
  readonly registeredCardDigests: ReadonlySet<string>;
  readonly absenceTokens: ReadonlySet<string>;
  readonly verifiedRegion?: SourceExcerpt | undefined;
}

export class AbsenceRefusal extends LinkedRefusal {
  readonly ok = false;
  constructor(readonly reason: "INVALID_JUDGE_EXT_UNIT" | "JUDGE_EXT_REGISTERED_INPUT_MISMATCH") {
    super("invalid_input");
  }
}

type AbsenceResult = AbsenceRefusal | { readonly ok: true; readonly unit: null }
  | { readonly ok: true; readonly unit: AbsenceKeyUnit; readonly payload: AbsencePayload };

/** Build the semantic input and seat-independent key unit. Other registered tokens do not enqueue work. */
export function buildAbsenceUnit(token: unknown, scope: unknown, registration: AbsenceRegistration): AbsenceResult {
  try {
    const { absenceTokens, source, sourceSha256, cardDigest, registeredCardDigests, verifiedRegion } = registration;
    if (!wellFormed(token) || !txt(token) || !absenceTokens.has(token)) {
      return new AbsenceRefusal("INVALID_JUDGE_EXT_UNIT");
    }
    // Spec §4.5: only ABSENT_CONFIRMED_SHAPE produces a judged unit; other registered tokens
    // return { unit: null } early before scope, region, source or card registration is validated.
    if (token !== ABSENT_CONFIRMED_SHAPE) {
      return Object.freeze({ ok: true, unit: null });
    }
    if (!wellFormed(source) || !wellFormed(sourceSha256) || !wellFormed(cardDigest)) {
      return new AbsenceRefusal("INVALID_JUDGE_EXT_UNIT");
    }
    const checkedRegion = scope === "whole-source" ? { start: 0, end: source.length, text: source } : verifiedRegion;
    const payload = validatePayload("absence", { kind: "absence", token, scope, checkedRegion }, { absenceTokens }) as AbsencePayload;
    const region = payload.checkedRegion;
    if (!wellFormed(region.text)) {
      return new AbsenceRefusal("INVALID_JUDGE_EXT_UNIT");
    }
    if (sha256Hex(source) !== sourceSha256 || source.slice(region.start, region.end) !== region.text) {
      return new AbsenceRefusal("JUDGE_EXT_REGISTERED_INPUT_MISMATCH");
    }
    const projected = projectPayloadToKeyUnit(payload, { sourceSha256, cardDigest }, registeredCardDigests);
    if (!projected.ok) {
      return new AbsenceRefusal("JUDGE_EXT_REGISTERED_INPUT_MISMATCH");
    }
    Object.freeze(region);
    return Object.freeze({ ok: true, payload: Object.freeze(payload), unit: Object.freeze(projected.unit) });
  } catch {
    return new AbsenceRefusal("INVALID_JUDGE_EXT_UNIT");
  }
}
