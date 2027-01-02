// OpenERP G0 record and catalog binding (frozen SPEC-openerp-ontology §1).
// Governed data only: identity, digests and lineage from the exact §1.3–§1.6
// preimages. The §1.5 payload is incomplete by specification (OQ-OP-08,
// OQ-OP-13): corpusRef, receipts, consumers, compatibility, linkedTools and
// the closure/coverage digests are admission tasks, never invented here.
// The catalog binding below is the profile variant plus the static payload
// fields the spec instantiates; entryDigest is computed externally at
// admission and never self-embedded.
import { pinProblem0xy } from "./pin-0xy.js";
import type { Digest, OntologyRecord, Pin } from "./types.js";
import {
  OPENERP_CONTENT_DIGEST,
  OPENERP_PIN,
  OPENERP_PINS_DIGEST,
  OPENERP_RESULT_DIGEST,
} from "./openerp-profile.js";

/** §1.3 exact record (G0 §1.4, closed). Draft: corpusRef absent. */
export const RECORD_OPENERP_V1: OntologyRecord = {
  namespace: "openerp",
  id: "openerp",
  version: OPENERP_PIN.version,
  owner: "openerp",
  lifecycle: "draft",
  completeness: "complete",
  visibility: "public",
  profileShape: "engram-profile",
  artifactKind: "profile",
  profileRef: { canonicalRef: "openerp@0.1.0", contentDigest: OPENERP_CONTENT_DIGEST },
  digests: {
    contentDigest: OPENERP_CONTENT_DIGEST,
    pinsDigest: OPENERP_PINS_DIGEST,
    resultEvidence: { evidenceState: "resolved", digest: OPENERP_RESULT_DIGEST },
  },
  lineage: {
    parents: [],
    mappings: ["openerp-open-standards@0.1.0", "openerp-odoo@0.1.0", "openerp-sap@0.1.0"],
    migrations: [],
  },
  consumers: [],
};

/** §1.3 lineage reference strings (G0 public lineage form, not Pins). */
export const OPENERP_LINEAGE_MAPPINGS: readonly string[] = [
  "openerp-open-standards@0.1.0",
  "openerp-odoo@0.1.0",
  "openerp-sap@0.1.0",
] as const;

/** §1.5 catalog binding: the profile variant (relationMatrixRef absent, public entry). */
export const OPENERP_ARTIFACT_BINDING = {
  artifactKind: "profile",
  profilePin: OPENERP_PIN,
  stack: [OPENERP_PIN],
} as const;

/** §1.5 instantiated static payload fields (no value invented). */
export const OPENERP_CATALOG_STATIC = {
  canonicalRef: "openerp@0.1.0",
  namespace: "openerp",
  owner: "openerp",
  profileShape: "engram-profile",
  artifactKind: "profile",
  profilePin: OPENERP_PIN,
  stack: [OPENERP_PIN],
  digests: {
    contentDigest: OPENERP_CONTENT_DIGEST,
    pinsDigest: OPENERP_PINS_DIGEST,
    resultEvidence: { evidenceState: "resolved", digest: OPENERP_RESULT_DIGEST },
  },
  ruleSheets: [],
  lifecycle: "draft",
  provenance: {
    sourceRef: "OpenERP repository, snapshot source/ ([ONT], [RET], [EXP], [SUMS])",
    sourceRevision: "d06d5ece",
  },
  licenceLicences: ["MIT"],
  coverageDeclaredLimits:
    "Native profile: 67 entity types (node_types keys), 146 relation types (endpoints) from [ONT] dcee5c9d…; " +
    "G0 provenance outside the preimage: 776 column rows (773 real + 3 pseudo), 61 enumerated columns, " +
    "11 column CHECKs, 27 table invariants (§§2.3–2.7); no instance data, no SAP/Odoo field correspondence",
  lineage: {
    parents: [],
    mappings: ["openerp-open-standards@0.1.0", "openerp-odoo@0.1.0", "openerp-sap@0.1.0"],
    migrations: [],
  },
  conflictPolicy:
    "G0 §§2–4 mapping-required, never silent overwrite (SPEC-G0-guardian-contracts.md e51ccb06…)",
  completeness: "complete",
  migrations: [],
  visibility: "public",
} as const;

/** §1.5 admission tasks (unresolved, owned, blocking admission — no value asserted). */
export interface AdmissionTask {
  readonly field: string;
  readonly owner: string;
  readonly question: string;
}

export const OPENERP_ADMISSION_TASKS: readonly AdmissionTask[] = [
  { field: "corpusRef { ref, digest }", owner: "engram (catalog) + openerp (consumer targets)", question: "OQ-OP-08" },
  { field: "consumers", owner: "engram (catalog) + openerp (consumer targets)", question: "OQ-OP-08" },
  { field: "receipts (family-corpus arm for family EXT) + §5.5 gate", owner: "engram (catalog)", question: "OQ-OP-08" },
  { field: "compatibility { renderer, adapter } pinned references", owner: "engram", question: "OQ-OP-13" },
  { field: "linkedTools", owner: "engram", question: "OQ-OP-13" },
  { field: "licenceClosure.closureDigest recomputation", owner: "engram", question: "OQ-OP-13" },
  { field: "coverage.coverageDigest recomputation", owner: "engram", question: "OQ-OP-13" },
];

