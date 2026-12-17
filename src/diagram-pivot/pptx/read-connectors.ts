import type { ObservedEnd } from "../observation.js";
import type { XmlElement } from "../xml-read.js";
import type { Affine, Pair } from "./contracts.js";
import { attribute, child } from "./read-tags.js";
import { fromEMU } from "./transform.js";
import { A, P } from "./xml.js";

const value = (element?: XmlElement) => attribute(element, "val");
function coordinate(element: XmlElement | undefined, key: string) {
  const raw = attribute(element, key);
  return raw && /^-?\d+$/.test(raw) ? Number(raw) : NaN;
}

/** C3 draws straight connectors using the bounding rectangle and two direction bits. */
export function placement(props: XmlElement, inverse: Affine, connector: boolean) {
  const xfrm = child(props, A, "xfrm");
  if (!xfrm || Number(attribute(xfrm, "rot") ?? 0) !== 0) return;
  const off = child(xfrm, A, "off"), ext = child(xfrm, A, "ext");
  const x = coordinate(off, "x"), y = coordinate(off, "y");
  const width = coordinate(ext, "cx"), height = coordinate(ext, "cy");
  if (![x, y, width, height].every(Number.isSafeInteger) || width < 0 || height < 0) return;
  const h = attribute(xfrm, "flipH") ?? "0", v = attribute(xfrm, "flipV") ?? "0";
  if (![h, v].every(bit => ["1", "0", "true", "false"].includes(bit))) return;
  const right = h === "1" || h === "true", bottom = v === "1" || v === "true";
  const waypoints: Pair[] = [
    [right ? x + width : x, bottom ? y + height : y],
    [right ? x : x + width, bottom ? y : y + height],
  ];
  const restored = fromEMU(inverse, { item: connector ? { waypoints } : { box: { x, y, width, height } } });
  return restored.status === "ok" ? restored.placements.item : undefined;
}

function tip(end?: XmlElement) {
  // XML attribute order differs from the writer's style tuple.
  return { type: attribute(end, "type") ?? "none", w: attribute(end, "w"), len: attribute(end, "len") };
}

export function styleOf(props: XmlElement, connector: boolean) {
  const line = child(props, A, "ln");
  const dash = value(child(line, A, "prstDash")) ?? "solid";
  if (connector) return JSON.stringify([dash, tip(child(line, A, "headEnd")), tip(child(line, A, "tailEnd"))]);
  const preset = attribute(child(props, A, "prstGeom"), "prst");
  const fill = child(props, A, "solidFill");
  const colour = value(child(fill, A, "srgbClr")) ?? value(child(fill, A, "schemeClr"));
  return JSON.stringify([preset, colour, dash !== "solid"]);
}

export function endsOf(nv: XmlElement, slideId: number, rows: ReadonlyMap<string, string>): ObservedEnd[] | undefined {
  const glue = child(nv, P, "cNvCxnSpPr");
  if (!glue) return;
  const ends: ObservedEnd[] = [];
  for (const [role, local] of [["source", "stCxn"], ["target", "endCxn"]] as const) {
    const anchor = child(glue, A, local);
    if (!anchor) {
      ends.push({ role, foreignId: null });
      continue;
    }
    const id = coordinate(anchor, "id");
    if (!Number.isInteger(id) || id < 1 || id > 0xffffffff) return;
    const foreignId = slideId + ":" + id;
    ends.push({ role, foreignId: rows.get(foreignId) ?? foreignId });
  }
  return ends;
}
