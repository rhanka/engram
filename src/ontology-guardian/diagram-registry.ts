// Engram G0 records and catalog envelopes for the diagram lot
// (frozen spec M3-R4 d3614ce3, §7.4). Governed data, S1 draft stage:
// no receipt exists, so every record is draft/superseded and every
// admission test expects missing-receipt until U-QUAL resolves (DS + Engram).
// Production namespace/owner lookups remain U-ID; "diagram"/"engram" below
// are the specified candidate identities, not registry evidence.
// The catalogue is also loaded by offline proofs with no vendored files beside the bundle.
import { BPMN_BUNDLE_0_3_0 } from "../bpmn-profile/bundle-inline.js";
import { isEngram0xyVersion } from "../sheet-ontology/format-version.js";
import { ARCHI_ENTRY_0_2_0 } from "./archi-profile.js";
import { ARCHI_ENTRY_0_3_0 } from "./archi2-profile.js";
import { ENVELOPE_ARCHI_CARDS_0_1_0 } from "./archi-cards-data.js";
import { constantDigest } from "./canonical.js";
import { entryDigestOf, pinsDigestOf } from "./digests.js";
import type { Digest, OntologyRecord, Pin } from "./types.js";
import type { OntologyPayload, RegistryEnvelope } from "./catalog.js";
import {
  findRegistryEntry, writeCanonicalRegistryEntry, type RegistryEntryIdentity,
} from "./registry-entry-version.js";
import { ARCHIMATE_V2, GENERIC_V2, UML_V2, ARCHIMATE_0_3_0, GENERIC_0_3_0, UML_0_3_0, diagramPresentationBinding } from "./diagram-profiles.js";
import type { GovernedProfile } from "./diagram-profiles.js";
import {
  ARCHIMATE_V1_CONTENT,
  ARCHIMATE_V1_PIN,
  GENERIC_V1_CONTENT,
  GENERIC_V1_PIN,
  UML_V1_CONTENT,
  UML_V1_PIN,
} from "./diagram-skeletons.js";
import {
  ARCHIMATE_MIGRATION_ID,
  GENERIC_MIGRATION_ID,
  UML_MIGRATION_ID,
} from "./diagram-migrations.js";
import {
  DIAGRAM_PRESENTATION_CONTRACT_SCHEMA, DIAGRAM_SEMANTIC_SCHEMA, DIAGRAM_PRESENTATION_DESCRIPTOR_0_1_0,
  DIAGRAM_PRESENTATION_PIN_0_1_0, DIAGRAM_SEMANTIC_SCHEMA_0_2_0, DIAGRAM_PRESENTATION_CONTRACT_SCHEMA_0_1_0,
} from "./diagram-schemas.js";
import { deepFreeze } from "../bpmn-profile/freeze.js";
import {
  PRESENTATION_PIN_MISMATCH,
  QUALIFIED_COMPATIBILITY,
  QUALIFIED_COMPATIBILITY_ENTRY_2,
} from "./diagram-presentation-pins.js";

export const DIAGRAM_NAMESPACE = "diagram" as const;
export const DIAGRAM_OWNER = "engram" as const;
export const DIAGRAM_PROVENANCE = {
  sourceRef: "m3/SPEC_EVOL_GD_M3_DIAGRAM_MODEL-FROZEN-d3614ce3.md",
  sourceRevision: "d3614ce3d93b358b89a2c589a5609c8a3873aa3b8d9d0720fd7999e0cf81a91f",
} as const;

/** Transitional executor/adapter refs: explicitly unqualified (U-QUAL). */
export const TRANSITIONAL_COMPATIBILITY = {
  renderer: "transitional:ds-diagram-core-executor-unqualified",
  adapter: "transitional:ds-schema-adapter-unqualified",
} as const;

export const GENERIC_V2_PIN: Pin = { id: "generic", version: "2.0.0", contentDigest: GENERIC_V2.contentDigest };
export const ARCHIMATE_V2_PIN: Pin = { id: "archimate", version: "2.0.0", contentDigest: ARCHIMATE_V2.contentDigest };
export const UML_V2_PIN: Pin = { id: "uml", version: "2.0.0", contentDigest: UML_V2.contentDigest };

// --- Lot corpus manifest (S1 draft corpus, not admission evidence) ---
// Each entry pins a fixture file by its raw-byte SHA-256 (§8.5 discipline).

