// EM-M2b1/EM-M2b1F (SPEC section 8 interval rule; brief section 5): the v6 seed
// rule, the mulberry32 stream and the seeded stratified duplicate-group cluster
// bootstrap with 10000 resamples. Split from ./intervals.js to hold the counted
// ceiling. Pure: no clock, no random source.
import { createHash } from "node:crypto";
import type { BenchInterval } from "../bench-dossier/results-types.js";
import { assertClustersNested } from "./intervals-kg.js";
import type { DesignCluster, DesignStratum } from "./intervals-kg.js";

export interface BootstrapSeedInput {
  readonly cardDigest: string;
  readonly datasetManifestDigest: string;
  readonly runDigest: string;
  readonly stratumId: string;
}
export const BOOTSTRAP_RESAMPLES = 10_000;
const TAIL_95 = 0.025;
const UPPER_95 = 0.975;

const fail = (msg: string): never => {
  throw new RangeError(`INVALID_UNIT: ${msg}`);
};

// v6 seed rule: sha256("engram.eval.bootstrap/v1:" + cardDigest + ":" +
// datasetManifestDigest + ":" + runDigest + ":" + stratumId), hex encoded.
export function bootstrapSeedHex(seed: BootstrapSeedInput): string {
  const cardDigest = seed?.cardDigest;
  const datasetManifestDigest = seed?.datasetManifestDigest;
  const runDigest = seed?.runDigest;
  const stratumId = seed?.stratumId;
  const fields = [
    cardDigest,
    datasetManifestDigest,
    runDigest,
    stratumId,
  ];
  if (fields.some((value) => typeof value !== "string" || value.trim() === "")) {
    fail("seed fields must be non-empty strings");
  }
  return createHash("sha256")
    .update("engram.eval.bootstrap/v1:" + fields.join(":"), "utf8")
    .digest("hex");
}

// mulberry32: 32-bit state from the first 8 seed hex chars. Math.imul and >>>
// make the stream bit-identical in every JS engine; no clock either.
export function mulberry32(seedHexValue: string): () => number {
  let state = parseInt(seedHexValue.slice(0, 8), 16) >>> 0;
  return () => {
    state = (state + 0x6D2B79F5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Percentile bootstrap over whole duplicate groups, stratified: each stratum owns a
// stream (seed rule with its own stratum id, canonical order) and redraws its C_h
// clusters with replacement; a draw is floor(u * C_h). Bounds are ranks
// floor(0.025*B) and ceil(0.975*B) - 1 of the sorted replicates.
export function bootstrapInterval(
  strata: readonly DesignStratum[],
  seed: BootstrapSeedInput,
): BenchInterval {
  assertClustersNested(strata);
  const streams = strata.map((stratum) => {
    const next = mulberry32(bootstrapSeedHex({
      ...seed,
      stratumId: stratum.stratumId,
    }));
    return {
      clusters: stratum.clusters,
      next,
    };
  });
  const drawn: number[] = [];
  for (let b = 0; b < BOOTSTRAP_RESAMPLES; b++) {
    let sumW = 0;
    let sumWy = 0;
    for (const stream of streams) {
      for (let i = 0; i < stream.clusters.length; i++) {
        const cluster = stream.clusters[
          Math.floor(stream.next() * stream.clusters.length)
        ] as DesignCluster;
        sumW += cluster.sumW;
        sumWy += cluster.sumWy;
      }
    }
    drawn.push(sumWy / sumW);
  }
  drawn.sort((a, b) => a - b);
  const low = drawn[Math.floor(TAIL_95 * BOOTSTRAP_RESAMPLES)] as number;
  const high = drawn[Math.ceil(UPPER_95 * BOOTSTRAP_RESAMPLES) - 1] as number;
  const interval: BenchInterval = {
    estimator: "weighted",
    method: "design_bootstrap_95",
    clustering: "group_resampled",
    valid: true,
    low,
    high,
  };
  return Object.freeze(interval);
}
