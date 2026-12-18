import { expect } from "vitest";
import { LinkedRefusal } from "../../src/retrieval/linked/refusal.js";

export function refusal(run: () => unknown, reason: string) {
  expect(run).toThrow(LinkedRefusal);
  expect(run).toThrow(expect.objectContaining({ code: "invalid_input", reason }));
}

export function hostile(key: string) {
  return JSON.parse(`{"${key}":true}`);
}

export const features = {
  label: 1, aliases: 0, type: 1, nativeId: null, neighbours: null,
};
const bin = { m: .8, u: .2 };
export const model = {
  kind: "entity" as const, prior: .2,
  weights: { label: bin, aliases: bin, type: bin, nativeId: bin, neighbours: bin },
};

export const calibrationPolicy = {
  floor: .25, support: .75, margin: .1, minFit: 4, minHoldout: 4,
  minBandCount: 1, maxBrier: .26, maxBandError: .5, holdoutFrom: 10, drift: false,
};

// Each group represents a disjoint set of incident identities, including both endpoints.
export const reviewed = [
  { group: "a", time: 1, score: 0, matched: false },
  { group: "b", time: 1, score: 1, matched: true },
  { group: "c", time: 1, score: 1, matched: false },
  { group: "d", time: 1, score: 2, matched: true },
  { group: "e", time: 10, score: 0, matched: false },
  { group: "f", time: 10, score: 1, matched: true },
  { group: "g", time: 10, score: 1, matched: false },
  { group: "h", time: 10, score: 2, matched: true },
];

export const proof = { proof: "model" as const, competitors: [], compatible: true, corroborated: true };
