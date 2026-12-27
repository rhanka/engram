import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { digestOfPreimage } from "../src/authoring/index.js";
import { fragranceTermIri } from "../src/fragrance/namespaces.js";
import { parseReviewerTrust } from "../src/fragrance/proposal-admission-decision.js";
import { readAdmissionHead } from "../src/fragrance/proposal-admission-head.js";
import { readProposalSnapshot } from "../src/fragrance/proposal-snapshot.js";
import { resolveFragranceRelease } from "../src/fragrance/release.js";
import { PUBLISHED, sha256 } from "./helpers/fragrance-release.js";

const REF = "fragrance@0.2.0";
const REVISION = "5d8b8295a0f3db12150e6ab160fdadcd9a1de7da2bf326176fc5befefa0c8e59";

function release(ref: string) {
  const result = resolveFragranceRelease(ref);
  assert(result.ok, result.ok ? undefined : result.detail);
  return result.release;
}

function verifiedHead(directory: string) {
  const trustPath = join(directory, "admission/reviewers.json");
  const trust = parseReviewerTrust(readProposalSnapshot(trustPath, "reviewer trust"), trustPath);
  return readAdmissionHead(join(directory, "admission/head.json"), trust);
}

describe(REF, () => {
  it("resolves with its own bundle and manifest bindings", () => {
    const current = release(REF);
    const previous = release(PUBLISHED);
    expect(current).toMatchObject({ domainVersion: "0.2.0", nativeVersion: "0.1.0" });
    expect(current.profileDigest).not.toBe(previous.profileDigest);
    expect(current.bundleDigest).not.toBe(previous.bundleDigest);
    expect(current.manifest.artefacts.map(({ path }) => path)).toEqual([
      "profile.yaml", "context.jsonld", "bundle.json", "semantics.json",
      "admission/head.json", "admission/reviewers.json",
    ]);
    for (const { path, sha256: digest } of current.manifest.artefacts) {
      expect(sha256(readFileSync(join(current.directory, path)))).toBe(digest);
    }
  });

  it("binds four signed admission batches and the final snapshot", () => {
    const current = release(REF);
    const { snapshot, journal } = verifiedHead(current.directory);
    expect(journal).toHaveLength(4);
    expect(digestOfPreimage(snapshot)).toBe(REVISION);
    expect(snapshot.profileBundleDigest).toBe(release(PUBLISHED).bundleDigest);
    expect(snapshot.corpus).toEqual({ entities: [], assertions: [] });
    expect(snapshot.admission?.sourceLedger).toHaveLength(33);
    const receipt = journal[3]!.receipt;
    expect(receipt.baseRevision).toBe(journal[2]!.receipt.nextRevision);
    expect(receipt.nextRevision).toBe(REVISION);
    expect(receipt.proposals.map(({ proposalId }) => proposalId)).toEqual([
      "FR-P-0004", "FR-P-0005", "FR-P-0006", "FR-P-0007", "FR-P-0018", "FR-P-0034",
    ]);
  });

  it("projects the admitted declarations and retains the existing term IRIs", () => {
    const current = release(REF);
    const previous = release(PUBLISHED);
    const { snapshot } = verifiedHead(current.directory);
    const context = JSON.parse(readFileSync(current.contextPath, "utf8"))["@context"];
    const oldContext = JSON.parse(readFileSync(previous.contextPath, "utf8"))["@context"];
    expect(context).toMatchObject(oldContext);
    const semantics = JSON.parse(readFileSync(join(current.directory, "semantics.json"), "utf8"));
    expect(semantics).toMatchObject({
      definitions: snapshot.definitions,
      vocabulary: snapshot.vocabulary,
      associations: JSON.parse(readFileSync(join(previous.directory, "semantics.json"), "utf8")).associations,
    });
    expect(semantics.definitions.hasCulturalSubject).toBe(snapshot.definitions.hasCulturalSubject);
    expect(context).toEqual({
      "@version": 1.1,
      ...Object.fromEntries([
        ...Object.keys(previous.profile.node_types),
        ...snapshot.vocabulary.map(({ termId }) => termId),
      ].map((term) => [term, fragranceTermIri(term)])),
    });
    expect(current.profile.node_types).toMatchObject(previous.profile.node_types);
    expect(Object.keys(current.profile.node_types)).toHaveLength(51);
    expect(current.profile.relation_types).toHaveProperty("hasTemporalAssertion");
    expect(Object.keys(current.profile.relation_types)).toHaveLength(86);
    expect(semantics.vocabulary).toContainEqual(expect.objectContaining({
      termId: "hasCulturalSubject", toTypes: expect.arrayContaining(["Material", "Perfume"]),
    }));
  });
});
