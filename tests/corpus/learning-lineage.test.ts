import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { digestFor } from "../../src/corpus/identity.js";
import { countLearningSupport, LearningLineageRefusal, learningReceiptWithLineage, type LearningLineage } from "../../src/corpus/learning-lineage.js";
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
const independentManifest = digest("4");

function snapshot(overrides: Partial<LearningLineage> = {}): LearningLineage {
  const { producer, scope, purpose, policyDigest, trainingPurpose, split } = binding;
  return {
    context: { producer, scope, purpose, policyDigest, trainingPurpose, split },
    withdrawnRoots: new Set([withdrawnRoot]),
    rootEdges: new Map([[withdrawnRoot, { derivedRoots: [], manifests: affectedManifests }]]),
    manifestEdges: terminalManifests(),
    ...overrides,
  };
}

function terminalManifests(): Map<string, readonly string[]> {
  return new Map(affectedManifests.map((manifest: string) => [manifest, []]));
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
    manifestEdges: new Map([...terminalManifests(), [later, [earlier]], [earlier, [later, earlier]], [digest("3"), []]]),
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

  const independent = request({ roots: [independentRoot], dependentManifest: independentManifest });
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
    manifestEdges: new Map([...terminalManifests(), [affectedManifests[0], [downstream]], [downstream, []]]),
  });
  const inputs = [
    request({ roots: [derived], dependentManifest: independentManifest }),
    request({ roots: [independentRoot], baseDigest: downstream, dependentManifest: independentManifest }),
  ];
  for (const input of inputs) {
    const receiptBody = {
      ...input.body,
      kind: "receipt",
      requestDigest: input.bodyDigest,
      outcomeStatus: "observed",
      eligibility: "revoked",
      affectedManifests: [downstream, ...affectedManifests].sort(),
    };
    expect(learningReceiptWithLineage(validate, input, binding, time, lineage))
      .toEqual(validate("learning", "receipt", { domain, body: receiptBody, bodyDigest: digestFor(domain, receiptBody) }));
  }
  expect(countLearningSupport(validate, inputs.map((input) => ({ input, binding })), time, lineage)).toBe(0);
});

it("revokes a receipt when only its dependent manifest is reached downstream", () => {
  const downstream = digest("2");
  const lineage = snapshot({
    manifestEdges: new Map([...terminalManifests(), [affectedManifests[0], [downstream]], [downstream, []]]),
  });
  const input = request({ roots: [independentRoot], baseDigest: independentManifest, dependentManifest: downstream });
  const receiptBody = {
    ...input.body,
    kind: "receipt",
    requestDigest: input.bodyDigest,
    outcomeStatus: "observed",
    eligibility: "revoked",
    affectedManifests: [downstream, ...affectedManifests].sort(),
  };
  expect(learningReceiptWithLineage(validate, input, binding, time, lineage))
    .toEqual(validate("learning", "receipt", { domain, body: receiptBody, bodyDigest: digestFor(domain, receiptBody) }));
});

it("excludes support when only the dependent manifest is withdrawn", () => {
  const input = request({
    roots: [independentRoot],
    baseDigest: independentManifest,
    dependentManifest: affectedManifests[0],
  });
  const episodes = [{ input, binding }];
  expect(countLearningSupport(validate, episodes, time, snapshot({ withdrawnRoots: new Set() }))).toBe(1);
  expect(countLearningSupport(validate, episodes, time, snapshot())).toBe(0);
});

it("revokes a root whose injected lineage has no affected manifests", () => {
  const lineage = snapshot({ rootEdges: new Map([[withdrawnRoot, { derivedRoots: [], manifests: [] }]]) });
  expect(learningReceiptWithLineage(validate, observed.envelope, binding, time, lineage).envelope.body)
    .toMatchObject({ eligibility: "revoked", affectedManifests: [] });
  expect(countLearningSupport(validate, [{ input: observed.envelope, binding }], time, lineage)).toBe(0);
});

