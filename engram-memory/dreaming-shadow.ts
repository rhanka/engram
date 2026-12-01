import {
  assertClosedKeys,
  enterDreaming,
  parseIntInRange,
  readRootRecordOnce,
  refuseDreaming,
  type DreamingResultV1,
  type PlainDreamingValue,
} from "./dreaming-contracts.js";

export const SHADOW_WILSON_Z_95 = 1.96;
export const SHADOW_WILSON_THRESHOLD = 0.85;
export const SHADOW_MIN_VERIFIED_PASS = 30;
export const SHADOW_MIN_RESOLVED = 20;
export const SHADOW_MIN_WINDOWS = 3;
export const SHADOW_MIN_CANARIES = 10;

export const CANONICAL_MODEL_FAMILIES_V1 = ["anthropic", "google", "openai",
  "mistral", "zai", "cohere", "unknown"] as const;
export type CanonicalModelFamilyIdV1 =
  (typeof CANONICAL_MODEL_FAMILIES_V1)[number];

declare const SHADOW_BRAND: unique symbol;
export type ShadowAdmitted<Kind extends string, Shape> =
  Shape & { readonly [SHADOW_BRAND]: Kind };
export type AdmittedShadowPairingV1 = ShadowAdmitted<"shadow_pairing", {
  readonly drafter_model_family: CanonicalModelFamilyIdV1;
  readonly verifier_model_family: CanonicalModelFamilyIdV1;
  readonly quarantined: boolean;
  readonly verification_status:
    | "pending_verification" | "pending_independent_family";
}>;

const PAIRING_KEYS = new Set(["drafter_model_family", "verifier_model_family",
  "available_families"]);
const PAIRING_REQUIRED = [...PAIRING_KEYS];

function parseFamily(value: PlainDreamingValue, path: string)
  : CanonicalModelFamilyIdV1 {
  if (typeof value !== "string" ||
    !(CANONICAL_MODEL_FAMILIES_V1 as readonly string[]).includes(value)) {
    refuseDreaming("DREAMING_INVALID_SCHEMA", path,
      `${path} must be a canonical model family`);
  }
  return value as CanonicalModelFamilyIdV1;
}

function parseAvailable(value: PlainDreamingValue, path: string)
  : readonly CanonicalModelFamilyIdV1[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > 7) {
    refuseDreaming("DREAMING_INVALID_SCHEMA", path,
      `${path} must hold [1, 7] families`);
  }
  const out: CanonicalModelFamilyIdV1[] = [];
  for (let i = 0; i < value.length; i += 1) {
    const fam = parseFamily((value as readonly PlainDreamingValue[])[i]!,
      `${path}[${i}]`);
    if (i > 0 && out[i - 1]! >= fam) {
      refuseDreaming("DREAMING_INVALID_SCHEMA", `${path}[${i}]`,
        `${path} must be strictly sorted and unique`);
    }
    out.push(fam);
  }
  return Object.freeze(out);
}

export function verifyShadowVerifierPairingV1(input: unknown)
  : DreamingResultV1<AdmittedShadowPairingV1> {
  return enterDreaming("pairing", () => {
    const rec = readRootRecordOnce(input, "pairing");
    assertClosedKeys(rec, "pairing", PAIRING_KEYS, PAIRING_REQUIRED);
    const drafter = parseFamily(rec.drafter_model_family!,
      "pairing.drafter_model_family");
    const verifier = parseFamily(rec.verifier_model_family!,
      "pairing.verifier_model_family");
    const available = parseAvailable(rec.available_families!,
      "pairing.available_families");
    if (drafter === "unknown") {
      refuseDreaming("DREAMING_INVALID_SCHEMA",
        "pairing.drafter_model_family", "drafter family unknown is refused",
        "unknown_drafter_family");
    }
    if (verifier === "unknown") {
      refuseDreaming("DREAMING_INVALID_SCHEMA",
        "pairing.verifier_model_family", "verifier family unknown is refused",
        "unknown_verifier_family");
    }
    if (verifier === drafter) {
      refuseDreaming("DREAMING_INVALID_SCHEMA",
        "pairing.verifier_model_family", "verifier must differ from drafter",
        "family_collusion");
    }
    if (available.length < 2) {
      return Object.freeze({ drafter_model_family: drafter,
        verifier_model_family: verifier, quarantined: true as const,
        verification_status: "pending_independent_family" as const,
      }) as AdmittedShadowPairingV1;
    }
    return Object.freeze({ drafter_model_family: drafter,
      verifier_model_family: verifier, quarantined: false as const,
      verification_status: "pending_verification" as const,
    }) as AdmittedShadowPairingV1;
  });
}

export const SHADOW_NEUTRAL_DOMAINS_V1 = ["engram-permanent-lesson",
  "track-typed-proposal", "track-template-request",
  "spec-amendment-draft"] as const;
export type ShadowNeutralDomainV1 =
  (typeof SHADOW_NEUTRAL_DOMAINS_V1)[number];
