import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { digestFor } from "../../src/corpus/identity.js";
import { countLearningSupport, learningReceiptWithLineage, type LearningLineage } from "../../src/corpus/learning-lineage.js";
import { learningReceipt, type LearningBinding } from "../../src/corpus/learning.js";
import { createWireValidator, type CheckedWire } from "../../src/corpus/wire.js";

const asset = (path: string) => readFileSync(new URL(`../fixtures/corpus/l04/${path}`, import.meta.url));
const { learning } = JSON.parse(asset("fixtures/memory/wire-vectors.json").toString("utf8"));
const observed: CheckedWire = learning.messages.observed;
const { features, nowMs, withdrawnRoot, independentRoot, affectedManifests } = learning.context;
const validate = createWireValidator(asset);
const { domain, body } = observed.envelope;
const { producer, scope, purpose, policyDigest, trainingPurpose, split, episodeId, expiresMs } = body;
const outcome = body.outcome as { reference: string; cursor: string };
const binding = {
  producer, scope, purpose, policyDigest, trainingPurpose, split, episodeId, features,
  outcomeCursors: new Map([[outcome.reference, outcome.cursor]]),
} as LearningBinding;
const time = BigInt(nowMs);

function request(changes: Record<string, unknown>) {
  const revised = { ...body, ...changes };
  return { domain, body: revised, bodyDigest: digestFor(domain, revised) };
}

const digest = (hex: string) => `sha256:${hex.repeat(64)}`;

function snapshot(overrides: Partial<LearningLineage> = {}): LearningLineage {
  const { producer, scope, purpose, policyDigest, trainingPurpose, split } = binding;
  return {
    context: { producer, scope, purpose, policyDigest, trainingPurpose, split },
    withdrawnRoots: new Set([withdrawnRoot]),
    rootEdges: new Map([[withdrawnRoot, { derivedRoots: [], manifests: affectedManifests }]]),
    manifestEdges: new Map(),
    ...overrides,
  };
}

it("matches the pinned revoked receipt even at expiry", () => {
  const lineage = snapshot();
  expect(learningReceiptWithLineage(validate, observed.envelope, binding, BigInt(expiresMs as string), lineage))
    .toEqual(learning.messages.revokedReply);
});

it("reports each affected manifest once in digest order and preserves independent roots", () => {
  const earlier = digest("0");
  const later = digest("f");
  const derived = digest("1");
  const unrelatedRoot = digest("2");
  const lineage = snapshot({
    withdrawnRoots: new Set([withdrawnRoot, unrelatedRoot]),
    rootEdges: new Map([
      [withdrawnRoot, { derivedRoots: [derived], manifests: [later, ...affectedManifests, later] }],
      [derived, { derivedRoots: [withdrawnRoot], manifests: [] }],
      [unrelatedRoot, { derivedRoots: [], manifests: [digest("3")] }],
    ]),
    manifestEdges: new Map([[later, [earlier]], [earlier, [later, earlier]]]),
  });
  const mixed = request({ roots: [withdrawnRoot, derived, independentRoot] });
  const receiptBody = {
    ...mixed.body,
    kind: "receipt",
    requestDigest: mixed.bodyDigest,
    outcomeStatus: "observed",
    eligibility: "revoked",
    affectedManifests: [earlier, ...affectedManifests, later],
  };
  const envelope = { domain, body: receiptBody, bodyDigest: digestFor(domain, receiptBody) };
  expect(learningReceiptWithLineage(validate, mixed, binding, time, lineage))
    .toEqual(validate("learning", "receipt", envelope));

  const independent = request({ roots: [independentRoot] });
  const independentReceipt = learningReceiptWithLineage(validate, independent, binding, time, lineage);
  expect(independentReceipt.envelope.body).toMatchObject({ eligibility: "eligible", affectedManifests: [] });
  expect(independentReceipt).toEqual(learningReceipt(validate, independent, binding, time));
});

it("revokes episodes using only a derived root or a downstream base manifest", () => {
  const derived = digest("1");
  const downstream = digest("2");
  const lineage = snapshot({
    rootEdges: new Map([
      [withdrawnRoot, { derivedRoots: [derived], manifests: [] }],
      [derived, { derivedRoots: [], manifests: affectedManifests }],
    ]),
    manifestEdges: new Map([[affectedManifests[0], [downstream]]]),
  });
  const inputs = [request({ roots: [derived] }), request({ roots: [independentRoot], baseDigest: downstream })];
  for (const input of inputs) {
    expect(learningReceiptWithLineage(validate, input, binding, time, lineage).envelope.body)
      .toMatchObject({ eligibility: "revoked", affectedManifests: [downstream, ...affectedManifests].sort() });
  }
  expect(countLearningSupport(validate, inputs.map((input) => ({ input, binding })), time, lineage)).toBe(0);
});

