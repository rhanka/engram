import { isDeepStrictEqual } from "node:util";
import { archiveAliases, archiveLinkAlignments, selectLinkAlignments } from "./archive-alignments.js";
import { ontologyPayload } from "./archive-ontology.js";
import { need, type ArchiveEvolution, type ArchivedOntology, type InventoryPin } from "./archive-types.js";
import { byId, byText, inventories, safeText, shape, snapshot } from "./archive-validation.js";
import { applyValidatedChanges } from "./evolution-apply.js";
import { diffStates } from "./evolution-diff.js";
import { verifyAndReplay } from "./evolution-graph.js";
import { canonicalizeHints } from "./evolution-hints.js";
import {
  canonicalizePins, canonicalizeReviewedState, canonicalizeState, evoShape, evoSnapshot, nodeDigest, stateHash,
} from "./evolution-state.js";
import { checkTopology } from "./evolution-topology.js";
import {
  EVOLUTION_SCHEMA, EvolutionRefusal, needEvo, type EvolutionArchiveContext, type EvolutionChange,
  type EvolutionEdge, type EvolutionGraph, type EvolutionGraphInput, type EvolutionHints,
  type EvolutionNode, type EvolutionReplayResult, type MaterializeStateInput, type ReviewedState,
} from "./evolution-types.js";
import { replayReview } from "./review.js";

export { nodeDigest, stateHash } from "./evolution-state.js";
export {
  EVOLUTION_SCHEMA, EvolutionRefusal,
  type ClassPatch, type EntityPatch, type EvolutionArchiveContext, type EvolutionChange,
  type EvolutionEdge, type EvolutionGraph, type EvolutionGraphInput, type EvolutionHints,
  type EvolutionNode, type EvolutionRefusalDetail, type EvolutionRefusalReason,
  type EvolutionReplayResult, type LinkPatch, type MaterializeStateInput, type PredicatePatch,
  type ReviewedState,
} from "./evolution-types.js";

export function materializeReviewedState(input: MaterializeStateInput): ReviewedState {
  shape(input, "id inventories ontology pairs log reviewed");
  const id = snapshot(input.id);
  need(safeText(id));
  const pins = inventories(snapshot(input.inventories));
  const pairs = snapshot(input.pairs);
  const review = replayReview(pairs, snapshot(input.log));
  need(isDeepStrictEqual(review, snapshot(input.reviewed)), "invalid_review_binding");
  const authorized = new Set(pins.map(p => p.source));
  const aliases = archiveAliases(
    review.aliases.map(g => g.filter(([s]) => authorized.has(s))).filter(g => g.length >= 2), pins,
  );
  const ontology = ontologyPayload(snapshot(input.ontology), pins, false);
  const linkAlignments = archiveLinkAlignments(selectLinkAlignments(review, pairs, authorized), pins);
  return { id, inventories: pins, decisionDigest: review.decisionDigest, ontology: { ...ontology, aliases, linkAlignments } };
}

export function diffReviewedStates(parent: ReviewedState, child: ReviewedState, hints?: EvolutionHints): EvolutionEdge {
  const p = canonicalizeReviewedState(parent), c = canonicalizeReviewedState(child);
  const cleanHints = hints === undefined ? undefined : evoSnapshot(hints, "invalid_lineage");
  const parentHash = stateHash(p.ontology), childHash = stateHash(c.ontology);
  const parentDigest = nodeDigest({ hash: parentHash, inventories: p.inventories, decisionDigest: p.decisionDigest });
  const childDigest = nodeDigest({ hash: childHash, inventories: c.inventories, decisionDigest: c.decisionDigest });
  const canonHints = canonicalizeHints(p.ontology, c.ontology, cleanHints);
  return {
    parent: p.id, child: c.id, parentHash, childHash, parentDigest, childDigest,
    changes: diffStates(p.ontology, c.ontology, canonHints),
    ...(canonHints ? { hints: canonHints } : {}),
  };
}

export function applyChangeSet(
  parent: ArchivedOntology, changes: readonly EvolutionChange[],
  childInventories: readonly InventoryPin[], parentInventories: readonly InventoryPin[] = childInventories,
): ArchivedOntology {
  const childPins = canonicalizePins(evoSnapshot(childInventories, "invalid_state"), "invalid_state");
  const parentPins = parentInventories === childInventories
    ? childPins : canonicalizePins(evoSnapshot(parentInventories, "invalid_state"), "invalid_state");
  const parentState = canonicalizeState(evoSnapshot(parent, "invalid_state"), parentPins, "invalid_state");
  const rawChanges = evoSnapshot(changes, "invalid_change");
  needEvo(Array.isArray(rawChanges), "invalid_change");
  return applyValidatedChanges(parentState, rawChanges, childPins);
}

