import { readFileSync } from "node:fs";
import type { DreamHandoffCapture } from "../../src/corpus/index.js";
import { canonicalBytes } from "../../src/ontology-guardian/canonical-core.js";
import { digestFor } from "../../src/corpus/identity.js";
import { learningReceipt } from "../../src/corpus/learning.js";
import { learningReceiptWithLineage } from "../../src/corpus/learning-lineage.js";
import { sha256 } from "../../src/corpus/session-handoff-wire.js";
import { createWireValidator, type WireEnvelope } from "../../src/corpus/wire.js";

type CaptureCycle = DreamHandoffCapture["cycles"][number];
type Cycle = { -readonly [Key in keyof CaptureCycle]: CaptureCycle[Key] };
type Receipt = Cycle["receipt"];
const fixtureRoot = new URL("../fixtures/corpus/l04/", import.meta.url);
export const validate = createWireValidator((path) => readFileSync(new URL(path, fixtureRoot)));
export const l04 = JSON.parse(readFileSync(new URL("fixtures/memory/wire-vectors.json", fixtureRoot), "utf8"));
const learningDomain = "graphlm/learning-receipt/v1";
const admissionDomain = "graphlm/dream-admission/v1";
export const seal = (body: WireEnvelope["body"]): WireEnvelope => ({ domain: learningDomain, body, bodyDigest: digestFor(learningDomain, body) });
export function sealAdmission(r: Receipt): Receipt {
  return { ...r, receiptDigest: digestFor(admissionDomain, { ...r, receiptDigest: "" }) };
}

