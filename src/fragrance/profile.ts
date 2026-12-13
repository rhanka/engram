// fragrance@0.1.0 profile loading (design note r3 §1.3, §5.1).
// Reuses the existing OntologyProfile pipeline (`parseOntologyProfile`,
// `validateOntologyProfile`, `bundleProfile`) — no parallel mechanism: a
// fragrance release is an ordinary profile whose id is `fragrance`.
import type { Digest } from "../ontology-guardian/types.js";
import { normalizeOntologyProfile, parseOntologyProfile, validateOntologyProfile } from "../ontology-profile.js";
import { bundleProfile } from "../profile-bundle.js";
import type { NormalizedOntologyProfile } from "../types.js";

export interface FragranceProfileBundle {
  readonly profile: NormalizedOntologyProfile;
  readonly profileDigest: Digest;
  readonly bundleDigest: Digest;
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
  const errors = validateOntologyProfile(document);
  if (errors.length > 0) {
    return { ok: false, code: "invalid_profile", detail: errors.join("; ") };
  }
  const bundled = bundleProfile(document);
  if (!bundled.ok) {
    const issues = bundled.errors.map((issue) => `${issue.code} ${issue.path}: ${issue.message}`);
    return { ok: false, code: "bundle_refused", detail: `${bundled.refusalCode}: ${issues.join("; ")}` };
  }
  const profile = normalizeOntologyProfile(document);
  return {
    ok: true,
    bundle: {
      profile,
      profileDigest: profile.profile_hash,
      bundleDigest: bundled.bundle.digest,
      warnings: bundled.warnings.map((issue) => `${issue.code} ${issue.path}`),
    },
  };
}
