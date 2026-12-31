import { expect, it } from "vitest";
import { PROFILE_PIN } from "../src/annotation-trust/profile.js";
import { normalizeOntologyProfile } from "../src/ontology-profile.js";
import type { OntologyProfile } from "../src/types.js";

const base: OntologyProfile = {
  id: "harbour", version: "1.0.0", metamodel_version: "engram.metamodel/v1",
  node_types: { Basin: {} },
};
const declaration = {
  requires: { id: "annotation-trust-feedback", version: "0.2.3" },
  root: { area: "harbour", function: "editor" },
  claim_kinds: { depth: { on: "Basin", value: "depth", compare: "decimal" } },
};
const profile = { ...base, annotation_authority: declaration };

it("normalizes the optional declaration and pins it to the authored profile", () => {
  const plain = normalizeOntologyProfile(base);
  const enabled = normalizeOntologyProfile(profile);
  expect(plain).not.toHaveProperty("annotation_authority");
  expect(enabled.annotation_authority?.root.function).toBe("editor");
  expect(enabled.profile_hash).not.toBe(plain.profile_hash);
  expect(PROFILE_PIN.version).toBe("0.2.3");
});

it.each([
  { ...profile, metamodel_version: undefined },
  { ...profile, annotation_authority: { ...declaration, extra: true } },
  { ...profile, annotation_authority: { requires: declaration.requires, claim_kinds: declaration.claim_kinds } },
  { ...profile, annotation_authority: { ...declaration, requires: { id: "annotation-trust-feedback", version: "0.2.2" } } },
  { ...profile, annotation_authority: { ...declaration, claim_kinds: { unknown: { on: "Unknown", compare: "exact" } } } },
])("refuses unsupported declarations", invalid => {
  expect(() => normalizeOntologyProfile(invalid)).toThrow(/annotation_authority/);
});
