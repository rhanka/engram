import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { checkAdmission, checkProfilePayloadCoherence, projectProfileAdmissionEntry } from "../ontology-guardian/admission.js";
import type { OntologyPayload, RegistryEnvelope } from "../ontology-guardian/catalog.js";
import { pinsDigestOf } from "../ontology-guardian/digests.js";
import { deepFreeze } from "../ontology-profile.js";
import type { ProfileVersionPin } from "../profile-version-index.js";
import { scanJsonDuplicateKeys } from "../status-confidence/vocabulary-parse.js";
import { TOGAF_REF } from "./assets.js";
import { issue, TogafRefusal } from "./diagnostics.js";
import { resolveTogafRelease as resolveVerified } from "./release.js";
import type { TogafPins } from "./verify.js";

const directory = "profiles/togaf/0.1.0/";
const path = directory + "manifest.json";
export const TOGAF_INDEX = deepFreeze([{
  ref: TOGAF_REF, path, sha256: "d59f8cdac7ea1c1e182c64bfa62f0a991c5ac3956cb6e820b0d916b4ac71a40c",
}] as const);

const id = "sentropic.engram.togaf", canonicalRef = "engram:" + TOGAF_REF;
const contentDigest = "49ea75d16807dfbea6fa305f674de80df7c5f560253286e5fa5adebdb9e83131";
const profilePin = { id: "togaf", version: "0.1.0", contentDigest };
const publisher = { packageName: "@sentropic/engram", packageVersion: "0.32.0" };
type Registration = Extract<RegistryEnvelope, { kind: "ontology" }>;
type Profile = Extract<OntologyPayload, { artifactKind: "profile" }>;

/** Read the runtime envelope independently of the asset index. Refuse shadows by either identity. */
export function loadTogafRegistry(root: string) {
  try {
    const bytes = readFileSync(join(root, "registry/entries.v1.json"));
    const raw = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    assert(scanJsonDuplicateKeys(raw).ok);
    const data = JSON.parse(raw) as { format: string; entries: RegistryEnvelope[] };
    assert.equal(data.format, "sentropic.registry-package/v1");
    const matches = data.entries.filter(e => e.id === id || e.ontology?.canonicalRef === canonicalRef);
    assert.equal(matches.length, 1);
    const entry = matches[0] as Registration;
    const p = entry.ontology as Profile;
    assert.equal(checkProfilePayloadCoherence(p), null);
    assert.deepEqual([entry.format, entry.kind, entry.id, entry.entryVersion, entry.publisher,
      entry.compatibility.schemaProfiles, entry.bindings], [
      "sentropic.registry-entry/v1", "ontology", id, "0.1.0", publisher, ["togaf/0.1.0"],
      [{ key: "profile", required: true, contract: "engram:engram-profile/1#sha256=" + contentDigest }],
    ]);
    const registryDigest = entry.assets[0]!.sha256;
    assert.deepEqual(entry.assets, [
      { role: "profile-manifest", path, mediaType: "application/json", sha256: registryDigest },
      { role: "profile-data", path: directory + "profile.yaml", mediaType: "application/yaml",
        sha256: "441643089662e0388462bd3ba56c0ddecd7c0571441cfbfa323d64d3d59c86ec" },
    ]);
    assert.deepEqual(p.provenance, { sourceRef: path, sourceRevision: registryDigest });
    assert.deepEqual([p.canonicalRef, p.namespace, p.owner, p.visibility, p.lifecycle, p.stack, p.ruleSheets, p.receipts],
      [canonicalRef, "engram", "engram", "public", "draft", [profilePin], [], []]);
    assert.equal(p.digests.pinsDigest, pinsDigestOf({ layers: p.stack }));
    assert.deepEqual(p.digests.resultEvidence, {
      evidenceState: "resolved", digest: "c63b26d49a76e056fa9866c0bdce239ae5cd767fe37c96c0ce328a6ee62d01ba",
    });
    // SHA-256 of JSON [filename, raw SHA-256] pairs for the four sorted synthetic fixture files.
    assert.deepEqual(p.corpusRef, {
      ref: "engram:togaf-lot-corpus/0.1.0", digest: "d49adfc2fb1eb28ae7a715ed468dcdeb214b25fb8c3461924f247a401a1fe708",
    });
    const admission = checkAdmission({
      entry: projectProfileAdmissionEntry(p, { family: "ENG", qualificationScope: {
        libraries: [{ id: publisher.packageName, version: publisher.packageVersion }],
        proofSets: [], selections: [{ phase: "build", readinessPolicy: "strict" }],
      } }),
      receipts: p.receipts,
    });
    return { registryDigest, admission };
  } catch {
    throw new TogafRefusal([issue("pack", 0, "togaf-pack-invalid")]);
  }
}

/** Resolve the packaged draft. Its admission verdict is separate from successful pin verification. */
export function resolveTogafRelease(trust: { readonly model: TogafPins; readonly snapshot: TogafPins }, claim: ProfileVersionPin) {
  const here = dirname(fileURLToPath(import.meta.url));
  const root = resolve(here, basename(here) === "togaf" ? "../.." : "..");
  const { registryDigest, admission } = loadTogafRegistry(root);
  const release = resolveVerified({
    profilesRoot: join(root, "profiles"), indexDigest: TOGAF_INDEX[0].sha256, registryDigest,
    model: trust?.model, snapshot: trust?.snapshot,
  }, claim);
  return deepFreeze({ ...release, admission });
}
