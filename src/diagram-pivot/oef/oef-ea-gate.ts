// O6 measures the first tool export against the projection of the second.
// Only counts leave the CLI. Bindings and occurrence keys stay local.
import { refuse } from "../check-internal.js";
import { OEF_DESCRIPTOR } from "../sparx-descriptors.js";
import { sealSparxState } from "../sparx-state.js";
import { projectOef, type OefProjectionResult } from "./oef-map.js";
import { writeOefProjection } from "./oef-write.js";

type Projection = Extract<OefProjectionResult, { status: "ok" }>;

function measure({ pivot, report, placements }: Projection) {
  const boxes = new Set<string>(), waypoints = new Set<string>();
  for (const placement of placements) {
    for (const [occurrence, box] of Object.entries(placement.boxes)) {
      boxes.add(JSON.stringify([placement.view, occurrence, box]));
    }
    for (const [occurrence, route] of Object.entries(placement.routes)) {
      route.forEach((point, index) => waypoints.add(JSON.stringify([placement.view, occurrence, index, point])));
    }
  }

  // Count all drawings of an element appearing in at least two distinct diagrams.
  const viewsByEntity = new Map<string, Set<string>>();
  for (const { view, nodes } of pivot.views) {
    for (const { entity } of nodes) {
      const views = viewsByEntity.get(entity) ?? new Set<string>();
      views.add(view);
      viewsByEntity.set(entity, views);
    }
  }
  const repeated = new Set<string>();
  for (const { view, nodes } of pivot.views) {
    for (const { entity, occurrence } of nodes) {
      if (viewsByEntity.get(entity)!.size > 1) repeated.add(JSON.stringify([view, entity, occurrence]));
    }
  }
  const counts = {
    elements: pivot.elements.length, relationships: pivot.relations.length, views: pivot.views.length,
    nodes: report.nodes, connections: report.connections, repeatedOccurrences: repeated.size,
    boxes: report.boxes, waypoints: report.bendpoints,
  };
  return { counts, boxes, waypoints, repeated };
}

function preserved(before: Set<string>, after: Set<string>): number {
  let kept = 0;
  for (const key of before) if (after.has(key)) kept++;
  return kept;
}

export function runOefO6(bytes: Uint8Array) {
  const initial = sealSparxState({ codec: OEF_DESCRIPTOR.id, version: OEF_DESCRIPTOR.version, bindings: [], baselines: [] });
  if (initial.status === "refused") return { ...initial, counts: {} };
  const first = projectOef(bytes, { state: initial.state });
  if (first.status === "refused") return { ...first, counts: {} };
  const before = measure(first), source = before.counts;
  const written = writeOefProjection(first);
  if (written.status === "refused") return { ...written, counts: { source } };
  const second = projectOef(written.bytes, { state: written.state });
  if (second.status === "refused") return { ...second, counts: { source } };

  const after = measure(second), roundTrip = after.counts;
  const fields = Object.keys(source) as (keyof typeof source)[];
  const equal = Object.fromEntries(fields.map(key => [key, source[key] === roundTrip[key]]));
  const boxes = { preserved: preserved(before.boxes, after.boxes), total: source.boxes };
  const waypoints = { preserved: preserved(before.waypoints, after.waypoints), total: source.waypoints };
  const counts = { source, roundTrip, equal, boxes, waypoints };
  const failures: string[] = [];
  if (!Object.values(equal).every(Boolean)) failures.push("counts");
  if (boxes.preserved !== boxes.total) failures.push("boxes");
  if (waypoints.preserved !== waypoints.total) failures.push("waypoints");
  if (!source.repeatedOccurrences || preserved(before.repeated, after.repeated) !== source.repeatedOccurrences) {
    failures.push("repeatedOccurrences");
  }
  if (failures.length) {
    const failure = refuse(failures.map(path => ({
      kind: "refused", code: "codec-projection-incomplete", path, message: "OEF round trip failed the O6 acceptance check",
    })));
    return { ...failure, counts };
  }
  return { status: "ok" as const, counts };
}