it("revokes a root whose injected lineage has no affected manifests", () => {
  const lineage = snapshot({ rootEdges: new Map([[withdrawnRoot, { derivedRoots: [], manifests: [] }]]) });
  expect(learningReceiptWithLineage(validate, observed.envelope, binding, time, lineage).envelope.body)
    .toMatchObject({ eligibility: "revoked", affectedManifests: [] });
  expect(countLearningSupport(validate, [{ input: observed.envelope, binding }], time, lineage)).toBe(0);
});

it("rechecks current eligibility and counts repeated roots once across episodes", () => {
  const otherEpisode = "episode-2";
  const independent = request({ roots: [independentRoot], episodeId: otherEpisode });
  const withheld = request({ assignment: "withheld", roots: [`sha256:${"a".repeat(64)}`] });
  const censored = request({ outcome: null, roots: [digest("b")] });
  const episodes = [
    { input: observed.envelope, binding },
    { input: independent, binding: { ...binding, episodeId: otherEpisode } },
    { input: withheld, binding },
    { input: censored, binding },
  ];
  const withdrawnRoots = new Set<string>();
  const lineage = snapshot({ withdrawnRoots });
  expect(countLearningSupport(validate, episodes, time, lineage)).toBe(2);
  withdrawnRoots.add(withdrawnRoot);
  expect(countLearningSupport(validate, episodes, time, lineage)).toBe(1);
  expect(countLearningSupport(validate, episodes, BigInt(expiresMs as string), lineage)).toBe(0);
});

it("checks request and episode authority before querying lineage", () => {
  const lineage = snapshot();
  const lookup = vi.spyOn(lineage.rootEdges, "get");
  expect(() => learningReceiptWithLineage(validate, request({ roots: [withdrawnRoot, withdrawnRoot] }), binding, time, lineage))
    .toThrow(/schema/i);
  expect(() => learningReceiptWithLineage(validate, observed.envelope, { ...binding, scope: "foreign" }, time, lineage))
    .toThrow(/binding/i);
  expect(lookup).not.toHaveBeenCalled();
});

it.each([
  ["producer", "foreign-producer"],
  ["scope", "foreign-scope"],
  ["purpose", "foreign-purpose"],
  ["policyDigest", digest("e")],
  ["trainingPurpose", "foreign-training-purpose"],
  ["split", split === "test" ? "train" : "test"],
] as const)("rejects mismatched %s before reading withdrawals or pooling support", (field, value) => {
  const lineage = snapshot();
  const foreignBinding = { ...binding, [field]: value };
  const foreign = request({ [field]: value });
  const withdrawals = vi.spyOn(lineage.withdrawnRoots, Symbol.iterator);
  const lookup = vi.spyOn(lineage.rootEdges, "get");
  expect(() => learningReceiptWithLineage(validate, foreign, foreignBinding, time, lineage))
    .toThrow(`Learning lineage context mismatch for ${field}`);
  expect(withdrawals).not.toHaveBeenCalled();
  expect(lookup).not.toHaveBeenCalled();
  expect(() => countLearningSupport(validate, [
    { input: request({ roots: [independentRoot] }), binding },
    { input: foreign, binding: foreignBinding },
  ], time, lineage)).toThrow(`Learning lineage context mismatch for ${field}`);
});

it.each([{ assignment: "withheld" }, { outcome: null }])("prioritizes revocation over %j", (changes) => {
  expect(learningReceiptWithLineage(validate, request(changes), binding, time, snapshot()).envelope.body.eligibility)
    .toBe("revoked");
});

it.each([{ edges: undefined }, { edges: ["bad-digest"] }, { edges: [digest("A")] }])(
  "rejects malformed manifest edges $edges", ({ edges }) => {
    const manifestEdges = new Map([[affectedManifests[0], edges as readonly string[]]]);
    expect(() => learningReceiptWithLineage(validate, observed.envelope, binding, time, snapshot({ manifestEdges })))
      .toThrow(/lineage.*manifest/i);
  },
);

it("rejects an explicitly undefined root entry", () => {
  const rootEdges = new Map([[withdrawnRoot, undefined]]) as unknown as LearningLineage["rootEdges"];
  expect(() => learningReceiptWithLineage(validate, observed.envelope, binding, time, snapshot({ rootEdges })))
    .toThrow(/lineage.*root/i);
});
