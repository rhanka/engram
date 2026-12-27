import { readFileSync, writeFileSync } from "node:fs";
import { expect, test } from "vitest";
import { canonicalBytes } from "../../src/ontology-guardian/canonical-core.js";
import { encodeDreamHandoff } from "../../src/corpus/dream-handoff.js";
import { digestFor } from "../../src/corpus/identity.js";
import { learningReceipt } from "../../src/corpus/learning.js";
import { learningReceiptWithLineage } from "../../src/corpus/learning-lineage.js";
import { sha256 } from "../../src/corpus/session-handoff-wire.js";
import { createWireValidator, type WireEnvelope } from "../../src/corpus/wire.js";

type Capture = Parameters<typeof encodeDreamHandoff>[0];
type Cycle = Capture["cycles"][number];
type Receipt = Cycle["receipt"];
const fixtureRoot = new URL("../fixtures/corpus/l04/", import.meta.url);
const validate = createWireValidator((path) => readFileSync(new URL(path, fixtureRoot)));
const l04 = JSON.parse(readFileSync(new URL("fixtures/memory/wire-vectors.json", fixtureRoot), "utf8"));
const learningDomain = "graphlm/learning-receipt/v1";
const admissionDomain = "graphlm/dream-admission/v1";
const seal = (body: WireEnvelope["body"]): WireEnvelope => ({ domain: learningDomain, body, bodyDigest: digestFor(learningDomain, body) });
function sealAdmission(r: Receipt): Receipt {
  return { ...r, receiptDigest: digestFor(admissionDomain, { ...r, receiptDigest: "" }) };
}

function fixture() {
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
  const context = { ...header, trainingPurpose: "dream-salience-replay", split: "train" as const };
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
  const state = { schema: "graphlm_dream_graph_v1", records: rawGraph, links: [], abstractions: [], appliedOperations: [] };
  const graphDigest = (g: unknown) => digestFor("graphlm/dream-graph/v1", g);
  const linked = { ...state, links: [{
    linkId: "link:w10-proposal-0", fromAssertionId: rawGraph[0]!.assertionId, toAssertionId: rawGraph[1]!.assertionId,
    relation: "decision_constrains_step", scope, sourceRoots: roots.slice().sort(),
  }] };
  const afterWithdrawal = { ...linked, records: [{ ...rawGraph[0], lifecycle: "withdrawn" }, rawGraph[1]] };
  const names = ["observedReply", "changedOutcomeReply", "censoredReply", "withheldReply", "revokedReply", "expiredReply"] as const;
  const cycles: Cycle[] = names.map((name, i) => {
    const b = messages[name].body;
    const cycleId = `w10-cycle-${i}`;
    const operationId = `w10-operation-${i}`;
    const applied = name === "observedReply";
    const rejected = name === "changedOutcomeReply";
    const revoked = name === "revokedReply";
    const graph = i >= 4 ? afterWithdrawal : linked;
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
        readCost: 0, recommendedOperator: "link", operatorActionScore: 1, skipActionScore: 0,
        targetAssertionIds: [rawGraph[0]!.assertionId], linkTargetId: rawGraph[1]!.assertionId,
      }],
    };
    // The injected admission port reports the actual disposition of this fixture operation.
    const receipt = sealAdmission({
      schemaMajor: 1, cycleId, operationId, rawGraphDigest: graphDigest(applied ? state : graph),
      consolidatedGraphDigest: graphDigest(graph), zeroChange: !applied, unsupportedAdmissions: 0,
      privateInputsInTraining: 0, futureLabelExposures: 0, canonicalCaptureStage: "none",
      ontologyPatchStage: applied ? "propose->validate->dry-run->authorized-apply" : "none",
      proposalsSubmitted: Number(applied || rejected), appliedCount: Number(applied), rejectedCount: Number(rejected),
      adjudicationCount: 0, receiptDigest: "", decisions: applied || rejected ? [{
        groupId: body.group, proposalId: `w10-proposal-${i}`, operator: "link", appliedToGraph: applied,
        independentRootsAdded: 0, decision: applied ? { verdict: "accept" } : { verdict: "reject", reason: "fixture policy refusal" },
      }] : [],
    });
    return { input, receipt, learningReplies: [name] };
  });
  return { messages, binding, nowMs, lineage, rawGraph, cycles };
}

test("refuses a dream handoff without capture data", () => {
  expect(() => encodeDreamHandoff(undefined!)).toThrow(/capture/i);
});

