// F1: canonical data-model admission; governance dispatch (src/model-governance.ts) is lot F2 and bundle pins are F5/F6, so both still pin the /1 spelling.
import { expect, it } from "vitest";
import { CANONICAL_DATA_MODEL_FORMAT, DATA_MODEL_FORMAT, DATA_MODEL_FORMAT_ERROR, canonicalDataModelFormat, isDataModelFormat, validateDataModelVersion } from "../src/model-schemas.js";
import { normalizeOntologyProfile, validateOntologyProfile } from "../src/ontology-profile.js";
import type { OntologyProfile } from "../src/types.js";
import legacy from "./fixtures/g0-openerp-users-model.json";

const V2_ERROR = "version must be an exact major-2 version string for data_model";
const V0_ERROR = `version must be an exact 0.1.0 version string for ${CANONICAL_DATA_MODEL_FORMAT}`;
const asProfile = (value: unknown) => value as OntologyProfile;
const errorsOf = (value: unknown) => validateOntologyProfile(asProfile(value));
const canonical = (over: Record<string, unknown> = {}) => structuredClone({
  ...legacy,
  version: "0.1.0",
  data_model: { ...legacy.data_model, format: CANONICAL_DATA_MODEL_FORMAT },
  ...over,
});

it("admits a canonical profile by the canonical format and its own version grammar", () => {
  expect(errorsOf(canonical())).toEqual([]);
  expect(normalizeOntologyProfile(asProfile(canonical())).version).toBe("0.1.0");
});

it("keeps reading the legacy major-2 fixture under the historical grammar", () => {
  expect(errorsOf(legacy)).toEqual([]);
  expect(errorsOf({ ...legacy, version: "2.3.4" })).toEqual([]);
});

it("refuses an unknown data-model format", () => {
  expect(errorsOf({ ...legacy, data_model: { format: "engram.data-model/9" } })).toEqual([DATA_MODEL_FORMAT_ERROR]);
  expect(validateDataModelVersion("engram.data-model/9", "0.1.0")).toEqual([DATA_MODEL_FORMAT_ERROR]);
});

it("refuses a swapped format and version, and an unregistered canonical minor", () => {
  expect(errorsOf({ ...legacy, version: "0.1.0" })).toEqual([V2_ERROR]);
  expect(errorsOf(canonical({ version: "2.3.4" }))).toEqual([V0_ERROR]);
  expect(errorsOf({ ...legacy, version: "0.1.7" })).toEqual([V2_ERROR]);
  expect(errorsOf(canonical({ version: "0.2.0" }))).toEqual([V0_ERROR]);
});

it("refuses every canonical version but the exact 0.1.0", () => {
  expect(errorsOf(canonical({ version: "0.1.1" }))).toEqual(["version must be an exact 0.1.0 version string for engram.data-model/0.1.0"]);
  expect(errorsOf(canonical({ version: "2" }))).toEqual([V0_ERROR]);
});

it("runs the model closure under the canonical format", () => {
  const bad = canonical();
  (bad.registries.users as { id_column: string }).id_column = "email";
  expect(errorsOf(bad)).toContain("registries.users.id_column must reference a non-null single-field candidate key");
});

it("pins the legacy profile digest, unchanged by the canonical admission", () => {
  expect(normalizeOntologyProfile(asProfile(legacy)).profile_hash).toBe("21684a38e6c3979937f53a286b275971f3ccda431c299078c0e8715a9240e50e");
});

it("keeps engram.data-model/1 as the immutable alias of the canonical coordinate", () => {
  expect(canonicalDataModelFormat(DATA_MODEL_FORMAT)).toBe(CANONICAL_DATA_MODEL_FORMAT);
  expect(canonicalDataModelFormat(CANONICAL_DATA_MODEL_FORMAT)).toBe(CANONICAL_DATA_MODEL_FORMAT);
  expect(canonicalDataModelFormat("engram.data-model/9")).toBeUndefined();
  expect([isDataModelFormat(DATA_MODEL_FORMAT), isDataModelFormat(CANONICAL_DATA_MODEL_FORMAT), isDataModelFormat("engram.data-model/9")]).toEqual([true, true, false]);
});
