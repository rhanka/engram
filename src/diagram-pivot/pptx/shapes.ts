import { invalid, missing, refuse } from "../check-internal.js";
import { PIVOT_FORMAT_0_2_0, validatePivotPlacements, type PivotElement, type PivotViewNode } from "../contract.js";
import type { ApproximationKind, Refused } from "../port.js";
import type { XmlElement } from "../xml-read.js";
import type { Affine, Drawing, Pptx, Rect, Style } from "./contracts.js";
import { nodePreset, outOfScope, type NodePreset } from "./presets.js";
import { sceneTransform, toEMU } from "./transform.js";
import { element as el } from "./xml.js";

function boxEMU(forward: Affine, { x, y, width, height }: Rect): Rect | Refused {
  const result = toEMU(forward, { shape: { box: [x, y, width, height] } });
  if (result.status !== "ok") return result;
  const shape = result.writtenEMU.shape!;
  if (!("box" in shape) || !shape.box.width || !shape.box.height) {
    return refuse([invalid("box", "shape has no area after EMU rounding")]);
  }
  return shape.box;
}

function paragraph(text: string, style: Style, caption = false): XmlElement {
  const properties = el("a:rPr", { b: caption ? 0 : 1, sz: caption ? 1000 : 1200 }, [
    el("a:solidFill", {}, [el("a:schemeClr", { val: "dk1" })]),
    el("a:latin", { typeface: style.theme.minorFont }),
  ]);
  return el("a:p", {}, [
    el("a:pPr", { algn: "ctr" }, [el("a:buNone")]), el("a:r", {}, [properties, el("a:t", {}, [text])]),
  ]);
}

// The caption occupies its own paragraph. Only the following paragraph is the editable record name.
function shape(id: number, key: string, box: Rect, text: string, style: Style, visual?: NodePreset, container = false): XmlElement {
  const marker = visual ? key : `${key}:zone`;
  const nv = el("p:cNvPr", { id, name: `engram-${marker}`, descr: `[engram:${marker}]` });
  const transform = el("a:xfrm", {}, [
    el("a:off", { x: box.x, y: box.y }), el("a:ext", { cx: box.width, cy: box.height }),
  ]);
  const fill = visual ? el("a:solidFill", {}, [el("a:srgbClr", { val: visual.colour })]) : el("a:noFill");
  const line = el("a:ln", { w: 12700 }, [
    el("a:solidFill", {}, [el("a:schemeClr", { val: "dk2" })]),
    ...(visual?.dashed ? [el("a:prstDash", { val: "dash" })] : []),
  ]);
  return el("p:sp", {}, [
    el("p:nvSpPr", {}, [nv, el("p:cNvSpPr"), el("p:nvPr")]),
    el("p:spPr", {}, [
      transform, el("a:prstGeom", { prst: visual?.preset ?? "rect" }, [el("a:avLst")]), fill, line,
    ]),
    el("p:txBody", {}, [
      el("a:bodyPr", { anchor: visual && !container ? "ctr" : "t" }), el("a:lstStyle"),
      ...(visual ? [paragraph(visual.caption, style, true)] : []), paragraph(text, style),
    ]),
  ]);
}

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
  if (view.edges.length || view.nodes.some(n => n.collapsed)) {
    return outOfScope(viewId, "cannot draw edges or hidden descendants in a node-only drawing");
  }
  const transform = sceneTransform(scene, slot.boxEMU);
  if (transform.status !== "ok") return transform;
  const { forward, inverse } = transform;
  const objects: XmlElement[] = [];
  const writtenEMU: Record<string, { box: Rect }> = Object.create(null);
  const styles: Record<string, string> = Object.create(null);
  const parents: Record<string, string> = Object.create(null);
  const approximations: Record<string, readonly ApproximationKind[]> = Object.create(null);
  const used = new Set([1]);
  function reserve(id: number | undefined): id is number {
    if (!id || !Number.isInteger(id) || id < 1 || id > 0xffffffff || used.has(id)) return false;
    used.add(id);
    return true;
  }

  for (const { zone, label } of view.zones ?? []) {
    if (!Object.hasOwn(geometry.zoneBoxes ?? {}, zone)) return refuse([missing(`zoneBoxes.${zone}`, "zone needs a box")]);
    const box = boxEMU(forward, geometry.zoneBoxes![zone]!);
    if ("status" in box) return box;
    const id = ids.zones[zone];
    if (!reserve(id)) return refuse([invalid(zone, "expected a unique zone shape ID")]);
    objects.push(shape(id, zone, box, label ?? "", style));
  }

  const elements = new Map<string, PivotElement | undefined>();
  for (const e of pivot.elements) elements.set(e.entity, elements.has(e.entity) ? undefined : e);
  const containers = new Set(view.nodes.map(n => n.parent));
  for (const { occurrence, entity, parent } of paintOrder(view.nodes)) {
    if (!Object.hasOwn(geometry.boxes, occurrence)) return refuse([missing(`boxes.${occurrence}`, "node needs a box")]);
    const box = boxEMU(forward, geometry.boxes[occurrence]!);
    if ("status" in box) return box;
    const element = elements.get(entity);
    if (!element) return refuse([invalid(entity, "node must reference one element")]);
    const visual = nodePreset(element, style);
    if (visual.status !== "ok") return visual;
    const key = ids.keyOf[occurrence];
    if (typeof key !== "string" || !key) return refuse([missing(occurrence, "node needs a key")]);
    const id = ids.primary[key];
    if (!reserve(id)) return refuse([invalid(occurrence, "expected a unique primary shape ID")]);
    objects.push(shape(id, key, box, element.name, style, visual, containers.has(occurrence)));
    writtenEMU[key] = { box };
    if (parent !== undefined) parents[key] = ids.keyOf[parent]!;
    styles[key] = JSON.stringify([visual.preset, visual.colour, visual.dashed]);
    approximations[key] = visual.approximations;
  }
  return { forward, inverse, objects, writtenEMU, styles, parents, approximations } satisfies Drawing;
};
