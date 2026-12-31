import type Graph from "graphology";
import { nodeLabelRemap, resolveNodeRemap } from "../build.js";
import { mergeExtractionsWithCitations, type ExtractionMergeConflict } from "../extract-git.js";
import { tryCanonicalBytes } from "../ontology-guardian/canonical.js";
import type { Extraction } from "../types.js";

const PROVENANCE_FIELDS = new Set(["source_file", "source_location", "provenance_handle"]);

function readField(value: unknown, field: string): unknown {
  if (value === null || typeof value !== "object") return undefined;
  const row = value as Record<string, unknown>;
  if (Object.hasOwn(row, field)) return row[field];
  const dot = field.indexOf(".");
  if (dot < 0) return undefined;
  return readField(row[field.slice(0, dot)], field.slice(dot + 1));
}

/** Measure observed node-field conflicts against the graph as built. */
export function measureAnnotationMerge(
  fragments: readonly Extraction[],
  graph: Graph,
): readonly ExtractionMergeConflict[] {
  const nodes = fragments.flatMap(fragment => fragment.nodes);
  const remap = nodeLabelRemap(nodes);
  const raw: Extraction = {
    nodes: nodes.map(node => graph.hasNode(node.id)
      ? node
      : { ...node, id: resolveNodeRemap(remap, node.id) }),
    edges: [],
    input_tokens: 0,
    output_tokens: 0,
  };
  const { conflicts } = mergeExtractionsWithCitations([raw]);
  return conflicts.flatMap(conflict => {
    if (conflict.kind !== "node" || PROVENANCE_FIELDS.has(conflict.field) || !graph.hasNode(conflict.id)) return [];
    const kept = readField(graph.getNodeAttributes(conflict.id), conflict.field);
    const resolved = tryCanonicalBytes(kept);
    return resolved === null ? [] : [{ ...conflict, resolved }];
  });
}