export interface CorpusFixturePin {
  readonly path: string;
  readonly sha256: Digest;
}

export const LOT_CORPUS_FIXTURES: readonly CorpusFixturePin[] = [
  { path: "tests/fixtures/pinned-sources/ds-generic-ts.bytes", sha256: "b19967fe65483abdbf0e271f197e13691904e4b087c1542de23c52e2ad4f45c3" },
  { path: "tests/fixtures/pinned-sources/ds-skeletons-ts.bytes", sha256: "0a01fd2569e68c2b99ca754f28dc7cbbbd9a1d491ffa9981161cae3bbf56b54e" },
  { path: "tests/fixtures/pinned-sources/archimate-skeleton-document.json", sha256: "8395ccc32ac25ae1354271817a3358bfe6f96243ecdfe2e5ef45ae1f48683951" },
  { path: "tests/fixtures/pinned-sources/uml-skeleton-document.json", sha256: "eea74144a37d9e44456278eeb36b06c5c2d7f9b4d19136a6b8ed3ce6ea3b08d8" },
  { path: "tests/fixtures/pinned-sources/bpmn-canvas-canonical-ts.bytes", sha256: "287d8cb87beb7384fc89a8d6141681010dcba50ee895aaadc3b31345541191ba" },
  { path: "tests/fixtures/pinned-sources/m3-a3-serialization-specimen.json", sha256: "2f280be912e381881f3c8c68e7fb28189f95a515121927a64d4bbb04e9062c76" },
  { path: "tests/fixtures/generic-v1-minimal-document.json", sha256: "76bbe5b8f1323c85a141830156a6e47cce5aa3b9198988ad5c172b1f23fbbd16" },
  { path: "tests/fixtures/pinned-sources/m3-r4-derived-oracle.json", sha256: "ca61e5ce539ebd81b7e0850ba7b4f1b44023b0b7070f82ba236c409a8b45015d" },
];

export const LOT_CORPUS_REF = "engram:diagram-lot-corpus/1" as const;
export const LOT_CORPUS_DIGEST: Digest = constantDigest(`corpus:${LOT_CORPUS_REF}`, {
  corpus: LOT_CORPUS_REF,
  fixtures: LOT_CORPUS_FIXTURES.map((f) => ({ path: f.path, sha256: f.sha256 })),
});
const lotCorpusRef010 = "engram:diagram-lot-corpus/0.1.0";
const lotCorpus010 = Object.freeze({
  ref: lotCorpusRef010,
  digest: constantDigest(`corpus:${lotCorpusRef010}`, {
    corpus: lotCorpusRef010, fixtures: LOT_CORPUS_FIXTURES.map(({ path, sha256 }) => ({ path, sha256 })),
  }),
});

function profilePin030(id: string, profile: GovernedProfile): Pin {
  return Object.freeze({ id, version: "0.3.0", contentDigest: profile.contentDigest });
}

export const GENERIC_0_3_0_PIN = profilePin030("generic", GENERIC_0_3_0);
export const ARCHIMATE_0_3_0_PIN = profilePin030("archimate", ARCHIMATE_0_3_0);
export const UML_0_3_0_PIN = profilePin030("uml", UML_0_3_0);

// @1 skeleton corpora: the pinned source-document bytes themselves.
export const GENERIC_V1_CORPUS = { ref: "engram:generic-1-minimal-corpus", digest: "76bbe5b8f1323c85a141830156a6e47cce5aa3b9198988ad5c172b1f23fbbd16" as Digest };
export const ARCHIMATE_V1_CORPUS = {
  ref: "engram:archimate-1-skeleton-corpus",
  digest: "8395ccc32ac25ae1354271817a3358bfe6f96243ecdfe2e5ef45ae1f48683951" as Digest,
};
export const UML_V1_CORPUS = {
  ref: "engram:uml-1-skeleton-corpus",
  digest: "eea74144a37d9e44456278eeb36b06c5c2d7f9b4d19136a6b8ed3ce6ea3b08d8" as Digest,
};

