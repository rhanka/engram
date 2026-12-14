// One observed object as one mxCell: value, style, geometry, parent,
// source, target, and its occurrence key when the ledger binds it.
import { refuse } from "../check-internal.js";
import type { ObservedObject } from "../observation.js";
import type { CodecDiagnostic, Refused } from "../port.js";
import type { XmlElement, XmlNode } from "../xml-read.js";
import { DRAWIO_KEY_ATTRIBUTE, DRAWIO_REF_ATTRIBUTE, DRAWIO_TAG_ATTRIBUTE } from "./codec.js";

const SUPPORTED_END_ROLES = new Set(["source", "target"]);

/** Refuses objects whose endpoints cannot round-trip through draw.io cells. */
export function checkCellObjects(objects: readonly ObservedObject[]): Refused | undefined {
  const diagnostics: CodecDiagnostic[] = [];
  objects.forEach((object, index) => {
    if (object.ends === undefined) return;
    const at = `objects[${index}].ends`;
    if (object.ends.length === 0) {
      diagnostics.push({ kind: "refused", code: "codec-content-unfit", path: at, message: "a drawio edge carries glued ends" });
      return;
    }
    for (const end of object.ends) {
      if (!SUPPORTED_END_ROLES.has(end.role)) {
        diagnostics.push({ kind: "refused", code: "codec-content-unfit", path: at, message: `unsupported drawio end role: ${end.role}` });
      } else if (end.foreignId === null) {
        diagnostics.push({ kind: "refused", code: "codec-content-unfit", path: at, message: `drawio requires a glued ${end.role} endpoint` });
      }
    }
  });
  return diagnostics.length > 0 ? refuse(diagnostics) : undefined;
}

export function element(name: string, attrs: readonly (readonly [string, string])[], children: readonly XmlNode[]): XmlElement {
  return { name, namespaceURI: null, attributes: attrs.map(([attrName, value]) => ({ name: attrName, value, namespaceURI: null })), children };
}

function geometryOf(object: ObservedObject): XmlElement[] {
  const placement = object.placement;
  if (placement === undefined) return [];
  if ("box" in placement) {
    const [x, y, width, height] = placement.box;
    return [element("mxGeometry", [["x", String(x)], ["y", String(y)], ["width", String(width)], ["height", String(height)], ["as", "geometry"]], [])];
  }
  const points = placement.waypoints.map(([x, y]) => element("mxPoint", [["x", String(x)], ["y", String(y)]], []));
  return [element("mxGeometry", [["relative", "1"], ["as", "geometry"]], [element("Array", [["as", "points"]], points)])];
}

export function cellOf(object: ObservedObject, keyByForeign: ReadonlyMap<string, string>): XmlElement {
  const attrs: [string, string][] = [["id", object.foreignId]];
  if (object.text !== undefined) attrs.push(["value", object.text]);
  if (object.style !== undefined) attrs.push(["style", object.style]);
  const edge = object.ends !== undefined || (object.placement !== undefined && "waypoints" in object.placement);
  attrs.push([edge ? "edge" : "vertex", "1"]);
  attrs.push(["parent", object.parent === undefined || object.parent === null ? "1" : object.parent]);
  const source = object.ends?.find((end) => end.role === "source")?.foreignId;
  const target = object.ends?.find((end) => end.role === "target")?.foreignId;
  if (source !== undefined && source !== null) attrs.push(["source", source]);
  if (target !== undefined && target !== null) attrs.push(["target", target]);
  const key = keyByForeign.get(object.foreignId);
  if (key !== undefined) attrs.push([DRAWIO_KEY_ATTRIBUTE, key]);
  if (object.ref !== undefined) attrs.push([DRAWIO_REF_ATTRIBUTE, object.ref]);
  attrs.push([DRAWIO_TAG_ATTRIBUTE, object.tag ?? object.foreignId]);
  return element("mxCell", attrs, geometryOf(object));
}
