// Structural reader input for D. Replace with the Svelte reader type exports at lot E.
type Id = string;
type Detail = { label: string; value: string };
type Coverage = "complete" | "partial" | "unknown";
export interface CandidateRow {
  rowId: Id; leftId: Id; rightId: Id; status: string; score: number; tier?: string;
  reasons: readonly string[]; evidenceIds: readonly Id[]; sharedTerms: readonly string[];
  details?: readonly Detail[];
}
export interface CandidatePage {
  revision: string; freshness: "current" | "stale" | "unknown"; coverage: Coverage;
  offset: number; limit: number; total: number; rows: readonly CandidateRow[];
}
export interface RankedEvidence {
  entityId: Id; label: string; rank: number; score: number; quote: string | null;
  type?: string; communityId?: Id; description?: string; evidenceIds: readonly Id[];
  metrics?: readonly { label: string; value: number }[];
}
export interface AnswerView {
  question: string; outcome: "results" | "empty" | "refused" | "unavailable";
  answer: string | null; topId: Id | null; ranked: readonly RankedEvidence[]; details: readonly Detail[];
}
type Temporal = { start?: number; end?: number };
type NodeView = Temporal & {
  id: Id; label?: string; type?: string; communityId?: string; group?: string; weight?: number;
  x?: number; y?: number; shape?: string; fill?: string; border?: string;
};
type EdgeView = Temporal & {
  id?: Id; source: Id; target: Id; type?: string; weak?: boolean; dash?: string; confidence?: string | number;
};
export interface GraphView {
  nodes: readonly NodeView[]; edges: readonly EdgeView[]; multigraph?: boolean;
}
export interface SceneView extends GraphView {
  layoutId?: string; snapshotId?: string; dimensions?: number; communityColors?: Readonly<Record<string, string>>;
}
export type EntityView = NodeView & {
  communityName?: string; description?: string; provisional?: boolean; status?: string; evidenceIds: readonly Id[];
};
export interface CitationThread {
  coverage: Coverage; items: readonly { id: Id; quote?: string; section?: string; page?: number }[];
}
type Read<T> = (signal: AbortSignal) => Promise<T | null>;
export interface DatasetIdentity {
  id: Id; label: string; modelId: Id; revision: string; display: Readonly<Record<string, unknown>>;
}
export interface StudioDataset extends DatasetIdentity {
  version: 1;
  scene: Read<SceneView>;
  graph: Read<GraphView>;
  entity(id: Id, signal: AbortSignal): Promise<EntityView | null>;
  queue(offset: number, limit: number, signal: AbortSignal): Promise<CandidatePage | null>;
  search?(question: string, signal: AbortSignal): Promise<AnswerView>;
  citations(id: Id, signal: AbortSignal): Promise<CitationThread | null>;
}
type Snapshot = { graphHash?: string; profileHash?: string; graphSignature?: string; groundingSignature?: string };
type Bundle = Partial<Record<"scene" | "graph" | "entities" | "reconciliation" | "citations", unknown>>;
export function studioDataset(identity: DatasetIdentity, bundle: Bundle, proof?: Snapshot,
  retrieve?: (question: string, signal: AbortSignal) => unknown): StudioDataset;
