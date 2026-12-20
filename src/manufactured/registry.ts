import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  checkAdmission, checkProfilePayloadCoherence, projectProfileAdmissionEntry,
} from "../ontology-guardian/admission.js";
import type { OntologyPayload, RegistryEnvelope } from "../ontology-guardian/catalog.js";
import { pinsDigestOf } from "../ontology-guardian/digests.js";
import { deepFreeze } from "../ontology-profile.js";
import type { ProfileVersionPin } from "../profile-version-index.js";
import { scanJsonDuplicateKeys } from "../status-confidence/vocabulary-parse.js";
import { MANUFACTURED_REF } from "./assets.js";
import {
  ManufacturedRefusal, resolveManufacturedRelease as resolveVerified, type ManufacturedPins,
} from "./release.js";

const directory = "profiles/manufactured/0.1.0/";
const path = directory + "manifest.json";
export const MANUFACTURED_INDEX = deepFreeze([{
  ref: MANUFACTURED_REF,
  path,
  sha256: "6a234c1276ce22c41e983c39b36cc3d4f51c51901c8edce9db43d78d6ee9c991",
}] as const);

const id = "sentropic.engram.manufactured";
const canonicalRef = "engram:" + MANUFACTURED_REF;
const contentDigest = "e9699d48cf7ff54cacd96ec2a5b885c334e08a730f48206a4d4650093a62241e";
const profilePin = { id: "manufactured", version: "0.1.0", contentDigest };
const publisher = { packageName: "@sentropic/engram", packageVersion: "0.35.0" };
type Registration = Extract<RegistryEnvelope, { kind: "ontology" }>;
type Profile = Extract<OntologyPayload, { artifactKind: "profile" }>;

/** Read the runtime envelope independently of the asset index. Refuse shadows by either identity. */
export function loadManufacturedRegistry(root: string) {
  try {
    const bytes = readFileSync(join(root, "registry/entries.v1.json"));
    const raw = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    assert(scanJsonDuplicateKeys(raw).ok);
    const data = JSON.parse(raw) as { format: string; entries: RegistryEnvelope[] };
    assert.equal(data.format, "sentropic.registry-package/v1");
    const matches = data.entries.filter(
      e => e.id === id || e.ontology?.canonicalRef === canonicalRef,
    );
    assert.equal(matches.length, 1);
    const entry = matches[0] as Registration;
    const p = entry.ontology as Profile;
    assert.equal(checkProfilePayloadCoherence(p), null);
    assert.deepEqual(
      [entry.format, entry.kind, entry.id, entry.entryVersion, entry.publisher,
        entry.compatibility.schemaProfiles, entry.bindings],
      [
        "sentropic.registry-entry/v1", "ontology", id, "0.1.0", publisher,
        ["manufactured/0.1.0"],
        [{ key: "profile", required: true, contract: "engram:engram-profile/1#sha256=" + contentDigest }],
      ],
    );
    const registryDigest = entry.assets[0]!.sha256;
    assert.deepEqual(entry.assets, [
      { role: "profile-manifest", path, mediaType: "application/json", sha256: registryDigest },
      {
        role: "profile-data",
        path: directory + "profile.yaml",
        mediaType: "application/yaml",
        sha256: "bc82efd5f0ff1bad820888be43008f15b0f5588ee2010584946a077ebc06ccdc",
      },
    ]);
    assert.deepEqual(p.provenance, { sourceRef: path, sourceRevision: registryDigest });
    assert.deepEqual(
      [p.canonicalRef, p.namespace, p.owner, p.visibility, p.lifecycle, p.stack, p.ruleSheets, p.receipts],
      [canonicalRef, "engram", "engram", "public", "draft", [profilePin], [], []],
    );
    assert.equal(p.digests.pinsDigest, pinsDigestOf({ layers: p.stack }));
    assert.deepEqual(p.digests.resultEvidence, {
      evidenceState: "resolved",
      digest: "b2cf46967fc38760b5b8e1765fba971b7239fc14fb4f512e2cffff68ccc21b5f",
    });
    assert.deepEqual(p.corpusRef, {
      ref: "engram:manufactured-lot-corpus/0.1.0",
      digest: "4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945",
    });
    const admission = checkAdmission({
      entry: projectProfileAdmissionEntry(p, {
        family: "ENG",
        qualificationScope: {
          libraries: [{ id: publisher.packageName, version: publisher.packageVersion }],
          proofSets: [],
          selections: [{ phase: "build", readinessPolicy: "strict" }],
        },
      }),
      receipts: p.receipts,
    });
    return { registryDigest, admission };
  } catch {
    throw new ManufacturedRefusal([
      { severity: "error", code: "mfg-pack-invalid", path: "pack", subjectRef: "pack[0]" },
    ]);
  }
}

/** Resolve the packaged draft. Its admission verdict is separate from successful pin verification. */
export function resolveManufacturedRelease(
  trust: { readonly model: ManufacturedPins; readonly snapshot: ManufacturedPins },
  claim: ProfileVersionPin,
) {
  const here = dirname(fileURLToPath(import.meta.url));
  const root = resolve(here, basename(here) === "manufactured" ? "../.." : "..");
  const { registryDigest, admission } = loadManufacturedRegistry(root);
  const release = resolveVerified({
    profilesRoot: join(root, "profiles"),
    indexDigest: MANUFACTURED_INDEX[0].sha256,
    registryDigest,
    model: trust?.model,
    snapshot: trust?.snapshot,
  }, claim);
  return deepFreeze({ ...release, admission });
}