function baseRecord(
  id: string, pin: Pin, governed: GovernedProfile, canonicalRef: string,
  corpusRef: NonNullable<OntologyRecord["corpusRef"]> = { ref: LOT_CORPUS_REF, digest: LOT_CORPUS_DIGEST },
  migrations: readonly string[] = [migrationOf(id)],
): OntologyRecord {
  return {
    namespace: DIAGRAM_NAMESPACE,
    id,
    version: pin.version,
    owner: DIAGRAM_OWNER,
    lifecycle: "draft",
    completeness: "complete",
    visibility: "public",
    profileShape: "diagram-profile",
    artifactKind: "base",
    profileRef: { canonicalRef, contentDigest: governed.contentDigest },
    corpusRef,
    digests: {
      contentDigest: governed.contentDigest,
      pinsDigest: pinsDigestOf({ layers: [pin] }),
      resultEvidence: { evidenceState: "unresolved" },
    },
    lineage: { parents: [], mappings: [], migrations },
    consumers: [],
  };
}

function migrationOf(id: string): string {
  if (id === "generic") return GENERIC_MIGRATION_ID;
  if (id === "archimate") return ARCHIMATE_MIGRATION_ID;
  return UML_MIGRATION_ID;
}

export const RECORD_GENERIC_V2 = baseRecord("generic", GENERIC_V2_PIN, GENERIC_V2, "engram:generic@2");
export const RECORD_ARCHIMATE_V2 = baseRecord("archimate", ARCHIMATE_V2_PIN, ARCHIMATE_V2, "engram:archimate@2");
export const RECORD_UML_V2 = baseRecord("uml", UML_V2_PIN, UML_V2, "engram:uml@2");

function supersededRecord(
  id: string, pin: Pin, contentDigest: Digest, completeness: "skeleton" | "complete",
  canonicalRef: string, corpusRef: { ref: string; digest: Digest }, successor: Pin, migrationRef: string,
): OntologyRecord {
  return {
    namespace: DIAGRAM_NAMESPACE,
    id,
    version: pin.version,
    owner: DIAGRAM_OWNER,
    lifecycle: "superseded",
    completeness,
    visibility: "public",
    profileShape: "diagram-profile",
    artifactKind: "base",
    profileRef: { canonicalRef, contentDigest },
    corpusRef,
    digests: {
      contentDigest,
      pinsDigest: pinsDigestOf({ layers: [pin] }),
      resultEvidence: { evidenceState: "unresolved" },
    },
    lineage: { parents: [], mappings: [], migrations: [migrationRef] },
    consumers: [],
    supersededBy: successor,
    migrationRef,
  };
}

export const RECORD_GENERIC_V1 = supersededRecord(
  "generic", GENERIC_V1_PIN, GENERIC_V1_CONTENT, "complete",
  "engram:generic@1", GENERIC_V1_CORPUS, GENERIC_V2_PIN, GENERIC_MIGRATION_ID,
);
export const RECORD_ARCHIMATE_V1 = supersededRecord(
  "archimate", ARCHIMATE_V1_PIN, ARCHIMATE_V1_CONTENT, "skeleton",
  "engram:archimate@1", ARCHIMATE_V1_CORPUS, ARCHIMATE_V2_PIN, ARCHIMATE_MIGRATION_ID,
);
export const RECORD_UML_V1 = supersededRecord(
  "uml", UML_V1_PIN, UML_V1_CONTENT, "skeleton",
  "engram:uml@1", UML_V1_CORPUS, UML_V2_PIN, UML_MIGRATION_ID,
);

// --- diagram-presentation@1 contract record ---

export const CONTRACT_DESCRIPTOR = {
  id: "diagram-presentation@1",
  artifactKind: "contract",
  schemaPin: DIAGRAM_PRESENTATION_CONTRACT_SCHEMA.pin,
  compatibilityMatrixVersion: "1",
} as const;

export const CONTRACT_CONTENT: Digest = constantDigest("content:diagram-presentation@1", { ...CONTRACT_DESCRIPTOR });
export const CONTRACT_PIN: Pin = { id: "diagram-presentation", version: "1", contentDigest: CONTRACT_CONTENT };

export const RECORD_CONTRACT: OntologyRecord = {
  namespace: DIAGRAM_NAMESPACE,
  id: "diagram-presentation",
  version: "1",
  owner: DIAGRAM_OWNER,
  lifecycle: "draft",
  completeness: "complete",
  visibility: "public",
  profileShape: "mechanism-descriptor",
  artifactKind: "contract",
  profileRef: { canonicalRef: "engram:diagram-presentation@1", contentDigest: CONTRACT_CONTENT },
  corpusRef: { ref: LOT_CORPUS_REF, digest: LOT_CORPUS_DIGEST },
  digests: {
    contentDigest: CONTRACT_CONTENT,
    pinsDigest: pinsDigestOf({ layers: [CONTRACT_PIN] }),
    resultEvidence: { evidenceState: "unresolved" },
  },
  lineage: { parents: [], mappings: [], migrations: [] },
  consumers: [],
};

