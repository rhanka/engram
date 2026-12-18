import { deepFreeze } from "../check-internal.js";
import type { ThemeRegistry } from "./theme-profile.js";
import profiles from "./theme-profile.json" with { type: "json" };

// Release receipts in ds-pins.json. The independent allowlist owns the public triples.
// Only take bodies from the published registry in manifest order. readProfile verifies
// identity and digest after resolving every slot, including unused assignments.
const approvals = [
  ["entropic.dark", "d9ea34379b732e17a41158399e70c7e9ed4f6b6d267af372bb52a9461253952a"],
  ["entropic.light", "b359c48d6dab9154eaacd4e46082971cc8f74383b4d1022ad60abedacf7d21c1"],
  ["forge.dark", "1d88cbbcad347e0773f5616b511aa489baa990874995f518f0c52ebdc784feb4"],
  ["forge.light", "070963602d63cc6d93d05ab3cbf340277b0d4acc1939524898eddda54992a2b1"],
  ["sent-tech.dark", "e5864ef0cd73273f851e2ab757ab942a12e25eaf0338a84f1e5f3018d8db676e"],
  ["sent-tech.light", "3313df86a0f55fd814b5727114c6054d7dc4c2c1354f8974361a0168754062e0"],
] as const;

export const registry: ThemeRegistry = deepFreeze(approvals.map(([id, contentDigest], i) => ({
  pin: { id, version: "1.0.1", contentDigest }, body: profiles[i]?.body,
})));

export const shapesPin = Object.freeze({
  id: "ds:diagram-shapes", version: "1",
  contentDigest: "5ffbb36792e08f6bab2819bdce2f3b942fcb861c22af0b6686df42158ec18e38",
});
