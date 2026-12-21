import {
  assertionIdentityOf,
  edgeKey,
  type Extraction,
  type GraphEdge,
  type GraphNode,
} from "../authoring/index.js";
import { readReview, type ReviewHeader, type ReviewReader, type Decision, type GapKey } from "./review.js";
import type { ReviewedLink } from "./evidence.js";
import type { Binding } from "./rows.js";

export interface Snapshot {
  data: Extraction;
  header: ReviewHeader;
  read: ReviewReader;
  bindings?: readonly Binding[];
}

function relationId(e: GraphEdge) {
  const { src, tgt, relation } = assertionIdentityOf(e.source, e.target, e);
  return (e.id as string | undefined) ?? "private:" + edgeKey(src, tgt, relation);
}

/** Bind both private files to the same raw inventory. Preserve raw indices for §4 diagnostics. */
export function reviewedSnapshot({ data, header, read }: Snapshot) {
  const nodes = data.nodes.map(n => ({ id: n.id, legacy: n.legacy as boolean | undefined }));
  const links = data.edges.map(e => ({
    id: relationId(e), src: e.source, dst: e.target, relation: e.relation,
    _src: e._src, _tgt: e._tgt, legacy: e.legacy as boolean | undefined,
  }));
  const review = readReview(header, read, { nodes, links });
  // The validator only needs activity per source record. Keep every observation in the ledger.
  const statuses = new Map(review.links.flatMap(link => link.reviews.map(r => {
    const active = r.observations.find(o => ["candidate", "validated", "reference"].includes(o.status!));
    return [r.id, active?.status] as const;
  })));
  const edges = data.edges.map((e, i) => ({ ...e, status: statuses.get(links[i]!.id) }));
  return { data: { ...data, edges }, review };
}

export type Review = ReturnType<typeof readReview>;
export type Gap = GraphNode & GapKey & { kind: Decision["kind"]; rationale: string };

export function gapOf(n: GraphNode): Gap {
  return { ...n, beforeId: n.beforeAbbId ?? n.beforeSbbId, afterId: n.afterAbbId ?? n.afterSbbId } as Gap;
}

export function authoredGaps(gaps: Gap[], incident: Map<string, ReviewedLink[]>, baseline: string, target: string) {
  const work = (id: string) => (incident.get(id) ?? [])
    .filter(l => l.active && l.relation === "addresses").map(l => l.source);
  return gaps.filter(g => g.baselineId === baseline && g.targetId === target)
    .map(({ id, kind, rationale, beforeId, afterId }) =>
      ({ id, kind, rationale, beforeId, afterId, workPackageIds: work(id) }));
}
