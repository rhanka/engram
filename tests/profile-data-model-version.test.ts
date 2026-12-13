import { expect, it } from "vitest";
import { CANONICAL_DATA_MODEL_FORMAT, DATA_MODEL_FORMAT, canonicalDataModelFormat, isDataModelFormat, validateDataModelVersion } from "../src/model-schemas.js";
import { normalizeOntologyProfile, validateOntologyProfile } from "../src/ontology-profile.js";
import type { OntologyProfile } from "../src/types.js";
import legacy from "./fixtures/g0-openerp-users-model.json";

const asProfile = (value: unknown) => value as OntologyProfile;
const errorsOf = (value: unknown) => validateOntologyProfile(asProfile(value));
const canonical = (over: Record<string, unknown> = {}) => ({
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
  const unknown = `data_model.format must be ${DATA_MODEL_FORMAT} or ${CANONICAL_DATA_MODEL_FORMAT}`;
  expect(errorsOf({ ...legacy, data_model: { format: "engram.data-model/9" } })).toEqual([unknown]);
  expect(validateDataModelVersion("engram.data-model/9", "0.1.0")).toEqual([unknown]);
});

it("refuses a swapped format and version, and an unregistered canonical minor", () => {
  expect(errorsOf({ ...legacy, version: "0.1.0" })).toEqual(["version must be an exact major-2 version string for data_model"]);
  expect(errorsOf(canonical({ version: "2" }))).toEqual([`version must be an exact 0.1 version string for ${CANONICAL_DATA_MODEL_FORMAT}`]);
  expect(errorsOf(canonical({ version: "0.2.0" }))).toHaveLength(1);
});

it("runs the model closure under the canonical format", () => {
  const bad = canonical();
  (bad.registries.users as { id_column: string }).id_column = "email";
  expect(errorsOf(bad)).toContain("registries.users.id_column must reference a non-null single-field candidate key");
});

it("keeps engram.data-model/1 as the immutable alias of the canonical coordinate", () => {
  expect(canonicalDataModelFormat(DATA_MODEL_FORMAT)).toBe(CANONICAL_DATA_MODEL_FORMAT);
  expect(canonicalDataModelFormat(CANONICAL_DATA_MODEL_FORMAT)).toBe(CANONICAL_DATA_MODEL_FORMAT);
  expect(canonicalDataModelFormat("engram.data-model/9")).toBeUndefined();
  expect([isDataModelFormat(DATA_MODEL_FORMAT), isDataModelFormat(CANONICAL_DATA_MODEL_FORMAT), isDataModelFormat("engram.data-model/9")]).toEqual([true, true, false]);
});
