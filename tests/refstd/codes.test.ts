// RED-first tests for reference-standard@1 closed codes and profile YAML (lot R2).
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  bindOntologyProfile,
  normalizeOntologyProfile,
  parseOntologyProfile,
  validateOntologyProfile,
} from "../../src/ontology-profile.js";
import { bundleProfile } from "../../src/profile-bundle.js";
import type { NormalizedProjectConfig } from "../../src/types.js";
import { REFSTD_RULES_DESCRIPTOR } from "../../src/refstd/rules.js";
import {
  REFSTD_CHECK_CODES,
  REFSTD_DIAGNOSTIC_CODES,
  REFSTD_PROFILE_ID,
  REFSTD_PROFILE_VERSION,
  REFSTD_PROFILE_YAML_PATH,
  isRefstdDiagnosticCode,
  loadRefstdProfile,
  makeRefstdDiagnostic,
  resolveRefstdProfilePath,
  verifyRefstdProfileMatchesRules,
} from "../../src/refstd/codes.js";

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const EXPECTED_CODES = [
  "refstd-column-invalid",
  "refstd-custody-violation",
  "refstd-source-ref-missing",
  "refstd-relation-layer-disallowed",
  "refstd-layer-membership",
  "refstd-mapping-version-unpinned",
  "refstd-input-invalid",
  "refstd-gap-reference-unchecked",
] as const;

describe("reference-standard@1 codes and profile YAML (R2)", () => {
  it("defines the closed eight-code inventory, C1-C6 map, and safe diagnostic helpers", () => {
    expect(REFSTD_DIAGNOSTIC_CODES).toEqual(EXPECTED_CODES);
    expect(REFSTD_DIAGNOSTIC_CODES).toHaveLength(8);
    expect(Object.isFrozen(REFSTD_DIAGNOSTIC_CODES)).toBe(true);
    expect(REFSTD_CHECK_CODES).toEqual({
      C1: "refstd-column-invalid",
      C2: "refstd-custody-violation",
      C3: "refstd-source-ref-missing",
      C4: "refstd-relation-layer-disallowed",
      C5: "refstd-layer-membership",
      C6: "refstd-mapping-version-unpinned",
    });
    for (const code of EXPECTED_CODES) {
      expect(isRefstdDiagnosticCode(code)).toBe(true);
    }
    for (const bogus of ["unknown", "", "toString", "__proto__", null, undefined, 42, Symbol("x")]) {
      expect(isRefstdDiagnosticCode(bogus)).toBe(false);
    }
    const diag = makeRefstdDiagnostic("refstd-column-invalid", "row-1", "Invalid column", { path: "/rows/0" });
    expect(diag).toEqual({
      origin: "engram",
      severity: "error",
      code: "refstd-column-invalid",
      nativeCode: "refstd-column-invalid",
      subjectRef: "row-1",
      message: "Invalid column",
      path: "/rows/0",
    });
    const coerced = makeRefstdDiagnostic("bogus" as unknown as typeof EXPECTED_CODES[number], "", "");
    expect(coerced.code).toBe("refstd-input-invalid");
    expect(coerced.nativeCode).toBe("refstd-input-invalid");
    expect(coerced.subjectRef).toBe("reference-standard");
  });

  it("loads, validates, bundles, and binds the named profile YAML", () => {
    expect(REFSTD_PROFILE_ID).toBe("reference-standard");
    expect(REFSTD_PROFILE_VERSION).toBe("1");
    expect(REFSTD_PROFILE_YAML_PATH).toBe("profiles/reference-standard/v1/profile.yaml");

    const resolved = resolveRefstdProfilePath(REPO_ROOT);
    expect(resolved).toBe(join(REPO_ROOT, REFSTD_PROFILE_YAML_PATH));
    expect(existsSync(resolved)).toBe(true);

    const raw = readFileSync(resolved, "utf8");
    const parsed = parseOntologyProfile(raw, resolved);
    expect(validateOntologyProfile(parsed)).toEqual([]);

    const bundled = bundleProfile(raw);
    expect(bundled.ok).toBe(true);
    if (bundled.ok) {
      expect(bundled.warnings).toEqual([]);
      expect(bundled.bundle.profileId).toBe("reference-standard");
      expect(bundled.bundle.profileVersion).toBe("1");
    }

    const loaded = loadRefstdProfile(resolved);
    expect(loaded.ok).toBe(true);
    if (!loaded.ok) return;
    expect(loaded.profile.profile_hash).toMatch(/^[0-9a-f]{64}$/);

    const registrySources = Object.fromEntries(
      Object.values(loaded.profile.registries).map((reg) => [reg.source, `/synthetic/${reg.source}.csv`]),
    );
    const bound = bindOntologyProfile(loaded.profile, { inputs: { registrySources } } as unknown as NormalizedProjectConfig);
    expect(bound.profile_hash).toBe(loaded.profile.profile_hash);
  });

  it("matches the loaded profile YAML node types and relation matrix to R1 rule sheet", () => {
    const loaded = loadRefstdProfile(resolveRefstdProfilePath(REPO_ROOT));
    expect(loaded.ok).toBe(true);
    if (!loaded.ok) return;

    expect(`${loaded.profile.id}@${loaded.profile.version}`).toBe(REFSTD_RULES_DESCRIPTOR.profile);
    expect(verifyRefstdProfileMatchesRules(loaded.profile)).toEqual({ ok: true });

    const ruleNodes = new Set(Object.values(REFSTD_RULES_DESCRIPTOR.layerKinds).flat());
    expect(new Set(Object.keys(loaded.profile.node_types))).toEqual(ruleNodes);

    const matrix = REFSTD_RULES_DESCRIPTOR.relationMatrix;
    expect(Object.keys(loaded.profile.relation_types).sort()).toEqual(Object.keys(matrix).sort());
    for (const [rel, pairs] of Object.entries(matrix)) {
      const spec = loaded.profile.relation_types[rel];
      expect(spec).toBeDefined();
      expect(new Set(spec?.source_types)).toEqual(new Set(pairs.map(([s]) => s)));
      expect(new Set(spec?.target_types)).toEqual(new Set(pairs.map(([, t]) => t)));
    }
  });

  it("returns closed refstd-input-invalid results on missing paths, drift, or malformed inputs", () => {
    const missing = loadRefstdProfile(join(REPO_ROOT, "profiles", "reference-standard", "missing.yaml"));
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.code).toBe("refstd-input-invalid");

    const badArg = loadRefstdProfile(null as unknown as string);
    expect(badArg.ok).toBe(false);
    if (!badArg.ok) expect(badArg.code).toBe("refstd-input-invalid");

    const loaded = loadRefstdProfile(resolveRefstdProfilePath(REPO_ROOT));
    expect(loaded.ok).toBe(true);
    if (!loaded.ok) return;

    const tampered = normalizeOntologyProfile({
      id: "reference-standard",
      version: 1,
      node_types: { Standard: {} },
      relation_types: {},
    });
    const mismatch = verifyRefstdProfileMatchesRules(tampered);
    expect(mismatch.ok).toBe(false);
    if (!mismatch.ok) expect(mismatch.code).toBe("refstd-input-invalid");

    const nullCheck = verifyRefstdProfileMatchesRules(Symbol("bad") as unknown as typeof loaded.profile);
    expect(nullCheck.ok).toBe(false);
    if (!nullCheck.ok) expect(nullCheck.code).toBe("refstd-input-invalid");
  });
});
