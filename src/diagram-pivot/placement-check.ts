import { invalid } from "./check-internal.js";
import type { PivotBox, PivotDocument, PivotGeometry, PivotView } from "./contract-fields.js";
import { compareCodePoints } from "./order.js";
import type { CodecDiagnostic } from "./port.js";
import { PLACEMENT_CODE_KINDS, placementRefusal, type PlacementFlag, type PlacementRefusal } from "./placement-codes.js";

const BOX_MAPS = ["boxes", "labels", "zoneBoxes"] as const;
export type PlacementDiagnostic = CodecDiagnostic | PlacementRefusal;

export function orderPlacementDiagnostics<T extends { path?: string; code: string }>(diagnostics: T[]): T[] {
  return diagnostics.sort((a, b) => compareCodePoints(a.path ?? "", b.path ?? "") || compareCodePoints(a.code, b.code));
}

function checkBoxes(boxes: Readonly<Record<string, PivotBox>>, path: string, diagnostics: PlacementDiagnostic[]): void {
  for (const [key, box] of Object.entries(boxes)) {
    for (const field of ["width", "height"] as const) {
      if (box[field] < 0) {
        diagnostics.push(placementRefusal("codec-placement-negative-size", `${path}.${key}.${field}`, `${field} is negative`));
      } else if (box[field] === 0) {
        diagnostics.push(placementRefusal("codec-placement-degenerate-size", `${path}.${key}.${field}`, `${field} is zero`));
      }
    }
  }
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

function checkEntry(entry: PivotGeometry, view: PivotView, path: string, previous: Set<string>, diagnostics: PlacementDiagnostic[]): void {
  const nodes = new Set(view.nodes.map((node) => node.occurrence));
  const edges = new Set(view.edges.map((edge) => edge.occurrence));
  const zones = new Set((view.zones ?? []).map((zone) => zone.zone));
  const placed = new Set<string>();
  for (const map of ["boxes", "routes", "labels", "zoneBoxes"] as const) {
    for (const key of Object.keys(entry[map] ?? {})) {
      const field = `${path}.${map}.${key}`;
      const node = nodes.has(key);
      const edge = edges.has(key);
      const zone = zones.has(key);
      if (map === "zoneBoxes" ? !zone : !node && !edge && !zone) {
        diagnostics.push(placementRefusal("codec-placement-unknown-occurrence", field, `${key} is unknown in view ${entry.view} for ${map}`));
      } else if ((map === "boxes" && !node) || (map === "routes" && !edge) || (map === "labels" && !node && !edge)) {
        diagnostics.push(placementRefusal("codec-placement-wrong-kind", field, `${key} cannot be placed in ${map}`));
      }
      if (previous.has(key) || (map === "routes" && Object.hasOwn(entry.boxes, key))) {
        diagnostics.push(placementRefusal("codec-placement-duplicate", field, `${key} has multiple placements in view ${entry.view}`));
      }
      placed.add(key);
    }
  }
  for (const map of BOX_MAPS) checkBoxes(entry[map] ?? {}, `${path}.${map}`, diagnostics);
  for (const [key, route] of Object.entries(entry.routes)) {
    if (route.length < 2) diagnostics.push(placementRefusal("codec-placement-route-short", `${path}.routes.${key}`, "a route requires at least two points"));
  }

  const provenance = entry.provenance ?? {};
  for (const key of new Set([...placed, ...Object.keys(provenance)])) {
    if (placed.has(key) !== Object.hasOwn(provenance, key)) {
      diagnostics.push(placementRefusal("codec-placement-provenance-missing", `${path}.provenance.${key}`, `${key} requires both placement and provenance`));
    }
  }
  const expectedOrigin = Object.values(provenance).includes("author") ? "preserved" : "scene";
  if (entry.origin !== expectedOrigin) diagnostics.push(invalid(`${path}.origin`, `origin must be ${expectedOrigin} for this provenance`));
  for (const key of placed) previous.add(key);
}

export function checkPlacements(pivot: PivotDocument): { diagnostics: PlacementDiagnostic[]; flags: PlacementFlag[] } {
  const views = new Map<string, PivotView | undefined>();
  for (const view of pivot.views) views.set(view.view, views.has(view.view) ? undefined : view);
  const seen = new Map<string, Set<string>>();
  const diagnostics: PlacementDiagnostic[] = [];
  const flagEntries: { view: PivotView; entry: PivotGeometry; path: string }[] = [];
  (pivot.geometry ?? []).forEach((entry, index) => {
    const path = `geometry[${index}]`;
    const view = views.get(entry.view);
    const previous = seen.get(entry.view);
    if (!view || previous) {
      diagnostics.push(placementRefusal("codec-placement-unknown-view", `${path}.view`, `view ${entry.view} must resolve uniquely and have one geometry entry`));
    }
    if (!view) return;
    const placed = previous ?? new Set<string>();
    seen.set(entry.view, placed);
    checkEntry(entry, view, path, placed, diagnostics);
    flagEntries.push({ view, entry, path });
  });
  const flags = diagnostics.length ? [] : flagEntries.flatMap(({ view, entry, path }) => parentFlags(view, entry, path));
  return { diagnostics: orderPlacementDiagnostics(diagnostics), flags: orderPlacementDiagnostics(flags) };
}
