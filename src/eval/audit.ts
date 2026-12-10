// EM-M2b4 (SPEC section 7 deterministic audit; v6 4.3-3): four-stratum deterministic
// audit sample with per-stratum inclusion probabilities pi_i = n_h / N_h and Horvitz-
// Thompson weights 1 / pi_i. HT-weighted judge-vs-deterministic agreement and weighted
// Cohen's kappa per judge type, overall and per stratum, with design-adjusted intervals.
// Diagnostic only: nothing produced here can reach a gate.
import {
  BOOTSTRAP_RESAMPLES, MIN_CLUSTERS_FOR_BOOTSTRAP, bootstrapSeedHex, weightedProportionInterval,
  type BenchInterval, type BootstrapSeedInput, type WeightedUnit,
} from "./intervals.js";
import { JUDGE_TYPES, type JudgeType } from "./judge-types.js";

export const AUDIT_STRATA = ["exact", "tol_only", "recalled", "cross_entity"] as const;
export type AuditStratumId = (typeof AUDIT_STRATA)[number];
export type AuditCellKey = AuditStratumId | "overall";
export const AUDIT_SAMPLE_CAP = 20;

export interface AuditFrame { readonly stratumId: AuditStratumId; readonly frameN: number }
export interface AuditSeed { readonly cardDigest: string; readonly datasetManifestDigest: string; readonly runDigest: string }
export interface AuditPlanRow { readonly stratumId: AuditStratumId; readonly frameN: number; readonly n: number;
  readonly pi: number | null; readonly weight: number | null }
export interface AuditUnit { readonly stratumId: AuditStratumId; readonly groupId: string; readonly judgeType: JudgeType;
  readonly judgeAccept: 0 | 1; readonly deterministic: 0 | 1 }
export interface AuditEstimate { readonly estimate: number | null; readonly interval: BenchInterval; readonly n: number }
export interface AuditCell {
  readonly judgeType: JudgeType; readonly stratumId: AuditCellKey; readonly n: number; readonly frameSum: number;
  readonly agreement: number | null; readonly agreementInterval: BenchInterval;
  readonly kappa: number | null; readonly kappaInterval: BenchInterval;
}
export interface AuditBlock { readonly diagnosticOnly: true; readonly strata: readonly AuditPlanRow[]; readonly cells: readonly AuditCell[] }

interface WeightedAudit { readonly unit: AuditUnit; readonly weight: number }
interface KappaCells { readonly sumW: number; readonly agree: number; readonly judgeAccept: number; readonly deterministic: number }

const TAIL_95 = 0.025, UPPER_95 = 0.975;
const ZERO_CELLS: KappaCells = { sumW: 0, agree: 0, judgeAccept: 0, deterministic: 0 };
const NO_INTERVAL: BenchInterval = { estimator: "weighted", method: "none", clustering: "group_resampled", valid: false, low: null, high: null };
function fail(msg: string): never { throw new RangeError(`INVALID_AUDIT: ${msg}`); }
const agrees = (unit: AuditUnit): 0 | 1 => (unit.judgeAccept === unit.deterministic ? 1 : 0);
const frameSumOf = (plan: readonly AuditPlanRow[]): number => plan.reduce((sum, row) => sum + row.frameN, 0);
// v6 4.3-3: n_h = min(20, N_h), pi_i = n_h / N_h, w_i = N_h / n_h, one weight per
// stratum (stratified simple random sample). An empty frame has no weight: null.
export function auditSamplePlan(frames: readonly AuditFrame[]): readonly AuditPlanRow[] {
  if (!Array.isArray(frames) || frames.length !== AUDIT_STRATA.length) fail("frames must list exactly the four audit strata");
  const byId = new Map(frames.map((frame) => {
    if (!frame || !AUDIT_STRATA.includes(frame.stratumId)) fail(`unknown stratumId ${String(frame?.stratumId)}`);
    if (!Number.isInteger(frame.frameN) || frame.frameN < 0) fail(`frameN must be a non-negative integer: ${frame.stratumId}`);
    return [frame.stratumId, frame.frameN] as const;
  }));
  if (byId.size !== AUDIT_STRATA.length) fail("duplicate stratumId");
  return AUDIT_STRATA.map((stratumId) => {
    const frameN = byId.get(stratumId) as number, n = Math.min(AUDIT_SAMPLE_CAP, frameN);
    return { stratumId, frameN, n, pi: frameN === 0 ? null : n / frameN, weight: frameN === 0 ? null : frameN / n };
  });
}

