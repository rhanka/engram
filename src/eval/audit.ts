// EM-M2b4 (SPEC section 7 deterministic audit; v6 4.3-3): HT-weighted judge-vs-deterministic
// agreement and weighted Cohen's kappa per judge type, overall and per stratum, with
// design-adjusted intervals. Diagnostic only: nothing produced here can reach a gate.
import {
  BOOTSTRAP_RESAMPLES, MIN_CLUSTERS_FOR_BOOTSTRAP, bootstrapSeedHex, kornGraubardInterval,
  type BenchInterval, type BootstrapSeedInput,
} from "./intervals.js";
import { AUDIT_STRATA, auditSamplePlan, checkUnits, frameSumOf, seedOf, weigh } from "./audit-sample.js";
import type { AuditFrame, AuditPlanRow, AuditSeed, AuditStratumId, AuditUnit, WeightedAudit } from "./audit-sample.js";
import { JUDGE_TYPES, type JudgeType } from "./judge-types.js";

export { AUDIT_SAMPLE_CAP, AUDIT_STRATA, auditSamplePlan } from "./audit-sample.js";
export type { AuditFrame, AuditPlanRow, AuditSeed, AuditStratumId, AuditUnit } from "./audit-sample.js";

export type AuditCellKey = AuditStratumId | "overall";
export interface AuditEstimate { readonly estimate: number | null; readonly interval: BenchInterval; readonly n: number; }
export interface AuditCell {
  readonly judgeType: JudgeType; readonly stratumId: AuditCellKey; readonly n: number; readonly frameSum: number;
  readonly agreement: number | null; readonly agreementInterval: BenchInterval;
  readonly kappa: number | null; readonly kappaInterval: BenchInterval;
}
export interface AuditBlock { readonly diagnosticOnly: true; readonly strata: readonly AuditPlanRow[]; readonly cells: readonly AuditCell[]; }

interface KappaCells { readonly sumW: number; readonly agree: number; readonly judgeAccept: number; readonly deterministic: number; }
interface GroupTotal { readonly sumW: number; readonly sumWy: number; }

const TAIL_95 = 0.025;
const UPPER_95 = 0.975;
const ZERO_CELLS: KappaCells = Object.freeze({ sumW: 0, agree: 0, judgeAccept: 0, deterministic: 0 });
const NO_INTERVAL: BenchInterval = Object.freeze({ estimator: "weighted", method: "none",
  clustering: "group_resampled", valid: false, low: null, high: null });
const agrees = (unit: AuditUnit): 0 | 1 => (unit.judgeAccept === unit.deterministic ? 1 : 0);

// Ranks floor(0.025 * B) and ceil(0.975 * B) - 1 of the retained replicates, frozen on the way
// out: the envelope a caller receives is not a handle on the module's state.
const percentileInterval = (drawn: readonly number[]): BenchInterval => Object.freeze({ estimator: "weighted",
  method: "design_bootstrap_95", clustering: "group_resampled", valid: true,
  low: drawn[Math.floor(TAIL_95 * drawn.length)] as number, high: drawn[Math.ceil(UPPER_95 * drawn.length) - 1] as number });