export function buildEvolutionGraph(input: EvolutionGraphInput): EvolutionGraph {
  const value = evoSnapshot(input, "invalid_graph");
  evoShape(value, "root head states transitions checkpoints", "invalid_graph");
  needEvo(safeText(value.root) && safeText(value.head), "invalid_graph");
  needEvo(Array.isArray(value.states) && value.states.length > 0, "invalid_graph");
  const stateMap = new Map<string, ReviewedState>();
  const nodes: EvolutionNode[] = [];
  for (const raw of value.states) {
    const s = canonicalizeReviewedState(raw);
    needEvo(!stateMap.has(s.id), "invalid_graph");
    stateMap.set(s.id, s);
    nodes.push({ id: s.id, hash: stateHash(s.ontology), inventories: s.inventories, decisionDigest: s.decisionDigest });
  }
  nodes.sort(byId);

  let checkpoints: string[];
  if (value.checkpoints === undefined) checkpoints = [...new Set([value.root, value.head])].sort(byText);
  else {
    needEvo(Array.isArray(value.checkpoints), "invalid_graph");
    checkpoints = [...(value.checkpoints as string[])];
    for (const id of checkpoints) needEvo(safeText(id), "invalid_graph");
    needEvo(new Set(checkpoints).size === checkpoints.length, "invalid_graph");
    checkpoints.sort(byText);
  }
  needEvo(Array.isArray(value.transitions), "invalid_graph");
  const pairs: { parent: string; child: string; hints?: EvolutionHints }[] = [];
  const edgeKeys = new Set<string>();
  for (const row of value.transitions) {
    evoShape(row, "parent child hints", "invalid_graph");
    needEvo(safeText(row.parent) && safeText(row.child), "invalid_graph");
    const key = `${row.parent}\0${row.child}`;
    needEvo(!edgeKeys.has(key), "invalid_graph");
    edgeKeys.add(key);
    pairs.push({ parent: row.parent, child: row.child, hints: row.hints as EvolutionHints | undefined });
  }
  checkTopology(new Set(stateMap.keys()), value.root, value.head, checkpoints, pairs);
  const edges = pairs
    .map(({ parent, child, hints }) => diffReviewedStates(stateMap.get(parent)!, stateMap.get(child)!, hints))
    .sort((a, b) => byText(a.parent, b.parent) || byText(a.child, b.child));
  return {
    schema: EVOLUTION_SCHEMA, root: value.root, head: value.head,
    base: stateMap.get(value.root)!.ontology, checkpoints, nodes, edges,
  };
}

export const replayEvolutionGraph = (graph: EvolutionGraph): EvolutionReplayResult => verifyAndReplay(graph).replay;

export function archiveEvolution(comparisonId: string, graph: EvolutionGraph): ArchiveEvolution {
  const id = evoSnapshot(comparisonId, "invalid_graph");
  needEvo(safeText(id), "invalid_graph");
  const verified = verifyAndReplay(graph).graph;
  return { comparisonId: id, snapshots: verified.nodes.map(n => ({ id: n.id, digest: n.hash })), graph: verified };
}

export function verifyArchivedEvolution(
  rawGraph: unknown, snapshots: readonly { id: string; digest: string }[], ctx: EvolutionArchiveContext,
): EvolutionGraph {
  const { graph } = verifyAndReplay(rawGraph, ctx);
  const expected = graph.nodes.map(n => ({ id: n.id, digest: n.hash }));
  if (!isDeepStrictEqual(snapshots, expected)) {
    const snapMap = new Map(snapshots.map(s => [s.id, s.digest]));
    const nodeMap = new Map(expected.map(n => [n.id, n.digest]));
    const missing = [...nodeMap.keys()].filter(id => !snapMap.has(id)).sort(byText);
    const conflicts = [...snapMap.keys()].filter(id => snapMap.get(id) !== nodeMap.get(id)).sort(byText);
    throw new EvolutionRefusal("snapshot_mismatch", {
      ...(missing.length ? { missing } : {}), ...(conflicts.length ? { conflicts } : {}),
    });
  }
  return graph;
}