test("encodes canonical fixture bytes and preserves applied, rejected and empty dispositions", () => {
  const capture = fixture();
  const { bytes, digest } = encodeDreamHandoff(capture);
  const wire = JSON.parse(bytes.toString());
  expect(wire).toMatchObject({
    schema: "graphlm_dream_learning_handoff_v1", producer: capture.binding.producer, provenance: "fixture",
    learning: { context: {
      independentRoot: capture.rawGraph[1]!.rootDigest, withdrawnRoot: capture.rawGraph[0]!.rootDigest,
      affectedManifests: [capture.messages.observed.body.dependentManifest],
    } },
  });
  expect(bytes.toString()).toBe(canonicalBytes(wire));
  expect(digest).toBe(sha256(bytes));
  expect(wire.cycles).toEqual(capture.cycles.map((c) => c.input));
  expect(wire.admissionReceiptDigests).toEqual(capture.cycles.map((c) => c.receipt.receiptDigest));
  expect(wire.admissionReceipts).toEqual(capture.cycles.map((c) => ({
    receipt: c.receipt, learningReceiptDigests: c.learningReplies.map((name) => capture.messages[name].bodyDigest),
  })));
  expect(wire.admissionReceipts[0].receipt).toMatchObject({ zeroChange: false, appliedCount: 1 });
  expect(wire.admissionReceipts[1].receipt).toMatchObject({ zeroChange: true, rejectedCount: 1 });
  expect(wire.admissionReceipts[2].receipt).toMatchObject({ zeroChange: true, decisions: [] });
  for (const entry of [
    wire.learning.messages.earlyOutcome, wire.learning.messages.invalidProbability, wire.learning.messages.repeatedRoots,
    ...Object.values(wire.negatives.learning) as { envelope: WireEnvelope }[],
  ]) expect(() => validate("learning", "request", entry.envelope)).toThrow();

  const path = process.env.W10_FIXTURE_PATH;
  if (path) writeFileSync(path, bytes);
});

test.each([
  ["producer", l04.learning.messages.observed.envelope.body.producer],
  ["scope", l04.learning.messages.observed.envelope.body.scope],
  ["policyDigest", l04.learning.messages.observed.envelope.body.policyDigest],
] as const)("refuses the published L04 %s on its own", (field, value) => {
  const capture = fixture();
  expect(() => encodeDreamHandoff({ ...capture, binding: { ...capture.binding, [field]: value } })).toThrow(/L04/);
});

const badRequest = [
  ["domain", { domain: "engram/wrong" }, /domain/],
  ["hash", { bodyDigest: sha256("wrong") }, /digest/],
] as const;
test.each(badRequest)("refuses a wrong learning %s", (_name, change, error) => {
  const capture = fixture();
  Object.assign(capture.messages.observed, change);
  expect(() => encodeDreamHandoff(capture)).toThrow(error);
});

test.each([
  ["unknown features", { requiredFeatures: ["future"] }],
  ["zero probability", { assignmentProbability: 0 }],
  ["repeated roots", { roots: [sha256("repeat"), sha256("repeat")] }],
  ["outcome at cutoff", { outcome: { cursor: "40", reference: sha256("early") } }],
  ["foreign outcome", { outcome: { cursor: "99", reference: sha256("foreign") } }],
  ["wrong features", { featureDigest: sha256("wrong features") }],
] as const)("refuses validly hashed learning input with %s", (_name, change) => {
  const capture = fixture();
  capture.messages.observed = seal({ ...capture.messages.observed.body, ...change });
  expect(() => encodeDreamHandoff(capture)).toThrow();
});

test("refuses a schema-valid receipt with a substituted outcome", () => {
  const capture = fixture();
  capture.messages.observedReply = seal({
    ...capture.messages.observedReply.body, outcome: capture.messages.changedOutcome.body.outcome,
  });
  expect(() => encodeDreamHandoff(capture)).toThrow(/observedReply/);
});

test.each([
  ["missing lineage adjacency", (c: ReturnType<typeof fixture>) => c.lineage.rootEdges.clear(), /missing learning lineage/i],
  ["withdrawal reaches independent root", (c: ReturnType<typeof fixture>) => {
    const edges = c.lineage.rootEdges.get(c.rawGraph[0]!.rootDigest)!;
    edges.derivedRoots.push(c.rawGraph[1]!.rootDigest);
    c.lineage.rootEdges.set(c.rawGraph[1]!.rootDigest, { derivedRoots: [], manifests: [] });
  }, /independent root/],
  ["empty graph", (c: ReturnType<typeof fixture>) => c.rawGraph.splice(0), /small|least/i],
  ["foreign graph scope", (c: ReturnType<typeof fixture>) => { c.rawGraph[0]!.scope = "elsewhere"; }, /scope and roots/],
  ["raw graph contradicts independent lineage", (c: ReturnType<typeof fixture>) => {
    c.rawGraph[1]!.derivedFromRoots.push(c.rawGraph[0]!.rootDigest);
  }, /raw graph withdrawal/],
  ["too few cycles", (c: ReturnType<typeof fixture>) => c.cycles.splice(2), /at least three/],
  ["missing receipt binding", (c: ReturnType<typeof fixture>) => c.cycles.pop(), /all six/],
] as const)("refuses %s", (_name, mutate, error) => {
  const capture = fixture();
  mutate(capture);
  expect(() => encodeDreamHandoff(capture)).toThrow(error);
});

