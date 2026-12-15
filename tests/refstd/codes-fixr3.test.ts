import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import * as ontologyProfile from "../../src/ontology-profile.js";
import { checkRefstdProfilePair, loadRefstdProfile, makeRefstdDiagnostic, resolveRefstdProfilePath, verifyRefstdProfileMatchesRules } from "../../src/refstd/codes.js";

const { parseOntologyProfile, validateOntologyProfile } = ontologyProfile;

function shipped() {
  const loaded = loadRefstdProfile();
  if (!loaded.ok) throw new Error(loaded.reason);
  return loaded.profile;
}

it("r3_validation_only_defect_gets_validation_refusal", () => {
  const path = resolveRefstdProfilePath();
  const raw = readFileSync(path, "utf8");
  const defect = raw.replace("default_status: reference", "default_status: synthetic_unknown");
  const valid = parseOntologyProfile(raw, path);
  const invalid = parseOntologyProfile(defect, path);
  expect(defect).not.toBe(raw);
  expect(invalid).toEqual({ ...valid, hardening: { ...valid.hardening, default_status: "synthetic_unknown" } });
  const error = "hardening.default_status references unknown status synthetic_unknown";
  expect(validateOntologyProfile(invalid)).toEqual([error]);

  const directory = mkdtempSync(join(process.cwd(), ".tmp", "r2-fixr3-"));
  try {
    const filename = join(directory, "validation-only.yaml");
    writeFileSync(filename, defect);
    expect(loadRefstdProfile(filename)).toEqual({
      ok: false, code: "refstd-input-invalid", reason: `Profile validation failed: ${error}`,
    });
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

it("r3_pair_contains_hostile_exception", () => {
  const profile = shipped();
  const error = Object.defineProperty(new Error(), "message", {
    get() { throw new Error("message getter must not run"); },
  });
  Object.defineProperty(profile, "relation_types", {
    enumerable: true,
    get() { throw error; },
  });
  expect(checkRefstdProfilePair(profile, "has_layer", "Standard", "Layer")).toMatchObject({
    allowed: false, code: "refstd-input-invalid",
  });
});

it("r3_match_contains_hostile_exception", () => {
  const profile = shipped();
  Object.defineProperty(profile, "relation_types", {
    enumerable: true,
    get() { throw new Proxy({}, { getPrototypeOf() { throw new Error("prototype trap must not run"); } }); },
  });
  expect(verifyRefstdProfileMatchesRules(profile)).toMatchObject({ ok: false, code: "refstd-input-invalid" });
});

it.each(["source_types", "target_types"] as const)("r3_pair_ignores_overridden_membership_on_%s", (field) => {
  const profile = shipped();
  const projection = profile.relation_types.has_layer!;
  projection[field] = Object.assign(["Process"], { includes: () => true });
  expect(checkRefstdProfilePair(profile, "has_layer", "Standard", "Layer")).toMatchObject({
    allowed: false, code: "refstd-relation-layer-disallowed",
  });
});

it.each(["non-enumerable", "symbol"])("r3_pair_rejects_%s_projection_extras", (kind) => {
  const profile = shipped();
  Object.defineProperty(profile.relation_types.has_layer!.source_types, kind === "symbol" ? Symbol("extra") : "extra", {
    enumerable: kind === "symbol", value: "synthetic",
  });
  expect.soft(checkRefstdProfilePair(profile, "has_layer", "Standard", "Layer")).toMatchObject({
    allowed: false, code: "refstd-input-invalid",
  });
  expect.soft(verifyRefstdProfileMatchesRules(profile)).toMatchObject({ ok: false, code: "refstd-input-invalid" });
});

it("r3_match_snapshots_each_projection_index_once", () => {
  const profile = shipped();
  const projection = profile.relation_types.has_layer!.source_types;
  let reads = 0;
  Object.defineProperty(projection, "0", {
    enumerable: true,
    get() {
      if (++reads > 1) throw new Error("endpoint read twice");
      return "Standard";
    },
  });
  expect(verifyRefstdProfileMatchesRules(profile)).toEqual({ ok: true });
  expect(reads).toBe(1);
});

it("r3_pair_rejects_an_inherited_index_in_a_sparse_projection", () => {
  const profile = shipped();
  const projection = new Array<string>(1);
  Object.setPrototypeOf(projection, Object.assign(Object.create(Array.prototype), { 0: "Standard" }));
  profile.relation_types.has_layer!.source_types = projection;
  expect(checkRefstdProfilePair(profile, "has_layer", "Standard", "Layer")).toMatchObject({
    allowed: false, code: "refstd-input-invalid",
  });
});

it.each(["non-enumerable", "symbol"])("r3_diagnostic_ignores_options_with_%s_extras", (kind) => {
  const options = { path: "synthetic/path" };
  Object.defineProperty(options, kind === "symbol" ? Symbol("extra") : "extra", {
    enumerable: kind === "symbol", value: "synthetic",
  });
  const diagnostic = makeRefstdDiagnostic("refstd-input-invalid", "synthetic", "invalid", options);
  expect(diagnostic).not.toHaveProperty("path");
});

it("r3_loader_contains_hostile_normalization_exception", () => {
  const error = Object.defineProperty(new Error(), "message", {
    get() { throw new Error("loader message getter threw"); },
  });
  const normalize = vi.spyOn(ontologyProfile, "normalizeOntologyProfile").mockImplementationOnce(() => { throw error; });
  try {
    expect(loadRefstdProfile()).toEqual({
      ok: false, code: "refstd-input-invalid", reason: "Failed to load profile YAML.",
    });
  } finally {
    normalize.mockRestore();
  }
});
