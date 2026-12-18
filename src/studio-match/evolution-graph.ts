import { canonicalBytes } from "../ontology-guardian/canonical.js";
import type { ArchivedOntology } from "./archive-types.js";
import { byId, byText, digestText, safeText } from "./archive-validation.js";
import { applyValidatedChanges } from "./evolution-apply.js";
import { diffStates } from "./evolution-diff.js";
import { canonicalizeHints } from "./evolution-hints.js";
import {
  canonicalizePins, canonicalizeState, evoShape, evoSnapshot, nodeDigest, stateHash,
} from "./evolution-state.js";
import { checkTopology } from "./evolution-topology.js";
import {
  EVOLUTION_SCHEMA, EvolutionRefusal, needEvo, type EvolutionArchiveContext, type EvolutionChange,
  type EvolutionEdge, type EvolutionGraph, type EvolutionHints, type EvolutionNode, type EvolutionReplayResult,
} from "./evolution-types.js";

/**
 * Verifies and replays an evolution DAG. Intermediate node `decisionDigest` and `inventories`
 * are declared metadata bound by integrity via `nodeDigest({ hash, inventories, decisionDigest })`
 * into each incident edge's `parentDigest`/`childDigest`; only the head node is cross-checked
 * against the archive, and authenticity still comes only from the archive `expectedSha256` pin.
 * Lineage labels (rename/split/merge grouping) are builder-declared provenance carried by the
 * edge hints: verification checks they are consistent with the parent and child states, but a
 * different valid grouping of the same states is only excluded by the archive pin.
 */
