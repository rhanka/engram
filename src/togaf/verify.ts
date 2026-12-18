import assert from "node:assert/strict";
import { deepFreeze, normalizeOntologyProfile, parseOntologyProfile, validateOntologyProfile } from "../ontology-profile.js";
import { bundleProfileCanonical, PROFILE_BUNDLE_SCHEMA_0_1_0, verifyProfileBundle } from "../profile-bundle.js";
import { readTogafAssets, type TogafAssets } from "./assets.js";
import { verifyArchimate } from "./carriers.js";
import { issue, TogafRefusal } from "./diagnostics.js";
import { effectiveGuidancePolicy, togafBundleDigest, type Policy } from "./policy.js";

export interface TogafPins {
  readonly nativeDigest: string;
  readonly manifestDigest: string;
  readonly bundleDigest: string;
}
export interface TogafTrust extends TogafAssets {
  readonly model: TogafPins;
  readonly snapshot: TogafPins;
}

const ranks = { foundation: 0, "common-systems": 1, industry: 2, "organization-specific": 3 };
const domains = {
  BusinessService: "business", BusinessProcess: "business", DataEntity: "data",
  ApplicationService: "application", ApplicationComponent: "application", ApplicationFunction: "application",
  ApplicationInterface: "application", TechnologyService: "technology", TechnologyComponent: "technology",
};
const comparison = {
  match: ["node_type", "lineageId"],
  fields: ["kind", "layer", "level", "contract", "implementationRef"],
  incident: ["relation", "direction", "counterpart"],
  counterpart: { block: ["node_type", "lineageId"], other: ["node_type", "id"] },
  exclude: ["abbAt", "sbbAt", "baseline", "target", "beforeAbb", "beforeSbb", "afterAbb", "afterSbb", "addresses"],
};

function verify(trust: TogafTrust) {
  const assets = readTogafAssets(trust);
  const { nativePin: profilePin, nativeBundleDigest, manifestDigest, bundleDigest } = assets;
  const policy = (assets.semantics as { policy: Policy }).policy;
  const guidancePolicy = effectiveGuidancePolicy(policy);
  const semantics = { schema: "engram.togaf-semantics/0.1.0", profilePin, policy, ranks, domains, comparison };
  assert.deepEqual(assets.semantics, semantics);
  const archimate = verifyArchimate(assets.archimate, profilePin);
  const discovery = {
    schema: "studio.discovery-profile/1", profilePin,
    info: { views: [{ id: "continuum", family: "graph", version: "0.1.0" }] },
    slice: {
      cancellable: true, scope: "plateau", rows: { ABB: "Architecture", SBB: "Solutions" },
      levels: Object.keys(ranks), relations: ["guides", "specializesAbb", "specializesSbb"],
      fallback: ["grouped-list", "graph", "catalogue"],
    },
  };
  assert.deepEqual(assets.discovery, discovery);

  const authored = parseOntologyProfile(assets.yaml, "profile.yaml");
  assert.deepEqual(validateOntologyProfile(authored), []);
  assert.deepEqual([authored.id, authored.default_language, authored.data_model?.format],
    ["togaf", "en", "engram.data-model/0.1.0"]);
  const profile = normalizeOntologyProfile(authored);
  const { id, version, profile_hash: nativeDigest } = profile;
  assert.deepEqual({ id, version, contentDigest: nativeDigest }, profilePin);
  const rebuilt = bundleProfileCanonical(authored);
  const bundle = rebuilt.ok ? rebuilt.bundle : undefined;
  assert.deepEqual(bundle?.profilePin, profilePin);
  assert.deepEqual(verifyProfileBundle(bundle), {
    ok: true, schema: PROFILE_BUNDLE_SCHEMA_0_1_0, digest: nativeBundleDigest,
  });
  assert.equal(togafBundleDigest(nativeBundleDigest, assets.hashes, { guidancePolicy }), bundleDigest);
  const pins = { nativeDigest, manifestDigest, bundleDigest };
  assert.deepEqual(trust.model, pins);
  assert.deepEqual(trust.snapshot, pins);
  return { authored, release: {
    profile, pins, nativeBundleDigest, archimate, discovery, semantics: { ...semantics, policy: { guidancePolicy } },
  } };
}

/** Fail closed at order 1. Keep parser details and filesystem paths out of diagnostics. */
export function verifyTogafPack(trust: TogafTrust) {
  try { return deepFreeze(verify(trust)); }
  catch { throw new TogafRefusal([issue("pack", 0, "togaf-pack-invalid")]); }
}