/** Byte-pinned fixture manifest (§ Source pins; corpus candidate for OQ-OP-08). */
export interface FixturePin {
  readonly path: string;
  readonly sha256: Digest;
}

export const OPENERP_SOURCE_FIXTURES: readonly FixturePin[] = [
  { path: "tests/fixtures/openerp/openerp-ontology.json", sha256: "dcee5c9da1fdca908e56a049a4af80e289a61beeda14ca9b155993152f2b1213" },
  { path: "tests/fixtures/openerp/RETROCESSION-openerp-ontology.md", sha256: "c655288b478b1d18acdfb1a9ab35f632c948f37745225d84adead2f93df6ab45" },
  { path: "tests/fixtures/openerp/export-ontology.mjs", sha256: "5ddf004260695ef53067083bdf253eb4e8dbaf71cba2c299f1e8dcccdcea9f4d" },
  { path: "tests/fixtures/openerp/SHA256SUMS", sha256: "f74f34b829eb25ee248f21db76ed85a2a4c117e13594dcb845fd5303b65b032a" },
];

/** §7 licence closure allowlist (MIT throughout; closure within MIT/Apache-2.0/CC0 at admission). */
export const OPENERP_ALLOWED_LICENCES: readonly string[] = ["MIT", "Apache-2.0", "CC0"] as const;

/** Missing G0 contract operations for the OpenERP lot (owner: engram, separate decision). */
export interface OpenerpContractGap {
  readonly id: string;
  readonly missingOperation: string;
  readonly owner: "engram";
  readonly question: string;
}

export const OPENERP_G0_CONTRACT_GAPS: readonly OpenerpContractGap[] = [
  {
    id: "GAP-OP-03",
    missingOperation: "G0 record-closure validator for OntologyRecord (extra field refuses; corpusRef unresolved encoding refuses instead of omission)",
    owner: "engram",
    question: "G0 contract extension, separate decision",
  },
  {
    id: "GAP-OP-04",
    missingOperation: "G0 pack licence-closure recomputation with §5.5 excluded-licence gate for family EXT (no lifecycle cure)",
    owner: "engram",
    question: "G0 contract extension, separate decision",
  },
  {
    id: "GAP-OP-10",
    missingOperation: "G0 catalog/lifecycle full-Pin resolver over RegistryEnvelope entries (deprecated entries remain resolvable)",
    owner: "engram",
    question: "G0 contract extension, separate decision",
  },
];

/** Fixture coverage for the §10 acceptance list: covered fixtures pass, not-covered stay open. */
export const OPENERP_FIXTURE_COVERAGE: Record<string, { readonly status: "covered" | "not-covered"; readonly gap?: string }> = {
  "FX-OP-01": { status: "covered" },
  "FX-OP-02": { status: "covered" },
  "FX-OP-03": { status: "not-covered", gap: "GAP-OP-03" },
  "FX-OP-04": { status: "not-covered", gap: "GAP-OP-04" },
  "FX-OP-05": { status: "covered" },
  "FX-OP-06": { status: "covered" },
  "FX-OP-07": { status: "covered" },
  "FX-OP-08": { status: "covered" },
  "FX-OP-09": { status: "covered" },
  "FX-OP-10": { status: "not-covered", gap: "GAP-OP-10" },
  "FX-OP-11": { status: "covered" },
  "FX-OP-12": { status: "covered" },
};

export type OpenerpLicenceVerdict =
  | { readonly admitted: true }
  | { readonly admitted: false; readonly code: "excluded-licence"; readonly reason: string };

/**
 * §7 allowlist unit check (NOT the FX-OP-04 pack closure gate).
 * Every licence must stay within the allowlist; any excluded licence refuses
 * with `excluded-licence`. This helper checks a caller-supplied string array
 * only: it neither computes the pack dependency closure nor participates in
 * `checkAdmission`. FX-OP-04 stays not-covered (GAP-OP-04, OQ-OP-13 open).
 */
export function checkOpenerpLicenceClosure(licences: readonly string[]): OpenerpLicenceVerdict {
  for (const licence of licences) {
    if (!(OPENERP_ALLOWED_LICENCES as readonly string[]).includes(licence)) {
      return { admitted: false, code: "excluded-licence", reason: `excluded licence: ${licence}` };
    }
  }
  return { admitted: true };
}

export type OpenerpVersionResolution =
  | { readonly resolved: true; readonly pin: Pin }
  | { readonly resolved: false; readonly code: "incompatible_version"; readonly reason: string };

/**
 * Constant version lookup only, not the FX-OP-10 catalog/lifecycle resolver
 * (missing G0 operation: GAP-OP-10). Versions resolve only by
 * the working pin. Any unknown or retired version refuses
 * with the exact `incompatible_version` code, never a latest fallback.
 */
export function resolveOpenerpVersion(version: string): OpenerpVersionResolution {
  if (pinProblem0xy({ ...OPENERP_PIN, version }, OPENERP_PIN) === null) return { resolved: true, pin: OPENERP_PIN };
  return { resolved: false, code: "incompatible_version", reason: `OpenERP version ${version} is unavailable. Use openerp@0.1.0.` };
}