function weigh(units: readonly AuditUnit[], plan: readonly AuditPlanRow[]): WeightedAudit[] {
  const weights = new Map(plan.map((row) => [row.stratumId, row.weight] as const));
  return units.map((unit) => {
    const weight = weights.get(unit.stratumId);
    if (typeof weight !== "number") fail(`unit in a stratum with no frame: ${String(unit.stratumId)}`);
    if (typeof unit.groupId !== "string" || unit.groupId.trim() === "") fail("groupId must be a non-empty string");
    if (unit.judgeAccept !== 0 && unit.judgeAccept !== 1) fail("judgeAccept must be 0 or 1");
    if (unit.deterministic !== 0 && unit.deterministic !== 1) fail("deterministic must be 0 or 1");
    return { unit, weight };
  });
}

// Content-derived seed label: a cell's bootstrap stream depends only on the frames in
// scope, never on call order or the clock; judge types on one design share the drawn
// clusters, which keeps the per-type comparison paired.
const seedFor = (seed: AuditSeed, plan: readonly AuditPlanRow[], statistic: string): BootstrapSeedInput =>
  ({ ...seed, stratumId: `audit:${plan.filter((r) => r.frameN > 0).map((r) => r.stratumId).join("+") || "empty"}:${statistic}` });

// HT agreement (v6 4.3-3): sum(w_i * agree_i) / sum_h N_h. An unobserved audit unit
// keeps its frame in the denominator and contributes 0, so a failing judge lowers
// measured agreement instead of shrinking the frame it was drawn from.
export function auditAgreement(units: readonly AuditUnit[], frames: readonly AuditFrame[], seed: AuditSeed): AuditEstimate {
  const plan = auditSamplePlan(frames), weighted = weigh(units, plan);
  if (weighted.length === 0) return { estimate: null, interval: NO_INTERVAL, n: 0 };
  const estimate = weighted.reduce((sum, w) => sum + w.weight * agrees(w.unit), 0) / frameSumOf(plan);
  const sample = weighted.map((w) => ({ groupId: w.unit.groupId, weight: w.weight, y: agrees(w.unit) } as WeightedUnit));
  return { estimate, interval: weightedProportionInterval(sample, seedFor(seed, plan, "agreement")).interval, n: weighted.length };
}

const unitCells = (w: WeightedAudit): KappaCells =>
  ({ sumW: w.weight, agree: w.weight * agrees(w.unit), judgeAccept: w.weight * w.unit.judgeAccept, deterministic: w.weight * w.unit.deterministic });
const addCells = (a: KappaCells, b: KappaCells): KappaCells => ({ sumW: a.sumW + b.sumW, agree: a.agree + b.agree,
  judgeAccept: a.judgeAccept + b.judgeAccept, deterministic: a.deterministic + b.deterministic });
const cellSums = (weighted: readonly WeightedAudit[]): KappaCells => weighted.reduce((acc, w) => addCells(acc, unitCells(w)), ZERO_CELLS);

// Weighted Cohen's kappa over the 2x2 (judge verdict, deterministic label) table:
// p_o = agree / sum W, p_e = p_judge * p_det + (1 - p_judge) * (1 - p_det).
// Chance agreement 1 (one label everywhere) leaves kappa undefined: null, no clamp.
function kappaOf(cells: KappaCells): number | null {
  if (cells.sumW <= 0) return null;
  const judge = cells.judgeAccept / cells.sumW, det = cells.deterministic / cells.sumW;
  const chance = judge * det + (1 - judge) * (1 - det);
  return 1 - chance <= 0 ? null : (cells.agree / cells.sumW - chance) / (1 - chance);
}

// Same pinned stream as intervals.ts (mulberry32, 32-bit state from the first 8 seed
// hex chars), duplicated because intervals.ts is frozen for this lot and a kappa
// replicate is not a proportion.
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

