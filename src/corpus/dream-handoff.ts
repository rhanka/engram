import { z } from "zod";
import { canonicalBytes } from "../ontology-guardian/canonical-core.js";
import { applyDreamDecision, createDreamGraph, dreamGraphDigest, withdrawalClosure } from "./dream-handoff-graph.js";
import { checkDreamLearning, isPublishedLearningRoot, requireDream, type DreamLearningCapture, type DreamReply } from "./dream-handoff-learning.js";
import { admission, cycle, evidence } from "./dream-handoff-shapes.js";
import { digestFor } from "./identity.js";
import { same, sha256 } from "./session-handoff-wire.js";
import { createHandoffValidator, type HandoffSchemas } from "./wire.js";

export interface DreamHandoffCapture extends DreamLearningCapture {
  readonly rawGraph: readonly z.input<typeof evidence>[];
  readonly cycles: readonly {
    readonly input: z.input<typeof cycle>;
    readonly receipt: z.input<typeof admission>;
    readonly learningReplies: readonly DreamReply[];
  }[];
}

/** Encode an injected EVOL-15 capture for conformance. Its digest identifies fixture bytes. */
export function encodeDreamHandoff(capture: DreamHandoffCapture, schemas: HandoffSchemas) {
  requireDream(capture && Array.isArray(capture.cycles), "missing capture cycles");
  const { learning, negatives, ...header } = checkDreamLearning(capture, createHandoffValidator(schemas));
  const rawGraph = z.array(evidence).min(1).parse(capture.rawGraph);
  requireDream(rawGraph.every((r) => r.scope === header.scope && r.purpose === header.purpose) &&
    new Set(rawGraph.map((r) => r.assertionId)).size === rawGraph.length &&
    [learning.context.withdrawnRoot, learning.context.independentRoot].every((rootDigest) =>
      rawGraph.some((r) => r.rootDigest === rootDigest)), "raw graph does not bind the captured scope and roots");

  requireDream(rawGraph.every((r) => ![r.rootDigest, ...r.derivedFromRoots].some(isPublishedLearningRoot)),
    "published L04 learning root in raw graph");
  const withdrawn = withdrawalClosure(rawGraph, [learning.context.withdrawnRoot]);
  requireDream(!withdrawn.has(learning.context.independentRoot), "raw graph withdrawal reaches the independent root");

  const graph = createDreamGraph(rawGraph);
  const cycleIds = new Set<string>();
  const operationIds = new Set<string>();
  const bound = new Set<DreamReply>();
  let lastNow = 0;
  const captures = capture.cycles.map(({ input, receipt, learningReplies }) => {
    const c = cycle.parse(input);
    requireDream(receipt, "missing admission receipt");
    const r = admission.parse(receipt);
    requireDream(!cycleIds.has(c.cycleId) && !operationIds.has(c.operationId) && c.nowMs >= lastNow &&
      c.cycleId === r.cycleId && c.operationId === r.operationId, "receipt cycle or operation mismatch");
    cycleIds.add(c.cycleId);
    operationIds.add(c.operationId);
    lastNow = c.nowMs;
    requireDream(digestFor("graphlm/dream-admission/v1", { ...r, receiptDigest: "" }) === r.receiptDigest,
      "admission receipt digest mismatch");

    const groups = new Map<string, { name: DreamReply; candidate: z.output<typeof cycle>["candidateGroups"][number]; digest: string }>();
    requireDream(Array.isArray(learningReplies) && learningReplies.length === c.candidateGroups.length, "missing cycle learning replies");
    for (const [i, g] of c.candidateGroups.entries()) {
      const name: DreamReply = learningReplies[i]!;
      const reply = learning.messages[name]?.envelope;
      requireDream(reply?.body.kind === "receipt" && !groups.has(g.groupId), "unknown learning reply or duplicate group");
      const b = reply.body;
      requireDream(g.groupId === b.group && g.episodeId === b.episodeId && g.split === b.split &&
        g.assignmentOverride === b.assignment && g.assignmentProbabilityOverride === b.assignmentProbability &&
        String(g.expiresMs) === b.expiresMs && String(g.featureCutoff) === b.featureCutoff &&
        c.baseDigest === b.baseDigest && (c.parentAdapterDigest ?? c.baseDigest) === b.dependentManifest &&
        same(g.outcome, b.outcome) && same(g.roots, b.roots) && same(g.prefixTokens, learning.context.features.tokens) &&
        same(g.selectedRecords, learning.context.features.selected), "candidate does not match its learning receipt");
      requireDream(String(c.nowMs) === (name === "expiredReply" ? b.expiresMs : learning.context.nowMs) &&
        same(c.withdrawnRoots, name === "revokedReply" ? [learning.context.withdrawnRoot] : []) &&
        same(c.revokedManifests, name === "revokedReply" ? learning.context.affectedManifests : []),
      "cycle time or revocation does not match its learning receipt");
      groups.set(g.groupId, { name, candidate: g, digest: reply.bodyDigest });
      bound.add(name);
    }

    const applied = r.decisions.filter((d) => d.appliedToGraph);
    requireDream(r.decisions.every((d) => {
      const g = groups.get(d.groupId);
      return g && g.candidate.recommendedOperator === d.operator &&
        (d.appliedToGraph || d.independentRootsAdded === 0) && (d.decision.verdict === "accept"
        ? (g.name === "observedReply" || g.name === "changedOutcomeReply") && d.operator !== "skip" &&
          learning.messages[g.name].envelope.body.split === "train" : !d.appliedToGraph);
    }) && new Set(r.decisions.map((d) => d.proposalId)).size === r.decisions.length &&
      new Set(r.decisions.map((d) => d.groupId)).size === r.decisions.length, "unbound, duplicate or ineligible admission decision");
    requireDream(r.proposalsSubmitted === r.decisions.length && r.appliedCount === applied.length &&
      r.rejectedCount === r.decisions.filter((d) => d.decision.verdict === "reject").length &&
      r.adjudicationCount === r.decisions.filter((d) => d.decision.verdict === "adjudication_required").length &&
      r.zeroChange === (applied.length === 0) && r.zeroChange === (r.rawGraphDigest === r.consolidatedGraphDigest) &&
      (!c.forceZeroChange || r.zeroChange) &&
      (r.ontologyPatchStage !== "none") === applied.some((d) => ["link", "supersede", "forget"].includes(d.operator)) &&
      (r.canonicalCaptureStage !== "none") === applied.some((d) => ["merge", "abstract"].includes(d.operator)),
    "inconsistent admission disposition");
    // GraphLM captures the raw digest after applying this cycle's withdrawals.
    const cycleWithdrawal = withdrawalClosure(graph.records, c.withdrawnRoots);
    for (const record of graph.records) {
      if (cycleWithdrawal.has(record.rootDigest)) record.lifecycle = "withdrawn";
    }
    requireDream(r.rawGraphDigest === dreamGraphDigest(graph), "admission receipt does not continue the graph");
    for (const decision of applied) {
      applyDreamDecision(graph, groups.get(decision.groupId)!.candidate, decision, c.nowMs, cycleWithdrawal);
    }
    requireDream(r.consolidatedGraphDigest === dreamGraphDigest(graph), "admission receipt consolidated graph mismatch");
    return { input: c, receipt: r, learningReceiptDigests: [...groups.values()].map((g) => g.digest) };
  });
  requireDream(bound.size === 6 && captures.some(({ receipt }) => receipt.zeroChange),
    "requires all six learning replies and a zero-change receipt");

  const admissionReceiptDigests = captures.map(({ receipt }) => receipt.receiptDigest);
  const bytes = Buffer.from(canonicalBytes({
    schema: "graphlm_dream_learning_handoff_v1", ...header, provenance: "fixture", learning, negatives, rawGraph,
    cycles: captures.map(({ input }) => input),
    admissionReceipts: captures.map(({ receipt, learningReceiptDigests }) => ({ receipt, learningReceiptDigests })),
    admissionReceiptDigests,
  }));
  return { bytes, digest: sha256(bytes) };
}
