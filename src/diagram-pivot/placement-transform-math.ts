// engram.sparx-bridge/0.1 — affine placement transform validation & math (helper for placement-transform.ts).
// Validates view transforms, computes mirrored extentHeight safely, and enforces
// finite coordinates plus <= 1 unit round-trip fidelity on every transform call.
import { deepFreeze, isRecord, join } from "./check-internal.js";
import { extDiag, refuseExt } from "./sparx-ext.js";
import type { SparxExtDiagnostic, SparxExtRefused } from "./sparx-ext.js";
import { SPARX_GEOM_FRAME, validatePlacement } from "./sparx-geom.js";
import type { Placement, WaypointTuple } from "./sparx-geom.js";

export interface ViewPlacementTransform {
  readonly view: string; readonly frame: typeof SPARX_GEOM_FRAME; readonly origin: readonly [number, number];
  readonly scale: number; readonly mirror: boolean; readonly extentHeight?: number;
}
export type TransformCheckResult = { readonly status: "ok"; readonly transform: ViewPlacementTransform } | SparxExtRefused;
export type TransformPlacementResult = { readonly status: "ok"; readonly placement: Placement } | SparxExtRefused;

const FIELDS = ["extentHeight", "frame", "mirror", "origin", "scale", "view"] as const;
const clean = (n: number): number => (Object.is(n, -0) ? 0 : n);
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const bad = (path: string, message: string): SparxExtDiagnostic => extDiag("codec-input-invalid", path, message);

export function validateViewTransform(value: unknown, path = "transform"): TransformCheckResult {
  if (!isRecord(value)) return refuseExt([bad(path, "transform is an object")]);
  const out: SparxExtDiagnostic[] = [];
  for (const k of Object.keys(value)) if (!(FIELDS as readonly string[]).includes(k)) out.push(bad(join(path, k), `unknown field: ${k}`));
  if (typeof value.view !== "string" || value.view.trim().length === 0) out.push(bad(join(path, "view"), "view is non-blank"));
  if (value.frame !== SPARX_GEOM_FRAME) out.push(extDiag("codec-frame-unsupported", join(path, "frame"), `frame must be ${SPARX_GEOM_FRAME}`));
  if (!Array.isArray(value.origin) || value.origin.length !== 2 || !Object.hasOwn(value.origin, 0) || !Object.hasOwn(value.origin, 1) || !isNum(value.origin[0]) || !isNum(value.origin[1])) {
    out.push(bad(join(path, "origin"), "origin is [x, y] finite numbers"));
  }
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
  if (!isRecord(placements)) return undefined;
  let max = -Infinity;
  for (const occ of Object.keys(placements)) {
    const checked = validatePlacement(placements[occ], `placements.${occ}`);
    if (checked.status !== "ok") return undefined;
    const pl = checked.placement;
    if ("box" in pl) {
      const top = pl.box[1] + pl.box[3];
      if (!isNum(top)) return undefined;
      max = Math.max(max, top);
    } else {
      for (let i = 0; i < pl.waypoints.length; i += 1) max = Math.max(max, pl.waypoints[i]![1]);
    }
  }
  return Number.isFinite(max) ? clean(max) : undefined;
}

function mapPoint(tx: ViewPlacementTransform, x: number, y: number, h: number, inverse: boolean): WaypointTuple {
  const [ox, oy] = tx.origin, s = tx.scale;
  if (!inverse) return [clean((x - ox) * s), clean(((tx.mirror ? tx.extentHeight! - (y + h) : y) - oy) * s)];
  const yDown = y / s + oy;
  return [clean(x / s + ox), clean(tx.mirror ? tx.extentHeight! - yDown - h : yDown)];
}

function rawTransform(tx: ViewPlacementTransform, placement: Placement, inverse: boolean): Placement {
  if ("box" in placement) {
    const [x, y, w, h] = placement.box, s = tx.scale;
    const nw = clean(inverse ? w / s : w * s), nh = clean(inverse ? h / s : h * s);
    return { box: [...mapPoint(tx, x, y, inverse ? nh : h, inverse), nw, nh] as const };
  }
  return { waypoints: placement.waypoints.map(([x, y]) => mapPoint(tx, x, y, 0, inverse)) };
}

function roundTripDiagnostics(orig: Placement, rt: Placement): SparxExtDiagnostic[] {
  const out: SparxExtDiagnostic[] = [];
  if ("box" in orig && "box" in rt) {
    for (let i = 0; i < 4; i += 1) {
      if (!isNum(rt.box[i]) || Math.abs(rt.box[i]! - orig.box[i]!) > 1) {
        out.push(bad(`placement.box[${i}]`, "transform round-trip error exceeds 1 unit"));
      }
    }
    return out;
  }
  if ("waypoints" in orig && "waypoints" in rt) {
    for (let i = 0; i < orig.waypoints.length; i += 1) {
      const [ox, oy] = orig.waypoints[i]!, [rx, ry] = rt.waypoints[i]!;
      if (!isNum(rx) || !isNum(ry) || Math.abs(rx - ox) > 1 || Math.abs(ry - oy) > 1) {
        out.push(bad(`placement.waypoints[${i}]`, "transform round-trip error exceeds 1 unit"));
      }
    }
  }
  return out;
}

function applyTransform(transform: ViewPlacementTransform, placement: Placement, inverse: boolean): TransformPlacementResult {
  const tx = validateViewTransform(transform);
  if (tx.status !== "ok") return tx;
  const pl = validatePlacement(placement);
  if (pl.status !== "ok") return refuseExt(pl.diagnostics.map((d) => extDiag(d.code, d.path ?? "placement", d.message)));
  const mapped = validatePlacement(rawTransform(tx.transform, pl.placement, inverse));
  if (mapped.status !== "ok") return refuseExt(mapped.diagnostics.map((d) => extDiag(d.code, d.path ?? "placement", d.message)));
  const rtErrors = roundTripDiagnostics(pl.placement, rawTransform(tx.transform, mapped.placement, !inverse));
  return rtErrors.length > 0 ? refuseExt(rtErrors) : deepFreeze({ status: "ok", placement: mapped.placement });
}

export const normalizePlacement = (transform: ViewPlacementTransform, placement: Placement): TransformPlacementResult => applyTransform(transform, placement, false);
export const invertPlacement = (transform: ViewPlacementTransform, placement: Placement): TransformPlacementResult => applyTransform(transform, placement, true);
