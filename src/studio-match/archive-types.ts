import { LinkedRefusal } from "../retrieval/linked/refusal.js";
import type { EvidenceBand } from "./evidence.js";
import type { EvolutionGraph } from "./evolution-types.js";
import type { DecisionRecord, Member, ReviewedResult, ReviewPair } from "./review.js";

export const ARCHIVE_SCHEMA = "studio.offline-archive/1";
export const ONTOLOGY_MEMBER = "ontology.json";
export const EVOLUTION_MEMBER = "evolution.json";
export const MANIFEST_MEMBER = "manifest.json";

export interface InventoryPin { source: string; revision: string; digest: string }
export type ArchiveScalar = string | number | boolean | null;
export interface FieldDeclaration { id: string; fields: readonly string[] }
export interface PredicateDeclaration extends FieldDeclaration { roles: readonly string[] }
export interface ArchiveEntity {
  id: string;
  type: string;
  label: string;
  fields: Readonly<Record<string, ArchiveScalar>>;
}
export interface ArchiveEvidence {
  id: string;
  source: string;
  revision: string;
  field: string;
  digest: string;
  locator: string;
}
export interface ArchiveLink {
  id: string;
  type: string;
  ends: readonly { role: string; entity: string }[];
  qualifiers: Readonly<Record<string, ArchiveScalar>>;
  grade: EvidenceBand | null;
  evidence: readonly ArchiveEvidence[];
}
export interface MaterializedOntology {
  profile: string;
  classes: readonly FieldDeclaration[];
  predicates: readonly PredicateDeclaration[];
  entities: readonly ArchiveEntity[];
  links: readonly ArchiveLink[];
}
export interface ArchivedOntology extends MaterializedOntology {
  aliases: readonly (readonly Member[])[];
  linkAlignments: readonly (readonly [Member, Member])[];
}

/** E4 carries pinned evolution handles; E5 adds the optional replayable evolution graph. */
export interface ArchiveEvolution {
  comparisonId: string;
  snapshots: readonly { id: string; digest: string }[];
  graph?: EvolutionGraph;
}
export interface ArchiveInput {
  scope: string;
  engramVersion: string;
  inventories: readonly InventoryPin[];
  ontology: MaterializedOntology;
  pairs: readonly ReviewPair[];
  log: readonly DecisionRecord[];
  reviewed: ReviewedResult;
  evolution?: ArchiveEvolution;
}
export interface ArchiveOptions { includeEvolution?: boolean }
export interface ArchiveManifest {
  schema: typeof ARCHIVE_SCHEMA;
  scope: string;
  engramVersion: string;
  inventories: readonly InventoryPin[];
  decisionDigest: string;
  members: readonly { name: typeof ONTOLOGY_MEMBER | typeof EVOLUTION_MEMBER; sha256: string }[];
  archiveDigest: string;
}
export interface OfflineArchive {
  manifest: ArchiveManifest;
  ontology: ArchivedOntology;
  evolution?: ArchiveEvolution;
}

const codes = {
  invalid_payload: "invalid_input",
  invalid_review_binding: "invalid_input",
  evolution_unavailable: "unavailable_data",
  archive_limit: "invalid_input",
  invalid_pin: "invalid_input",
  unreadable_zip: "integrity_failure",
  read_limit: "integrity_failure",
  member_layout: "integrity_failure",
  noncanonical_json: "integrity_failure",
  noncanonical_zip: "integrity_failure",
  unsupported_schema: "unsupported_version",
  invalid_manifest: "integrity_failure",
  digest_mismatch: "integrity_failure",
  invalid_archived_content: "integrity_failure",
  internal_error: "unavailable_data",
} as const;

export class ArchiveRefusal extends LinkedRefusal {
  constructor(readonly reason: keyof typeof codes) {
    super(codes[reason]);
  }
}

export function need(valid: unknown, reason: ArchiveRefusal["reason"] = "invalid_payload"): asserts valid {
  if (!valid) throw new ArchiveRefusal(reason);
}