test.each([
  ["operation substitution", 0, { operationId: "other" }, /operation mismatch/],
  ["wrong initial graph", 0, { rawGraphDigest: sha256("foreign graph") }, /continue the graph/],
  ["wrong change count", 0, { appliedCount: 0 }, /disposition/],
  ["unbound group", 0, { decisions: [{
    groupId: "other", proposalId: "proposal", operator: "link", appliedToGraph: true,
    independentRootsAdded: 0, decision: { verdict: "accept" },
  }] }, /unbound/],
  ["a forced zero-change cycle with a change", 2, { consolidatedGraphDigest: sha256("changed") }, /disposition/],
  ["incorrect audit stage", 0, { ontologyPatchStage: "none" }, /disposition/],
] satisfies [string, number, Partial<Receipt>, RegExp][])("rejects a re-sealed receipt with %s", (_name, index, change, error) => {
  const capture = fixture();
  const original = capture.cycles[index]!;
  capture.cycles[index] = { ...original, receipt: sealAdmission({ ...original.receipt, ...change }) };
  expect(() => encodeDreamHandoff(capture)).toThrow(error);
});

test("refuses a missing or copied zero-change receipt", () => {
  const capture = fixture();
  const original = capture.cycles[2]!;
  capture.cycles[2] = { ...original, receipt: undefined! };
  expect(() => encodeDreamHandoff(capture)).toThrow();
  capture.cycles[2] = { ...original, receipt: capture.cycles[3]!.receipt };
  expect(() => encodeDreamHandoff(capture)).toThrow(/operation mismatch/);
});

test("refuses changes to cycle inputs that break the learning binding", () => {
  const capture = fixture();
  const original = capture.cycles[0]!;
  const [group] = original.input.candidateGroups;
  capture.cycles[0] = { ...original, input: { ...original.input, candidateGroups: [{ ...group!, prefixTokens: [77] }] } };
  expect(() => encodeDreamHandoff(capture)).toThrow(/candidate/);
  capture.cycles[0] = { ...original, input: { ...original.input, nowMs: 1001 } };
  expect(() => encodeDreamHandoff(capture)).toThrow(/time or revocation/);
});

test("refuses a mismatched admission digest", () => {
  const capture = fixture();
  const original = capture.cycles[0]!;
  capture.cycles[0] = { ...original, receipt: { ...original.receipt, receiptDigest: sha256("wrong receipt") } };
  expect(() => encodeDreamHandoff(capture)).toThrow(/admission receipt digest/);
});

test.each(["unsupportedAdmissions", "privateInputsInTraining", "futureLabelExposures"] as const)(
  "refuses a re-sealed admission receipt that reports %s",
  (field) => {
    const capture = fixture();
    const original = capture.cycles[0]!;
    Object.assign(original.receipt, { [field]: 1 });
    capture.cycles[0] = { ...original, receipt: sealAdmission(original.receipt) };
    expect(() => encodeDreamHandoff(capture)).toThrow(field);
  },
);

test("refuses reuse of a published L04 learning root under a fresh header", () => {
  const capture = fixture();
  const [root] = l04.learning.messages.observed.envelope.body.roots;
  capture.messages.observed = seal({ ...capture.messages.observed.body, roots: [root, capture.rawGraph[1]!.rootDigest] });
  expect(() => encodeDreamHandoff(capture)).toThrow(/L04 learning root/);
});

test("refuses a resealed receipt that repeats a group under a different proposal ID", () => {
  const capture = fixture();
  const original = capture.cycles[0]!;
  const [decision] = original.receipt.decisions;
  const receipt = sealAdmission({
    ...original.receipt, proposalsSubmitted: 2, appliedCount: 2,
    decisions: [decision!, { ...decision!, proposalId: "another-proposal" }],
  });
  capture.cycles[0] = { ...original, receipt };
  expect(() => encodeDreamHandoff(capture)).toThrow(/duplicate/);
});

test("requires the changed-outcome scenario to change the outcome", () => {
  const capture = fixture();
  capture.messages.changedOutcome = capture.messages.observed;
  capture.messages.changedOutcomeReply = capture.messages.observedReply;
  expect(() => encodeDreamHandoff(capture)).toThrow(/outcome did not change/);
});
