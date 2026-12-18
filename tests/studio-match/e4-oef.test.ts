import { expect, it } from "vitest";
import { buildOfflineArchive } from "../../src/studio-match/archive.js";
import { archiveOefEligibility } from "../../src/studio-match/archive-oef.js";
import { fixture } from "./e4-fixtures.js";

it("admits ArchiMate topology through the existing OEF writer and reports partial fidelity", () => {
  expect(archiveOefEligibility(buildOfflineArchive(fixture()))).toEqual({
    eligible: true, fidelity: "partial", reasons: ["archive_metadata_omitted", "identifiers_remapped"],
  });
});

it("withholds OEF for independent profile, arity, role and writer failures", () => {
  const input = fixture();
  const { ontology } = input;
  const check = (overrides: Partial<typeof ontology>) =>
    archiveOefEligibility(buildOfflineArchive({ ...input, ontology: { ...ontology, ...overrides } }));
  expect(check({ profile: "generic@2", entities: [], links: [] })).toEqual({ eligible: false, reasons: ["unsupported_profile"] });
  for (const roles of [["source", "target", "other"], ["origin", "target"], ["source", "destination"]]) {
    const ends = roles.map((role, index) => ({ role, entity: index === 0 ? "B1" : "S1" }));
    expect(check({
      predicates: [{ ...ontology.predicates[0]!, roles }], links: ontology.links.map(link => ({ ...link, ends })),
    })).toEqual({ eligible: false, reasons: ["unsupported_roles"] });
  }
  expect(check({
    classes: [{ id: "unknown-type", fields: ["tier"] }],
    entities: ontology.entities.map(row => ({ ...row, type: "unknown-type" })),
  })).toEqual({ eligible: false, reasons: ["writer_refused"] });
});
