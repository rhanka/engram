import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { FRAGRANCE_DOMAIN_VERSION, FRAGRANCE_PROFILE_ID, FRAGRANCE_PROFILES_ROOT } from "../../src/fragrance/release.js";

export const PUBLISHED = "fragrance@0.1.0";
export const artefacts = ["profile.yaml", "context.jsonld", "bundle.json", "semantics.json"];
export const publishedDirectory = join(FRAGRANCE_PROFILES_ROOT, FRAGRANCE_PROFILE_ID, FRAGRANCE_DOMAIN_VERSION);
/** Lot F01 §7: the L1–L4 and shared type declarations of the native skeleton. */
export const DECLARED_TYPES = [
  "Substance", "Material", "Formula", "PhysicochemicalObservation", "MixtureInteractionObservation",
  "MaterialMarketObservation", "PerceiverProfile", "Descriptor", "Percept", "StimulusContext",
  "PerceptualObservation", "FragranceObservation", "ProductObservation", "SensoryInteractionObservation",
  "ReceptorVariant", "Fragrance", "Judgement", "EvaluationPanel", "CulturalContext", "CulturalEntity",
  "CulturalAssociation", "Perfume", "PerfumeVersion", "Launch", "Person", "ProfessionalRole", "Authorship",
  "House", "PublishedReview", "Accord", "DeclaredNote", "CompositionClaim", "Family", "Taxonomy",
  "RegulatoryRule", "RegulatoryTarget", "EvidenceSource", "Assertion",
];

export function sha256(bytes: string | Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

export function withRelease(test: (fixture: {
  profilesRoot: string;
  path: (name: string) => string;
  manifest: {
    domainRelease: string;
    domainVersionScheme: string;
    nativePin: { id: string; version: string; contentDigest?: string };
    bundleDigest: string;
    adapter: { jsonLdVersion: string };
    artefacts: { path: string; sha256: string }[];
  };
  saveManifest: () => void;
  bind: (name: string, bytes: string | Uint8Array) => void;
}) => void): void {
  const scratch = join(process.cwd(), ".tmp");
  mkdirSync(scratch, { recursive: true });
  const profilesRoot = mkdtempSync(join(scratch, "fragrance-"));
  try {
    const directory = join(profilesRoot, FRAGRANCE_PROFILE_ID, FRAGRANCE_DOMAIN_VERSION);
    mkdirSync(directory, { recursive: true });
    const path = (name: string) => join(directory, name);
    const manifest = JSON.parse(readFileSync(join(publishedDirectory, "manifest.json"), "utf8"));
    const saveManifest = () => writeFileSync(path("manifest.json"), JSON.stringify(manifest));
    saveManifest();
    for (const name of artefacts) {
      copyFileSync(join(publishedDirectory, name), path(name));
    }
    test({
      profilesRoot, path, manifest, saveManifest,
      bind(name, bytes) {
        writeFileSync(path(name), bytes);
        const binding = manifest.artefacts.find((item: { path: string }) => item.path === name);
        if (!binding) throw new Error(`Missing fixture binding for ${name}`);
        binding.sha256 = sha256(bytes);
        saveManifest();
      },
    });
  } finally {
    rmSync(profilesRoot, { recursive: true, force: true });
  }
}