export function contractBindingOf(): { artifactKind: "contract"; schemaPin: Pin; compatibilityMatrixVersion: "1" } {
  return diagramPresentationBinding(DIAGRAM_PRESENTATION_CONTRACT_SCHEMA.pin);
}

/** Supersession table (§3.13.4): replacements carry empty composition ancestry. */
export interface SupersessionRow {
  readonly from: Pin;
  readonly supersededBy: Pin;
  readonly migrationRef: string;
}

export const SUPERSESSION: readonly SupersessionRow[] = [
  { from: GENERIC_V1_PIN, supersededBy: GENERIC_V2_PIN, migrationRef: GENERIC_MIGRATION_ID },
  { from: ARCHIMATE_V1_PIN, supersededBy: ARCHIMATE_V2_PIN, migrationRef: ARCHIMATE_MIGRATION_ID },
  { from: UML_V1_PIN, supersededBy: UML_V2_PIN, migrationRef: UML_MIGRATION_ID },
];

// --- Catalog envelopes ---

function profilePayload(
  record: OntologyRecord, pin: Pin, governed: GovernedProfile, canonicalRef: string,
  conflictPolicy = "engram:g0-conflicts@1",
): OntologyPayload {
  if (record.lifecycle === "superseded" || record.artifactKind !== "base") throw new Error("profile-payload-requires-draft-base");
  return {
    canonicalRef,
    namespace: record.namespace,
    owner: record.owner,
    profileShape: "diagram-profile",
    artifactKind: "base",
    profilePin: pin,
    stack: [pin],
    digests: {
      contentDigest: governed.contentDigest,
      pinsDigest: pinsDigestOf({ layers: [pin] }),
      resultEvidence: { evidenceState: "unresolved" },
    },
    ruleSheets: [],
    lifecycle: "draft",
    provenance: { ...DIAGRAM_PROVENANCE },
    lineage: { parents: [], mappings: [], migrations: [...record.lineage.migrations] },
    conflictPolicy,
    completeness: "complete",
    corpusRef: { ...record.corpusRef! },
    receipts: [],
    migrations: [...record.lineage.migrations],
    consumers: [],
    compatibility: { ...TRANSITIONAL_COMPATIBILITY },
    visibility: "public",
    linkedTools: [],
    artifactBinding: {
      artifactKind: "base",
      basePin: pin,
      bijectionEvidence: { evidenceState: "unresolved" },
    },
  };
}

function envelopeOf(
  id: string, name: string, description: string, schema: { pin: Pin; digest: Digest; schema: Record<string, unknown> },
  assetPath: string, assetDigest: Digest, payload: OntologyPayload, entryVersion = "1",
  binding = { ref: `engram:${schema.pin.id}`, contract: `engram:diagram-profile/1#sha256=${DIAGRAM_SEMANTIC_SCHEMA.digest}` },
): RegistryEnvelope {
  return {
    format: "sentropic.registry-entry/v1",
    contractVersion: "1.1.4",
    kind: "ontology",
    id,
    name,
    description,
    entryVersion,
    publisher: { packageName: "engram-diagram-lot", packageVersion: "0.1.0" },
    compatibility: {
      entryContract: "1.1.4",
      packages: [],
      schemaProfiles: [`${schema.pin.id}/${schema.pin.version}`],
      requiredHostFeatures: ["ontology-descriptors"],
      optionalHostFeatures: [],
    },
    parameters: {
      schemaVersion: schema.pin.version,
      schema: { $ref: binding.ref },
      defaults: {},
    },
    bindings: [
      { key: "profile", contract: binding.contract, required: true },
    ],
    assets: [{ role: "profile-data", path: assetPath, mediaType: "application/json", sha256: assetDigest }],
    ontology: payload,
  };
}

export const PAYLOAD_GENERIC_V2 = profilePayload(RECORD_GENERIC_V2, GENERIC_V2_PIN, GENERIC_V2, "engram:generic@2");
export const PAYLOAD_ARCHIMATE_V2 = profilePayload(RECORD_ARCHIMATE_V2, ARCHIMATE_V2_PIN, ARCHIMATE_V2, "engram:archimate@2");
export const PAYLOAD_UML_V2 = profilePayload(RECORD_UML_V2, UML_V2_PIN, UML_V2, "engram:uml@2");

