// How lot N5b reads the vocabulary, and what one schema closure declares —
// addressed by expanded name. xsd-load computes the closure of documents; this
// module says what those documents declare, in which namespace, and how an
// occurrence attribute parses. It expands nothing.
import type { XmlElement, XmlNode } from "../diagram-pivot/xml-read.js";
import { SCHEMA_VOCAB, xsdFail, type SchemaClosure, type XsdResult } from "./xsd-load.js";
import type { FlatBody, Max } from "./xsd-flat.js";

/** Local part of a raw name: the vocabulary declares no prefixed construct. */
export function localName(name: string): string {
  const colon = name.indexOf(":");
  return colon < 0 ? name : name.slice(colon + 1);
}

export function childLocal(element: XmlElement): string {
  return localName(element.name);
}

/** The vocabulary element behind a node, or null for text and foreign markup. */
export function vocabNode(node: XmlNode | undefined): XmlElement | null {
  return node !== undefined && typeof node !== "string" && node.namespaceURI === SCHEMA_VOCAB ? node : null;
}

/** An unprefixed attribute of a vocabulary element. */
export function attr(element: XmlElement, name: string): string | null {
  for (const attribute of element.attributes) {
    if (attribute.namespaceURI === null && localName(attribute.name) === name) return attribute.value;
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

export interface Index {
  readonly types: Map<string, XmlElement>;
  readonly elements: Map<string, XmlElement>;
  readonly attributes: Map<string, XmlElement>;
  readonly groups: Map<string, XmlElement>;
  readonly attributeGroups: Map<string, XmlElement>;
}

export type BodyBuilder = (element: XmlElement, ctx: Ctx, stack: readonly string[]) => XsdResult<FlatBody>;

export interface Ctx {
  readonly index: Index;
  readonly namespace: string;
  /** The expansion of an inline type; null where no body can be reached. */
  readonly body: BodyBuilder | null;
}

export function qnameOf(namespace: string, ref: string): string {
  return ref.startsWith("{") ? ref : `{${namespace}}${ref}`;
}

export function namespaceOf(qname: string): string {
  const close = qname.lastIndexOf("}");
  return qname.startsWith("{") && close > 0 ? qname.slice(1, close) : "";
}

/** A reference on a stack: the kind keeps two declarations of one name apart. */
export function refKey(kind: string, qname: string): string {
  return `${kind}:${qname}`;
}

export function ctxOf(index: Index, qname: string, body: BodyBuilder | null = null): Ctx {
  return { index, namespace: namespaceOf(qname), body };
}

const SCHEMA_LEVEL: Readonly<Record<string, keyof Index>> = {
  complexType: "types",
  simpleType: "types",
  element: "elements",
  attribute: "attributes",
  group: "groups",
  attributeGroup: "attributeGroups",
};

export function indexOf(closure: SchemaClosure): XsdResult<Index> {
  const index: Index = {
    types: new Map(),
    elements: new Map(),
    attributes: new Map(),
    groups: new Map(),
    attributeGroups: new Map(),
  };
  for (const document of closure.documents) {
    for (const child of vocabChildren(document.element)) {
      const local = childLocal(child);
      if (local === "import" || local === "include") continue;
      const bucket = SCHEMA_LEVEL[local];
      if (bucket === undefined) {
        return xsdFail("refstd-xsd-unsupported", `schema-level construct is outside the subset: ${local}`, local);
      }
      const name = attr(child, "name");
      if (name === null || name.length === 0) return xsdFail("refstd-xsd-invalid", `${local} without a name`, local);
      const qname = `{${document.targetNamespace}}${name}`;
      const map = index[bucket];
      if (map.has(qname)) return xsdFail("refstd-xsd-duplicate", `duplicate declaration: ${local} ${qname}`, qname);
      map.set(qname, child);
    }
  }
  return { ok: true, value: index };
}

export function occurs(element: XmlElement): XsdResult<{ readonly min: number; readonly max: Max }> {
  const minRaw = attr(element, "minOccurs");
  const maxRaw = attr(element, "maxOccurs");
  const min = minRaw === null ? 1 : Number(minRaw);
  const max = maxRaw === null ? 1 : maxRaw === "unbounded" ? "unbounded" : Number(maxRaw);
  if (!Number.isSafeInteger(min) || min < 0) return xsdFail("refstd-xsd-invalid", `invalid minOccurs: ${minRaw}`, childLocal(element));
  if (max !== "unbounded" && (!Number.isSafeInteger(max) || max < min)) {
    return xsdFail("refstd-xsd-invalid", `invalid maxOccurs: ${maxRaw}`, childLocal(element));
  }
  return { ok: true, value: { min, max } };
}

/** The children of one element, refusing the first one the subset does not name. */
export function onlyChildren(element: XmlElement, allowed: readonly string[]): XsdResult<readonly XmlElement[]> {
  const children = vocabChildren(element);
  for (const child of children) {
    const local = childLocal(child);
    if (!allowed.includes(local)) return xsdFail("refstd-xsd-unsupported", `construct is outside the subset: ${local}`, local);
  }
  return { ok: true, value: children };
}

/** The three compositors of the subset, in the order they may nest. */
export const CONTENT_ROOTS = ["sequence", "choice", "all"];
