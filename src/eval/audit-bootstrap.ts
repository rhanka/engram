// EM-M2b4 (SPEC section 7 deterministic audit; v6 4.3-3): the design-adjusted agreement estimator
// and the seeded cluster bootstrap it publishes. Duplicate groups are (stratum, group) cells
// re-calibrated to the observed mass of their stratum, so every replicate is a 0/1 weighted mean
// over the same mass as the estimate and cannot leave [0, 1] without a clamp. Pure: no clock, no IO.
import { BOOTSTRAP_RESAMPLES, MIN_CLUSTERS_FOR_BOOTSTRAP, kornGraubardInterval, type BenchInterval } from "./intervals.js";
import { agrees, fail, type AuditStratumId, type WeightedAudit } from "./audit-sample.js";

const TAIL_95 = 0.025;
const UPPER_95 = 0.975;
export const NO_INTERVAL: BenchInterval = Object.freeze({ estimator: "weighted", method: "none",
  clustering: "group_resampled", valid: false, low: null, high: null });

interface GroupTotal { readonly stratumId: AuditStratumId; readonly sumW: number; readonly sumWy: number; }
interface StratumMass { readonly stratumId: AuditStratumId; readonly mass: number; }

// Ranks floor(0.025 * B) and ceil(0.975 * B) - 1 of the retained replicates, frozen on the way
// out: the envelope a caller receives is not a handle on the module's state.
export const percentileInterval = (drawn: readonly number[]): BenchInterval => Object.freeze({ estimator: "weighted",
  method: "design_bootstrap_95", clustering: "group_resampled", valid: true,
  low: drawn[Math.floor(TAIL_95 * drawn.length)] as number, high: drawn[Math.ceil(UPPER_95 * drawn.length) - 1] as number });

// Same pinned stream as intervals.ts (mulberry32, 32-bit state from the first 8 seed hex chars),
// duplicated because intervals.ts is frozen for this lot and a kappa replicate is not a proportion.
export function mulberry32(seedHex: string): () => number {
  let state = parseInt(seedHex.slice(0, 8), 16) >>> 0;
  return () => {
    state = (state + 0x6D2B79F5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Duplicate groups are (stratum, group) cells, sorted by a key that the closed stratum set makes
// unambiguous: the bootstrap stream never depends on the order the units arrived in.
// D-GRP: a groupId is nested in exactly one stratum, so a groupId seen in a second stratum is
// refused here too, for callers that reach the bootstrap without checkUnits.
const groupTotals = (weighted: readonly WeightedAudit[]): readonly GroupTotal[] => {
  const byKey = new Map<string, GroupTotal>();
  const groupStrata = new Map<string, AuditStratumId>();
  for (const w of weighted) {
    const seenStratum = groupStrata.get(w.unit.groupId);
    if (seenStratum !== undefined && seenStratum !== w.unit.stratumId) fail(`groupId ${w.unit.groupId} cannot span multiple strata`);
    groupStrata.set(w.unit.groupId, w.unit.stratumId);
    const key = `${w.unit.stratumId}\u0000${w.unit.groupId}`;
    const total = byKey.get(key) ?? { stratumId: w.unit.stratumId, sumW: 0, sumWy: 0 };
    byKey.set(key, { ...total, sumW: total.sumW + w.weight, sumWy: total.sumWy + w.weight * agrees(w.unit) });
  }
  return [...byKey.keys()].sort().map((key) => byKey.get(key) as GroupTotal);
};

// The mass a stratum actually carries in the estimate: sum of the weights of its observed units.
// SPEC §7:1167 reports both audit estimators on the completed audit support (n = N_audit,prim), so a
// unit the judge never reached leaves numerator and denominator alike — never a charged miss.
const stratumMasses = (weighted: readonly WeightedAudit[]): readonly StratumMass[] => {
  const mass = new Map<AuditStratumId, number>();
  for (const w of weighted) mass.set(w.unit.stratumId, (mass.get(w.unit.stratumId) ?? 0) + w.weight);
  return [...mass.keys()].sort().map((stratumId) => ({ stratumId, mass: mass.get(stratumId) as number }));
};
const massOf = (masses: readonly StratumMass[]): number => masses.reduce((sum, stratum) => sum + stratum.mass, 0);

// HT agreement on the completed audit support (SPEC §7:1167): sum(w_i * agree_i) / sum(w_i) over the
// units the judge returned a verdict for. A unit with no verdict is outside the support — neither a
// miss in the numerator nor mass in the denominator — which is the denominator kappa divides by too.
export const agreementOf = (weighted: readonly WeightedAudit[]): number =>
  weighted.reduce((sum, w) => sum + w.weight * agrees(w.unit), 0) / massOf(stratumMasses(weighted));

// M3-1 replicate: the drawn groups of a stratum are re-weighted to the mass that stratum contributed,
// so a replicate is a 0/1 weighted mean over the same observed mass as the estimate and cannot leave
// [0, 1] without a clamp. A stratum nothing was drawn from has no observation to speak for, so it
// leaves numerator and denominator alike (the estimate's own exclusion, never an imputation); a
// replicate that keeps no stratum at all is dropped, never fabricated.
function replicateOf(groups: readonly GroupTotal[], masses: readonly StratumMass[]): number | null {
  const drawn = new Map<AuditStratumId, GroupTotal>();
  for (const group of groups) {
    const seen = drawn.get(group.stratumId) ?? { stratumId: group.stratumId, sumW: 0, sumWy: 0 };
    drawn.set(group.stratumId, { stratumId: group.stratumId, sumW: seen.sumW + group.sumW, sumWy: seen.sumWy + group.sumWy });
  }
  let numerator = 0;
  let denominator = 0;
  for (const stratum of masses) {
    const seen = drawn.get(stratum.stratumId);
    if (!seen || seen.sumW <= 0) continue;
    numerator += (stratum.mass / seen.sumW) * seen.sumWy;
    denominator += stratum.mass;
  }
  return denominator <= 0 ? null : numerator / denominator;
}

// Below 5 duplicate groups the L21 Korn-Graubard fallback takes over, centred on the same estimate.
export function agreementInterval(weighted: readonly WeightedAudit[], estimate: number, seedHex: string): BenchInterval {
  const groups = groupTotals(weighted);
  if (groups.length < MIN_CLUSTERS_FOR_BOOTSTRAP) {
    const sumW = weighted.reduce((sum, w) => sum + w.weight, 0);
    const sumW2 = weighted.reduce((sum, w) => sum + w.weight * w.weight, 0);
    return Object.freeze(kornGraubardInterval(estimate, (sumW * sumW) / sumW2));
  }
  const masses = stratumMasses(weighted);
  const next = mulberry32(seedHex);
  const drawn: number[] = [];
  for (let b = 0; b < BOOTSTRAP_RESAMPLES; b++) {
    const replicate = Array.from({ length: groups.length }, (): GroupTotal => groups[Math.floor(next() * groups.length)] as GroupTotal);
    const value = replicateOf(replicate, masses);
    if (value !== null) drawn.push(value);
  }
  if (drawn.length === 0) return NO_INTERVAL;
  drawn.sort((a, b) => a - b);
  return percentileInterval(drawn);
}
