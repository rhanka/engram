import { invalid } from "./check-internal.js";
import { BOX_FIELDS, POINT_FIELDS, type PivotDocument, type PivotGeometry, type PivotView } from "./contract-fields.js";
import { compareCodePoints } from "./order.js";
import type { CodecDiagnostic } from "./port.js";
import { PLACEMENT_CODE_KINDS, placementRefusal, type PlacementFlag, type PlacementRefusal } from "./placement-codes.js";

const BOX_MAPS = ["boxes", "labels", "zoneBoxes"] as const;
export type PlacementDiagnostic = CodecDiagnostic | PlacementRefusal;

export function orderPlacementDiagnostics<T extends { path?: string; code: string }>(diagnostics: T[]): T[] {
  return diagnostics.sort((a, b) => compareCodePoints(a.path ?? "", b.path ?? "") || compareCodePoints(a.code, b.code));
}

function parentFlags(view: PivotView, entry: PivotGeometry, path: string): PlacementFlag[] {
  const flags: PlacementFlag[] = [];
  for (const { occurrence: key, parent, nestedBy } of view.nodes) {
    if (parent === undefined || nestedBy === undefined) continue;
    if (!Object.hasOwn(entry.boxes, key) || !Object.hasOwn(entry.boxes, parent)) continue;
    const child = entry.boxes[key]!;
    const container = entry.boxes[parent]!;
    const dx = child.x - container.x;
    const dy = child.y - container.y;
    const overflow = {
      left: Math.max(0, -dx), top: Math.max(0, -dy),
      right: Math.max(0, dx + (child.width - container.width)),
      bottom: Math.max(0, dy + (child.height - container.height)),
    };
    if (Object.values(overflow).some((amount) => amount > 1)) flags.push({
      code: "codec-placement-outside-parent", kind: PLACEMENT_CODE_KINDS["codec-placement-outside-parent"],
      key, parent, overflow, path: `${path}.boxes.${key}`,
      message: `child ${key} exceeds parent ${parent} by more than one scene unit`,
    });
  }
  return flags;
}

const PLACED_MAPS = ["boxes", "routes", "labels", "zoneBoxes"] as const;
type PlacedMap = (typeof PLACED_MAPS)[number];

