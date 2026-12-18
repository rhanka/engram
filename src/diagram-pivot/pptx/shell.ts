import { READ_BOUNDS } from "../bounds.js";
import { invalid, refuse } from "../check-internal.js";
import type { Refused } from "../port.js";
import type { XmlElement, XmlNode } from "../xml-read.js";
import { element as el, namespaces, ordered, P, R } from "./xml.js";

export interface Size {
  readonly width: number;
  readonly height: number;
}

interface SlideRef {
  readonly id: number;
  readonly relId: string;
}

export function presentation(size: Size, masterId: string, slides: readonly SlideRef[]): XmlElement {
  return el("p:presentation", namespaces, [
    el("p:sldMasterIdLst", {}, [el("p:sldMasterId", { id: 2147483648, "r:id": masterId })]),
    el("p:sldIdLst", {}, slides.map(({ id, relId }) => el("p:sldId", { id, "r:id": relId }))),
    el("p:sldSz", { cx: size.width, cy: size.height, type: "custom" }),
    el("p:notesSz", { cx: 6858000, cy: 9144000 }),
  ]);
}

function contents(id = 1, objects: readonly XmlNode[] = [], background: XmlElement[] = []): XmlElement {
  const origin = { x: 0, y: 0 };
  const extent = { cx: 0, cy: 0 };
  const transform = el("a:xfrm", {}, [
    el("a:off", origin), el("a:ext", extent), el("a:chOff", origin), el("a:chExt", extent),
  ]);
  return el("p:cSld", {}, [
    ...background,
    el("p:spTree", {}, [
      el("p:nvGrpSpPr", {}, [el("p:cNvPr", { id, name: "" }), el("p:cNvGrpSpPr"), el("p:nvPr")]),
      el("p:grpSpPr", {}, [transform]),
      ...objects,
    ]),
  ]);
}

export function master(layoutId: string): XmlElement {
  return el("p:sldMaster", namespaces, [
    contents(1, [], [el("p:bg", {}, [el("p:bgPr", {}, [
      el("a:solidFill", {}, [el("a:schemeClr", { val: "lt1" })]),
    ])])]),
    el("p:clrMap", {
      bg1: "lt1", tx1: "dk1", bg2: "lt2", tx2: "dk2", hlink: "hlink", folHlink: "folHlink",
      accent1: "accent1", accent2: "accent2", accent3: "accent3",
      accent4: "accent4", accent5: "accent5", accent6: "accent6",
    }),
    el("p:sldLayoutIdLst", {}, [el("p:sldLayoutId", { id: 2147483649, "r:id": layoutId })]),
  ]);
}

const inheritColours = el("p:clrMapOvr", {}, [el("a:masterClrMapping")]);

export function layout(): XmlElement {
  return el("p:sldLayout", { ...namespaces, type: "blank", preserve: 1 }, [contents(), inheritColours]);
}

/** Group and shape IDs share a slide scope, including shapes inside nested groups. */
export function slide(objects: readonly XmlElement[], tagIds: ReadonlySet<string>): XmlElement | Refused {
  const used = new Set<number>();
  function collect(item: XmlNode, depth: number): boolean {
    if (typeof item === "string" || depth > READ_BOUNDS.xml.depth) return true;
    const local = item.name.slice(item.name.indexOf(":") + 1);
    if (item.namespaceURI === P && local === "tags") {
      const ref = item.attributes.find((a) => a.namespaceURI === R && a.name.endsWith(":id"));
      if (!ref || !tagIds.has(ref.value)) return false;
    }
    if (item.namespaceURI === P && local === "cNvPr") {
      const value = item.attributes.find((a) => a.name === "id")?.value;
      const id = Number(value);
      if (!value || !/^[1-9]\d*$/.test(value) || id > 0xffffffff || used.has(id)) return false;
      used.add(id);
    }
    return item.children.every((child) => collect(child, depth + 1));
  }
  if (!objects.every((item) => collect(item, 4))) {
    return refuse([invalid("slide.objects", "invalid shape ID or unresolved tag reference")]);
  }
  let group = 1;
  while (used.has(group)) group++;
  return el("p:sld", namespaces, [contents(group, objects.map((obj) => ordered(obj))), inheritColours]);
}
