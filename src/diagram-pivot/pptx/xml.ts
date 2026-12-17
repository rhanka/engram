import { READ_BOUNDS } from "../bounds.js";
import { compareCodePoints } from "../order.js";
import type { XmlElement, XmlNode } from "../xml-read.js";

export const P = "http://schemas.openxmlformats.org/presentationml/2006/main";
export const A = "http://schemas.openxmlformats.org/drawingml/2006/main";
export const R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const XMLNS = "http://www.w3.org/2000/xmlns/";
export const namespaces = Object.freeze({ "xmlns:p": P, "xmlns:a": A, "xmlns:r": R });

type Attributes = Readonly<Record<string, string | number>>;

/** Default namespaces apply to OPC elements only. Unprefixed attributes have none. */
export function element(
  name: string, attrs: Attributes = {}, children: readonly XmlNode[] = [], namespaceURI = name.startsWith("a:") ? A : P,
): XmlElement {
  const attributes = Object.keys(attrs).sort(compareCodePoints).map((key) => ({
    name: key, value: String(attrs[key]),
    namespaceURI: key === "xmlns" || key.startsWith("xmlns:") ? XMLNS : key.startsWith("r:") ? R : null,
  }));
  return { name, namespaceURI, attributes, children };
}

/** Caller trees may come from maps. Preserve paint order and leave depth refusals to writeXml. */
export function ordered(item: XmlNode, depth = 1): XmlNode {
  if (typeof item === "string" || depth > READ_BOUNDS.xml.depth) return item;
  return {
    ...item,
    attributes: [...item.attributes].sort((a, b) => compareCodePoints(a.name, b.name)),
    children: item.children.map((child) => ordered(child, depth + 1)),
  };
}
