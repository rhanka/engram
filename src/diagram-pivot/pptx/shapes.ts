import { invalid, missing, refuse } from "../check-internal.js";
import { PIVOT_FORMAT_0_2_0, validatePivotPlacements, type PivotElement, type PivotRelation, type PivotViewNode } from "../contract.js";
import type { ApproximationKind } from "../port.js";
import type { XmlElement } from "../xml-read.js";
import { connector, type NodeAnchor } from "./connectors.js";
import type { Drawing, Pptx } from "./contracts.js";
import { erdRows } from "./erd-rows.js";
import { boxEMU, shape } from "./labels.js";
import { own } from "./own.js";
import { nodePreset, outOfScope } from "./presets.js";
import { sceneTransform } from "./transform.js";

// Placement validation has already checked the parent forest. Paint each ancestor
// before its first descendant, even when occurrence order puts the child first.
function paintOrder(nodes: readonly PivotViewNode[]): PivotViewNode[] {
  const pending = new Map(nodes.map(n => [n.occurrence, n]));
  const ordered: PivotViewNode[] = [];
  for (const { occurrence } of nodes) {
    const chain: PivotViewNode[] = [];
    let node = pending.get(occurrence);
    while (node) {
      chain.push(node);
      pending.delete(node.occurrence);
      node = node.parent === undefined ? undefined : pending.get(node.parent);
    }
    while (chain.length) ordered.push(chain.pop()!);
  }
  return ordered;
}

export const render: Pptx["render"] = (slot, page, ids, style) => {
  const { pivot, geometry, viewId, scene } = page;
  if (pivot.format !== PIVOT_FORMAT_0_2_0) return refuse([invalid("format", "expected pivot 0.2.0")]);
  if (slot.frame !== page.frame) return refuse([invalid("frame", "slot and diagram frames differ")]);
  if (geometry.view !== viewId) return refuse([invalid("geometry.view", "geometry belongs to a different view")]);
  const checked = validatePivotPlacements({ ...pivot, geometry: [geometry] });
  if (checked.status !== "ok") return checked;
  const view = checked.pivot.views.find(v => v.view === viewId)!;
  if (view.nodes.some(n => n.collapsed)) {
    return outOfScope(viewId, "collapsed view hides requested descendants");
  }
  const transform = sceneTransform(scene, slot.boxEMU);
  if (transform.status !== "ok") return transform;
  const { forward, inverse } = transform;
  const objects: XmlElement[] = [];
  const writtenEMU: Record<string, Drawing["writtenEMU"][string]> = Object.create(null);
  const styles: Record<string, string> = Object.create(null);
  const parents: Record<string, string> = Object.create(null);
  const approximations: Record<string, readonly ApproximationKind[]> = Object.create(null);
  const used = new Set([1]);
  function reserve(id: number | undefined): id is number {
    if (!id || !Number.isInteger(id) || id < 1 || id > 0xffffffff || used.has(id)) return false;
    used.add(id);
    return true;
  }

  const ctx = { forward, page, ids, style, reserve };
  const nodes = new Map<string, NodeAnchor>();
  for (const { zone, label } of view.zones ?? []) {
    const zoneBox = own(geometry.zoneBoxes, zone);
    if (!zoneBox) return refuse([missing(`zoneBoxes.${zone}`, "zone needs a box")]);
    const box = boxEMU(forward, zoneBox);
    if ("status" in box) return box;
    const id = own(ids.zones, zone);
    if (!reserve(id)) return refuse([invalid(zone, "expected a unique zone shape ID")]);
    objects.push(shape(id, zone, box, label ?? "", style, { role: "zone" }));
  }

  const elements = new Map<string, PivotElement | undefined>();
  for (const e of pivot.elements) elements.set(e.entity, elements.has(e.entity) ? undefined : e);
  const containers = new Set(view.nodes.map(n => n.parent));
  for (const { occurrence, entity, parent } of paintOrder(view.nodes)) {
    const nodeBox = own(geometry.boxes, occurrence);
    if (!nodeBox) return refuse([missing(`boxes.${occurrence}`, "node needs a box")]);
    const box = boxEMU(forward, nodeBox);
    if ("status" in box) return box;
    const element = elements.get(entity);
    if (!element) return refuse([invalid(entity, "node must reference one element")]);
    const visual = nodePreset(element, style);
    if (visual.status !== "ok") return visual;
    const key = own(ids.keyOf, occurrence);
    if (typeof key !== "string" || !key) return refuse([missing(occurrence, "node needs a key")]);
    const id = own(ids.primary, key);
    if (!reserve(id)) return refuse([invalid(occurrence, "expected a unique primary shape ID")]);
    const table = visual.table === true;
    const container = table || containers.has(occurrence);
    objects.push(shape(id, key, box, element.name, style, { visual, container }));
    const rows = table ? erdRows(ctx, occurrence, key, element) : undefined;
    if (rows && "status" in rows) return rows;
    if (rows) for (const object of rows.objects) objects.push(object);
    nodes.set(occurrence, { entity, profile: element.profile, id, preset: visual.preset, rows: rows?.sites });
    writtenEMU[key] = { box };
    if (parent !== undefined) parents[key] = own(ids.keyOf, parent)!;
    styles[key] = JSON.stringify([visual.preset, visual.colour, visual.dashed]);
    approximations[key] = visual.approximations;
  }

  const helpers: XmlElement[] = [];
  const relations = new Map<string, PivotRelation | undefined>();
  for (const r of pivot.relations) relations.set(r.relation, relations.has(r.relation) ? undefined : r);
  for (const edge of view.edges) {
    const relation = relations.get(edge.relation);
    const key = own(ids.keyOf, edge.occurrence);
    if (!relation || typeof key !== "string" || !key || Object.hasOwn(writtenEMU, key)) {
      return outOfScope(edge.occurrence, "edge requires one relation and its own occurrence key");
    }
    const line = connector(ctx, edge, key, relation, nodes);
    if ("status" in line) return line;
    objects.push(line.object);
    helpers.push(...line.helpers);
    writtenEMU[key] = { waypoints: line.waypoints };
    styles[key] = line.style;
    approximations[key] = line.approximations;
  }
  for (const helper of helpers) objects.push(helper);
  return { forward, inverse, objects, writtenEMU, styles, parents, approximations } satisfies Drawing;
};
