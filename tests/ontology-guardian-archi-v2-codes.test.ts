// archi@2 closed diagnostic inventory (r4 §6.2, ENGRAM §2.3).
import { describe, expect, it } from "vitest";
import { ARCHI_DIAGNOSTIC_CODES } from "../src/ontology-guardian/archi-check.js";
import { ARCHI2_DIAGNOSTIC_CODES } from "../src/ontology-guardian/archi2-codes.js";

const codes: readonly string[] = ARCHI2_DIAGNOSTIC_CODES;

describe("ARCHI2_DIAGNOSTIC_CODES (§6.2, ENGRAM §2.3)", () => {
  it("is a closed 75-code inventory with no duplicates", () => {
    expect(codes).toHaveLength(75);
    expect(new Set(codes).size).toBe(75);
  });

  it("preserves the 38 archi@1 codes verbatim, in their original order", () => {
    expect(codes.slice(0, 38)).toEqual([...ARCHI_DIAGNOSTIC_CODES]);
  });

  it("appends the 28 r4 codes then the 9 ENGRAM codes, in source order", () => {
    expect(codes.slice(38, 66)).toEqual([
      "archi2-view-kind-mixed",
      "archi2-env-mismatch", "archi2-cross-env-untyped", "archi2-restore-pii-unmasked",
      "archi2-purl-missing", "archi2-semver-invalid", "archi2-s2s-protocol-mismatch", "archi2-s2s-auth-mismatch",
      "archi2-gap-invalid", "archi2-ref-unresolved", "archi2-policy-attribute-missing",
      "archi2-plateau-order-invalid", "archi2-parent-required", "archi2-cardinality-violation",
      "archi2-plateau-membership-conflict",
      "archi2-plateau-coherence", "archi2-gap-coverage", "archi2-stateful-backup-required",
      "archi2-backup-vault-disjoint", "archi2-dr-tier-compliance", "archi2-retention-pii-bound",
      "archi2-patch-coverage", "archi2-cyclonedx-pinned", "archi2-security-gate-coverage",
      "yaml-strict-invalid", "yaml-strict-duplicate-key", "yaml-strict-anchor-forbidden",
      "yaml-strict-noncanonical",
    ]);
    expect(codes.slice(66)).toEqual([
      "archi2-profile-required",
      "archi2-foreign-record-disallowed",
      "archi2-ownership-missing",
      "archi2-ownership-scope-conflict",
      "archi2-granularity-mismatch",
      "archi2-qualified-path-missing",
      "archi2-component-duplicate-identity",
      "archi2-edge-class-disallowed",
      "archi2-data-payload-invalid",
    ]);
  });

  it("is frozen", () => {
    expect(Object.isFrozen(ARCHI2_DIAGNOSTIC_CODES)).toBe(true);
  });
});