// Seeded percentile bootstrap over whole duplicate groups: each replicate redraws
// clusterCount groups with replacement and recomputes kappa; degenerate replicates
// (chance agreement 1) are dropped, never imputed. Ranks floor(0.025*B) and
// ceil(0.975*B)-1 of the retained replicates. Below 5 groups: no interval.
function kappaInterval(weighted: readonly WeightedAudit[], seedHex: string): BenchInterval {
  const byId = new Map<string, KappaCells>();
  for (const w of weighted) byId.set(w.unit.groupId, addCells(byId.get(w.unit.groupId) ?? ZERO_CELLS, unitCells(w)));
  const groups = [...byId.keys()].sort().map((groupId) => byId.get(groupId) as KappaCells);
  if (groups.length < MIN_CLUSTERS_FOR_BOOTSTRAP) return NO_INTERVAL;
  const next = mulberry32(seedHex), drawn: number[] = [];
  for (let b = 0; b < BOOTSTRAP_RESAMPLES; b++) {
    const draw = (): KappaCells => groups[Math.floor(next() * groups.length)] as KappaCells;
    const kappa = kappaOf(Array.from({ length: groups.length }, draw).reduce(addCells, ZERO_CELLS));
    if (kappa !== null) drawn.push(kappa);
  }
  if (drawn.length === 0) return NO_INTERVAL;
  drawn.sort((a, b) => a - b);
  return { estimator: "weighted", method: "design_bootstrap_95", clustering: "group_resampled", valid: true,
    low: drawn[Math.floor(TAIL_95 * drawn.length)] as number, high: drawn[Math.ceil(UPPER_95 * drawn.length) - 1] as number };
}

// Weighted kappa for one audit scope. The table is summed with the same HT weights,
// so a stratum sampled at N_h / n_h counts N_h / n_h times as much as a unit weight;
// on a complete sample sum W = sum_h N_h and kappa is the plain weighted 2x2 kappa.
export function auditKappa(units: readonly AuditUnit[], frames: readonly AuditFrame[], seed: AuditSeed): AuditEstimate {
  const plan = auditSamplePlan(frames), weighted = weigh(units, plan), estimate = kappaOf(cellSums(weighted));
  const interval = estimate === null ? NO_INTERVAL : kappaInterval(weighted, bootstrapSeedHex(seedFor(seed, plan, "kappa")));
  return { estimate, interval, n: weighted.length };
}

// One diagnostic cell: a judge type judged on the design in scope, where the scope is
// the full four-stratum design (overall) or one stratum frame (every other frame zero).
function cellOf(units: readonly AuditUnit[], frames: readonly AuditFrame[], seed: AuditSeed,
  judgeType: JudgeType, stratumId: AuditCellKey): AuditCell {
  const design = frames.map((frame) => ({ stratumId: frame.stratumId,
    frameN: stratumId === "overall" || frame.stratumId === stratumId ? frame.frameN : 0 }));
  const scoped = units.filter((unit) => unit.judgeType === judgeType && (stratumId === "overall" || unit.stratumId === stratumId));
  const agreement = auditAgreement(scoped, design, seed), kappa = auditKappa(scoped, design, seed);
  return { judgeType, stratumId, n: agreement.n, frameSum: frameSumOf(auditSamplePlan(design)),
    agreement: agreement.estimate, agreementInterval: agreement.interval, kappa: kappa.estimate, kappaInterval: kappa.interval };
}

// Diagnostic-only audit block. No gate verdict is produced here, so audit metrics can
// never enter a gate; an unobserved stratum reads null, never "indeterminate".
export function auditMetrics(units: readonly AuditUnit[], frames: readonly AuditFrame[], seed: AuditSeed): AuditBlock {
  const strata = auditSamplePlan(frames), keys: readonly AuditCellKey[] = ["overall", ...AUDIT_STRATA];
  const judgeTypes = JUDGE_TYPES.map((meta) => meta.type).filter((type) => units.some((unit) => unit.judgeType === type));
  const cells = judgeTypes.flatMap((judgeType) => keys.map((stratumId) => cellOf(units, frames, seed, judgeType, stratumId)));
  return { diagnosticOnly: true, strata, cells };
}
