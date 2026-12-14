import { CANONICAL_DATA_MODEL_FORMAT } from "../model-schemas.js";
import type { Digest } from "../ontology-guardian/types.js";
import { parseOntologyProfile } from "../ontology-profile.js";
import { bundleProfileCanonical, type CanonicalProfileBundle } from "../profile-bundle.js";
import type { NormalizedOntologyProfile } from "../types.js";

export interface FragranceProfileBundle {
  readonly profile: NormalizedOntologyProfile;
  readonly profileDigest: Digest;
  readonly bundleDigest: Digest;
  readonly nativeBundle: CanonicalProfileBundle;
  readonly warnings: readonly string[];
}

export interface FragranceProfileRefusal {
  readonly ok: false;
  readonly code: "invalid_profile" | "bundle_refused";
  readonly detail: string;
}

export type FragranceProfileLoad =
  | { readonly ok: true; readonly bundle: FragranceProfileBundle }
  | FragranceProfileRefusal;

export function loadFragranceProfile(raw: string, sourcePath?: string): FragranceProfileLoad {
  let document;
  try {
    document = parseOntologyProfile(raw, sourcePath);
  } catch (error) {
    return {
      ok: false,
      code: "invalid_profile",
      detail: error instanceof Error ? error.message : String(error),
    };
  }
  if (document.data_model?.format !== CANONICAL_DATA_MODEL_FORMAT) {
    return { ok: false, code: "invalid_profile", detail: `expected data_model.format ${CANONICAL_DATA_MODEL_FORMAT}` };
  }
  const bundled = bundleProfileCanonical(document);
  if (!bundled.ok) {
    const issues = bundled.errors.map((issue) => `${issue.code} ${issue.path}: ${issue.message}`);
    return { ok: false, code: "bundle_refused", detail: `${bundled.refusalCode}: ${issues.join("; ")}` };
  }
  return {
    ok: true,
    bundle: {
      profile: bundled.bundle.profile,
      profileDigest: bundled.bundle.profileHash,
      bundleDigest: bundled.bundle.digest,
      nativeBundle: bundled.bundle,
      warnings: bundled.warnings.map((issue) => `${issue.code} ${issue.path}`),
    },
  };
}
