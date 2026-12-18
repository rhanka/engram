import { existsSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { normalizeOntologyProfile, parseOntologyProfile, validateOntologyProfile } from "../../src/ontology-profile.js";
import { bundleProfileCanonical, verifyProfileBundle } from "../../src/profile-bundle.js";
import { buildProfileVersionIndex } from "../../src/profile-version-index.js";
import { parseFormatVersion } from "../../src/sheet-ontology/format-version.js";

const path = "profiles/togaf/0.1.0/profile.yaml";
const load = () => parseOntologyProfile(readFileSync(path, "utf8"), path);
const domain = (...values: string[]) => ({ kind: "enum", values });
const data_model = {
  format: "engram.data-model/0.1.0",
  enums: {
    blockKind: domain("BusinessService", "BusinessProcess", "DataEntity", "ApplicationService",
      "ApplicationComponent", "ApplicationFunction", "ApplicationInterface", "TechnologyService", "TechnologyComponent"),
    layer: domain("business", "data", "application", "technology"),
    level: domain("foundation", "common-systems", "industry", "organization-specific"),
    gapKind: domain("add", "remove", "change", "replace"),
  },
};
const field = (name: string, enumRef?: string, nullable = false) =>
  ({ name, nullable, type: enumRef ? { enumRef } : { kind: "string", minLength: 1 } });
const pair = (name: string) => ({ fields: [name], targetFields: ["id"] });
const fk = (relation: string, name = relation + "Id") => ({ relation, ...pair(name) });
const row = (...extra: ReturnType<typeof field>[]) => ({
  key: ["id"], attributes: [field("id"), field("label"), ...extra],
});
const block = (detail: string, membership: string) => ({
  ...row(field("plateauId"), field("lineageId"), field("kind", "blockKind"),
    field("layer", "layer"), field("level", "level"), field(detail)),
  unique: [["plateauId", "lineageId"]], references: [fk(membership, "plateauId")],
});
const ends = ["beforeAbb", "beforeSbb", "afterAbb", "afterSbb"];
const node_types = {
  ABB: block("contract", "abbAt"), SBB: block("implementationRef", "sbbAt"),
  Capability: row(), Plateau: row(), WorkPackage: row(),
  Requirement: row(field("statement")), Principle: row(field("statement")), Constraint: row(field("statement")),
  Gap: {
    ...row(field("kind", "gapKind"), field("rationale"), field("baselineId"), field("targetId"),
      ...ends.map(end => field(end + "Id", undefined, true))),
    references: ["baseline", "target", ...ends].map(end => fk(end)),
  },
};
const many = { min: 0, max: "many" };
const reference = (source: string, target: string, min: number) =>
  ({ source, target, cardinality: { in: many, out: { min, max: 1 } } });
const link = (source: string, target: string) => ({
  source, target, cardinality: { in: many, out: many }, key: ["src", "dst"],
  attributes: [field("src"), field("dst")], endpoints: { source: pair("src"), target: pair("dst") },
});
const relation_types = {
  abbAt: reference("ABB", "Plateau", 1), sbbAt: reference("SBB", "Plateau", 1),
  baseline: reference("Gap", "Plateau", 1), target: reference("Gap", "Plateau", 1),
  beforeAbb: reference("Gap", "ABB", 0), beforeSbb: reference("Gap", "SBB", 0),
  afterAbb: reference("Gap", "ABB", 0), afterSbb: reference("Gap", "SBB", 0),
  realizes: link("SBB", "ABB"), guides: link("ABB", "SBB"),
  specializesAbb: link("ABB", "ABB"), specializesSbb: link("SBB", "SBB"),
  supports: link("ABB", "Capability"), satisfies: link("ABB", "Requirement"),
  governedBy: link("ABB", "Principle"), constrains: link("Constraint", "ABB"),
  addresses: link("WorkPackage", "Gap"),
};
const policies = {
  hardening: { statuses: ["candidate", "validated", "reference", "rejected", "superseded"], default_status: "candidate" },
  citation_policy: { minimum_granularity: "file", require_source_file: true },
  evidence_policy: { require_evidence_refs: true, min_refs: 1 },
};
const identity = { id: "togaf", version: "0.1.0", default_language: "en" };

it("declares nine keyed classes, eight foreign keys and four closed domains", () => {
  const profile = load();
  expect(profile.data_model).toStrictEqual(data_model);
  expect(profile.node_types).toStrictEqual(node_types);
});

it("declares all 17 directed predicates, both bounds and the nine stored edge keys", () => {
  expect(load().relation_types).toStrictEqual(relation_types);
});

it("closes the native document over the exact release and review policies", () => {
  const profile = load();
  expect(profile).toStrictEqual({ ...identity, data_model, node_types, relation_types, ...policies });
  expect(parseFormatVersion(String(profile.version))).toEqual({ ok: true, tuple: [0, 1, 0] });
  expect(validateOntologyProfile(profile)).toEqual([]);
});

it("resolves the independent native pin and verifies the rebuilt canonical bundle", () => {
  const profile = load();
  const contentDigest = "49ea75d16807dfbea6fa305f674de80df7c5f560253286e5fa5adebdb9e83131";
  const digest = "2e437a5b2e4f566859d0789e78fcd3ede9192315b95804cd70dbe91127f38c5f";
  const schema = "engram.profile-bundle/0.1.0";
  expect(normalizeOntologyProfile(profile).profile_hash).toBe(contentDigest);
  const pin = { namespace: "engram", ref: "togaf@0.1.0", digest: contentDigest };
  const built = buildProfileVersionIndex([{ pin, profile }]);
  expect(built.ok).toBe(true);
  if (!built.ok) return;
  const found = built.index.resolve(pin);
  expect(found).toMatchObject({ ok: true, entry: { pin } });
  expect(found.ok && found.entry.baseRef).toBeUndefined();
  expect(existsSync("profiles/togaf/0.1.0/bundle.json")).toBe(false);
  const result = bundleProfileCanonical(profile);
  expect(result).toMatchObject({ ok: true, bundle: { schema, digest, profilePin: { id: "togaf", version: "0.1.0", contentDigest } } });
  expect(result.ok && verifyProfileBundle(result.bundle)).toEqual({ ok: true, schema, digest });
});
