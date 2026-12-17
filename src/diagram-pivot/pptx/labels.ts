import { invalid, missing, refuse } from "../check-internal.js";
import type { Refused } from "../port.js";
import type { XmlElement } from "../xml-read.js";
import type { Affine, Placed, Rect, ShapeIds, Style } from "./contracts.js";
import { own } from "./own.js";
import type { NodePreset } from "./presets.js";
import { toEMU } from "./transform.js";
import { element as el } from "./xml.js";

export interface DrawingContext {
  readonly forward: Affine;
  readonly page: Placed;
  readonly ids: ShapeIds;
  readonly style: Style;
  reserve(id: number | undefined): id is number;
}

export function boxEMU(forward: Affine, box: Rect): Rect | Refused {
  const { x, y, width, height } = box;
  const result = toEMU(forward, { shape: { box: [x, y, width, height] } });
  if (result.status !== "ok") return result;
  const shape = result.writtenEMU.shape!;
  if (!("box" in shape) || shape.box.width <= 0 || shape.box.height <= 0) {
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
    el("a:pPr", { algn: "ctr" }, [el("a:buNone")]),
    ...(text ? [el("a:r", {}, [properties, el("a:t", {}, [text])])] : []),
  ]);
}

type Appearance = { visual: NodePreset; container: boolean } | {
  role: "zone" | "edge-label" | "erd-row" | "erd-marker"; caption?: string;
};

// Keep captions separate from editable names, including when both share an edge label.
export function shape(id: number, key: string, box: Rect, text: string, style: Style, look: Appearance): XmlElement {
  const visual = "visual" in look ? look.visual : undefined;
  const role = "role" in look ? look.role : undefined;
  const caption = "visual" in look ? look.visual.caption : look.caption;
  const marker = role ? `${key}:${role}` : key;
  const top = "container" in look ? look.container : role === "zone";
  const textbox = role === "edge-label" || role === "erd-marker";
  const nv = el("p:cNvPr", { id, name: `engram-${marker}`, descr: `[engram:${marker}]` });
  const transform = el("a:xfrm", {}, [
    el("a:off", { x: box.x, y: box.y }), el("a:ext", { cx: box.width, cy: box.height }),
  ]);
  const fill = role === "zone" ? el("a:noFill") : el("a:solidFill", {}, [
    visual ? el("a:srgbClr", { val: visual.colour }) : el("a:schemeClr", { val: "lt1" }),
  ]);
  const line = textbox ? el("a:ln", {}, [el("a:noFill")]) : el("a:ln", { w: 12700 }, [
    el("a:solidFill", {}, [el("a:schemeClr", { val: "dk2" })]),
    ...(visual?.dashed ? [el("a:prstDash", { val: "dash" })] : []),
  ]);
  return el("p:sp", {}, [
    el("p:nvSpPr", {}, [nv, el("p:cNvSpPr", textbox ? { txBox: 1 } : {}), el("p:nvPr")]),
    el("p:spPr", {}, [
      transform, el("a:prstGeom", { prst: visual?.preset ?? "rect" }, [el("a:avLst")]), fill, line,
    ]),
    el("p:txBody", {}, [
      el("a:bodyPr", { anchor: top ? "t" : "ctr", ...(role && !top ? { lIns: 0, rIns: 0, tIns: 0, bIns: 0 } : {}) }),
      el("a:lstStyle"), ...(caption ? [paragraph(caption, style, true)] : []),
      ...(text || !caption || visual ? [paragraph(text, style)] : []),
    ]),
  ]);
}

export function edgeLabel(ctx: DrawingContext, occurrence: string, key: string, name?: string, caption?: string):
  readonly XmlElement[] | Refused {
  const id = own(ctx.ids.edgeLabels, key);
  if (!ctx.reserve(id)) return refuse([invalid(occurrence, "expected a unique edge label ID")]);
  if (!name && !caption) return [];
  const label = own(ctx.page.geometry.labels, occurrence);
  if (!label) return refuse([missing(`labels.${occurrence}`, "visible edge label needs a box")]);
  const box = boxEMU(ctx.forward, label);
  if ("status" in box) return box;
  return [shape(id, key, box, name ?? "", ctx.style, { role: "edge-label", caption })];
}
