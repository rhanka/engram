// Private copy of one schema tree in lot N5b: the element of a closure document
// is validated and snapshotted once, before any module walks it, so a value
// assembled by a caller is never traversed as if the bounded reader had produced
// it. Every field is read once, both lists and the depth are bounded, and the
// helper returns null instead of refusing: the entry turns that into a code.
import type { XmlAttribute, XmlElement, XmlNode } from "../diagram-pivot/xml-read.js";
import { fieldsOf, listOf } from "./xsd-input.js";

const MAX_NODES = 1_000_000;
const MAX_DEPTH = 128;

interface Tally {
  nodes: number;
}

/** A string field, or null for an absent one: undefined means it is neither. */
function text(value: unknown): string | null | undefined {
  return value === null ? null : typeof value === "string" ? value : undefined;
}

function attributesOf(value: unknown): XmlAttribute[] | null {
  const items = listOf(value);
  if (items === null) return null;
  const out: XmlAttribute[] = [];
  for (const item of items) {
    const fields = fieldsOf(item);
    const name = fields === null ? undefined : fields.get("name");
    const body = fields === null ? undefined : fields.get("value");
    const space = fields === null ? undefined : text(fields.get("namespaceURI"));
    if (typeof name !== "string" || typeof body !== "string" || space === undefined) return null;
    out.push({ name, value: body, namespaceURI: space });
  }
  return out;
}

function elementOf(value: unknown, tally: Tally, depth: number): XmlElement | null {
  if (depth > MAX_DEPTH) return null;
  const fields = fieldsOf(value);
  if (fields === null) return null;
  tally.nodes += 1;
  if (tally.nodes > MAX_NODES) return null;
  const name = fields.get("name");
  const space = text(fields.get("namespaceURI"));
  const attributes = attributesOf(fields.get("attributes"));
  const children = listOf(fields.get("children"));
  if (typeof name !== "string" || space === undefined || attributes === null || children === null) return null;
  const nodes: XmlNode[] = [];
  for (const child of children) {
    if (typeof child === "string") {
      nodes.push(child);
      continue;
    }
    const nested = elementOf(child, tally, depth + 1);
    if (nested === null) return null;
    nodes.push(nested);
  }
  return { name, namespaceURI: space, attributes, children: nodes };
}

/** A parsed tree, copied; null when the value is not one the bounded reader could have produced. */
export function treeOf(value: unknown): XmlElement | null {
  return elementOf(value, { nodes: 0 }, 0);
}