export const PAYLOAD_CONTRACT: OntologyPayload = {
  canonicalRef: "engram:diagram-presentation@1",
  namespace: DIAGRAM_NAMESPACE,
  owner: DIAGRAM_OWNER,
  profileShape: "mechanism-descriptor",
  artifactKind: "contract",
  profilePin: CONTRACT_PIN,
  stack: [CONTRACT_PIN],
  digests: {
    contentDigest: CONTRACT_CONTENT,
    pinsDigest: pinsDigestOf({ layers: [CONTRACT_PIN] }),
    resultEvidence: { evidenceState: "unresolved" },
  },
  ruleSheets: [],
  lifecycle: "draft",
  provenance: { ...DIAGRAM_PROVENANCE },
  lineage: { parents: [], mappings: [], migrations: [] },
  conflictPolicy: "engram:g0-conflicts@1",
  completeness: "complete",
  corpusRef: { ref: LOT_CORPUS_REF, digest: LOT_CORPUS_DIGEST },
  receipts: [],
  migrations: [],
  consumers: [],
  compatibility: { ...TRANSITIONAL_COMPATIBILITY },
  visibility: "public",
  linkedTools: [],
  artifactBinding: {
    artifactKind: "contract",
    schemaPin: DIAGRAM_PRESENTATION_CONTRACT_SCHEMA.pin,
    compatibilityMatrixVersion: "1",
  },
};

function entry0xy(
  pin: Pin, profile: GovernedProfile,
) {
  const profileId = `${pin.id}@${pin.version}`;
  const canonicalRef = `engram:${profileId}`;
  const record = baseRecord(pin.id, pin, profile, canonicalRef, lotCorpus010, []);
  const payload = profilePayload(record, pin, profile, canonicalRef, "engram:g0-conflicts@0.1.0");
  const schema = DIAGRAM_SEMANTIC_SCHEMA_0_2_0;
  const envelope = envelopeOf(
    `engram-${pin.id}-${pin.version}`, profileId, `Governed ${pin.id} diagram profile (draft).`,
    schema, `profiles/${pin.id}-${pin.version}.json`, profile.artifactDigest, payload, "0.1.0",
    { ref: "engram:diagram-semantic-schema/0.2.0", contract: `engram:diagram-profile/0.1.0#sha256=${schema.digest}` },
  );
  return deepFreeze({ record, payload, envelope });
}

export const GENERIC_ENTRY_0_3_0 = entry0xy(GENERIC_0_3_0_PIN, GENERIC_0_3_0);
export const ARCHIMATE_ENTRY_0_3_0 = entry0xy(ARCHIMATE_0_3_0_PIN, ARCHIMATE_0_3_0);
export const UML_ENTRY_0_3_0 = entry0xy(UML_0_3_0_PIN, UML_0_3_0);

const presentationPin010 = DIAGRAM_PRESENTATION_PIN_0_1_0;
export const PAYLOAD_CONTRACT_0_1_0 = deepFreeze({
  ...structuredClone(PAYLOAD_CONTRACT),
  canonicalRef: `engram:${DIAGRAM_PRESENTATION_DESCRIPTOR_0_1_0.id}`,
  profilePin: presentationPin010,
  stack: [presentationPin010],
  corpusRef: lotCorpus010,
  digests: {
    contentDigest: presentationPin010.contentDigest,
    pinsDigest: pinsDigestOf({ layers: [presentationPin010] }),
    resultEvidence: { evidenceState: "unresolved" },
  },
  conflictPolicy: "engram:g0-conflicts@0.1.0",
  artifactBinding: {
    artifactKind: "contract",
    schemaPin: DIAGRAM_PRESENTATION_CONTRACT_SCHEMA_0_1_0.pin,
    compatibilityMatrixVersion: DIAGRAM_PRESENTATION_DESCRIPTOR_0_1_0.compatibilityMatrixVersion,
  },
} as const satisfies OntologyPayload);

