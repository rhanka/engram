// EM-M2b1/EM-M2b1F (SPEC section 8; brief section 5): weighted-unit validation and
// sums, Horvitz-Thompson proportion, Kish ESS, duplicate-group clustering per stratum.
import type { DesignCluster, DesignStratum } from "./intervals-kg.js";

export interface WeightedUnit {
  readonly groupId: string;
  readonly weight: number;
  readonly y: 0 | 1;
  readonly stratumId?: string;
}

interface UnitSums {
  readonly sumW: number;
  readonly sumWy: number;
  readonly sumW2: number;
}
interface ClusterAcc {
  readonly groupId: string;
  sumW: number;
  sumWy: number;
  hasSuccess: boolean;
  hasFailure: boolean;
}
const fail = (msg: string): never => {
  throw new RangeError(`INVALID_UNIT: ${msg}`);
};

export function unitSums(units: readonly WeightedUnit[]): UnitSums {
  if (!Array.isArray(units)) {
    fail("units must be an array");
  }
  let sumW = 0;
  let sumWy = 0;
  let sumW2 = 0;
  const stratumByGroup = new Map<string, string>();
  const requiredKeys = ["groupId", "weight", "y"];
  for (const unit of units) {
    if (!unit || typeof unit !== "object" || (Object.getPrototypeOf(unit) !== Object.prototype && Object.getPrototypeOf(unit) !== null)) {
      fail("unit must be a plain object");
    }
    for (const key of requiredKeys) {
      if (!Object.prototype.hasOwnProperty.call(unit, key)) {
        fail(key + " must be an own property");
      }
    }
    if ("stratumId" in unit && !Object.prototype.hasOwnProperty.call(unit, "stratumId")) {
      fail("stratumId must be an own property");
    }
    if (!unit || typeof unit.groupId !== "string" || unit.groupId.trim() === "") {
      fail("groupId must be a non-empty string");
    }
    const stratumId = unit.stratumId;
    if (stratumId !== undefined && (typeof stratumId !== "string" || stratumId.trim() === "")) {
      fail("stratumId must be a non-empty string");
    }
    if (!Number.isFinite(unit.weight) || unit.weight <= 0) {
      fail("weight must be finite and > 0");
    }
    if (unit.y !== 0 && unit.y !== 1) {
      fail("y must be 0 or 1");
    }
    if (stratumId !== undefined) {
      const knownStratumId = stratumByGroup.get(unit.groupId);
      if (knownStratumId !== undefined && knownStratumId !== stratumId) {
        fail(`groupId ${unit.groupId} cannot span multiple strata`);
      }
      stratumByGroup.set(unit.groupId, stratumId);
    }
    sumW += unit.weight;
    sumWy += unit.weight * unit.y;
    sumW2 += unit.weight * unit.weight;
  }
  return {
    sumW,
    sumWy,
    sumW2,
  };
}

// Horvitz-Thompson weighted proportion p = sum(w*y) / sum(w), w = 1/pi.
// Null on an empty sample (zero-denominator rule, SPEC section 8).
export function htWeightedProportion(units: readonly WeightedUnit[]): number | null {
  const s = unitSums(units);
  if (units.length === 0) {
    return null;
  }
  return s.sumWy / s.sumW;
}

// Kish effective sample size nEff = (sum w)^2 / sum(w^2).
export function effectiveSampleSize(units: readonly WeightedUnit[]): number | null {
  const s = unitSums(units);
  if (units.length === 0) {
    return null;
  }
  return (s.sumW * s.sumW) / s.sumW2;
}

// Duplicate-group clusters per stratum, sorted by id so input order never moves
// a draw. D-GRP: one groupId resolves to exactly one stratum; spanning refuses.
export function designStrata(
  units: readonly WeightedUnit[],
  defaultStratumId: string,
): DesignStratum[] {
  unitSums(units);
  const byStratum = new Map<string, Map<string, ClusterAcc>>();
  const stratumByGroup = new Map<string, string>();
  for (const unit of units) {
    const stratumId = unit.stratumId ?? defaultStratumId;
    if (unit.stratumId === undefined) {
      if (typeof stratumId !== "string" || stratumId.trim() === "") {
        fail("seed stratumId must be a non-empty string when a unit omits stratumId");
      }
    }
    const knownStratumId = stratumByGroup.get(unit.groupId);
    if (knownStratumId !== undefined && knownStratumId !== stratumId) {
      fail(`groupId ${unit.groupId} cannot span multiple strata`);
    }
    stratumByGroup.set(unit.groupId, stratumId);
    const clusters = byStratum.get(stratumId) ?? new Map<string, ClusterAcc>();
    const acc = clusters.get(unit.groupId) ?? {
      groupId: unit.groupId,
      sumW: 0,
      sumWy: 0,
      hasSuccess: false,
      hasFailure: false,
    };
    acc.sumW += unit.weight;
    acc.sumWy += unit.weight * unit.y;
    if (unit.y === 1) {
      acc.hasSuccess = true;
    }
    else {
      acc.hasFailure = true;
    }
    clusters.set(unit.groupId, acc);
    byStratum.set(stratumId, clusters);
  }
  const sortedStratumIds = [...byStratum.keys()].sort();
  const strata: DesignStratum[] = [];
  for (const stratumId of sortedStratumIds) {
    const clustersById = byStratum.get(stratumId) as Map<string, ClusterAcc>;
    const sortedClusterIds = [...clustersById.keys()].sort();
    const clusters: DesignCluster[] = [];
    for (const id of sortedClusterIds) {
      const acc = clustersById.get(id) as ClusterAcc;
      clusters.push({
        groupId: acc.groupId,
        sumW: acc.sumW,
        sumWy: acc.sumWy,
        hasSuccess: acc.hasSuccess,
        hasFailure: acc.hasFailure,
      });
    }
    strata.push({
      stratumId,
      clusters,
    });
  }
  return strata;
}
