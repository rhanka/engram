import { check, count, schema, compact } from "./check.js";

// Legacy citation-content signature (src/citations.ts), separate from structured edit digests.
async function inlineSignature(nodes) {
  const pairs = nodes.filter(n => n.citations?.length).map(n => [n.id, n.citations]);
  pairs.sort(([a],[b]) => a < b ? -1 : 1);
  const data = new TextEncoder().encode(JSON.stringify(pairs));
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
  return Array.from(bytes, n => n.toString(16).padStart(2, "0")).join("");
}

export async function thread(bundle, node, side) {
  const { citations: raw, graph } = bundle;
  let record = side?.citations;
  let stale = false;
  if (!record && raw) {
    check(schema(raw.schema, "ontology_citations"));
    stale = !graph || raw.graph_signature !== await inlineSignature(graph.nodes);
    if (!stale) record = raw.nodes[node.id];
  }
  const list = record?.citations ?? node.citations ?? [];
  const total = record?.count ?? node.citation_count ?? list.length;
  check(Array.isArray(list) && count(total) && total >= list.length);
  return { coverage: stale || list.length < total ? "partial" : "complete",
    items: list.map((item, index) => compact({ id: `${node.id}#${index + 1}`,
      quote: item.quote, section: item.section, page: item.page })) };
}