export const ENVELOPE_GENERIC_V2 = envelopeOf(
  "engram-generic-2", "generic@2", "Governed generic diagram profile (S1 draft).",
  { ...DIAGRAM_SEMANTIC_SCHEMA, schema: DIAGRAM_SEMANTIC_SCHEMA.schema as Record<string, unknown> },
  "profiles/generic-2.json", GENERIC_V2.artifactDigest, PAYLOAD_GENERIC_V2,
);
export const ENVELOPE_ARCHIMATE_V2 = envelopeOf(
  "engram-archimate-2", "archimate@2", "Governed ArchiMate completion (S1 draft).",
  { ...DIAGRAM_SEMANTIC_SCHEMA, schema: DIAGRAM_SEMANTIC_SCHEMA.schema as Record<string, unknown> },
  "profiles/archimate-2.json", ARCHIMATE_V2.artifactDigest, PAYLOAD_ARCHIMATE_V2,
);
export const ENVELOPE_UML_V2 = envelopeOf(
  "engram-uml-2", "uml@2", "Governed UML class-diagram completion (S1 draft).",
  { ...DIAGRAM_SEMANTIC_SCHEMA, schema: DIAGRAM_SEMANTIC_SCHEMA.schema as Record<string, unknown> },
  "profiles/uml-2.json", UML_V2.artifactDigest, PAYLOAD_UML_V2,
);
export const ENVELOPE_CONTRACT = envelopeOf(
  "engram-diagram-presentation-1", "diagram-presentation@1", "Governed typed presentation contract (S1 draft).",
  { ...DIAGRAM_PRESENTATION_CONTRACT_SCHEMA, schema: DIAGRAM_PRESENTATION_CONTRACT_SCHEMA.schema as Record<string, unknown> },
  "contracts/diagram-presentation-1.json", CONTRACT_CONTENT, PAYLOAD_CONTRACT,
);

// --- diagram-presentation@1 catalog entry revision 2 (qualified DS refs) ---
//
// The entry-1 record above stays byte-identical (transitional compatibility,
// empty G0 artifact lineage). This revision carries only the qualified
// adapter/renderer pinned references in compatibility; the G0 artifact
// lineage stays empty (RECORD_CONTRACT.lineage.parents = [] is preserved, so
// no P-PINS layer gains the contract). The catalog-revision relationship to
// entry 1 lives OUTSIDE the closed G0 payload/envelope in
// CONTRACT_QUALIFIED_REVISION below (successor entry 2 -> predecessor entry 1
// with its external P-ENTRY digest). Still draft: no receipt exists (U-QUAL).

export const PAYLOAD_CONTRACT_QUALIFIED: OntologyPayload = {
  ...PAYLOAD_CONTRACT,
  compatibility: { ...QUALIFIED_COMPATIBILITY_ENTRY_2 },
  lineage: { parents: [], mappings: [], migrations: [] },
};

export const ENVELOPE_CONTRACT_QUALIFIED = envelopeOf(
  "engram-diagram-presentation-2", "diagram-presentation@1",
  "Governed typed presentation contract with qualified DS adapter/renderer refs (entry revision 2; revises entry 1).",
  { ...DIAGRAM_PRESENTATION_CONTRACT_SCHEMA, schema: DIAGRAM_PRESENTATION_CONTRACT_SCHEMA.schema as Record<string, unknown> },
  "contracts/diagram-presentation-1.json", CONTRACT_CONTENT, PAYLOAD_CONTRACT_QUALIFIED, "2",
);

// --- diagram-presentation@1 catalog entry revision 3 (fold-capable DS refs at 7c5a8c82) ---

export const PAYLOAD_CONTRACT_FOLD: OntologyPayload = {
  ...PAYLOAD_CONTRACT,
  compatibility: { ...QUALIFIED_COMPATIBILITY },
  lineage: { parents: [], mappings: [], migrations: [] },
};

export const ENVELOPE_CONTRACT_FOLD = envelopeOf(
  "engram-diagram-presentation-3", "diagram-presentation@1",
  "Governed typed presentation contract with qualified DS adapter/renderer refs (entry revision 3; revises entry 2).",
  { ...DIAGRAM_PRESENTATION_CONTRACT_SCHEMA, schema: DIAGRAM_PRESENTATION_CONTRACT_SCHEMA.schema as Record<string, unknown> },
  "contracts/diagram-presentation-1.json", CONTRACT_CONTENT, PAYLOAD_CONTRACT_FOLD, "3",
);

