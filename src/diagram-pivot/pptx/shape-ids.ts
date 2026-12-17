import { invalid, refuse } from "../check-internal.js";
import type { PivotView } from "../contract-fields.js";
import { compareCodePoints } from "../order.js";
import type { Refused } from "../port.js";
import type { By, Erd, ShapeIds } from "./contracts.js";

type Ids = Record<string, number>;
type Role = "primary" | "edge-label" | "erd-row" | "erd-marker" | "zone";
type Owner = Readonly<{ key: string; role: Role }>;

/** A slide shares this pool across all its slots, including unused label reservations. */
export class ShapePool {
  private next = 2;
  private readonly reserved: Set<number>;

  constructor(reservedIds: ReadonlySet<number> = new Set()) {
    this.reserved = new Set(reservedIds);
  }

  reserve(id: number) { this.reserved.add(id); }

  take(): number | undefined {
    while (this.next <= 0xffffffff && this.reserved.has(this.next)) this.next++;
    return this.next <= 0xffffffff ? this.next++ : undefined;
  }
}

export function allocateShapeIds(
  view: PivotView, erd: Erd | undefined, keyOf: By<string>, pool: ShapePool, reuse: ReadonlyMap<string, number>,
): ShapeIds | Refused {
  const primary: Ids = Object.create(null), edgeLabels: Ids = Object.create(null), zones: Ids = Object.create(null);
  const erdRows: Record<string, Ids> = Object.create(null), erdMarkers: Record<string, Ids> = Object.create(null);
  const requests: (Owner & { part: string; target: Ids })[] = [];
  for (const key of Object.values(keyOf)) requests.push({ key, role: "primary", part: key, target: primary });
  for (const { occurrence } of view.nodes) {
    const key = keyOf[occurrence]!;
    const rows = erd?.rows;
    if (!rows || !Object.hasOwn(rows, occurrence)) continue;
    for (const { partId } of rows[occurrence]!) {
      requests.push({ key, role: "erd-row", part: partId, target: erdRows[key] ??= Object.create(null) });
    }
  }
  for (const { occurrence } of view.edges) {
    const key = keyOf[occurrence]!;
    requests.push({ key, role: "edge-label", part: key, target: edgeLabels });
    const ends = erd?.ends;
    if (!ends || !Object.hasOwn(ends, occurrence)) continue;
    for (const role of Object.keys(ends[occurrence]!)) {
      requests.push({ key, role: "erd-marker", part: role, target: erdMarkers[key] ??= Object.create(null) });
    }
  }
  for (const { zone } of view.zones ?? []) requests.push({ key: zone, role: "zone", part: zone, target: zones });
  requests.sort((a, b) => compareCodePoints(a.key, b.key) || compareCodePoints(a.role, b.role)
    || compareCodePoints(a.part, b.part));
  for (const { key, role, part, target } of requests) {
    if (Object.hasOwn(target, part)) return refuse([invalid(role, "duplicate shape part")]);
    const previous = role === "primary" ? reuse.get(key) : undefined;
    const id = previous ?? pool.take();
    if (id === undefined) return refuse([invalid("shapeId", "no free uint32 shape ID")]);
    target[part] = id;
  }
  return { keyOf, primary, edgeLabels, erdRows, erdMarkers, zones };
}

/** Helpers share an owner's marker key, but have their own local ID. */
export function shapeOwners(ids: ShapeIds): ReadonlyMap<number, Owner> {
  const owners = new Map<number, Owner>();
  function add(group: By<number>, role: Role, owner?: string) {
    for (const [part, id] of Object.entries(group)) {
      if (owners.has(id)) return false;
      owners.set(id, { key: owner ?? part, role });
    }
    return true;
  }
  // Invalidate every lookup on collision so tagging cannot use a partial owner map.
  if (!add(ids.primary, "primary") || !add(ids.edgeLabels, "edge-label") || !add(ids.zones, "zone")) return new Map();
  for (const [key, rows] of Object.entries(ids.erdRows)) if (!add(rows, "erd-row", key)) return new Map();
  for (const [key, ends] of Object.entries(ids.erdMarkers)) if (!add(ends, "erd-marker", key)) return new Map();
  return owners;
}
