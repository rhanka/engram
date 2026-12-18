import { canonicalBytes } from "../ontology-guardian/canonical.js";
import type { ArchivedOntology } from "./archive-types.js";
import { byId, byText, digestText, safeText } from "./archive-validation.js";
import { applyValidatedChanges } from "./evolution-apply.js";
import {
  canonicalizePins, canonicalizeState, evoShape, evoSnapshot, sortChanges, stateHash,
} from "./evolution-state.js";
import { checkTopology } from "./evolution-topology.js";
import {
  EVOLUTION_SCHEMA, EvolutionRefusal, needEvo, type EvolutionArchiveContext, type EvolutionChange,
  type EvolutionEdge, type EvolutionGraph, type EvolutionNode, type EvolutionReplayResult,
} from "./evolution-types.js";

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
    evoShape(row, "parent child parentHash childHash changes", "invalid_graph");
    needEvo(safeText(row.parent) && safeText(row.child)
      && digestText(row.parentHash) && digestText(row.childHash) && Array.isArray(row.changes), "invalid_graph");
    const key = `${row.parent}\0${row.child}`;
    needEvo(!edgeKeys.has(key), "invalid_graph");
    edgeKeys.add(key);
    edges.push({
      parent: row.parent, child: row.child,
      parentHash: row.parentHash as string, childHash: row.childHash as string,
      changes: row.changes as EvolutionChange[],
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
    for (const e of outgoing.get(id)!) {
      const childNode = nodeMap.get(e.child)!;
      needEvo(e.parentHash === parentNode.hash, "wrong_parent_hash", {
        edge: [e.parent, e.child], expected: parentNode.hash, actual: e.parentHash,
      });
      needEvo(e.childHash === childNode.hash, "wrong_child_hash", {
        edge: [e.parent, e.child], expected: childNode.hash, actual: e.childHash,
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
  const canonicalEdges = edges.map(e => ({ ...e, changes: sortChanges(e.changes) }));
  return {
    graph: {
      schema: EVOLUTION_SCHEMA, root: value.root, head: value.head, base,
      checkpoints: sortedCheckpoints, nodes, edges: canonicalEdges,
    },
    replay: { head: states.get(headNode.id)!, headHash: headNode.hash, states: Object.fromEntries(states) },
  };
}
