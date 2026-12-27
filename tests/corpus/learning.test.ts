import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { learningReceipt, type LearningBinding } from "../../src/corpus/learning.js";
import { createWireValidator, type CheckedWire, type WireEnvelope } from "../../src/corpus/wire.js";

const asset = (path: string) => readFileSync(new URL(`../fixtures/corpus/l04/${path}`, import.meta.url));
const vectors = JSON.parse(asset("fixtures/memory/wire-vectors.json").toString("utf8"));
const messages: Record<string, CheckedWire> = vectors.learning.messages;
const { observed, changedOutcome, missingOutcome, withheld, earlyOutcome, repeatedRoots, invalidProbability } = vectors.learning.messages;
const { features, nowMs } = vectors.learning.context;
const validate = createWireValidator(asset);
const { producer, scope, purpose, policyDigest, trainingPurpose, split, episodeId, expiresMs } = observed.envelope.body;
const binding: LearningBinding = {
  producer, scope, purpose, policyDigest, trainingPurpose, split, episodeId, features,
  outcomeCursors: new Map([observed, changedOutcome].map(({ envelope }) => {
    const { reference, cursor } = envelope.body.outcome;
    return [reference, cursor];
  })),
};

function request(changes: Record<string, unknown>): WireEnvelope {
  const { domain } = observed.envelope;
  const body = { ...observed.envelope.body, ...changes };
  const keys = new Set<string>();
  JSON.stringify(body, (key, value: unknown) => { keys.add(key); return value; });
  const preimage = JSON.stringify(body, [...keys].sort());
  const bodyDigest = "sha256:" + createHash("sha256").update(domain).update("\0").update(preimage).digest("hex");
  return { domain, body, bodyDigest };
}

function run(input: unknown, time = BigInt(nowMs), authority = binding) {
  return learningReceipt(validate, input, authority, time);
}

it.each([
  ["observed", "observedReply"],
  ["changedOutcome", "changedOutcomeReply"],
  ["missingOutcome", "censoredReply"],
  ["withheld", "withheldReply"],
])("matches the pinned %s receipt and canonical preimage", (input, reply) => {
  expect(run(messages[input]!.envelope)).toEqual(messages[reply]);
});

it.each([0, -0.01, 1.01, NaN, Infinity])("refuses probability %s", (assignmentProbability) => {
  const input = Number.isFinite(assignmentProbability)
    ? request({ assignmentProbability })
    : { ...observed.envelope, body: { ...observed.envelope.body, assignmentProbability } };
  expect(() => run(input)).toThrow(/schema|JSON values/i);
});

it.each([Number.MIN_VALUE, 1])("accepts probability %s", (assignmentProbability) => {
  expect(run(request({ assignmentProbability })).envelope.body).toMatchObject({ assignmentProbability, eligibility: "eligible" });
});

it("refuses the pinned invalid probability, repeated roots and outcome at the cutoff", () => {
  expect(() => run(invalidProbability.envelope)).toThrow(/schema/i);
  expect(() => run(repeatedRoots.envelope)).toThrow(/schema/i);
  expect(() => run(earlyOutcome.envelope)).toThrow(/cutoff/i);
  expect(() => run(request({ outcome: { ...observed.envelope.body.outcome, cursor: "39" } }))).toThrow(/cutoff/i);
});

it("expires at the inclusive boundary before withholding or censoring", () => {
  const expiry = BigInt(expiresMs);
  expect(run(observed.envelope, expiry - 1n).envelope.body.eligibility).toBe("eligible");
  expect(run(observed.envelope, expiry)).toEqual(messages.expiredReply);
  expect(run(withheld.envelope, expiry).envelope.body.eligibility).toBe("expired");
  expect(run(missingOutcome.envelope, expiry + 1n).envelope.body).toMatchObject({
    eligibility: "expired", outcomeStatus: "unknown",
  });
  expect(run(request({ assignment: "withheld", outcome: null })).envelope.body).toMatchObject({
    eligibility: "withheld", outcomeStatus: "unknown",
  });
});

it("keeps the verified feature digest fixed when the later outcome changes", () => {
  const first = run(observed.envelope).envelope.body;
  const second = run(changedOutcome.envelope).envelope.body;
  expect(second.requestDigest).not.toBe(first.requestDigest);
  expect(second.featureDigest).toBe(first.featureDigest);
  expect(() => run(request({ featureDigest: `sha256:${"0".repeat(64)}` }))).toThrow(/feature digest/i);
  expect(() => run(request({ featureCutoff: "39" }))).toThrow(/feature cutoff/i);
  expect(() => run(observed.envelope, BigInt(nowMs), {
    ...binding, features: { ...binding.features, tokens: [999] },
  })).toThrow(/feature digest/i);
});

it.each([
  ["producer", "other-producer"], ["scope", "other-scope"], ["purpose", "other-purpose"],
  ["policyDigest", `sha256:${"0".repeat(64)}`], ["trainingPurpose", "other-training"],
  ["split", "test"], ["episodeId", "other-episode"],
])("refuses a request with a foreign %s", (field, value) => {
  expect(() => run(request({ [field]: value }))).toThrow(/binding/i);
});

it("refuses a later outcome absent from the bound episode or at a different cursor", () => {
  const outcome = observed.envelope.body.outcome;
  expect(() => run(request({ outcome: { ...outcome, reference: `sha256:${"0".repeat(64)}` } }))).toThrow(/outcome.*episode/i);
  expect(() => run(request({ outcome: { ...outcome, cursor: "50" } }))).toThrow(/outcome.*episode/i);
});
