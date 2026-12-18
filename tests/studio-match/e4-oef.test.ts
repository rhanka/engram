import { expect, it } from "vitest";
import { buildOfflineArchive } from "../../src/studio-match/archive.js";
import { archiveOefEligibility } from "../../src/studio-match/archive-oef.js";
import { fixture, members, zip } from "./e4-fixtures.js";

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
  for (const roles of [["source", "target", "other"], ["origin", "target"], ["source", "destination"], ["target", "source"]]) {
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

it("returns a closed refusal result instead of throwing on a bad archive", () => {
  expect(archiveOefEligibility(new Uint8Array())).toEqual({
    eligible: false, reasons: ["invalid_archive"], refusal: { code: "integrity_failure", reason: "unreadable_zip" },
  });
  expect(archiveOefEligibility(null as never)).toEqual({
    eligible: false, reasons: ["invalid_archive"], refusal: { code: "integrity_failure", reason: "unreadable_zip" },
  });
  const [manifest, ontology] = members(buildOfflineArchive(fixture()));
  const altered = zip([
    manifest!, { ...ontology!, bytes: Buffer.from(Buffer.from(ontology!.bytes).toString().replace("Process", "Mutated")) },
  ]);
  expect(archiveOefEligibility(altered)).toEqual({
    eligible: false, reasons: ["invalid_archive"], refusal: { code: "integrity_failure", reason: "digest_mismatch" },
  });
});
