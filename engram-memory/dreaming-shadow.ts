import {
  assertClosedKeys,
  enterDreaming,
  readRootRecordOnce,
  refuseDreaming,
  type DreamingResultV1,
  type PlainDreamingValue,
} from "./dreaming-contracts.js";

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

/** Proof that the pairing brand cannot be forged. */
function pairingBrandIsRequired(): void {
  // @ts-expect-error unbranded pairing cannot be forged structurally
  const p: AdmittedShadowPairingV1 = { drafter_model_family: "anthropic",
    verifier_model_family: "google", quarantined: false,
    verification_status: "pending_verification" };
  void [p, pairingBrandIsRequired];
}
