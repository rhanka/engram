import { expect, test } from "vitest";
import { canonicalBytes } from "../../src/ontology-guardian/canonical-core.js";
import { encodeDreamHandoff, type DreamHandoffCapture } from "../../src/corpus/index.js";
import { sha256 } from "../../src/corpus/session-handoff-wire.js";
import type { WireEnvelope } from "../../src/corpus/wire.js";
import { fixture, l04, seal, sealAdmission, validate } from "./dream-handoff-fixture.js";

type Cycle = DreamHandoffCapture["cycles"][number];
type Receipt = Cycle["receipt"];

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
  ["too few cycles", (c: ReturnType<typeof fixture>) => c.cycles.splice(2), /all six/],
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
  expect(() => encodeDreamHandoff(capture)).toThrow(/missing admission receipt/);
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

test.each<string>(l04.learning.messages.observed.envelope.body.roots)("refuses L04 learning root %s under a fresh header", (root) => {
  const capture = fixture();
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

test.each(["derivedFromRoots", "openObligation"] as const)("requires raw graph %s", (field) => {
  const capture = fixture();
  Reflect.deleteProperty(capture.rawGraph[0]!, field);
  expect(() => encodeDreamHandoff(capture)).toThrow(field);
});
