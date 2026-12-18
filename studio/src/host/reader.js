import { active, check, compact, text } from "./check.js";
import { candidatePage } from "./queue.js";
import { thread } from "./sources.js";
import { answerView } from "./search.js";

function index(rows) {
  check(Array.isArray(rows));
  const map = new Map();
  for (const node of rows) {
    check(text(node?.id) && !map.has(node.id));
    map.set(node.id, node);
  }
  return map;
}
function bounds(n) {
  for (const key of ["x", "y", "fx", "fy", "t", "t_end"]) {
    if (key in n) check(Number.isFinite(n[key]));
  }
  return { start: n.t, end: n.t_end };
}
function summary(n) {
  const { id, label, weight, shape, group, fill, border, x, y } = n;
  return compact({ id, label, weight, shape, group, fill, border, x, y, ...bounds(n),
    type: n.node_type ?? n.type ?? n.kind ?? n.file_type, communityId: n.community?.toString() });
}
function network(raw, ids) {
  if (!raw) return null;
  check(raw.schema === undefined);
  const links = raw.edges ?? raw.links;
  check(Array.isArray(links));
  const seen = new Set();
  const edges = links.map(e => {
    check(e != null);
    check(ids.has(e.source) && ids.has(e.target));
    const { id, source, target, confidence, weak, dash } = e;
    // Missing relation ids remain absent for inspection. Never derive them from labels or position.
    if (id != null) {
      check(text(id) && !seen.has(id));
      seen.add(id);
    }
    return compact({ id, source, target, confidence, weak, dash, type: e.relation_type ?? e.relation, ...bounds(e) });
  });
  return compact({ nodes: raw.nodes.map(summary), edges, multigraph: raw.multigraph, layoutId: raw.layout_id,
    dimensions: raw.layout_dims, snapshotId: raw.snapshot_id, communityColors: raw.communityColors });
}

function topology(edges) {
  const keys = edges.map(e => JSON.stringify([e.source, e.target, e.type]));
  return JSON.stringify(keys.sort());
}

// Host supplies immutable decoded assets and independently verified snapshot hashes.
// File, inline and live transports stay outside the neutral in-memory interface.
export function studioDataset({ id, modelId, label, revision, display }, bundle, proof = {}, retrieve) {
  check(text(id) && text(modelId) && text(revision));
  const { scene, graph, entities, reconciliation } = bundle;
  let joined;
  function members() {
    if (joined) return joined;
    const ids = index(graph?.nodes ?? scene?.nodes ?? []);
    if (scene && graph) {
      const visible = index(scene.nodes);
      check(visible.size === ids.size && [...visible.keys()].every(key => ids.has(key)));
    }
    joined = ids;
    return ids;
  }
  async function detail(key, signal) {
    active(signal);
    const node = members().get(key);
    if (!node) return null;
    const side = entities?.[key];
    if (side) check(side.id === key);
    const citations = await thread(bundle, node, side);
    active(signal);
    return { node, side, citations };
  }
  const dataset = {
    id, label, modelId, version: 1, revision, display,
    async scene(signal) {
      active(signal);
      return network(scene, index(scene?.nodes ?? []));
    },
    async graph(signal) {
      active(signal);
      const full = network(graph, members());
      if (full && scene) check(topology(full.edges) === topology((await dataset.scene(signal)).edges));
      return full;
    },
    async entity(key, signal) {
      const result = await detail(key, signal);
      if (!result) return null;
      const { node, side, citations } = result;
      const base = summary(node);
      return compact({ ...base, type: side?.type ?? base.type, communityId: side?.community?.toString() ?? base.communityId,
        communityName: side?.community_name ?? node.community_name, description: side?.description?.description ?? node.description,
        provisional: side?.description?.provisional, status: side?.description?.status,
        evidenceIds: citations.items.map(item => item.id) });
    },
    async citations(key, signal) {
      return (await detail(key, signal))?.citations ?? null;
    },
    async queue(offset, limit, signal) {
      active(signal);
      return candidatePage(reconciliation, revision, proof, members(), offset, limit);
    },
  };
  if (retrieve) dataset.search = async (question, signal) => {
    active(signal);
    const result = await answerView(question, await retrieve(question, signal), proof, key => dataset.citations(key, signal));
    active(signal);
    return result;
  };
  return dataset;
}
