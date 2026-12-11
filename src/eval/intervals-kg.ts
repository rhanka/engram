// EM-M2b1F (brief section 5 clauses 1-3): the pinned design-effect estimator for
// the Korn-Graubard fallback. Pure arithmetic over pre-aggregated duplicate-group
// clusters: no clock, no random source, and no quantile machinery (intervals-beta.ts
// keeps the beta/t quantiles, intervals.ts the public API, intervals-design.ts
// the grouping and intervals-bootstrap.ts the seed rule and bootstrap).
import { WILSON_Z_95 } from "../bench-dossier/metrics-intervals.js";

export interface DesignCluster {
  readonly groupId: string;
  readonly sumW: number;
  readonly sumWy: number;
  readonly hasSuccess: boolean;
  readonly hasFailure: boolean;
}
export interface DesignStratum {
  readonly stratumId: string;
  readonly clusters: readonly DesignCluster[];
}
export interface DesignEffectInput {
  readonly estimate: number;
  // Raw unit count (units.length at the call site), not the Kish n.
  readonly n: number;
  readonly df: number;
  readonly tQuantile95: number;
  readonly strata: readonly DesignStratum[];
}
// Fallback threshold: five clusters, counted separately per outcome (clause 1).
export const MIN_CLUSTERS_PER_OUTCOME = 5;

// Design note D-GRP: a duplicate group is nested in exactly one stratum, so the
// same groupId carried by clusters in two strata is refused fail-closed.
export function assertClustersNested(strata: readonly DesignStratum[]): void {
  const stratumByGroup = new Map<string, string>();
  for (const stratum of strata) {
    for (const cluster of stratum.clusters) {
      const groupId = cluster.groupId;
      if (typeof groupId !== "string" || groupId.trim() === "") {
        throw new RangeError("INVALID_UNIT: groupId must be a non-empty string");
      }
      const knownStratumId = stratumByGroup.get(groupId);
      if (knownStratumId !== undefined && knownStratumId !== stratum.stratumId) {
        throw new RangeError(`INVALID_UNIT: groupId ${groupId} cannot span multiple strata`);
      }
      stratumByGroup.set(groupId, stratum.stratumId);
    }
  }
}

// Fallback criterion (clause 1): C_succ counts clusters holding at least one unit
// with y = 1, C_fail counts clusters holding at least one unit with y = 0. KG is
// required iff min(C_succ, C_fail) < 5 or any stratum holds fewer than 2 clusters.
// The L21 total-cluster test is replaced by this outcome-side count.
export function kornGraubardRequired(strata: readonly DesignStratum[]): boolean {
  assertClustersNested(strata);
  let withSuccess = 0;
  let withFailure = 0;
  for (const stratum of strata) {
    for (const cluster of stratum.clusters) {
      if (cluster.hasSuccess) {
        withSuccess += 1;
      }
      if (cluster.hasFailure) {
        withFailure += 1;
      }
    }
    if (stratum.clusters.length < 2) {
      return true;
    }
  }
  return Math.min(withSuccess, withFailure) < MIN_CLUSTERS_PER_OUTCOME;
}

// Design effect (clause 2): with-replacement ultimate-cluster linearisation.
// z_c = sum_{i in c} w_i (y_i - p) = sumWy_c - p * sumW_c, zbar_h its stratum mean,
// v = sum_h [C_h/(C_h - 1)] sum_{c in h} (z_c - zbar_h)^2 / (sum w)^2, and
// n_eff = min(n, p(1 - p)/v). df adjustment (Korn-Graubard 1998):
// n_eff* = min(n, n_eff * (z_{0.975}/t_{0.975,df})^2). Null means the boundary rule
// of clause 3 applies: p in {0, 1}, a variance that cannot be formed (a stratum with
// one cluster) or a zero variance, all of which keep the Kish n with no adjustment.
// Here n is the raw unit count, not the Kish effective n: clause 2 caps at raw n,
// so with unequal weights the design n can exceed the Kish n after the cap and
// before the df shrink, and only the boundary nulls fall back to Kish (caller).
export function designEffectN(input: DesignEffectInput): number | null {
  assertClustersNested(input.strata);
  const estimate = input.estimate;
  const n = input.n;
  const df = input.df;
  const tQuantile95 = input.tQuantile95;
  const strata = input.strata;
  if (!(estimate > 0 && estimate < 1)) {
    return null;
  }
  if (strata.length === 0 || strata.some((stratum) => stratum.clusters.length < 2)) {
    return null;
  }
  if (!Number.isFinite(n) || n <= 0 || !Number.isFinite(df) || df < 1) {
    return null;
  }
  if (!Number.isFinite(tQuantile95) || tQuantile95 <= 0) {
    return null;
  }
  let totalWeight = 0;
  for (const stratum of strata) {
    for (const cluster of stratum.clusters) {
      totalWeight += cluster.sumW;
    }
  }
  let sumSquares = 0;
  for (const stratum of strata) {
    const z = stratum.clusters.map((cluster) => cluster.sumWy - estimate * cluster.sumW);
    const mean = z.reduce((acc, value) => acc + value, 0) / z.length;
    const spread = z.reduce((acc, value) => acc + (value - mean) * (value - mean), 0);
    sumSquares += (z.length / (z.length - 1)) * spread;
  }
  const variance = sumSquares / (totalWeight * totalWeight);
  if (!Number.isFinite(variance) || variance <= 0) {
    return null;
  }
  const designN = Math.min(n, (estimate * (1 - estimate)) / variance);
  const adjusted = Math.min(n, designN * ((WILSON_Z_95 / tQuantile95) ** 2));
  return Number.isFinite(adjusted) && adjusted > 0 ? adjusted : null;
}