it.each(["withdrawn root", "derived root", "direct manifest", "downstream manifest"] as const)(
  "refuses a missing adjacency for a %s before issuing a receipt or counting support", (missing) => {
    const derived = digest("1");
    const direct = affectedManifests[0];
    const downstream = digest("2");
    const rootEdges = new Map([
      [withdrawnRoot, { derivedRoots: [derived], manifests: [] }],
      [derived, { derivedRoots: [], manifests: affectedManifests }],
    ]);
    const manifestEdges = terminalManifests();
    manifestEdges.set(direct, [downstream]);
    manifestEdges.set(downstream, []);
    const missingNode = {
      "withdrawn root": [rootEdges, withdrawnRoot, "root"],
      "derived root": [rootEdges, derived, "root"],
      "direct manifest": [manifestEdges, direct, "manifest"],
      "downstream manifest": [manifestEdges, downstream, "manifest"],
    } as const;
    const [edges, node, kind] = missingNode[missing];
    edges.delete(node);
    const lineage = snapshot({ rootEdges, manifestEdges });
    const refusal = expect.objectContaining({ code: "missing-adjacency", kind, digest: node });
    expect(() => learningReceiptWithLineage(validate, observed.envelope, binding, time, lineage)).toThrow(refusal);
    const input = request({ roots: [independentRoot] });
    expect(() => countLearningSupport(validate, [{ input, binding }], time, lineage)).toThrow(LearningLineageRefusal);
  },
);

it("rechecks current eligibility and counts repeated roots once across episodes", () => {
  const otherEpisode = "episode-2";
  const independent = request({ roots: [independentRoot], episodeId: otherEpisode, dependentManifest: independentManifest });
  const repeatEpisode = "episode-3";
  const repeated = request({ roots: [independentRoot], episodeId: repeatEpisode, dependentManifest: independentManifest });
  const withheld = request({ assignment: "withheld", roots: [`sha256:${"a".repeat(64)}`] });
  const censored = request({ outcome: null, roots: [digest("b")] });
  const independentEpisodes = [
    { input: independent, binding: { ...binding, episodeId: otherEpisode } },
    { input: repeated, binding: { ...binding, episodeId: repeatEpisode } },
  ];
  const episodes = [
    { input: observed.envelope, binding },
    ...independentEpisodes,
    { input: withheld, binding },
    { input: censored, binding },
  ];
  const withdrawnRoots = new Set<string>();
  const lineage = snapshot({ withdrawnRoots });
  expect(countLearningSupport(validate, independentEpisodes, time, lineage)).toBe(1);
  expect(countLearningSupport(validate, episodes, time, lineage)).toBe(2);
  withdrawnRoots.add(withdrawnRoot);
  expect(countLearningSupport(validate, episodes, time, lineage)).toBe(1);
  expect(countLearningSupport(validate, episodes, BigInt(expiresMs as string), lineage)).toBe(0);
});

it("checks request and episode authority before querying lineage", () => {
  const lineage = snapshot();
  const withdrawals = vi.spyOn(lineage.withdrawnRoots, Symbol.iterator);
  const lookup = vi.spyOn(lineage.rootEdges, "get");
  expect(() => learningReceiptWithLineage(validate, request({ roots: [withdrawnRoot, withdrawnRoot] }), binding, time, lineage))
    .toThrow(/schema/i);
  expect(() => learningReceiptWithLineage(validate, observed.envelope, { ...binding, scope: "foreign" }, time, lineage))
    .toThrow(/binding/i);
  expect(withdrawals).not.toHaveBeenCalled();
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

it.each([
  { changes: { assignment: "withheld" }, outcomeStatus: "observed" },
  { changes: { outcome: null }, outcomeStatus: "unknown" },
])("prioritizes revocation over $changes", ({ changes, outcomeStatus }) => {
  expect(learningReceiptWithLineage(validate, request(changes), binding, time, snapshot()).envelope.body)
    .toMatchObject({ eligibility: "revoked", outcomeStatus });
});

it.each([undefined, "bad-digest", digest("A")])("rejects a malformed withdrawn root %s", (root) => {
  const lineage = snapshot({ withdrawnRoots: new Set([root as string]) });
  expect(() => learningReceiptWithLineage(validate, observed.envelope, binding, time, lineage))
    .toThrow(/invalid learning lineage root digest/i);
});

it.each([
  { field: "derivedRoots", kind: "root" },
  { field: "manifests", kind: "manifest" },
])("rejects malformed $field in root adjacency", ({ field, kind }) => {
  for (const [value, problem] of [[undefined, "edges"], [["bad-digest"], "digest"]] as const) {
    const rootEdges = new Map([[withdrawnRoot, { derivedRoots: [], manifests: [], [field]: value }]]);
    expect(() => learningReceiptWithLineage(validate, observed.envelope, binding, time, snapshot({ rootEdges })))
      .toThrow(`Invalid learning lineage ${kind} ${problem}`);
  }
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
