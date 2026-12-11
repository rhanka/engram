// EM-J2b split (SPEC s5.4): tie-break dispatch planning — cache-first resolution independent
// of K_max, then ascending missed keys with the budget-cap check strictly before availability.
import { partitionByCacheKeys, uniqueAscendingKeys } from "./judge-budget.js";
import type { Dispatch, JudgeRunCoreInput, JudgeRunUnit } from "./judge-run-closed.js";
import { dispatchSeat, verdictDispatch, type CacheLookup } from "./judge-run-dispatch.js";
import type { Sha256Hex } from "./judge-types.js";

export interface TiePlan {
  readonly byKey: ReadonlyMap<Sha256Hex, Dispatch>;
  readonly sourceByKey: ReadonlyMap<Sha256Hex, Sha256Hex>;
  readonly capStopped: boolean;
}

export interface TiePlanOptions {
  readonly tieBreakEnabled: boolean;
  readonly kMax: number;
  readonly tieCacheLookup: CacheLookup | null;
}

/** Disabled partitions plan no dispatch and no cache consultation at all. */
export async function planTieBreaks(
  input: JudgeRunCoreInput,
  opts: TiePlanOptions,
  keyTs: readonly Sha256Hex[],
  unitByKey: ReadonlyMap<Sha256Hex, JudgeRunUnit>,
): Promise<TiePlan> {
  const byKey = new Map<Sha256Hex, Dispatch>();
  const sourceByKey = new Map<Sha256Hex, Sha256Hex>();
  const uniqueKeys = uniqueAscendingKeys(keyTs);
  if (!opts.tieBreakEnabled) {
    for (const key of uniqueKeys) {
      byKey.set(key, { kind: "disabled_partition" });
    }
    return { byKey, sourceByKey, capStopped: false };
  }
  const isCached = (key: Sha256Hex): boolean => opts.tieCacheLookup !== null && opts.tieCacheLookup(key) !== null;
  const parts = partitionByCacheKeys(uniqueKeys, isCached);
  for (const key of parts.cachedKeys) {
    const verdict = opts.tieCacheLookup!(key)!;
    byKey.set(key, verdictDispatch(verdict));
    sourceByKey.set(key, verdict.sourceManifestDigest);
  }
  let attempted = 0;
  let capped = false;
  for (const key of parts.missedKeys) {
    if (capped || attempted === opts.kMax) {
      capped = true;
      byKey.set(key, { kind: "budget_cap_stopped" });
      continue;
    }
    const call = await dispatchSeat(input.port, input.trio.tieBreaker, unitByKey.get(key)!);
    byKey.set(key, call);
    if (call.kind !== "unavailable") {
      attempted += 1;
    }
  }
  return { byKey, sourceByKey, capStopped: capped };
}
