// archi@2 closed diagnostic inventory (r4 §6.2 66 codes + ENGRAM §2.3 9 codes).
import { ARCHI_DIAGNOSTIC_CODES } from "./archi-check.js";

/** proposed: closed 75-code inventory — 38 preserved, then r4 §6.2 groups, then ENGRAM §2.3 order. */
export const ARCHI2_DIAGNOSTIC_CODES = Object.freeze([
  ...ARCHI_DIAGNOSTIC_CODES,
  // r4 §6.2 — view split (1)
  "archi2-view-kind-mixed",
  // r4 §6.2 — environment & tenancy (3)
  "archi2-env-mismatch",
  "archi2-cross-env-untyped",
  "archi2-restore-pii-unmasked",
  // r4 §6.2 — registries & S2S compatibility (4)
  "archi2-purl-missing",
  "archi2-semver-invalid",
  "archi2-s2s-protocol-mismatch",
  "archi2-s2s-auth-mismatch",
  // r4 §6.2 — schema, parent, cardinality, ref, policy & plateau rules (7)
  "archi2-gap-invalid",
  "archi2-ref-unresolved",
  "archi2-policy-attribute-missing",
  "archi2-plateau-order-invalid",
  "archi2-parent-required",
  "archi2-cardinality-violation",
  "archi2-plateau-membership-conflict",
  // r4 §6.2 — control model checks (9)
  "archi2-plateau-coherence",
  "archi2-gap-coverage",
  "archi2-stateful-backup-required",
  "archi2-backup-vault-disjoint",
  "archi2-dr-tier-compliance",
  "archi2-retention-pii-bound",
  "archi2-patch-coverage",
  "archi2-cyclonedx-pinned",
  "archi2-security-gate-coverage",
  // r4 §6.2 — strict YAML / Markdown-YAML serialization (4)
  "yaml-strict-invalid",
  "yaml-strict-duplicate-key",
  "yaml-strict-anchor-forbidden",
  "yaml-strict-noncanonical",
  // ENGRAM §2.3 — 9 new closed engram codes, table order
  "archi2-profile-required",
  "archi2-foreign-record-disallowed",
  "archi2-ownership-missing",
  "archi2-ownership-scope-conflict",
  "archi2-granularity-mismatch",
  "archi2-qualified-path-missing",
  "archi2-component-duplicate-identity",
  "archi2-edge-class-disallowed",
  "archi2-data-payload-invalid",
] as const);

/** proposed: closed 75-code archi@2 diagnostic inventory (r4 §6.2, ENGRAM §2.3). */
export type Archi2DiagnosticCode = (typeof ARCHI2_DIAGNOSTIC_CODES)[number];
