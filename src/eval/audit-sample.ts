// EM-M2b4 (SPEC section 7 deterministic audit; v6 4.3-3): the audit design itself — four
// strata, n_h = min(20, N_h), pi_i = n_h / N_h, w_i = N_h / n_h — plus the closedness every
// design input must satisfy before a weight exists, and the single 0/1 agreement predicate the
// estimators sum. Pure: no clock, no IO, no randomness.
import { isDigest } from "../ontology-guardian/types.js";
import { JUDGE_TYPES, type JudgeType } from "./judge-types.js";

export const AUDIT_STRATA = Object.freeze(["exact", "tol_only", "recalled", "cross_entity"] as const);
export type AuditStratumId = (typeof AUDIT_STRATA)[number];
export const AUDIT_SAMPLE_CAP = 20;

export interface AuditFrame { readonly stratumId: AuditStratumId; readonly frameN: number; }
export interface AuditSeed { readonly cardDigest: string; readonly datasetManifestDigest: string; readonly runDigest: string; }
export interface AuditPlanRow { readonly stratumId: AuditStratumId; readonly frameN: number; readonly n: number;
  readonly pi: number | null; readonly weight: number | null; }
export interface AuditUnit { readonly stratumId: AuditStratumId; readonly groupId: string; readonly judgeType: JudgeType;
  readonly judgeAccept: 0 | 1; readonly deterministic: 0 | 1; }
export interface WeightedAudit { readonly unit: AuditUnit; readonly weight: number; }

const FRAME_KEYS: readonly string[] = ["stratumId", "frameN"];
const UNIT_KEYS: readonly string[] = ["stratumId", "groupId", "judgeType", "judgeAccept", "deterministic"];
const SEED_KEYS: readonly string[] = ["cardDigest", "datasetManifestDigest", "runDigest"];

export function fail(msg: string): never { throw new RangeError(`INVALID_AUDIT: ${msg}`); }

// Closed plain objects only. A JSON round trip or an upstream seam can hand us anything, and an
// unread extra key would otherwise ride into a weight or a bootstrap seed label unchecked. The key
// set is every own key (symbols and non-enumerables included), not just the enumerable string ones:
// an extra key nobody can see is still an extra key.
function closed(value: unknown, what: string, keys: readonly string[]): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) fail(`${what} must be an object`);
  if (Object.getPrototypeOf(value) !== Object.prototype) fail(`${what} must be a plain object`);
  const own = Reflect.ownKeys(value);
  if (own.length !== keys.length || own.some((key) => typeof key !== "string" || !keys.includes(key))) fail(`${what} must be closed to ${keys.join("/")}`);
  return value as Record<string, unknown>;
}

const isStratum = (value: unknown): value is AuditStratumId => (AUDIT_STRATA as readonly unknown[]).includes(value);
const isUnit01 = (value: unknown): value is 0 | 1 => value === 0 || value === 1;

// The single 0/1 every audit estimator sums: judge verdict against the authoritative deterministic
// label. Lives with the unit type so no estimator can disagree with another about what agreement is.
export const agrees = (unit: AuditUnit): 0 | 1 => (unit.judgeAccept === unit.deterministic ? 1 : 0);

// A refused enum value is named by its key, never coerced: String(Object.create(null)) throws a
// TypeError, which would escape the contract's RangeError before fail() ever runs.
function frameOf(value: unknown): AuditFrame {
  const frame = closed(value, "audit frame", FRAME_KEYS);
  if (!isStratum(frame.stratumId)) fail("unknown stratumId");
  if (!Number.isInteger(frame.frameN) || (frame.frameN as number) < 0) fail(`frameN must be a non-negative integer: ${frame.stratumId}`);
  return { stratumId: frame.stratumId, frameN: frame.frameN as number };
}

// A unit's own fields are closed and typed here; whether the design can carry it (non-empty
// frame, capacity, one judge type per estimator) is checkUnits' and weigh's job.
export function unitOf(value: unknown): AuditUnit {
  const unit = closed(value, "audit unit", UNIT_KEYS);
  if (!isStratum(unit.stratumId)) fail("unknown stratumId");
  if (!JUDGE_TYPES.some((meta) => meta.type === unit.judgeType)) fail("unknown judgeType");
  if (typeof unit.groupId !== "string" || unit.groupId.trim() === "") fail("groupId must be a non-empty string");
  if (!isUnit01(unit.judgeAccept)) fail("judgeAccept must be 0 or 1");
  if (!isUnit01(unit.deterministic)) fail("deterministic must be 0 or 1");
  return value as AuditUnit;
}