/** Reissued revisions share one contract and retain the exact external compatibility references. */
function presentationEnvelope0xy(version: string, compatibility: OntologyPayload["compatibility"]) {
  const schema = DIAGRAM_PRESENTATION_CONTRACT_SCHEMA_0_1_0;
  const artifact = DIAGRAM_PRESENTATION_DESCRIPTOR_0_1_0;
  return deepFreeze(envelopeOf(
    "engram-diagram-presentation-" + version, artifact.id, "Governed typed presentation contract (draft).",
    schema, "contracts/diagram-presentation-0.1.0.json", presentationPin010.contentDigest,
    { ...PAYLOAD_CONTRACT_0_1_0, compatibility }, version,
    { ref: "engram:diagram-presentation-schema/0.1.0", contract: "engram:diagram-presentation/0.1.0#sha256=" + schema.digest },
  ));
}
export const PRESENTATION_ENTRIES_0XY = deepFreeze([
  presentationEnvelope0xy("0.1.0", TRANSITIONAL_COMPATIBILITY),
  presentationEnvelope0xy("0.2.0", QUALIFIED_COMPATIBILITY_ENTRY_2),
  presentationEnvelope0xy("0.3.0", QUALIFIED_COMPATIBILITY),
] as const);
export const PRESENTATION_QUALIFICATION_ENTRY_0XY = PRESENTATION_ENTRIES_0XY[2];
export const DIAGRAM_CATALOG_0XY = deepFreeze([
  GENERIC_ENTRY_0_3_0.envelope, ARCHIMATE_ENTRY_0_3_0.envelope, UML_ENTRY_0_3_0.envelope, BPMN_BUNDLE_0_3_0.envelope,
  ARCHI_ENTRY_0_2_0.envelope, ARCHI_ENTRY_0_3_0.envelope, ENVELOPE_ARCHI_CARDS_0_1_0,
  ...PRESENTATION_ENTRIES_0XY,
]);

export function resolveDiagramCatalogEntry0xy(
  identity: RegistryEntryIdentity, purpose: "lookup" | "qualification" = "lookup",
): RegistryEnvelope | undefined {
  if (!isEngram0xyVersion(identity.entryVersion)) return;
  const entry = findRegistryEntry(DIAGRAM_CATALOG_0XY, identity);
  if (purpose === "qualification" && entry !== PRESENTATION_QUALIFICATION_ENTRY_0XY &&
      PRESENTATION_ENTRIES_0XY.some((revision) => revision === entry)) return;
  return entry;
}

/**
 * Catalog-revision relationship for the qualified entry, kept OUTSIDE the
 * closed G0 payload/envelope (no undeclared field is added to those shapes).
 * The successor identity (entry 2) is bound here to its predecessor
 * (catalog id "engram-diagram-presentation-1", entryVersion "1", external
 * P-ENTRY digest). The old entry stays reproducible with its digests.
 */
export interface CatalogRevisionLink {
  readonly successor: { readonly id: string; readonly entryVersion: string };
  readonly predecessor: { readonly id: string; readonly entryVersion: string; readonly entryDigest: Digest };
}

export const CONTRACT_QUALIFIED_REVISION: CatalogRevisionLink = {
  successor: { id: "engram-diagram-presentation-2", entryVersion: "2" },
  predecessor: {
    id: "engram-diagram-presentation-1",
    entryVersion: "1",
    entryDigest: "8c2c8a9cdfe55f385b35fcb33e8eb58c98d928e81dcdac2c47861862c32c0a9d",
  },
};

export const CONTRACT_FOLD_REVISION: CatalogRevisionLink = {
  successor: { id: "engram-diagram-presentation-3", entryVersion: "3" },
  predecessor: {
    id: "engram-diagram-presentation-2",
    entryVersion: "2",
    entryDigest: "6f2a1717a967eb5323fc8e01e74509adc18a43ac1fa410948284612b5440a812",
  },
};

export const CONTRACT_REVISIONS_0XY: readonly CatalogRevisionLink[] = deepFreeze(
  PRESENTATION_ENTRIES_0XY.slice(1).map(({ id, entryVersion }, index) => {
    const predecessor = PRESENTATION_ENTRIES_0XY[index]!;
    return {
      successor: { id, entryVersion },
      predecessor: { id: predecessor.id, entryVersion: predecessor.entryVersion, entryDigest: constantDigest("entry:" + predecessor.id, predecessor) },
    };
  }),
);

export type CatalogRevisionCheck =
  | { readonly outcome: "ok" }
  | { readonly outcome: "refused"; readonly code: typeof PRESENTATION_PIN_MISMATCH; readonly path: string };

