import { sha256Hex, tryCanonicalBytes } from "../ontology-guardian/canonical.js";
import { LinkedRefusal } from "../retrieval/linked/refusal.js";
import { ABSENT_CONFIRMED_SHAPE } from "./absence-tokens.js";
import { txt, validatePayload } from "./judge-ext-input-payload.js";
import { projectPayloadToKeyUnit } from "./judge-ext-key-unit.js";
import type { AbsencePayload, SourceExcerpt } from "./judge-ext-payload-types.js";
import type { AbsenceKeyUnit, ExtKeyBase } from "./judge-ext-types.js";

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
    if (!txt(token) || !absenceTokens.has(token)) {
      return new AbsenceRefusal("INVALID_JUDGE_EXT_UNIT");
    }
    if (token !== ABSENT_CONFIRMED_SHAPE) {
      return { ok: true, unit: null };
    }
    if (tryCanonicalBytes(source) === null) {
      return new AbsenceRefusal("INVALID_JUDGE_EXT_UNIT");
    }
    const checkedRegion = scope === "whole-source" ? { start: 0, end: source.length, text: source } : verifiedRegion;
    const payload = validatePayload("absence", { kind: "absence", token, scope, checkedRegion }, { absenceTokens }) as AbsencePayload;
    const region = payload.checkedRegion;
    if (sha256Hex(source) !== sourceSha256 || source.slice(region.start, region.end) !== region.text) {
      return new AbsenceRefusal("JUDGE_EXT_REGISTERED_INPUT_MISMATCH");
    }
    const projected = projectPayloadToKeyUnit(payload, { sourceSha256, cardDigest }, registeredCardDigests);
    if (!projected.ok) {
      return new AbsenceRefusal("JUDGE_EXT_REGISTERED_INPUT_MISMATCH");
    }
    return { ok: true, payload, unit: Object.freeze(projected.unit) };
  } catch {
    return new AbsenceRefusal("INVALID_JUDGE_EXT_UNIT");
  }
}
