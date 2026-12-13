import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

import { resolveFragranceRelease } from "../src/fragrance/release.js";
import { parseOntologyProfile } from "../src/ontology-profile.js";
import { PUBLISHED, publishedDirectory, sha256, withRelease } from "./helpers/fragrance-release.js";

function semantics(path = join(publishedDirectory, "semantics.json")) {
  return JSON.parse(readFileSync(path, "utf8")) as {
    partitions: Record<"L1" | "L2" | "L3" | "L4" | "shared", string[]>;
    associations: Record<string, {
      stimulus: string[];
      perceiverProfile: string;
      stimulusContext: string;
    }>;
  };
}

it("assigns every native type exclusively to a layer or shared", () => {
  const native = parseOntologyProfile(readFileSync(join(publishedDirectory, "profile.yaml"), "utf8"));
  const { partitions } = semantics();
  expect(Object.fromEntries(Object.entries(partitions).map(([key, members]) => [key, members.length])))
    .toEqual({ L1: 6, L2: 10, L3: 2, L4: 3, shared: 17 });
  const members = Object.values(partitions).flat();
  expect(new Set(members).size).toBe(members.length);
  expect(members.sort()).toEqual(Object.keys(native.node_types ?? {}).sort());
});

it("puts perception in L2 and judgement in L3", () => {
  const { partitions } = semantics();
  expect(partitions.L2).toEqual(expect.arrayContaining(["PerceiverProfile", "PerceptualObservation", "Fragrance"]));
  expect([...partitions.L3].sort()).toEqual(["EvaluationPanel", "Judgement"]);
  expect(partitions.L2).not.toContain("Judgement");
  expect(partitions.L3).not.toContain("PerceiverProfile");
});

it("declares the Fragrance association signature", () => {
  expect(semantics().associations).toEqual({
    Fragrance: { stimulus: ["Substance", "Material"], perceiverProfile: "PerceiverProfile", stimulusContext: "StimulusContext" },
  });
});

it.each(["duplicate membership", "L2/L3 swap", "wrong association"])(
  "refuses %s even after the semantics digest is repinned",
  (label) => {
    withRelease((fixture) => {
      const document = semantics(fixture.path("semantics.json"));
      if (label === "duplicate membership") document.partitions.L2[0] = document.partitions.L2[1]!;
      if (label === "L2/L3 swap") {
        [document.partitions.L2[0], document.partitions.L3[0]] = [
          document.partitions.L3[0]!, document.partitions.L2[0]!,
        ];
      }
      if (label === "wrong association") document.associations.Fragrance!.stimulusContext = "Percept";
      fixture.bind("semantics.json", JSON.stringify(document));
      expect(resolveFragranceRelease(PUBLISHED, fixture)).toMatchObject({
        ok: false, refusal: "invalid_profile",
        detail: expect.stringContaining(label === "wrong association" ? "association" : "partition"),
      });
    });
  },
);

it("changes the bound artefact digest when a partition changes", () => {
  withRelease((fixture) => {
    const path = fixture.path("semantics.json");
    const raw = readFileSync(path, "utf8");
    const previous = fixture.manifest.artefacts.find((item) => item.path === "semantics.json")!.sha256;
    expect(sha256(raw)).toBe(previous);
    const changed = raw.replace('"L3": ["Judgement"', '"L3": ["PerceiverProfile"');
    expect(JSON.parse(changed).partitions.L3).toContain("PerceiverProfile");
    expect(sha256(changed)).not.toBe(previous);
    writeFileSync(path, changed);
    expect(resolveFragranceRelease(PUBLISHED, fixture)).toMatchObject({
      ok: false, refusal: "digest_mismatch", detail: expect.stringContaining("semantics.json"),
    });
  });
});
