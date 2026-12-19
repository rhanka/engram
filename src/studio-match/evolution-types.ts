import { LinkedRefusal } from "../retrieval/linked/refusal.js";
import type {
  ArchiveEntity, ArchiveLink, ArchivedOntology, FieldDeclaration, InventoryPin,
  MaterializedOntology, PredicateDeclaration,
} from "./archive-types.js";
import type { DecisionRecord, Member, ReviewedResult, ReviewPair } from "./review.js";

export const EVOLUTION_SCHEMA = "studio.evolution-graph/1";

export type EntityPatch = Partial<Pick<ArchiveEntity, "type" | "label" | "fields">>;
export type LinkPatch = Partial<Pick<ArchiveLink, "type" | "ends" | "qualifiers" | "grade" | "evidence">>;
export type ClassPatch = Pick<FieldDeclaration, "fields">;
export type PredicatePatch = Partial<Pick<PredicateDeclaration, "fields" | "roles">>;

export type EvolutionChange =
  | { kind: "field_edit"; target: "profile"; before: string; after: string }
  | { kind: "field_edit"; target: "class"; id: string; before: ClassPatch; after: ClassPatch }
  | { kind: "field_edit"; target: "predicate"; id: string; before: PredicatePatch; after: PredicatePatch }
  | { kind: "field_edit"; target: "entity"; id: string; before: EntityPatch; after: EntityPatch }
  | { kind: "field_edit"; target: "link"; id: string; before: LinkPatch; after: LinkPatch }
  | { kind: "add"; target: "class"; after: FieldDeclaration }
  | { kind: "add"; target: "predicate"; after: PredicateDeclaration }
  | { kind: "add"; target: "entity"; after: ArchiveEntity }
  | { kind: "add"; target: "link"; after: ArchiveLink }
  | { kind: "add"; target: "alias"; after: readonly Member[] }
  | { kind: "add"; target: "link_alignment"; after: readonly [Member, Member] }
  | { kind: "remove"; target: "class"; before: FieldDeclaration }
  | { kind: "remove"; target: "predicate"; before: PredicateDeclaration }
  | { kind: "remove"; target: "entity"; before: ArchiveEntity }
  | { kind: "remove"; target: "link"; before: ArchiveLink }
  | { kind: "remove"; target: "alias"; before: readonly Member[] }
  | { kind: "remove"; target: "link_alignment"; before: readonly [Member, Member] }
  | { kind: "rename"; target: "entity"; lineageId: string; from: string; to: string; before: ArchiveEntity; after: ArchiveEntity }
  | { kind: "rename"; target: "link"; lineageId: string; from: string; to: string; before: ArchiveLink; after: ArchiveLink }
  | { kind: "split"; target: "entity"; lineageId: string; from: string; to: readonly string[]; before: ArchiveEntity; after: readonly ArchiveEntity[] }
  | { kind: "split"; target: "link"; lineageId: string; from: string; to: readonly string[]; before: ArchiveLink; after: readonly ArchiveLink[] }
  | { kind: "merge"; target: "entity"; lineageId: string; from: readonly string[]; to: string; before: readonly ArchiveEntity[]; after: ArchiveEntity }
  | { kind: "merge"; target: "link"; lineageId: string; from: readonly string[]; to: string; before: readonly ArchiveLink[]; after: ArchiveLink };

export interface EvolutionNode {
  id: string; hash: string; inventories: readonly InventoryPin[]; decisionDigest: string;
}

export interface EvolutionEdge {
  parent: string; child: string; parentHash: string; childHash: string;
  parentDigest: string; childDigest: string;
  changes: readonly EvolutionChange[];
  hints?: EvolutionHints;
}

export interface EvolutionGraph {
  schema: typeof EVOLUTION_SCHEMA;
  root: string;
  head: string;
  base: ArchivedOntology;
  checkpoints: readonly string[];
  nodes: readonly EvolutionNode[];
  edges: readonly EvolutionEdge[];
}

export interface ReviewedState {
  id: string;
  ontology: ArchivedOntology;
  inventories: readonly InventoryPin[];
  decisionDigest: string;
}

export interface MaterializeStateInput {
  id: string;
  inventories: readonly InventoryPin[];
  ontology: MaterializedOntology;
  pairs: readonly ReviewPair[];
  log: readonly DecisionRecord[];
  reviewed: ReviewedResult;
}

export interface EvolutionHints {
  parentLineage?: { entities?: Readonly<Record<string, string>>; links?: Readonly<Record<string, string>> };
  childLineage?: { entities?: Readonly<Record<string, string>>; links?: Readonly<Record<string, string>> };
  splits?: readonly { target: "entity" | "link"; from: string; to: readonly string[] }[];
  merges?: readonly { target: "entity" | "link"; from: readonly string[]; to: string }[];
}

export interface EvolutionTransitionInput { parent: string; child: string; hints?: EvolutionHints }
export interface EvolutionGraphInput {
  root: string;
  head: string;
  states: readonly ReviewedState[];
  transitions: readonly EvolutionTransitionInput[];
  checkpoints?: readonly string[];
}
export interface EvolutionReplayResult {
  head: ArchivedOntology;
  headHash: string;
  states: Readonly<Record<string, ArchivedOntology>>;
}
export interface EvolutionArchiveContext {
  ontology: ArchivedOntology;
  inventories: readonly InventoryPin[];
  decisionDigest: string;
}

const codes = {
  invalid_graph: "invalid_input",
  invalid_state: "invalid_input",
  invalid_lineage: "invalid_input",
  invalid_change: "invalid_input",
  unsupported_schema: "unsupported_version",
  unknown_node: "integrity_failure",
  cycle_detected: "integrity_failure",
  disconnected_graph: "integrity_failure",
  wrong_parent_hash: "integrity_failure",
  wrong_child_hash: "integrity_failure",
  node_digest_mismatch: "integrity_failure",
  off_path_checkpoint: "integrity_failure",
  change_set_mismatch: "integrity_failure",
  replay_mismatch: "integrity_failure",
  state_mismatch: "integrity_failure",
  snapshot_mismatch: "integrity_failure",
  internal_error: "unavailable_data",
} as const;

export type EvolutionRefusalReason = keyof typeof codes;
export interface EvolutionRefusalDetail {
  node?: string;
  edge?: readonly [string, string];
  expected?: string;
  actual?: string;
  cycle?: readonly string[];
  missing?: readonly string[];
  conflicts?: readonly string[];
}

export class EvolutionRefusal extends LinkedRefusal {
  readonly detail: EvolutionRefusalDetail;
  constructor(readonly reason: EvolutionRefusalReason, detail: EvolutionRefusalDetail = {}) {
    super(codes[reason]);
    this.detail = detail;
  }
}

export function needEvo(
  valid: unknown, reason: EvolutionRefusalReason = "invalid_graph", detail?: EvolutionRefusalDetail,
): asserts valid {
  if (!valid) throw new EvolutionRefusal(reason, detail);
}