export type ShadowLessonTargetDomainV1 = string;
export const SHADOW_GATE_STATES_V1 = ["shadow_below_threshold",
  "threshold_met_eligible", "shadow_circuit_broken"] as const;
export type ShadowGateStateV1 = (typeof SHADOW_GATE_STATES_V1)[number];

export type AdmittedWilsonV1 = ShadowAdmitted<"wilson", {
  readonly confirmed: number; readonly resolved: number;
  readonly lcb_0_95: number; readonly meets_threshold: boolean;
}>;
export type AdmittedProspectiveV1 = ShadowAdmitted<"prospective", {
  readonly counts_toward_confirmed: boolean;
}>;

const WILSON_KEYS = new Set(["confirmed", "resolved"]);
const WILSON_REQUIRED = [...WILSON_KEYS];

function wilsonLcb95(confirmed: number, resolved: number): number {
  if (resolved === 0) return 0;
  const p = confirmed / resolved;
  const z = SHADOW_WILSON_Z_95;
  const z2 = z * z;
  const denom = 1 + z2 / resolved;
  const center = p + z2 / (2 * resolved);
  const inner = (p * (1 - p)) / resolved + z2 / (4 * resolved * resolved);
  return (center - z * Math.sqrt(inner)) / denom;
}

export function computeWilsonLcb95V1(input: unknown)
  : DreamingResultV1<AdmittedWilsonV1> {
  return enterDreaming("wilson", () => {
    const rec = readRootRecordOnce(input, "wilson");
    assertClosedKeys(rec, "wilson", WILSON_KEYS, WILSON_REQUIRED);
    const confirmed = parseIntInRange(rec.confirmed!, "wilson.confirmed",
      0, 1_000_000);
    const resolved = parseIntInRange(rec.resolved!, "wilson.resolved",
      0, 1_000_000);
    if (confirmed > resolved) {
      refuseDreaming("DREAMING_INVALID_SCHEMA", "wilson.confirmed",
        "confirmed must not exceed resolved");
    }
    const lcb_0_95 = wilsonLcb95(confirmed, resolved);
    return Object.freeze({ confirmed, resolved, lcb_0_95,
      meets_threshold: lcb_0_95 >= SHADOW_WILSON_THRESHOLD,
    }) as AdmittedWilsonV1;
  });
}

const PROSPECTIVE_KEYS = new Set(["confirmation_kind",
  "error_observed_on_cited_path", "fix_concordance_verified",
  "verifier_score_0_to_100"]);
const PROSPECTIVE_REQUIRED = [...PROSPECTIVE_KEYS];

function parseBool(value: PlainDreamingValue, path: string): boolean {
  if (typeof value !== "boolean") {
    refuseDreaming("DREAMING_INVALID_SCHEMA", path,
      `${path} must be a boolean`);
  }
  return value;
}

export function isProspectiveConfirmationCountedV1(input: unknown)
  : DreamingResultV1<AdmittedProspectiveV1> {
  return enterDreaming("prospective", () => {
    const rec = readRootRecordOnce(input, "prospective");
    assertClosedKeys(rec, "prospective", PROSPECTIVE_KEYS,
      PROSPECTIVE_REQUIRED);
    const kind = rec.confirmation_kind!;
    if (kind !== "owner_or_pr_or_track" && kind !== "error_fix") {
      refuseDreaming("DREAMING_INVALID_SCHEMA",
        "prospective.confirmation_kind",
        "must be a confirmation kind");
    }
    const observed = parseBool(rec.error_observed_on_cited_path!,
      "prospective.error_observed_on_cited_path");
    const concord = parseBool(rec.fix_concordance_verified!,
      "prospective.fix_concordance_verified");
    const score = parseIntInRange(rec.verifier_score_0_to_100!,
      "prospective.verifier_score_0_to_100", 0, 100);
    const tier2ok = concord === true && score >= 80;
    if (kind === "owner_or_pr_or_track" && tier2ok === true) {
      return Object.freeze({ counts_toward_confirmed: true as const,
      }) as AdmittedProspectiveV1;
    }
    if (kind === "error_fix" && observed === true && tier2ok === true) {
      return Object.freeze({ counts_toward_confirmed: true as const,
      }) as AdmittedProspectiveV1;
    }
    return Object.freeze({ counts_toward_confirmed: false as const,
    }) as AdmittedProspectiveV1;
  });
}

/** Proof that the pairing and wilson brands cannot be forged. */
function pairingBrandIsRequired(): void {
  // @ts-expect-error unbranded pairing cannot be forged structurally
  const p: AdmittedShadowPairingV1 = { drafter_model_family: "anthropic",
    verifier_model_family: "google", quarantined: false,
    verification_status: "pending_verification" };
  // @ts-expect-error unbranded wilson cannot be forged structurally
  const w: AdmittedWilsonV1 = { confirmed: 24, resolved: 24,
    lcb_0_95: 0.8617, meets_threshold: true };
  // @ts-expect-error unbranded prospective cannot be forged
  const q: AdmittedProspectiveV1 = { counts_toward_confirmed: true };
  void [p, w, q, pairingBrandIsRequired];
}
