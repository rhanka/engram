import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { normalizeOntologyProfile, parseOntologyProfile } from "../../src/ontology-profile.js";
import { validateProfileExtraction } from "../../src/profile-validate.js";
import type { Extraction } from "../../src/types.js";

const pack = "profiles/togaf/0.1.0/";
const read = (path: string) => readFileSync(path, "utf8");
const prose = (path: string) => read(path).replace(/\s+/g, " ");
const guide = "docs/togaf-profile.md";
const example = () => JSON.parse(read("tests/fixtures/togaf/blocks.json")) as Extraction;

it.each([pack + "README.md", guide])("attributes the interpretation and limits edition claims in %s", path => {
  const text = prose(path);
  expect(text).toContain("TOGAF® and ArchiMate® are registered trademarks of The Open Group.");
  expect(text).toContain("Engram is independent of The Open Group and has no affiliation, endorsement or certification from it.");
  expect(text).toContain("Chapter numbers in TOGAF 9.1 and ArchiMate 3.2 are unverified.");
  expect(text).toContain("Differences in definitions and chapter correspondence with the TOGAF Standard, 10th Edition are unverified.");
  expect(text).toContain("engram:togaf@0.1.0");
  for (const term of ["guidancePolicy", "prefer-same-level", "same-level-only", "togaf-guidance-cross-level", "togaf-level-inversion"])
    expect(text).toContain(term);
});

it.each([pack + "README.md", guide])("defers opt-in label export to exchange work in %s", path => {
  const text = prose(path);
  expect(text).toContain("Version 0.1.0 never exports ABB/SBB labels.");
  expect(text).toContain("The 0.2.0 exchange and lift work will add opt-in label export.");
});

it("documents the native example, the approval boundary and the continuum", () => {
  const text = prose(guide);
  expect(text).toContain("tests/fixtures/togaf/blocks.json");
  for (const row of [
    "| B | s0 | realizes | a0 | validated | EXTRACTED | 0.97 |",
    "| T | s1 | realizes | a1 | candidate | INFERRED | 0.62 |",
    "| T | a1 | guides | s1 | validated | EXTRACTED | 1 |",
    "| Architecture | Generic lookup `aF` | Lookup contract `a1` | — | — |",
    "| Solutions | — | Lookup module `s1` | — | — |",
  ]) expect(text).toContain(row);
  expect(text).toContain("Approving the replacement leaves the new realization provisional.");
});

it("loads the cited example as an evidenced extraction with distinct states and a replacement", () => {
  const data = example();
  const profile = normalizeOntologyProfile(parseOntologyProfile(read(pack + "profile.yaml")));
  expect(validateProfileExtraction(data, { profile })).toMatchObject({ valid: true, baseErrors: [], issues: [] });
  const blocks = data.nodes.filter(n => n.node_type === "ABB" || n.node_type === "SBB");
  expect(blocks.map(n => [n.id, n.node_type, n.plateauId, n.lineageId, n.level])).toEqual([
    ["a0", "ABB", "B", "L1", "common-systems"], ["s0", "SBB", "B", "L2", "common-systems"],
    ["aF", "ABB", "T", "L3", "foundation"], ["a1", "ABB", "T", "L1", "common-systems"],
    ["s1", "SBB", "T", "L4", "common-systems"],
  ]);
  for (const n of blocks) expect(n).toMatchObject({ kind: "ApplicationComponent", layer: "application" });
  expect(data.nodes.find(n => n.node_type === "Gap")).toMatchObject({
    id: "g1", kind: "replace", baselineId: "B", targetId: "T",
    beforeAbbId: null, beforeSbbId: "s0", afterAbbId: null, afterSbbId: "s1",
  });
  expect(data.edges.map(e => [e.source, e.relation, e.target])).toEqual([
    ["a0", "abbAt", "B"], ["s0", "sbbAt", "B"], ["aF", "abbAt", "T"], ["a1", "abbAt", "T"], ["s1", "sbbAt", "T"],
    ["s0", "realizes", "a0"], ["s1", "realizes", "a1"], ["a1", "guides", "s1"], ["a1", "specializesAbb", "aF"],
    ["g1", "baseline", "B"], ["g1", "target", "T"], ["g1", "beforeSbb", "s0"], ["g1", "afterSbb", "s1"],
    ["w1", "addresses", "g1"],
  ]);
  expect(data.edges.slice(5, 8).map(e => [e.status, e.confidence, e.confidence_score])).toEqual([
    ["validated", "EXTRACTED", 0.97], ["candidate", "INFERRED", 0.62], ["validated", "EXTRACTED", 1],
  ]);
});

it("keeps the exact release grammar and bundle decision in the pack", () => {
  const text = prose(pack + "README.md");
  expect(text).toContain("0.MINOR.PATCH");
  expect(text).toContain("safe integers without leading zeroes");
  expect(text).toContain("Rebuild `engram.profile-bundle/0.1.0` on load");
  expect(text).toContain("The pack omits `bundle.json`.");
});

it("resolves each synthetic evidence record to a section in the guide", () => {
  const data = example();
  expect(data.evidence?.map(e => e.id)).toEqual(["e1", "e2", "e3"]);
  for (const e of data.evidence!) {
    expect(e.source_file).toBe(guide);
    expect(read(guide).split("\n")).toContain("## " + e.section);
  }
  for (const fact of [...data.nodes, ...data.edges]) expect(fact.source_file).toBe(guide);
});
