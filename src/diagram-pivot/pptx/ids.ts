import { sha256Hex, tryCanonicalBytes } from "../../ontology-guardian/canonical.js";
import { planInvalid, refuse } from "../check-internal.js";
import type { Refused } from "../port.js";
import type { Identity, Plan } from "./contracts.js";

/** B1. Derive identities in plan order. A collision cannot be resolved by renumbering. */
export function slideIds(plan: Plan): { readonly status: "ok"; readonly identities: readonly Identity[] } | Refused {
  const identities: Identity[] = [];
  const keys = new Set<string>();
  const ids = new Set<number>();
  for (const [i, { pageId, continuationIndex, slideKey }] of plan.entries()) {
    const path = `plan[${i}]`;
    if (!Number.isSafeInteger(continuationIndex) || continuationIndex < 0) {
      return refuse([planInvalid(path + ".continuationIndex", "expected a non-negative integer")]);
    }
    const key = tryCanonicalBytes([pageId, continuationIndex]);
    if (key === null || key !== slideKey) {
      return refuse([planInvalid(path + ".slideKey", "expected canonical [pageId, continuationIndex]")]);
    }
    if (keys.has(key)) return refuse([planInvalid(path + ".slideKey", "duplicate slide key")]);
    const slideId = 256 + (Number.parseInt(sha256Hex(key).slice(0, 8), 16) >>> 2);
    if (ids.has(slideId)) return refuse([planInvalid(path + ".slideId", "slide ID collision")]);
    keys.add(key);
    ids.add(slideId);
    identities.push({ slideKey, slideId });
  }
  return { status: "ok", identities };
}