export function fixture(operator: Receipt["decisions"][number]["operator"] = "link", split: "train" | "test" = "train") {
  const nowMs = "1000";
  const withdrawn = sha256("w10 withdrawn");
  const independent = sha256("w10 independent");
  const roots = [withdrawn, independent];
  const dependentManifest = sha256("w10 dependent manifest");
  const scope = "repo/w10-fixture";
  const purpose = "fixture-replay";
  const header = { producer: "engram-w10-fixture", scope, purpose, policyDigest: sha256("w10 policy") };
  const features = { cutoff: "40", tokens: [1, 5, 13], selected: [sha256("w10 selected")] };
  const outcome = { cursor: "41", reference: sha256("w10 outcome") };
  const changed = { cursor: "42", reference: sha256("w10 changed outcome") };
  const context = { ...header, trainingPurpose: "dream-salience-replay", split };
  const binding = { ...context, episodeId: "w10-episode", features,
    outcomeCursors: new Map([[outcome.reference, outcome.cursor], [changed.reference, changed.cursor]]) };
  const lineage = {
    context, withdrawnRoots: new Set([withdrawn]),
    rootEdges: new Map([[withdrawn, { derivedRoots: [] as string[], manifests: [dependentManifest] }]]),
    manifestEdges: new Map([[dependentManifest, [] as string[]]]),
  };
  const body = {
    ...context, episodeId: binding.episodeId, schemaMajor: 1, kind: "request" as const, requiredFeatures: [],
    group: "w10-group", roots, assignment: "exposed", assignmentProbability: 0.75, baseDigest: sha256("w10 base"),
    featureCutoff: features.cutoff, featureDigest: sha256(canonicalBytes(features)), expiresMs: "2000",
    dependentManifest, outcome,
  };
  const observed = seal(body);
  const changedOutcome = seal({ ...body, outcome: changed });
  const missingOutcome = seal({ ...body, outcome: null });
  const withheld = seal({ ...body, assignment: "withheld" });
  const reply = (req: WireEnvelope, now = nowMs) => learningReceipt(validate, req, binding, BigInt(now)).envelope;
  const messages = {
    observed, changedOutcome, missingOutcome, withheld,
    observedReply: reply(observed), changedOutcomeReply: reply(changedOutcome),
    censoredReply: reply(missingOutcome), withheldReply: reply(withheld),
    revokedReply: learningReceiptWithLineage(validate, observed, binding, BigInt(nowMs), lineage).envelope,
    expiredReply: reply(observed, body.expiresMs),
  };

  const rawGraph = roots.map((rootDigest, i) => ({
    assertionId: `w10-assertion-${i}`, factKey: "w10-fact", rootDigest, derivedFromRoots: [] as string[],
    subject: `w10-subject-${i}`, predicate: "w10-predicate", object: "w10-object", scope, purpose,
    lifecycle: "accepted_current" as const, storedBytes: 32, expiresMs: 5000, openObligation: false,
    sourceRef: "repo/w10-fixture/source.md",
  }));
  const derived = sha256("w10 derived root");
  rawGraph.push(
    { ...rawGraph[0]!, assertionId: "w10-transitive", rootDigest: sha256("w10 transitive root"), derivedFromRoots: [derived] },
    { ...rawGraph[0]!, assertionId: "w10-derived", rootDigest: derived, derivedFromRoots: [withdrawn] },
  );
  const state = { schema: "graphlm_dream_graph_v1", records: rawGraph, links: [], abstractions: [], appliedOperations: [] };
  const graphDigest = (g: unknown) => digestFor("graphlm/dream-graph/v1", g);
  const linked = { ...state, links: [{
    linkId: "link:w10-proposal-0", fromAssertionId: rawGraph[0]!.assertionId, toAssertionId: rawGraph[1]!.assertionId,
    relation: "decision_constrains_step", scope, sourceRoots: roots.slice().sort(),
  }] };
  const allTargets = rawGraph.slice(0, 2).map((record) => record.assertionId);
  const consolidated = {
    link: linked,
    merge: { ...state, appliedOperations: ["merged:w10-proposal-0:w10-fact"] },
    abstract: { ...state, abstractions: [{ patternId: "pattern:w10-proposal-0", factKey: "w10-fact", scope,
      supportingRoots: roots.slice().sort(), exampleAssertionIds: allTargets }] },
    supersede: { ...state, records: rawGraph.map((record, i) => i === 1 ? { ...record, lifecycle: "historical" } : record) },
    forget: { ...state, records: rawGraph.map((record, i) => i === 0 ? { ...record, lifecycle: "historical" } : record) },
    skip: state,
  }[operator];
  const afterWithdrawal = { ...consolidated, records: consolidated.records.map((record) =>
    record.rootDigest === independent ? record : { ...record, lifecycle: "withdrawn" }) };
  const names = ["observedReply", "changedOutcomeReply", "censoredReply", "withheldReply", "revokedReply", "expiredReply"] as const;
  const cycles: Cycle[] = names.map((name, i) => {
    const b = messages[name].body;
    const cycleId = `w10-cycle-${i}`;
    const operationId = `w10-operation-${i}`;
    const applied = name === "observedReply";
    const rejected = name === "changedOutcomeReply";
    const revoked = name === "revokedReply";
    const graph = i >= 4 ? afterWithdrawal : consolidated;
    const input: Cycle["input"] = {
      cycleId, operationId, baseDigest: body.baseDigest, parentAdapterDigest: dependentManifest,
      nowMs: Number(name === "expiredReply" ? body.expiresMs : nowMs), budgetSlots: 1,
      withdrawnRoots: revoked ? [withdrawn] : [], revokedManifests: revoked ? [dependentManifest] : [],
      forceZeroChange: !applied, trajectories: [], candidateGroups: [{
        groupId: body.group, episodeId: body.episodeId, roots, split: body.split,
        assignmentOverride: b.assignment as "exposed" | "withheld", assignmentProbabilityOverride: body.assignmentProbability,
        expiresMs: Number(body.expiresMs), featureCutoff: Number(features.cutoff), prefixTokens: features.tokens,
        selectedRecords: features.selected, outcome: b.outcome as typeof outcome | null,
        eventKind: "procedure", addedStoredBytes: 32, actionScoreAllow: 1, actionScoreWithhold: 0,
        readCost: 0, recommendedOperator: operator, operatorActionScore: 1, skipActionScore: 0,
        targetAssertionIds: operator === "abstract" ? allTargets : [rawGraph[0]!.assertionId],
        linkTargetId: rawGraph[1]!.assertionId,
        ...(operator === "supersede" ? { supersedePredecessorId: rawGraph[1]!.assertionId } : {}),
      }],
    };
    // The injected admission port reports the actual disposition of this fixture operation.
    const canonical = operator === "merge" || operator === "abstract";
    const receipt = sealAdmission({
      schemaMajor: 1, cycleId, operationId, rawGraphDigest: graphDigest(applied ? state : graph),
      consolidatedGraphDigest: graphDigest(graph), zeroChange: !applied, unsupportedAdmissions: 0,
      privateInputsInTraining: 0, futureLabelExposures: 0, canonicalCaptureStage: applied && canonical ? "validate->capture-encrypted-pending->request-admission" : "none",
      ontologyPatchStage: applied && !canonical ? "propose->validate->dry-run->authorized-apply" : "none",
      proposalsSubmitted: Number(applied || rejected), appliedCount: Number(applied), rejectedCount: Number(rejected),
      adjudicationCount: 0, receiptDigest: "", decisions: applied || rejected ? [{
        groupId: body.group, proposalId: `w10-proposal-${i}`, operator, appliedToGraph: applied,
        independentRootsAdded: 0, decision: applied ? { verdict: "accept" } : { verdict: "reject", reason: "fixture policy refusal" },
      }] : [],
    });
    return { input, receipt, learningReplies: [name] };
  });
  return { messages, binding, nowMs, lineage, rawGraph, cycles };
}
