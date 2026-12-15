// engram.sparx-bridge/0.1 — occurrence-keyed Placement geometry (lot SH3).
// Covers boxes and ordered connector waypoints in the pinned engram-scene-px/1
// frame (absolute, top-left, +x right, +y down). Pivot geometry-facet code lives
// in the IP lots; this module owns the codec-layer occurrence Placement maps.
import { digestOfPreimage } from "../ontology-guardian/canonical.js";
import type { CodecDiagnostic, Refused } from "./port.js";
import type { Placement } from "./port-change.js";
import { deepFreeze, invalid, isRecord, join, refuse, unknownFields } from "./check-internal.js";
import { compareCodePoints } from "./order.js";

export type { Placement };
export const SPARX_GEOM_FRAME = "engram-scene-px/1" as const;
export type BoxTuple = readonly [number, number, number, number];
export type WaypointTuple = readonly [number, number];

export interface SparxViewPlacements {
  readonly view: string;
  readonly frame: typeof SPARX_GEOM_FRAME;
  readonly placements: Readonly<Record<string, Placement>>;
}
export type PlacementCheckResult = { readonly status: "ok"; readonly placement: Placement } | Refused;
export type ViewPlacementsResult =
  | { readonly status: "ok"; readonly viewPlacements: SparxViewPlacements; readonly digest: string }
  | Refused;

const VIEW_FIELDS = ["frame", "placements", "view"] as const;
const clean = (n: number): number => (Object.is(n, -0) ? 0 : n);
const isFiniteNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const setOwn = <T>(target: Record<string, T>, key: string, value: T): void => {
  Object.defineProperty(target, key, { value, enumerable: true, configurable: true, writable: true });
};

function checkBox(raw: unknown, path: string, out: CodecDiagnostic[]): BoxTuple | undefined {
  if (!Array.isArray(raw) || raw.length !== 4) { out.push(invalid(path, "box is [x, y, width, height]")); return undefined; }
  for (let i = 0; i < 4; i += 1) {
    if (!Object.hasOwn(raw, i) || !isFiniteNum(raw[i])) out.push(invalid(`${path}[${i}]`, "box coordinate is a finite number"));
  }
  if (Object.hasOwn(raw, 2) && isFiniteNum(raw[2]) && raw[2] < 0) out.push(invalid(`${path}[2]`, "box width is >= 0"));
  if (Object.hasOwn(raw, 3) && isFiniteNum(raw[3]) && raw[3] < 0) out.push(invalid(`${path}[3]`, "box height is >= 0"));
  return out.length > 0 ? undefined : [clean(raw[0] as number), clean(raw[1] as number), clean(raw[2] as number), clean(raw[3] as number)];
}

function checkWaypoints(raw: unknown, path: string, out: CodecDiagnostic[]): readonly WaypointTuple[] | undefined {
  if (!Array.isArray(raw) || raw.length < 2) { out.push(invalid(path, "waypoints has at least 2 [x, y] points")); return undefined; }
  const pts: WaypointTuple[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const pt = Object.hasOwn(raw, i) ? raw[i] : undefined;
    if (!Array.isArray(pt) || pt.length !== 2 || !Object.hasOwn(pt, 0) || !Object.hasOwn(pt, 1) || !isFiniteNum(pt[0]) || !isFiniteNum(pt[1])) {
      out.push(invalid(`${path}[${i}]`, "waypoint is [x, y] finite numbers"));
      continue;
    }
    pts.push([clean(pt[0]), clean(pt[1])]);
  }
  return out.length > 0 ? undefined : pts;
}

export function validatePlacement(value: unknown, path = "placement"): PlacementCheckResult {
  if (!isRecord(value)) return refuse([invalid(path, "placement is an object")]);
  const keys = Object.keys(value);
  if (keys.length !== 1 || (keys[0] !== "box" && keys[0] !== "waypoints")) {
    return refuse([invalid(path, "placement has exactly one key: box or waypoints")]);
  }
  const out: CodecDiagnostic[] = [];
  if (keys[0] === "box") {
    const box = checkBox(value.box, join(path, "box"), out);
    return box ? deepFreeze({ status: "ok", placement: { box } }) : refuse(out);
  }
  const waypoints = checkWaypoints(value.waypoints, join(path, "waypoints"), out);
  return waypoints ? deepFreeze({ status: "ok", placement: { waypoints } }) : refuse(out);
}

export function sealViewPlacements(input: SparxViewPlacements): ViewPlacementsResult {
  if (!isRecord(input)) return refuse([invalid("", "view placements is an object")]);
  const out: CodecDiagnostic[] = [];
  unknownFields(input, VIEW_FIELDS, "", out);
  if (typeof input.view !== "string" || input.view.trim().length === 0) out.push(invalid("view", "view is a non-blank string"));
  if (input.frame !== SPARX_GEOM_FRAME) {
    out.push({ kind: "refused", code: "codec-frame-unsupported", path: "frame", message: `frame must be ${SPARX_GEOM_FRAME}` });
  }
  if (!isRecord(input.placements)) {
    out.push(invalid("placements", "placements is a record keyed by occurrence"));
    return refuse(out);
  }
  const ordered: Record<string, Placement> = {};
  for (const occ of Object.keys(input.placements).sort(compareCodePoints)) {
    if (occ.trim().length === 0) { out.push(invalid("placements", "occurrence key is non-blank")); continue; }
    const checked = validatePlacement(input.placements[occ], `placements.${occ}`);
    if (checked.status !== "ok") out.push(...checked.diagnostics);
    else setOwn(ordered, occ, checked.placement);
  }
  if (out.length > 0) return refuse(out);
  const viewPlacements: SparxViewPlacements = { view: input.view as string, frame: SPARX_GEOM_FRAME, placements: ordered };
  return deepFreeze({ status: "ok", viewPlacements, digest: digestOfPreimage(viewPlacements) });
}

export function openViewPlacements(value: unknown, expectedDigest?: string): ViewPlacementsResult {
  const sealed = sealViewPlacements(value as SparxViewPlacements);
  if (sealed.status !== "ok") return sealed;
  if (expectedDigest !== undefined && sealed.digest !== expectedDigest) {
    return refuse([invalid("digest", "placement digest mismatch")]);
  }
  return sealed;
}
