import { parseCanonicalJsonObject, sha256Hex, tryCanonicalBytes } from "../../ontology-guardian/canonical.js";
import { invalid, isRecord, refuse } from "../check-internal.js";
import type { PivotView } from "../contract-fields.js";
import type { BaselineBytes, Rank } from "../port.js";
import type { Context, Diagram } from "./contracts.js";

type OriginalInput = Omit<BaselineBytes, "semanticDigest" | "viewDigest">;
const bad = (message: string) => refuse([invalid("original", message)]);

/** Recover the inputs for toPivot without importing the legacy projection mapper into the codec. */
export function originalEnvelope(input: OriginalInput, context: Context, ranks: readonly Rank[]) {
  const { sectionId, viewId, semantic, view, documentDigest, projectionDigest } = input;
  const model = parseCanonicalJsonObject(semantic);
  const parsedView = parseCanonicalJsonObject(view);
  if (!model.ok || !parsedView.ok) return bad("expected canonical semantic and view objects");
  if (parsedView.value.viewId !== viewId) return bad("source view ID differs from the selected view");
  const { commitOid, label, kind } = context;
  const envelope = {
    pin: { sourcePin: { commitOid, sourceGraphDigestSha256: documentDigest } },
    projectionDigestSha256: projectionDigest, metadata: { label, kind },
    semanticSubgraph: model.value, viewDocument: parsedView.value,
  };
  const rankedView = tryCanonicalBytes([parsedView.value, ranks]);
  if (rankedView === null) return bad("expected canonical view and rank data");
  const original: BaselineBytes = {
    sectionId, viewId, documentDigest, projectionDigest, semantic, view,
    semanticDigest: sha256Hex(semantic), viewDigest: sha256Hex(rankedView),
  };
  return { status: "ok" as const, original, envelope };
}

function covers(records: unknown, ids: readonly string[]): boolean {
  if (!isRecord(records) || Object.keys(records).length !== ids.length) return false;
  return ids.every(id => {
    const row = records[id];
    return isRecord(row) && row.id === id;
  });
}

function matchesZones(view: PivotView, zones: unknown): boolean {
  const projected = view.zones ?? [];
  if (!Array.isArray(zones) || projected.length !== zones.length) return false;
  return projected.every(({ zone, label, members }, index) => {
    const row = zones[index];
    return isRecord(row) && row.zone === zone && row.label === label
      && tryCanonicalBytes(row.members) === tryCanonicalBytes(members);
  });
}

/** Original IDs survive projection even when a legacy nesting relation changes type or direction.
 * Check authored addresses here. P5 checks inferred nesting against the projected relation ends. */
function matchesView(view: PivotView, source: Record<string, unknown>): boolean {
  const { entityOccurrences, relationOccurrences, groups = {} } = source;
  if (!isRecord(entityOccurrences) || !isRecord(relationOccurrences) || !isRecord(groups)) return false;
  if (Object.keys(entityOccurrences).length !== view.nodes.length
    || Object.keys(relationOccurrences).length !== view.edges.length) return false;
  if (!matchesZones(view, source.zones ?? [])) return false;
  const collapsed = new Set(Object.values(groups).flatMap(group =>
    isRecord(group) && group.collapsed === true ? [group.occurrence] : []));
  for (const node of view.nodes) {
    if (collapsed.has(node.occurrence) !== (node.collapsed === true)) return false;
    const row = entityOccurrences[node.occurrence];
    if (!isRecord(row) || row.id !== node.occurrence || row.entity !== node.entity) return false;
    const group = typeof row.group === "string" ? groups[row.group] : {};
    if (!isRecord(group) || (row.parent ?? group.occurrence) !== node.parent) return false;
    const explicit = row.nestedBy ?? group.nestedBy;
    if (explicit !== undefined && explicit !== node.nestedBy) return false;
  }
  for (const edge of view.edges) {
    const row = relationOccurrences[edge.occurrence];
    if (!isRecord(row) || row.id !== edge.occurrence || row.relation !== edge.relation) return false;
    const ends = row.endpoints;
    if (!Array.isArray(ends) || ends.length !== 2 || !edge.ends.every((end, i) =>
      ends[i]?.role === end.role && ends[i]?.occurrence === end.occurrence)) return false;
  }
  return true;
}

export function originalBaseline(sectionId: string, diagram: Diagram) {
  const { source, pivot, viewId, ranks } = diagram;
  const { semantic, view, commitOid, label, kind } = source;
  const context = { commitOid, label, kind };
  const documentDigest = pivot.digests.document;
  const projectionDigest = pivot.digests.projection[viewId];
  if (!projectionDigest || !Object.hasOwn(pivot.digests.projection, viewId)) return bad("missing projection pin");
  const result = originalEnvelope({ sectionId, viewId, semantic, view, documentDigest, projectionDigest }, context, ranks);
  if (result.status !== "ok") return result;
  const { semanticSubgraph, viewDocument } = result.envelope;
  if (!covers(semanticSubgraph.entities, pivot.elements.map(e => e.entity))
    || !covers(semanticSubgraph.relations, pivot.relations.map(r => r.relation))) {
    return bad("the prepared pivot must cover all source records, including undrawn ones");
  }
  const selected = pivot.views.find(v => v.view === viewId);
  if (commitOid !== pivot.source.entry || semanticSubgraph.documentId !== pivot.source.documentId
    || String(semanticSubgraph.revision) !== pivot.source.revision || !selected
    || label !== selected.name || kind !== selected.kind || !matchesView(selected, viewDocument)) {
    return bad("prepared section and original source disagree on identity or occurrence addresses");
  }
  return { status: "ok" as const, context, original: result.original };
}