function nonFiniteOf(entry: PivotGeometry, key: string, path: string): PlacementRefusal | undefined {
  for (const map of BOX_MAPS) { const box = (entry[map] ?? {})[key]; if (box === undefined) continue; for (const field of BOX_FIELDS) { const value = box[field]; if (typeof value === "number" && !Number.isFinite(value)) return placementRefusal("codec-placement-non-finite", `${path}.${map}.${key}.${field}`, `${field} must be finite`); } }
  const route = entry.routes?.[key]; if (route !== undefined) for (let i = 0; i < route.length; i += 1) for (const field of POINT_FIELDS) { const value = route[i]![field]; if (typeof value === "number" && !Number.isFinite(value)) return placementRefusal("codec-placement-non-finite", `${path}.routes.${key}[${i}].${field}`, `${field} must be finite`); }
  return undefined;
}
function checkEntry(entry: PivotGeometry, view: PivotView, path: string, diagnostics: PlacementDiagnostic[]): void {
  const before = diagnostics.length;
  const nodes = new Set(view.nodes.map((node) => node.occurrence));
  const edges = new Set(view.edges.map((edge) => edge.occurrence));
  const zones = new Set((view.zones ?? []).map((zone) => zone.zone));
  const provenance = entry.provenance ?? {};
  const inMap = (map: PlacedMap, key: string): boolean => Object.hasOwn(entry[map] ?? {}, key);
  const keys = new Set<string>([...PLACED_MAPS.flatMap((map) => Object.keys(entry[map] ?? {})), ...Object.keys(provenance)]);
  for (const key of keys) {
    const node = nodes.has(key); const edge = edges.has(key); const zone = zones.has(key);
    const placedMaps = PLACED_MAPS.filter((map) => inMap(map, key));
    const unknownMap = placedMaps.find((map) => map === "zoneBoxes" ? !zone : !node && !edge && !zone);
    if (unknownMap !== undefined) {
      diagnostics.push(placementRefusal("codec-placement-unknown-occurrence", `${path}.${unknownMap}.${key}`, `${key} is unknown in view ${entry.view} for ${unknownMap}`));
      continue;
    }
    if (placedMaps.length === 0 && !node && !edge && !zone) {
      diagnostics.push(placementRefusal("codec-placement-unknown-occurrence", `${path}.provenance.${key}`, `${key} is unknown in view ${entry.view} for provenance`));
      continue;
    }
    if (inMap("boxes", key) && inMap("routes", key)) {
      diagnostics.push(placementRefusal("codec-placement-duplicate", `${path}.routes.${key}`, `${key} has multiple placements in view ${entry.view}`));
      continue;
    }
    const wrongMap = placedMaps.find((map) => (map === "boxes" && !node) || (map === "routes" && !edge) || (map === "labels" && !node && !edge));
    if (wrongMap !== undefined) {
      diagnostics.push(placementRefusal("codec-placement-wrong-kind", `${path}.${wrongMap}.${key}`, `${key} cannot be placed in ${wrongMap}`));
      continue;
    }
    const nonFinite = nonFiniteOf(entry, key, path);
    if (nonFinite !== undefined) { diagnostics.push(nonFinite); continue; }
    if ((placedMaps.length > 0) !== Object.hasOwn(provenance, key)) {
      diagnostics.push(placementRefusal("codec-placement-provenance-missing", `${path}.provenance.${key}`, `${key} requires both placement and provenance`));
      continue;
    }
    let valued = false;
    for (const map of BOX_MAPS) {
      if (valued || !inMap(map, key)) continue;
      const box = (entry[map] ?? {})[key]!;
      for (const code of ["codec-placement-negative-size", "codec-placement-degenerate-size"] as const) {
        if (valued) break;
        for (const field of ["width", "height"] as const) {
          const bad = code === "codec-placement-negative-size" ? box[field] < 0 : box[field] === 0;
          if (!bad) continue;
          diagnostics.push(placementRefusal(code, `${path}.${map}.${key}.${field}`, `${field} is ${code === "codec-placement-negative-size" ? "negative" : "zero"}`));
          valued = true; break;
        }
      }
    }
    if (!valued && inMap("routes", key) && entry.routes[key]!.length < 2) {
      diagnostics.push(placementRefusal("codec-placement-route-short", `${path}.routes.${key}`, "a route requires at least two points"));
    }
  }
  const expectedOrigin = Object.values(provenance).includes("author") ? "preserved" : "scene";
  if (diagnostics.length === before && entry.origin !== expectedOrigin) diagnostics.push(invalid(`${path}.origin`, `origin must be ${expectedOrigin} for this provenance`));
}

export function checkPlacements(pivot: PivotDocument): { diagnostics: PlacementDiagnostic[]; flags: PlacementFlag[] } {
  const views = new Map<string, PivotView | undefined>();
  for (const view of pivot.views) views.set(view.view, views.has(view.view) ? undefined : view);
  const seen = new Set<string>();
  const diagnostics: PlacementDiagnostic[] = [];
  const flagEntries: { view: PivotView; entry: PivotGeometry; path: string }[] = [];
  (pivot.geometry ?? []).forEach((entry, index) => {
    const path = `geometry[${index}]`;
    const view = views.get(entry.view);
    if (!view || seen.has(entry.view)) {
      diagnostics.push(placementRefusal("codec-placement-unknown-view", `${path}.view`, `view ${entry.view} must resolve uniquely and have one geometry entry`));
      return;
    }
    seen.add(entry.view);
    checkEntry(entry, view, path, diagnostics);
    flagEntries.push({ view, entry, path });
  });
  const flags = diagnostics.length ? [] : flagEntries.flatMap(({ view, entry, path }) => parentFlags(view, entry, path));
  return { diagnostics: orderPlacementDiagnostics(diagnostics), flags: orderPlacementDiagnostics(flags) };
}