export function verifyAndReplay(
  raw: unknown,
  archiveCtx?: EvolutionArchiveContext,
): { graph: EvolutionGraph; replay: EvolutionReplayResult } {
  const value = evoSnapshot(raw, "invalid_graph");
  evoShape(value, "schema root head base checkpoints nodes edges", "invalid_graph");
  needEvo(value.schema === EVOLUTION_SCHEMA, "unsupported_schema");
  needEvo(safeText(value.root) && safeText(value.head), "invalid_graph");

  needEvo(Array.isArray(value.nodes) && value.nodes.length > 0, "invalid_graph");
  const nodes: EvolutionNode[] = [];
  const nodeMap = new Map<string, EvolutionNode>();
  const nodeDigests = new Map<string, string>();
  for (const row of value.nodes) {
    evoShape(row, "id hash inventories decisionDigest", "invalid_graph");
    needEvo(safeText(row.id) && digestText(row.hash) && digestText(row.decisionDigest), "invalid_graph");
    needEvo(!nodeMap.has(row.id), "invalid_graph");
    const node: EvolutionNode = {
      id: row.id, hash: row.hash as string,
      inventories: canonicalizePins(row.inventories, "invalid_graph"),
      decisionDigest: row.decisionDigest as string,
    };
    nodeMap.set(node.id, node);
    nodeDigests.set(node.id, nodeDigest(node));
    nodes.push(node);
  }
  nodes.sort(byId);

  needEvo(Array.isArray(value.checkpoints), "invalid_graph");
  const checkpoints = value.checkpoints as string[];
  for (const id of checkpoints) needEvo(safeText(id), "invalid_graph");
  needEvo(new Set(checkpoints).size === checkpoints.length, "invalid_graph");
  const sortedCheckpoints = [...checkpoints].sort(byText);

  needEvo(Array.isArray(value.edges), "invalid_graph");
  const edges: EvolutionEdge[] = [];
  const edgeKeys = new Set<string>();
  for (const row of value.edges) {
    evoShape(row, "parent child parentHash childHash parentDigest childDigest changes hints", "invalid_graph");
    needEvo(safeText(row.parent) && safeText(row.child)
      && digestText(row.parentHash) && digestText(row.childHash)
      && digestText(row.parentDigest) && digestText(row.childDigest) && Array.isArray(row.changes), "invalid_graph");
    const key = `${row.parent}\0${row.child}`;
    needEvo(!edgeKeys.has(key), "invalid_graph");
    edgeKeys.add(key);
    edges.push({
      parent: row.parent, child: row.child,
      parentHash: row.parentHash as string, childHash: row.childHash as string,
      parentDigest: row.parentDigest as string, childDigest: row.childDigest as string,
      changes: row.changes as EvolutionChange[],
      ...(row.hints !== undefined ? { hints: row.hints as EvolutionHints } : {}),
    });
  }
  edges.sort((a, b) => byText(a.parent, b.parent) || byText(a.child, b.child));

  const order = checkTopology(new Set(nodeMap.keys()), value.root, value.head, sortedCheckpoints, edges);
  const rootNode = nodeMap.get(value.root)!;
  const base = canonicalizeState(value.base, rootNode.inventories, "invalid_state");
  const baseHash = stateHash(base);
  needEvo(baseHash === rootNode.hash, "wrong_parent_hash", { node: rootNode.id, expected: rootNode.hash, actual: baseHash });

  const outgoing = new Map<string, EvolutionEdge[]>(nodes.map(n => [n.id, []]));
  for (const e of edges) outgoing.get(e.parent)!.push(e);
  const states = new Map<string, ArchivedOntology>([[rootNode.id, base]]);

  for (const id of order) {
    const parentNode = nodeMap.get(id)!, parentState = states.get(id)!;
    const expectedParentDigest = nodeDigests.get(parentNode.id)!;
    for (const e of outgoing.get(id)!) {
      const childNode = nodeMap.get(e.child)!, expectedChildDigest = nodeDigests.get(childNode.id)!;
      needEvo(e.parentHash === parentNode.hash, "wrong_parent_hash", {
        edge: [e.parent, e.child], expected: parentNode.hash, actual: e.parentHash,
      });
      needEvo(e.childHash === childNode.hash, "wrong_child_hash", {
        edge: [e.parent, e.child], expected: childNode.hash, actual: e.childHash,
      });
      needEvo(e.parentDigest === expectedParentDigest, "node_digest_mismatch", {
        edge: [e.parent, e.child], node: parentNode.id, expected: expectedParentDigest, actual: e.parentDigest,
      });
      needEvo(e.childDigest === expectedChildDigest, "node_digest_mismatch", {
        edge: [e.parent, e.child], node: childNode.id, expected: expectedChildDigest, actual: e.childDigest,
      });
      let childState: ArchivedOntology;
      try {
        childState = applyValidatedChanges(parentState, e.changes, childNode.inventories);
      } catch (error) {
        if (error instanceof EvolutionRefusal && error.reason === "replay_mismatch") {
          throw new EvolutionRefusal("replay_mismatch", { edge: [e.parent, e.child] });
        }
        throw error;
      }
      const actual = stateHash(childState);
      needEvo(actual === e.childHash, "replay_mismatch", { edge: [e.parent, e.child], expected: e.childHash, actual });
      const canonHints = canonicalizeHints(parentState, childState, e.hints);
      if (e.hints !== undefined) {
        needEvo(canonHints !== undefined && canonicalBytes(e.hints) === canonicalBytes(canonHints),
          "change_set_mismatch", { edge: [e.parent, e.child] });
      }
      const recomputed = diffStates(parentState, childState, canonHints);
      needEvo(canonicalBytes(e.changes) === canonicalBytes(recomputed),
        "change_set_mismatch", { edge: [e.parent, e.child] });
      states.set(e.child, childState);
    }
  }

  const headNode = nodeMap.get(value.head)!;
  if (archiveCtx) {
    const expectedHash = stateHash(archiveCtx.ontology);
    needEvo(headNode.hash === expectedHash, "state_mismatch", {
      node: headNode.id, expected: expectedHash, actual: headNode.hash,
    });
    needEvo(headNode.decisionDigest === archiveCtx.decisionDigest
      && canonicalBytes(headNode.inventories) === canonicalBytes(archiveCtx.inventories),
      "state_mismatch", { node: headNode.id });
  }
  return {
    graph: {
      schema: EVOLUTION_SCHEMA, root: value.root, head: value.head, base,
      checkpoints: sortedCheckpoints, nodes, edges,
    },
    replay: { head: states.get(headNode.id)!, headHash: headNode.hash, states: Object.fromEntries(states) },
  };
}
