import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parse, stringify } from "yaml";

import { buildFragranceContext, contextDigest, serialiseFragranceContext } from "../src/fragrance/context.js";
import { nativeVersionOfDomainRelease } from "../src/fragrance/manifest.js";
import { loadFragranceProfile } from "../src/fragrance/profile.js";
import { parseReviewerTrust } from "../src/fragrance/proposal-admission-decision.js";
import { readAdmissionHead } from "../src/fragrance/proposal-admission-head.js";
import { readProposalSnapshot } from "../src/fragrance/proposal-snapshot.js";
import { fragrancePartitions, fragranceRelation, nativeFragranceRelations } from "../src/fragrance/semantics.js";

const previous = "profiles/fragrance/0.1.0";
const directory = "profiles/fragrance/0.2.0";
const version = "0.2.0";
const nativeVersion = nativeVersionOfDomainRelease(version);
const read = (file: string) => readFileSync(file, "utf8");
const json = (value: unknown) => JSON.stringify(value, null, 2) + "\n";

const trustPath = join(directory, "admission/reviewers.json");
const headPath = join(directory, "admission/head.json");
const trust = parseReviewerTrust(readProposalSnapshot(trustPath, "reviewer trust"), trustPath);
const { snapshot, journal } = readAdmissionHead(headPath, trust);
assert(journal.length > 0, "a signed admission journal is required");

const manifest = JSON.parse(read(join(previous, "manifest.json")));
assert.equal(snapshot.profileBundleDigest, manifest.bundleDigest);
const { definitions, vocabulary } = snapshot;
const previousProfile = parse(read(join(previous, "profile.yaml")));
const partitions = fragrancePartitions(vocabulary);
const nodeTypes = { ...previousProfile.node_types };
for (const type of Object.values(partitions).flat()) {
  nodeTypes[type] ??= structuredClone(previousProfile.node_types.Substance);
}
const relations = nativeFragranceRelations(vocabulary).map((term) => {
  const relation = fragranceRelation(term);
  const unique = [
    ...(relation.cardinality.out.max === 1 ? [["sourceId"]] : []),
    ...(relation.cardinality.in.max === 1 ? [["targetId"]] : []),
  ];
  return [term.termId, {
    ...relation,
    key: ["id"],
    attributes: ["id", "sourceId", "targetId"].map((name) => ({
      name, type: { kind: "string" }, nullable: false,
    })),
    endpoints: {
      source: { fields: ["sourceId"], targetFields: ["id"] },
      target: { fields: ["targetId"], targetFields: ["id"] },
    },
    ...(unique.length ? { unique } : {}),
  }];
});
const profile = stringify({
  ...previousProfile,
  version: nativeVersion,
  node_types: nodeTypes,
  relation_types: Object.fromEntries(relations),
}, { aliasDuplicateObjects: false, lineWidth: 0 });
const loaded = loadFragranceProfile(profile);
assert(loaded.ok, loaded.ok ? undefined : loaded.detail);

const context = buildFragranceContext([...new Set([
  ...Object.keys(nodeTypes),
  ...vocabulary.map(({ termId }) => termId),
])]);
assert(context.ok, context.ok ? undefined : context.detail);
const { associations } = JSON.parse(read(join(previous, "semantics.json")));
const artefacts = {
  "profile.yaml": profile,
  "context.jsonld": serialiseFragranceContext(context.document),
  "bundle.json": json(loaded.bundle.nativeBundle),
  "semantics.json": json({ partitions, associations, definitions, vocabulary }),
};
const evidence = {
  "admission/head.json": read(headPath),
  "admission/reviewers.json": read(trustPath),
};
for (const [file, bytes] of Object.entries(artefacts)) writeFileSync(join(directory, file), bytes);
writeFileSync(join(directory, "manifest.json"), json({
  ...manifest,
  release: "fragrance@" + version,
  domainRelease: version,
  directory: version,
  nativePin: { ...manifest.nativePin, version: nativeVersion, contentDigest: loaded.bundle.profileDigest },
  bundleDigest: loaded.bundle.bundleDigest,
  artefacts: Object.entries({ ...artefacts, ...evidence }).map(([path, bytes]) => ({ path, sha256: contextDigest(bytes) })),
}));
