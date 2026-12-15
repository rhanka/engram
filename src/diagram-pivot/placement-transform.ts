// engram.sparx-bridge/0.1 — per-view affine placement transform persistence (SH3 erratum).
// Persists tool origin, uniform scale > 0, mirror flag and mirrored extentHeight
// per view inside the hash-pinned document extension holder (never in pivot or
// CodecState), and normalises/inverts boxes and ordered waypoints in engram-scene-px/1.
import { canonicalBytes } from "../ontology-guardian/canonical.js";
import { deepFreeze, isRecord } from "./check-internal.js";
import { compareCodePoints } from "./order.js";
import { extDiag, readDocumentExtension, refuseExt, upsertDocumentExtension } from "./sparx-ext.js";
import type { DocumentExtensionHolder, ExtensionSealResult, SparxExtDiagnostic, SparxExtRefused } from "./sparx-ext.js";
import type { Placement } from "./sparx-geom.js";
import { computeExtentHeight, invertPlacement, normalizePlacement, validateViewTransform } from "./placement-transform-math.js";
import type { TransformCheckResult, TransformPlacementResult, ViewPlacementTransform } from "./placement-transform-math.js";

export { computeExtentHeight, invertPlacement, normalizePlacement, validateViewTransform };
export type { TransformCheckResult, TransformPlacementResult, ViewPlacementTransform };

export const PLACEMENT_TRANSFORM_NAMESPACE = "engram.sparx-bridge/placement-transform/1" as const;
export type RecoverPlacementsResult = { readonly status: "ok"; readonly transform: ViewPlacementTransform; readonly placements: Readonly<Record<string, Placement>> } | SparxExtRefused;

const ENCODER = new TextEncoder(), DECODER = new TextDecoder("utf-8", { fatal: true });
const bad = (path: string, message: string): SparxExtDiagnostic => extDiag("codec-input-invalid", path, message);
const setOwn = <T>(target: Record<string, T>, key: string, value: T): void => {
  Object.defineProperty(target, key, { value, enumerable: true, configurable: true, writable: true });
};
export const transformExtensionId = (view: string): string => `placement-transform:${view}`;

export function persistViewTransform(holder: DocumentExtensionHolder | undefined, transform: ViewPlacementTransform): ExtensionSealResult {
  const tx = validateViewTransform(transform);
  return tx.status !== "ok" ? tx : upsertDocumentExtension(holder, { id: transformExtensionId(tx.transform.view), namespace: PLACEMENT_TRANSFORM_NAMESPACE, bytes: ENCODER.encode(canonicalBytes(tx.transform)) });
}

export function loadViewTransform(holder: unknown, view: string): TransformCheckResult {
  if (typeof view !== "string" || view.trim().length === 0) return refuseExt([bad("view", "view is non-blank")]);
  const at = `transform.${view}`;
  if (holder === undefined || holder === null) return refuseExt([extDiag("codec-input-missing", at, "missing document extension holder")]);
  const read = readDocumentExtension(holder, transformExtensionId(view));
  if (read.status !== "ok") return read;
  if (!read.extension) return refuseExt([extDiag("codec-input-missing", at, `missing persisted transform for view ${view}`)]);
  if (read.extension.namespace !== PLACEMENT_TRANSFORM_NAMESPACE) return refuseExt([bad(at, "unexpected transform namespace")]);
  let parsed: unknown;
  try { parsed = JSON.parse(DECODER.decode(read.extension.bytes)); } catch { return refuseExt([bad(at, "stored transform payload is not valid UTF-8 JSON")]); }
  const checked = validateViewTransform(parsed, at);
  return checked.status !== "ok" || checked.transform.view === view ? checked : refuseExt([bad(`${at}.view`, "stored transform view does not match")]);
}

export function recoverToolPlacements(holder: unknown, view: string, pivotPlacements: Readonly<Record<string, Placement>>, strict = false): RecoverPlacementsResult {
  if (!isRecord(pivotPlacements)) return refuseExt([bad("placements", "placements is an object")]);
  const loaded = loadViewTransform(holder, view);
  if (loaded.status !== "ok") {
    return strict && Object.keys(pivotPlacements).length > 0 && loaded.diagnostics.every((d) => d.code === "codec-input-missing")
      ? refuseExt([extDiag("codec-strict", `transform.${view}`, `strict export requires a persisted transform for view ${view}`)]) : loaded;
  }
  const placements: Record<string, Placement> = {};
  for (const occ of Object.keys(pivotPlacements).sort(compareCodePoints)) {
    const inv = invertPlacement(loaded.transform, pivotPlacements[occ]!);
    if (inv.status !== "ok") return inv;
    setOwn(placements, occ, inv.placement);
  }
  return deepFreeze({ status: "ok", transform: loaded.transform, placements });
}