// Same pinned stream as intervals.ts (mulberry32, 32-bit state from the first 8 seed hex
// chars), duplicated because intervals.ts is frozen for this lot and a kappa replicate is
// not a proportion.
function mulberry32(seedHex: string): () => number {
  let state = parseInt(seedHex.slice(0, 8), 16) >>> 0;
  return () => {
    state = (state + 0x6D2B79F5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Content-derived seed label: a cell's bootstrap stream depends only on the frames in scope,
// never on call order or the clock; judge types on one design share the drawn clusters, which
// keeps the per-type comparison paired. Only the three validated digests are forwarded.
const seedFor = (seed: AuditSeed, plan: readonly AuditPlanRow[], statistic: string): BootstrapSeedInput => ({
  cardDigest: seed.cardDigest, datasetManifestDigest: seed.datasetManifestDigest, runDigest: seed.runDigest,
  stratumId: `audit:${plan.filter((row) => row.frameN > 0).map((row) => row.stratumId).join("+") || "empty"}:${statistic}` });

const groupTotals = (weighted: readonly WeightedAudit[]): readonly GroupTotal[] => {
  const byId = new Map<string, GroupTotal>();
  for (const w of weighted) {
    const total = byId.get(w.unit.groupId) ?? { sumW: 0, sumWy: 0 };
    byId.set(w.unit.groupId, { sumW: total.sumW + w.weight, sumWy: total.sumWy + w.weight * agrees(w.unit) });
  }
  return [...byId.keys()].sort().map((groupId) => byId.get(groupId) as GroupTotal);
};

// M3, estimand alignment (v6 4.3-3): the point estimate divides the weighted agreement total by
// sum_h N_h, so every replicate divides by that same fixed frame sum. A drawn unit nobody judged
// then stays in every replicate's denominator and the interval widens around the estimate,
// instead of the interval renormalising onto the observed subset — the drawn-weight ratio used
// to publish [0.78333, 0.88336] beside an estimate of 0.77857. Below 5 duplicate groups the L21
// Korn-Graubard fallback takes over, centred on the same HT estimate.
function agreementInterval(weighted: readonly WeightedAudit[], estimate: number, frameSum: number, seedHex: string): BenchInterval {
  const groups = groupTotals(weighted);
  if (groups.length < MIN_CLUSTERS_FOR_BOOTSTRAP) {
    const sumW = weighted.reduce((sum, w) => sum + w.weight, 0);
    const sumW2 = weighted.reduce((sum, w) => sum + w.weight * w.weight, 0);
    return Object.freeze(kornGraubardInterval(estimate, (sumW * sumW) / sumW2));
  }
  const next = mulberry32(seedHex);
  const drawn: number[] = [];
  for (let b = 0; b < BOOTSTRAP_RESAMPLES; b++) {
    const draw = (): GroupTotal => groups[Math.floor(next() * groups.length)] as GroupTotal;
    const replicate = Array.from({ length: groups.length }, draw).reduce((sum, group) => sum + group.sumWy, 0);
    drawn.push(replicate / frameSum);
  }
  drawn.sort((a, b) => a - b);
  return percentileInterval(drawn);
}

// HT agreement (v6 4.3-3): sum(w_i * agree_i) / sum_h N_h. An unobserved audit unit keeps its
// frame in the denominator and contributes 0, so a failing judge lowers measured agreement
// instead of shrinking the frame it was drawn from.
export function auditAgreement(units: readonly AuditUnit[], frames: readonly AuditFrame[], seed: AuditSeed): AuditEstimate {
  seedOf(seed);
  const plan = auditSamplePlan(frames);
  const weighted = weigh(units, plan);
  if (weighted.length === 0) return Object.freeze({ estimate: null, interval: NO_INTERVAL, n: 0 });
  const frameSum = frameSumOf(plan);
  const estimate = weighted.reduce((sum, w) => sum + w.weight * agrees(w.unit), 0) / frameSum;
  const interval = agreementInterval(weighted, estimate, frameSum, bootstrapSeedHex(seedFor(seed, plan, "agreement")));
  return Object.freeze({ estimate, interval, n: weighted.length });
}

const unitCells = (w: WeightedAudit): KappaCells => ({ sumW: w.weight, agree: w.weight * agrees(w.unit),
  judgeAccept: w.weight * w.unit.judgeAccept, deterministic: w.weight * w.unit.deterministic });
const addCells = (a: KappaCells, b: KappaCells): KappaCells => ({ sumW: a.sumW + b.sumW, agree: a.agree + b.agree,
  judgeAccept: a.judgeAccept + b.judgeAccept, deterministic: a.deterministic + b.deterministic });
const cellSums = (weighted: readonly WeightedAudit[]): KappaCells => weighted.reduce((acc, w) => addCells(acc, unitCells(w)), ZERO_CELLS);

// Weighted Cohen's kappa over the 2x2 (judge verdict, deterministic label) table:
// p_o = agree / sum W, p_e = p_judge * p_det + (1 - p_judge) * (1 - p_det).
// Chance agreement 1 (one label everywhere) leaves kappa undefined: null, no clamp.
function kappaOf(cells: KappaCells): number | null {
  if (cells.sumW <= 0) return null;
  const judge = cells.judgeAccept / cells.sumW;
  const det = cells.deterministic / cells.sumW;
  const chance = judge * det + (1 - judge) * (1 - det);
  return 1 - chance <= 0 ? null : (cells.agree / cells.sumW - chance) / (1 - chance);
}

// Seeded percentile bootstrap over whole duplicate groups: each replicate redraws clusterCount
// groups with replacement and recomputes kappa; degenerate replicates (chance agreement 1) are
// dropped, never imputed. Kappa's own denominator is the observed sum W, so a unit nobody judged
// is out of its scope here — how a failed audit judgement should enter the 2x2 table is a SPEC
// question, not a choice this module makes. Below 5 groups: no interval.
function kappaInterval(weighted: readonly WeightedAudit[], seedHex: string): BenchInterval {
  const byId = new Map<string, KappaCells>();
  for (const w of weighted) {
    byId.set(w.unit.groupId, addCells(byId.get(w.unit.groupId) ?? ZERO_CELLS, unitCells(w)));
  }
  const groups = [...byId.keys()].sort().map((groupId) => byId.get(groupId) as KappaCells);
  if (groups.length < MIN_CLUSTERS_FOR_BOOTSTRAP) return NO_INTERVAL;
  const next = mulberry32(seedHex);
  const drawn: number[] = [];
  for (let b = 0; b < BOOTSTRAP_RESAMPLES; b++) {
    const draw = (): KappaCells => groups[Math.floor(next() * groups.length)] as KappaCells;
    const kappa = kappaOf(Array.from({ length: groups.length }, draw).reduce(addCells, ZERO_CELLS));
    if (kappa !== null) drawn.push(kappa);
  }
  if (drawn.length === 0) return NO_INTERVAL;
  drawn.sort((a, b) => a - b);
  return percentileInterval(drawn);
}

// Weighted kappa for one audit scope. The table is summed with the same HT weights, so a stratum
// sampled at N_h / n_h counts N_h / n_h times as much as a unit weight; on a complete sample
// sum W = sum_h N_h and kappa is the plain weighted 2x2 kappa.
export function auditKappa(units: readonly AuditUnit[], frames: readonly AuditFrame[], seed: AuditSeed): AuditEstimate {
  seedOf(seed);
  const plan = auditSamplePlan(frames);
  const weighted = weigh(units, plan);
  const estimate = kappaOf(cellSums(weighted));
  const interval = estimate === null ? NO_INTERVAL : kappaInterval(weighted, bootstrapSeedHex(seedFor(seed, plan, "kappa")));
  return Object.freeze({ estimate, interval, n: weighted.length });
}

// One diagnostic cell: a judge type judged on the design in scope, where the scope is the full
// four-stratum design (overall) or one stratum frame (every other frame zero).
function cellOf(units: readonly AuditUnit[], frames: readonly AuditFrame[], seed: AuditSeed,
  judgeType: JudgeType, stratumId: AuditCellKey): AuditCell {
  const design = frames.map((frame) => ({ stratumId: frame.stratumId,
    frameN: stratumId === "overall" || frame.stratumId === stratumId ? frame.frameN : 0 }));
  const scoped = units.filter((unit) => unit.judgeType === judgeType && (stratumId === "overall" || unit.stratumId === stratumId));
  const agreement = auditAgreement(scoped, design, seed);
  const kappa = auditKappa(scoped, design, seed);
  return Object.freeze({ judgeType, stratumId, n: agreement.n, frameSum: frameSumOf(auditSamplePlan(design)),
    agreement: agreement.estimate, agreementInterval: agreement.interval, kappa: kappa.estimate, kappaInterval: kappa.interval });
}

// Diagnostic-only audit block. No gate verdict is produced here, so audit metrics can never enter
// a gate; an unobserved stratum reads null, never "indeterminate". Cells are keyed by the judge
// types OBSERVED in `units`: SPEC section 7 reports each judge on its own completed audit support,
// so a type with no observed unit has no support to publish and gets no cell (rather than a null
// one, which would invent a scheduled-but-unmeasured judge).
export function auditMetrics(units: readonly AuditUnit[], frames: readonly AuditFrame[], seed: AuditSeed): AuditBlock {
  seedOf(seed);
  const strata = auditSamplePlan(frames);
  checkUnits(units, strata);
  const keys: readonly AuditCellKey[] = ["overall", ...AUDIT_STRATA];
  const judgeTypes = JUDGE_TYPES.map((meta) => meta.type).filter((type) => units.some((unit) => unit.judgeType === type));
  const cells = judgeTypes.flatMap((judgeType) => keys.map((stratumId) => cellOf(units, frames, seed, judgeType, stratumId)));
  return Object.freeze({ diagnosticOnly: true, strata, cells: Object.freeze(cells) });
}
