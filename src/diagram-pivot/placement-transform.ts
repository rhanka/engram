// engram.sparx-bridge/0.1 — per-view affine placement transform persistence (SH3 erratum).
// Persists tool origin, uniform scale > 0, mirror flag and mirrored extentHeight
// per view inside the hash-pinned document extension holder (never in pivot or
// CodecState), and normalises/inverts boxes and ordered waypoints in engram-scene-px/1.
import { canonicalBytes } from "../ontology-guardian/canonical.js";
import { deepFreeze, isRecord, join } from "./check-internal.js";
import { compareCodePoints } from "./order.js";
import { extDiag, readDocumentExtension, refuseExt, upsertDocumentExtension } from "./sparx-ext.js";
import type { DocumentExtensionHolder, ExtensionSealResult, SparxExtDiagnostic, SparxExtRefused } from "./sparx-ext.js";
import { SPARX_GEOM_FRAME, validatePlacement } from "./sparx-geom.js";
import type { Placement, WaypointTuple } from "./sparx-geom.js";

export const PLACEMENT_TRANSFORM_NAMESPACE = "engram.sparx-bridge/placement-transform/1" as const;
export interface ViewPlacementTransform {
  readonly view: string; readonly frame: typeof SPARX_GEOM_FRAME; readonly origin: readonly [number, number];
  readonly scale: number; readonly mirror: boolean; readonly extentHeight?: number;
}
export type TransformCheckResult = { readonly status: "ok"; readonly transform: ViewPlacementTransform } | SparxExtRefused;
export type TransformPlacementResult = { readonly status: "ok"; readonly placement: Placement } | SparxExtRefused;
export type RecoverPlacementsResult = { readonly status: "ok"; readonly transform: ViewPlacementTransform; readonly placements: Readonly<Record<string, Placement>> } | SparxExtRefused;

const FIELDS = ["extentHeight", "frame", "mirror", "origin", "scale", "view"] as const;
const ENCODER = new TextEncoder(), DECODER = new TextDecoder("utf-8", { fatal: true });
const clean = (n: number): number => (Object.is(n, -0) ? 0 : n);
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const bad = (path: string, message: string): SparxExtDiagnostic => extDiag("codec-input-invalid", path, message);
export const transformExtensionId = (view: string): string => `placement-transform:${view}`;

export function validateViewTransform(value: unknown, path = "transform"): TransformCheckResult {
  if (!isRecord(value)) return refuseExt([bad(path, "transform is an object")]);
  const out: SparxExtDiagnostic[] = [];
  for (const k of Object.keys(value)) if (!(FIELDS as readonly string[]).includes(k)) out.push(bad(join(path, k), `unknown field: ${k}`));
  if (typeof value.view !== "string" || value.view.trim().length === 0) out.push(bad(join(path, "view"), "view is non-blank"));
  if (value.frame !== SPARX_GEOM_FRAME) out.push(extDiag("codec-frame-unsupported", join(path, "frame"), `frame must be ${SPARX_GEOM_FRAME}`));
  if (!Array.isArray(value.origin) || value.origin.length !== 2 || !isNum(value.origin[0]) || !isNum(value.origin[1])) out.push(bad(join(path, "origin"), "origin is [x, y] finite numbers"));
  if (!isNum(value.scale) || value.scale <= 0) out.push(bad(join(path, "scale"), "scale is a finite number > 0"));
  if (typeof value.mirror !== "boolean") out.push(bad(join(path, "mirror"), "mirror is a boolean"));
  else if (value.mirror && !isNum(value.extentHeight)) out.push(bad(join(path, "extentHeight"), "extentHeight is required when mirrored"));
  else if (!value.mirror && value.extentHeight !== undefined) out.push(bad(join(path, "extentHeight"), "extentHeight is only allowed when mirrored"));
  if (out.length > 0) return refuseExt(out);
  const o = value.origin as readonly [number, number];
  const base = { view: value.view as string, frame: SPARX_GEOM_FRAME, origin: [clean(o[0]), clean(o[1])] as const, scale: clean(value.scale as number), mirror: value.mirror as boolean };
  return deepFreeze({ status: "ok", transform: value.mirror ? { ...base, extentHeight: clean(value.extentHeight as number) } : base });
}

export function computeExtentHeight(placements: Readonly<Record<string, Placement>>): number | undefined {
  let max = -Infinity;
  for (const pl of Object.values(placements)) {
    if ("box" in pl) { if (!isNum(pl.box[1]) || !isNum(pl.box[3])) return undefined; max = Math.max(max, pl.box[1] + pl.box[3]); }
    else for (const pt of pl.waypoints) { if (!isNum(pt[1])) return undefined; max = Math.max(max, pt[1]); }
  }
  return Number.isFinite(max) ? clean(max) : undefined;
}

function mapPoint(tx: ViewPlacementTransform, x: number, y: number, h: number, inverse: boolean): WaypointTuple {
  const [ox, oy] = tx.origin, s = tx.scale;
  if (!inverse) return [clean((x - ox) * s), clean(((tx.mirror ? tx.extentHeight! - (y + h) : y) - oy) * s)];
  const yDown = y / s + oy;
  return [clean(x / s + ox), clean(tx.mirror ? tx.extentHeight! - yDown - h : yDown)];
}

function applyTransform(transform: ViewPlacementTransform, placement: Placement, inverse: boolean): TransformPlacementResult {
  const tx = validateViewTransform(transform);
  if (tx.status !== "ok") return tx;
  const pl = validatePlacement(placement);
  if (pl.status !== "ok") return refuseExt(pl.diagnostics.map((d) => extDiag(d.code, d.path ?? "placement", d.message)));
  if ("box" in pl.placement) {
    const [x, y, w, h] = pl.placement.box, s = tx.transform.scale;
    const nw = clean(inverse ? w / s : w * s), nh = clean(inverse ? h / s : h * s);
    return deepFreeze({ status: "ok", placement: { box: [...mapPoint(tx.transform, x, y, inverse ? nh : h, inverse), nw, nh] as const } });
  }
  return deepFreeze({ status: "ok", placement: { waypoints: pl.placement.waypoints.map(([x, y]) => mapPoint(tx.transform, x, y, 0, inverse)) } });
}

export const normalizePlacement = (transform: ViewPlacementTransform, placement: Placement): TransformPlacementResult => applyTransform(transform, placement, false);
export const invertPlacement = (transform: ViewPlacementTransform, placement: Placement): TransformPlacementResult => applyTransform(transform, placement, true);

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
    placements[occ] = inv.placement;
  }
  return deepFreeze({ status: "ok", transform: loaded.transform, placements });
}
