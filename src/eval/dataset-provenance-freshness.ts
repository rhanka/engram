// EM-M1b2 (L11b fix r1) B4 (NOTE D-L11b §3): the frozen dev list is the manifest's own `dev`
// `itemIdsDigest`, covered by the manifest digest like every other commitment — no card member and no
// evidence record carries it, so a swap is a new dataset version and nothing else. A consumer that is
// about to read a dev list proves it with `isFreshDev`, refusing on `DEV_STALE_DIGEST`.
import { itemIdsDigestOf } from "./dataset-blocks.js";
import type { ProvenanceResult } from "./dataset-provenance-types.js";

export const DEV_STALE_DIGEST = "DEV_STALE_DIGEST";

export function isFreshDev(result: ProvenanceResult, devItemIds: readonly string[]): boolean {
  return result.devFresh && itemIdsDigestOf(devItemIds) === result.devItemDigest;
}
