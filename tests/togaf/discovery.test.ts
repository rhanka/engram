import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { normalizeOntologyProfile, parseOntologyProfile } from "../../src/ontology-profile.js";

const read = (file: string) => readFileSync("profiles/togaf/0.1.0/" + file, "utf8");
const profilePin = {
  id: "togaf", version: "0.1.0",
  contentDigest: "49ea75d16807dfbea6fa305f674de80df7c5f560253286e5fa5adebdb9e83131",
};

it("pins the sole continuum discovery template to the native profile", () => {
  expect(normalizeOntologyProfile(parseOntologyProfile(read("profile.yaml"))).profile_hash).toBe(profilePin.contentDigest);
  expect(JSON.parse(read("discovery.json"))).toStrictEqual({
    schema: "studio.discovery-profile/1", profilePin,
    info: { views: [{ id: "continuum", family: "graph", version: "0.1.0" }] },
    slice: {
      cancellable: true, scope: "plateau",
      rows: { ABB: "Architecture", SBB: "Solutions" },
      levels: ["foundation", "common-systems", "industry", "organization-specific"],
      relations: ["guides", "specializesAbb", "specializesSbb"],
      fallback: ["grouped-list", "graph", "catalogue"],
    },
  });
});

it("pins the default guidance policy, ranks, domains and comparison fields", () => {
  expect(JSON.parse(read("semantics.json"))).toStrictEqual({
    schema: "engram.togaf-semantics/0.1.0", profilePin,
    policy: { guidancePolicy: "prefer-same-level" },
    ranks: { foundation: 0, "common-systems": 1, industry: 2, "organization-specific": 3 },
    domains: {
      BusinessService: "business", BusinessProcess: "business", DataEntity: "data",
      ApplicationService: "application", ApplicationComponent: "application", ApplicationFunction: "application",
      ApplicationInterface: "application", TechnologyService: "technology", TechnologyComponent: "technology",
    },
    comparison: {
      match: ["node_type", "lineageId"],
      fields: ["kind", "layer", "level", "contract", "implementationRef"],
      incident: ["relation", "direction", "counterpart"],
      counterpart: { block: ["node_type", "lineageId"], other: ["node_type", "id"] },
      exclude: ["abbAt", "sbbAt", "baseline", "target", "beforeAbb", "beforeSbb", "afterAbb", "afterSbb", "addresses"],
    },
  });
});