// The seed is read even when the sample is empty: a malformed run digest must never reach an
// interval, and seedFor forwards exactly these three fields (it spreads nothing).
export function seedOf(seed: AuditSeed): AuditSeed {
  const fields = closed(seed, "audit seed", SEED_KEYS);
  if (!SEED_KEYS.every((key) => isDigest(fields[key]))) fail("audit seed digests must be 64 lowercase hex characters");
  return seed;
}

const planRow = (stratumId: AuditStratumId, frameN: number): AuditPlanRow => {
  const n = Math.min(AUDIT_SAMPLE_CAP, frameN);
  return Object.freeze({ stratumId, frameN, n, pi: frameN === 0 ? null : n / frameN, weight: frameN === 0 ? null : frameN / n });
};

// v6 4.3-3: n_h = min(20, N_h), pi_i = n_h / N_h, w_i = N_h / n_h, one weight per stratum
// (stratified simple random sample). An empty frame has no weight: null, never 0 or Infinity.
// Frames are walked by index so a sparse array is refused as a malformed frame: Array.prototype.map
// skips holes, and the hole would reach new Map() as an undefined entry and throw a TypeError.
export function auditSamplePlan(frames: readonly AuditFrame[]): readonly AuditPlanRow[] {
  if (!Array.isArray(frames) || frames.length !== AUDIT_STRATA.length) fail("frames must list exactly the four audit strata");
  const byId = new Map<AuditStratumId, number>();
  for (let index = 0; index < frames.length; index++) {
    const frame = frameOf(frames[index]);
    if (byId.has(frame.stratumId)) fail("duplicate stratumId");
    byId.set(frame.stratumId, frame.frameN);
  }
  return Object.freeze(AUDIT_STRATA.map((stratumId) => planRow(stratumId, byId.get(stratumId) as number)));
}

export const frameSumOf = (plan: readonly AuditPlanRow[]): number => plan.reduce((sum, row) => sum + row.frameN, 0);

// The structural bounds of the draw: a unit needs a non-empty frame, and a stratum can never
// contribute more units than the n_h it draws, per judge type. That bound keeps sum_{i in h} w_i <= N_h,
// so no stratum can out-weigh its own frame inside an estimator.
const assertCapacity = (unit: AuditUnit, row: AuditPlanRow, counted: Map<string, number>): void => {
  const cell = `${unit.judgeType}:${unit.stratumId}`;
  const count = (counted.get(cell) ?? 0) + 1;
  if (count > row.n) fail(`more units than the design draws for ${cell}: ${count} > ${row.n}`);
  counted.set(cell, count);
};

// D-GRP: a duplicate group is a cluster nested in exactly one stratum, so every estimator
// that groups units refuses a groupId seen in a second stratum, never splitting it into
// per-stratum cells and never resampling it whole across strata.
export function checkUnits(units: readonly AuditUnit[], plan: readonly AuditPlanRow[]): readonly AuditUnit[] {
  if (!Array.isArray(units)) fail("units must be an array");
  const rows = new Map(plan.map((row) => [row.stratumId, row] as const));
  const counted = new Map<string, number>();
  const groupStrata = new Map<string, AuditStratumId>();
  for (const unit of units) {
    unitOf(unit);
    const seenStratum = groupStrata.get(unit.groupId);
    if (seenStratum !== undefined && seenStratum !== unit.stratumId) fail(`groupId ${unit.groupId} cannot span multiple strata`);
    groupStrata.set(unit.groupId, unit.stratumId);
    const row = rows.get(unit.stratumId);
    if (!row) fail(`unit in a stratum outside the design: ${String(unit.stratumId)}`);
    if (typeof row.weight !== "number") fail(`unit in a stratum with no frame: ${unit.stratumId}`);
    assertCapacity(unit, row, counted);
  }
  return units;
}

// HT weights 1 / pi_i, one per stratum, plus one judge type per weighted estimate: auditAgreement
// and auditKappa speak for a single judge, auditMetrics splits the units by type before weighing.
export function weigh(units: readonly AuditUnit[], plan: readonly AuditPlanRow[]): WeightedAudit[] {
  const checked = checkUnits(units, plan);
  const types = new Set(checked.map((unit) => unit.judgeType));
  if (types.size > 1) fail("one judge type per weighted estimate; auditMetrics splits by type");
  const weights = new Map(plan.map((row) => [row.stratumId, row.weight] as const));
  return checked.map((unit) => ({ unit, weight: weights.get(unit.stratumId) as number }));
}
