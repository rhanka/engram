// The one vocabulary of lot N5b: how a raw name splits, how an unprefixed
// attribute reads, and which child nodes carry a construct. Pure helpers, no
// refusal and no recursion, shared by the loader and the declaration index.
import type { XmlElement, XmlNode } from "../diagram-pivot/xml-read.js";

/** The one vocabulary this lot reads; no other namespace names a construct. */
export const SCHEMA_VOCAB = "urn:example:schema-vocab";

/** Local part of a raw name: the vocabulary declares no prefixed construct. */
export function localName(name: string): string {
  const colon = name.indexOf(":");
  return colon < 0 ? name : name.slice(colon + 1);
}

export function childLocal(element: XmlElement): string {
  return localName(element.name);
}

/** An unprefixed attribute of a vocabulary element. */
export function attr(element: XmlElement, name: string): string | null {
  for (const attribute of element.attributes) {
    if (attribute.namespaceURI === null && localName(attribute.name) === name) return attribute.value;
  }
  return null;
}

/** The vocabulary element behind a node, or null for text and foreign markup. */
export function vocabNode(node: XmlNode | undefined): XmlElement | null {
  return node !== undefined && typeof node !== "string" && node.namespaceURI === SCHEMA_VOCAB ? node : null;
}

/** The first unprefixed attribute the subset does not name here, or null. */
export function strayAttrs(element: XmlElement, allowed: readonly string[]): string | null {
  for (const attribute of element.attributes) {
    if (attribute.namespaceURI !== null) continue;
    const name = localName(attribute.name);
    if (!allowed.includes(name)) return name;
  }
  return null;
}

/** Vocabulary children, `annotation` dropped: it carries nothing the records keep. */
export function vocabChildren(element: XmlElement): XmlElement[] {
  const kept: XmlElement[] = [];
  for (const node of element.children) {
    const child = vocabNode(node);
    if (child !== null && childLocal(child) !== "annotation") kept.push(child);
  }
  return kept;
}
