// EM-J2b (SPEC s5.4): tie-break budget authority — K_max computation, closed budget shape and the
// pure key planning (dedup, ascending order, cache partition) the runner dispatches by.
import type { TieBreakBudget } from "./judge-manifest.js";
import { byString, fail } from "./judge-run-closed.js";
import type { Sha256Hex } from "./judge-types.js";

export type { TieBreakBudget };
const LIVE_DISPOSITIONS: readonly string[] = ["live_resolved", "live_abstained", "live_failed"];

/** Strict closed record: prototype exactly Object.prototype, own keys only, no symbol keys, no
 * accessors. Every value is read once from its own data descriptor into a frozen snapshot, so a
 * later read can never answer differently from the one the caller validated (B3). */
export function strictRecord(
  value: unknown,
  required: readonly string[],
  optional: readonly string[],
  what: string,
): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    fail(`${what} must be an object`);
  }
  if (Object.getPrototypeOf(value) !== Object.prototype) {
    fail(`${what} must have Object.prototype as its prototype`);
  }
  const keys = Reflect.ownKeys(value);
  for (const key of keys) {
    if (typeof key !== "string") {
      fail(`${what} must not carry symbol keys`);
    }
  }
  const allowed = [...required, ...optional];
  for (const key of keys as string[]) {
    if (!allowed.includes(key)) {
      fail(`${what} must be closed`);
    }
  }
  for (const key of required) {
    if (!Object.hasOwn(value, key)) {
      fail(`${what} is missing a required key`);
    }
  }
  const snapshot: Record<string, unknown> = {};
  for (const key of allowed) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (descriptor === undefined) {
      continue;
    }
    if (!Object.hasOwn(descriptor, "value")) {
      fail(`${what} must not carry accessor properties`);
    }
    Object.defineProperty(snapshot, key, {
      value: descriptor.value,
      enumerable: true,
      writable: false,
      configurable: false,
    });
  }
  return Object.freeze(snapshot);
}

/** Closed tieBreakBudget: finite rate in [0, 1], optional integer call ceiling >= 0. */
export function validateTieBreakBudget(value: unknown): TieBreakBudget {
  const record = strictRecord(value, ["maxTieBreakRate"], ["maxTieBreakCalls"], "tieBreakBudget");
  const rate = record.maxTieBreakRate;
  if (typeof rate !== "number" || !Number.isFinite(rate) || rate < 0 || rate > 1) {
    fail("maxTieBreakRate must be a finite number in [0, 1]");
  }
  if (!Object.hasOwn(record, "maxTieBreakCalls")) {
    return Object.freeze({ maxTieBreakRate: rate });
  }
  const calls = record.maxTieBreakCalls;
  if (typeof calls !== "number" || !Number.isInteger(calls) || calls < 0) {
    fail("maxTieBreakCalls must be an integer >= 0");
  }
  return Object.freeze({ maxTieBreakRate: rate, maxTieBreakCalls: calls });
}

/** K_max = min(C_max ?? Infinity, floor(c_rate x N_judge)) (SPEC s5.4). */
export function computeKMax(budget: TieBreakBudget, nJudge: number): number {
  const checked = validateTieBreakBudget(budget);
  if (!Number.isInteger(nJudge) || nJudge < 0) {
    fail("N_judge must be a non-negative integer");
  }
  const byRate = Math.floor(checked.maxTieBreakRate * nJudge);
  const byCalls = checked.maxTieBreakCalls ?? Number.POSITIVE_INFINITY;
  return Math.min(byCalls, byRate);
}

/** Deduplicated strictly ascending UTF-8 judge keys: the one canonical dispatch order. */
export function uniqueAscendingKeys(keys: readonly Sha256Hex[]): readonly Sha256Hex[] {
  const unique = [...new Set(keys)];
  unique.sort(byString);
  return Object.freeze(unique);
}

export interface TieBreakKeyPartition {
  readonly cachedKeys: readonly Sha256Hex[];
  readonly missedKeys: readonly Sha256Hex[];
}

/** Cache-first split of an ascending key list; both halves keep ascending order. */
export function partitionByCacheKeys(
  keysAscending: readonly Sha256Hex[],
  isCached: (judgeKey: Sha256Hex) => boolean,
): TieBreakKeyPartition {
  const cachedKeys: Sha256Hex[] = [];
  const missedKeys: Sha256Hex[] = [];
  for (const key of keysAscending) {
    if (isCached(key)) {
      cachedKeys.push(key);
    } else {
      missedKeys.push(key);
    }
  }
  return Object.freeze({ cachedKeys: Object.freeze(cachedKeys), missedKeys: Object.freeze(missedKeys) });
}

/** Every attempted live third-judge call consumes one budget unit, whatever its outcome. */
export function consumesTieBreakBudget(disposition: string): boolean {
  return LIVE_DISPOSITIONS.includes(disposition);
}
