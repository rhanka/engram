import { normalizeForMatch } from "./source-grounding.js";
import type { Extraction, GraphNode } from "./types.js";

type Matches = Map<string, string | null>;

function addMatch(matches: Matches, key: string, id: string): void {
  matches.set(key, !matches.has(key) || matches.get(key) === id ? id : null);
}

export function remapRegistryIds(extraction: Extraction, seeds: readonly GraphNode[]): Extraction {
  if (seeds.length === 0) return extraction;
  const seedIds = new Set(seeds.map(({ id }) => id));
  const recordIds: Matches = new Map();
  const names: Matches = new Map();
  const key = (...parts: Array<string | undefined>) => JSON.stringify(parts);
  for (const seed of seeds) {
    addMatch(recordIds, key(seed.node_type, seed.registry_id, seed.registry_record_id), seed.id);
    addMatch(recordIds, key(seed.node_type, undefined, seed.registry_record_id), seed.id);
    for (const name of [seed.label, ...seed.aliases ?? []]) {
      const normalized = normalizeForMatch(name);
      if (normalized) addMatch(names, key(seed.node_type, normalized), seed.id);
    }
  }

  const local: Matches = new Map();
  const global: Matches = new Map();
  const nodes = extraction.nodes.map((node) => {
    const match = node.registry_record_id
      ? recordIds.get(key(node.node_type, node.registry_id, node.registry_record_id))
      : names.get(key(node.node_type, normalizeForMatch(node.label)));
    const id = seedIds.has(node.id) ? node.id : match ?? node.id;
    addMatch(local, key(node.source_file, node.id), id);
    addMatch(global, node.id, id);
    return id === node.id ? node : { ...node, id };
  });
  const endpoint = (id: string, file?: string) => {
    const location = key(file, id);
    return (local.has(location) ? local.get(location) : global.get(id)) ?? id;
  };
  return {
    ...extraction,
    nodes,
    edges: extraction.edges.map((edge) => ({
      ...edge,
      source: endpoint(edge.source, edge.source_file), target: endpoint(edge.target, edge.source_file),
      ...(edge._src === undefined ? {} : { _src: endpoint(edge._src, edge.source_file) }),
      ...(edge._tgt === undefined ? {} : { _tgt: endpoint(edge._tgt, edge.source_file) }),
    })),
    ...(extraction.hyperedges && { hyperedges: extraction.hyperedges.map((edge) => ({
      ...edge, nodes: edge.nodes.map((id) => endpoint(id, edge.source_file)),
    })) }),
    ...(extraction.mentions && { mentions: extraction.mentions.map((mention) => mention.node_id
      ? { ...mention, node_id: endpoint(mention.node_id, typeof mention.source_file === "string" ? mention.source_file : undefined) } : mention) }),
  };
}
