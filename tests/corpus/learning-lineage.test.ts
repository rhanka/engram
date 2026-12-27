import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { digestFor } from "../../src/corpus/identity.js";
import { countLearningSupport, learningReceiptWithLineage } from "../../src/corpus/learning-lineage.js";
import type { LearningBinding } from "../../src/corpus/learning.js";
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

it("matches the pinned revoked receipt even at expiry", () => {
  const lineage = new Map<string, readonly string[]>([[withdrawnRoot, affectedManifests]]);
  expect(learningReceiptWithLineage(validate, observed.envelope, binding, BigInt(expiresMs as string), lineage))
    .toEqual(learning.messages.revokedReply);
});

it("reports each affected manifest once in digest order and preserves independent roots", () => {
  const earlier = `sha256:${"0".repeat(64)}`;
  const later = `sha256:${"f".repeat(64)}`;
  const lineage = new Map<string, readonly string[]>([
    [withdrawnRoot, [later, ...affectedManifests, earlier, later]],
    [earlier, [later, earlier]],
  ]);
  const mixed = request({ roots: [withdrawnRoot, earlier, independentRoot] });
  expect(learningReceiptWithLineage(validate, mixed, binding, time, lineage).envelope.body)
    .toMatchObject({ eligibility: "revoked", affectedManifests: [earlier, ...affectedManifests, later] });

  const independent = request({ roots: [independentRoot] });
  expect(learningReceiptWithLineage(validate, independent, binding, time, lineage).envelope.body)
    .toMatchObject({ eligibility: "eligible", affectedManifests: [] });
});

it("revokes a root whose injected lineage has no affected manifests", () => {
  const lineage = new Map<string, readonly string[]>([[withdrawnRoot, []]]);
  expect(learningReceiptWithLineage(validate, observed.envelope, binding, time, lineage).envelope.body)
    .toMatchObject({ eligibility: "revoked", affectedManifests: [] });
});

it("rechecks current eligibility and counts repeated roots once across episodes", () => {
  const otherEpisode = "episode-2";
  const independent = request({ roots: [independentRoot], episodeId: otherEpisode });
  const withheld = request({ assignment: "withheld", roots: [`sha256:${"a".repeat(64)}`] });
  const episodes = [
    { input: observed.envelope, binding },
    { input: independent, binding: { ...binding, episodeId: otherEpisode } },
    { input: withheld, binding },
  ];
  const lineage = new Map<string, readonly string[]>();
  expect(countLearningSupport(validate, episodes, time, lineage)).toBe(2);
  lineage.set(withdrawnRoot, affectedManifests);
  expect(countLearningSupport(validate, episodes, time, lineage)).toBe(1);
  expect(countLearningSupport(validate, episodes, BigInt(expiresMs as string), lineage)).toBe(0);
});

it("checks request and episode authority before querying lineage", () => {
  const lineage = new Map<string, readonly string[]>();
  const lookup = vi.spyOn(lineage, "get");
  expect(() => learningReceiptWithLineage(validate, request({ roots: [withdrawnRoot, withdrawnRoot] }), binding, time, lineage))
    .toThrow(/schema/i);
  expect(() => learningReceiptWithLineage(validate, observed.envelope, { ...binding, scope: "foreign" }, time, lineage))
    .toThrow(/binding/i);
  expect(lookup).not.toHaveBeenCalled();
});