/**
 * Resolve the catalog-revision predecessor: the successor envelope must carry
 * the linked successor identity, the predecessor envelope must carry the
 * linked catalog id/entryVersion, and its recomputed P-ENTRY (through
 * ontology-guardian `envelopeEntryDigest`) must equal the linked predecessor
 * digest. A wrong predecessor digest (or identity) refuses with
 * presentation-pin-mismatch.
 */
export function checkContractCatalogRevision(
  successorEnvelope: Pick<RegistryEnvelope, "id" | "entryVersion">,
  predecessorEnvelope: RegistryEnvelope,
  link: CatalogRevisionLink = CONTRACT_QUALIFIED_REVISION,
): CatalogRevisionCheck {
  if (
    successorEnvelope.id !== link.successor.id ||
    successorEnvelope.entryVersion !== link.successor.entryVersion
  ) {
    return { outcome: "refused", code: PRESENTATION_PIN_MISMATCH, path: "successor.id" };
  }
  if (
    predecessorEnvelope.id !== link.predecessor.id ||
    predecessorEnvelope.entryVersion !== link.predecessor.entryVersion
  ) {
    return { outcome: "refused", code: PRESENTATION_PIN_MISMATCH, path: "predecessor.id" };
  }
  const actualPredecessorDigest = envelopeEntryDigest(predecessorEnvelope);
  if (actualPredecessorDigest !== link.predecessor.entryDigest) {
    return { outcome: "refused", code: PRESENTATION_PIN_MISMATCH, path: "predecessor.entryDigest" };
  }
  return { outcome: "ok" };
}

/** P-ENTRY, computed externally and never embedded (§7.3.1). */
export function envelopeEntryDigest(envelope: RegistryEnvelope): Digest {
  return entryDigestOf(envelope as unknown as Record<string, unknown>);
}

export { compareRegistryEntryVersions, findRegistryEntry } from "./registry-entry-version.js";
export type { RefusalCode, RegistryEntryIdentity, RegistryEntryRevisionLink, WriteResult } from "./registry-entry-version.js";

const diagramRevisions = [CONTRACT_QUALIFIED_REVISION, CONTRACT_FOLD_REVISION, ...CONTRACT_REVISIONS_0XY]
  .map(({ successor, predecessor: { id, entryVersion } }) => ({
    kind: "ontology" as const, ...successor,
    predecessor: { kind: "ontology" as const, id, entryVersion },
  }));

type StoredDiagramEntry = { readonly entry: RegistryEnvelope; readonly predecessor?: RegistryEntryIdentity };

/** Open a registry from stored entries and record each successful write in it. */
export function createDiagramRegistry(initial: readonly (RegistryEnvelope | StoredDiagramEntry)[]) {
  const stored = initial.map((value) => {
    const { entry, predecessor }: StoredDiagramEntry = "entry" in value ? value : { entry: value };
    return { entry: { ...entry }, predecessor: predecessor && { ...predecessor } };
  });
  return function writeCanonicalDiagramEntry<T extends RegistryEnvelope>(
    entry: T & { readonly predecessor?: never }, predecessor?: RegistryEntryIdentity,
  ) {
    const links = stored.flatMap(({ entry: successor, predecessor }) => {
      const parent = findRegistryEntry(diagramRevisions, successor)?.predecessor ?? predecessor;
      return parent ? [{ successor, predecessor: parent }] : [];
    });
    const result = writeCanonicalRegistryEntry<T>({ entries: stored.map((row) => row.entry), links }, entry, predecessor);
    if (result.ok) stored.push({ entry: { ...result.entry }, predecessor: result.link && { ...result.link.predecessor } });
    return result;
  };
}

/** proposed: draft G0 registry exports for archi@1 (spec/SPEC_EVOL_ARCHI_CARDS.md §2.5). */
export {
  ARCHI_V1_PIN,
  ENVELOPE_ARCHI_V1,
  PAYLOAD_ARCHI_V1,
  RECORD_ARCHI_V1,
} from "./archi-profile.js";

/** proposed: draft G0 registry exports for archi-cards@1 (spec/SPEC_EVOL_ARCHI_CARDS.md §3.1). */
export {
  ARCHI_CARDS_PIN,
  ENVELOPE_ARCHI_CARDS_V1,
  PAYLOAD_ARCHI_CARDS_V1,
  RECORD_ARCHI_CARDS_V1,
} from "./archi-cards-data.js";
