import type { z } from "zod";
import { requireDream } from "./dream-handoff-learning.js";
import type { admission, cycle, evidence } from "./dream-handoff-shapes.js";
import { digestFor } from "./identity.js";

type Evidence = z.output<typeof evidence>;
type Cycle = z.output<typeof cycle>;
type Candidate = Cycle["candidateGroups"][number];
type Disposition = z.output<typeof admission>["decisions"][number];

interface DreamGraph {
  schema: "graphlm_dream_graph_v1";
  records: Evidence[];
  links: {
    linkId: string; fromAssertionId: string; toAssertionId: string; relation: string; scope: string; sourceRoots: string[];
  }[];
  abstractions: {
    patternId: string; factKey: string; scope: string; supportingRoots: string[]; exampleAssertionIds: string[];
  }[];
  appliedOperations: string[];
}

export function createDreamGraph(records: Evidence[]): DreamGraph {
  return { schema: "graphlm_dream_graph_v1", records: records.map((record) => ({ ...record })),
    links: [], abstractions: [], appliedOperations: [] };
}

export function dreamGraphDigest(graph: DreamGraph): string {
  return digestFor("graphlm/dream-graph/v1", graph);
}

export function withdrawalClosure(records: readonly Evidence[], roots: readonly string[]): ReadonlySet<string> {
  const closure = new Set(roots);
  for (const root of closure) {
    for (const record of records) {
      if (record.derivedFromRoots.includes(root)) closure.add(record.rootDigest);
    }
  }
  return closure;
}

// Replay the graph writes in GraphLM dream/cycle.rs, in receipt order.
export function applyDreamDecision(
  graph: DreamGraph, candidate: Candidate, decision: Disposition, nowMs: number, withdrawn: ReadonlySet<string>,
): void {
  const { operator, proposalId } = decision;
  const targetIds = candidate.targetAssertionIds;
  requireDream(targetIds?.length, "applied decision lacks graph target IDs");
  const roots = candidate.roots.filter((root) => !withdrawn.has(root)).sort();
  const find = (id: string | undefined) => graph.records.find((record) => record.assertionId === id);
  const eligible = (record: Evidence | undefined): record is Evidence =>
    record?.lifecycle === "accepted_current" && nowMs < record.expiresMs;
  const targets = targetIds.map(find);
  requireDream(roots.length > 0 &&
    targets.every(eligible) && targets.every((record) => !withdrawn.has(record.rootDigest)),
  "applied decision lacks eligible graph targets or roots");
  const first = targets[0]!;

  switch (operator) {
    case "merge": {
      requireDream(targets.every((record) => record.factKey === first.factKey), "merge targets disagree on fact key");
      const mergeId = `merged:${proposalId.replaceAll("/", "_")}:${first.factKey}`;
      if (!graph.appliedOperations.includes(mergeId)) graph.appliedOperations.push(mergeId);
      break;
    }
    case "abstract": {
      const supportingRoots = [...new Set(targets.map((record) => record.rootDigest))].sort();
      requireDream(supportingRoots.length >= 2, "abstract requires two independent roots");
      const patternId = `pattern:${proposalId}`;
      if (!graph.abstractions.some((pattern) => pattern.patternId === patternId)) {
        graph.abstractions.push({ patternId, factKey: first.factKey, scope: first.scope,
          supportingRoots, exampleAssertionIds: targetIds });
      }
      break;
    }
    case "link": {
      const endpoint = find(candidate.linkTargetId);
      requireDream(eligible(endpoint), "link lacks an eligible graph endpoint");
      const linkId = `link:${proposalId}`;
      if (!graph.links.some((link) => link.linkId === linkId)) {
        graph.links.push({ linkId, fromAssertionId: first.assertionId, toAssertionId: endpoint.assertionId,
          relation: "decision_constrains_step", scope: first.scope, sourceRoots: roots });
      }
      break;
    }
    case "supersede": {
      const predecessor = find(candidate.supersedePredecessorId);
      requireDream(predecessor && predecessor.rootDigest !== first.rootDigest, "supersede lacks a distinct predecessor");
      predecessor.lifecycle = "historical";
      break;
    }
    case "forget":
      requireDream(targets.every((record) => !record.openObligation), "forget target has an open obligation");
      for (const target of targets) target.lifecycle = "historical";
      break;
    case "skip":
      throw new Error("Dream handoff: skip cannot be applied");
  }
}
