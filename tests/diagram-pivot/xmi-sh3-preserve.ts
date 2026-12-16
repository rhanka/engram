import { readXml } from "../../src/diagram-pivot/xml-read.js";
import type { XmlElement } from "../../src/diagram-pivot/xml-read.js";

const XMLNS_NS = "http://www.w3.org/2000/xmlns/";
const localOf = (name: string): string => name.slice(name.indexOf(":") + 1);

export interface XmlShape {
  readonly name: string;
  readonly local: string;
  readonly attrs: readonly string[];
  readonly text: string;
  readonly children: readonly XmlShape[];
}

const shapeOfElement = (el: XmlElement): XmlShape => Object.freeze({
  name: el.name,
  local: localOf(el.name),
  attrs: el.attributes.filter((a) => a.namespaceURI !== XMLNS_NS).map((a) => `${a.name}=${a.value}`),
  text: el.children.filter((c): c is string => typeof c === "string").join(""),
  children: el.children.filter((c): c is XmlElement => typeof c !== "string").map(shapeOfElement),
});

/** Exact shape (qualified and local names, attribute values, text) of a parsed document element. */
export function shapeOf(bytes: Uint8Array): XmlShape | undefined {
  const read = readXml(bytes);
  return read.status === "ok" ? shapeOfElement(read.root) : undefined;
}

/** The exact `xmi:Extension` subtree a witness must reproduce after SH3 reopening. */
export function extensionShapeOf(witness: Uint8Array): XmlShape | undefined {
  const read = readXml(witness);
  if (read.status !== "ok") return undefined;
  const ext = read.root.children.find((c): c is XmlElement => typeof c !== "string" && localOf(c.name) === "Extension");
  return ext ? shapeOfElement(ext) : undefined;
}

/** True only when the reopened bytes reproduce the witness extension exactly, name for name. */
export function preserved(reopened: Uint8Array, witness: Uint8Array): boolean {
  const reopenedShape = shapeOf(reopened), witnessShape = extensionShapeOf(witness);
  return reopenedShape !== undefined && witnessShape !== undefined &&
    JSON.stringify(reopenedShape) === JSON.stringify(witnessShape);
}

/** Pre-order exact qualified element names. */
export function namesOf(shape: XmlShape): readonly string[] {
  const names: string[] = [];
  const visit = (node: XmlShape): void => { names.push(node.name); node.children.forEach(visit); };
  visit(shape);
  return names;
}

export function findNamed(shape: XmlShape, name: string): XmlShape | undefined {
  if (shape.name === name) return shape;
  for (const child of shape.children) {
    const hit = findNamed(child, name);
    if (hit) return hit;
  }
  return undefined;
}

/** Counts per exact qualified name, so a `<tags/>` container never stands in for a `<tag/>` entry. */
export function countsOf(shape: XmlShape): Readonly<Record<string, number>> {
  const counts: Record<string, number> = {};
  for (const name of namesOf(shape)) counts[name] = (counts[name] ?? 0) + 1;
  return counts;
}
