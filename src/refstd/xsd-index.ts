// How lot N5b reads the vocabulary, and what one schema closure declares —
// addressed by expanded name. xsd-load computes the closure of documents; this
// module says what those documents declare, in which namespace, and how an
// occurrence attribute parses. It expands nothing, and it carries the shared
// expansion budget every module below charges against.
import type { XmlElement } from "../diagram-pivot/xml-read.js";
import { beginBudget, type Budget } from "./xsd-budget.js";
import { xsdFail, type SchemaDoc, type XsdResult } from "./xsd-load.js";
import { attr, childLocal, vocabChildren } from "./xsd-vocab.js";
import type { FlatBody, Max } from "./xsd-flat.js";

export { attr, childLocal, localName, strayAttrs, vocabChildren, vocabNode } from "./xsd-vocab.js";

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
  /** The one budget of the run: every expansion of one closure shares it. */
  readonly budget: Budget;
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

export function ctxOf(index: Index, qname: string, body: BodyBuilder | null = null, budget: Budget = beginBudget()): Ctx {
  return { index, namespace: namespaceOf(qname), body, budget };
}

/** The schema-level constructs of the subset, as a map: an inherited name never reads as a level. */
const SCHEMA_LEVEL = new Map<string, keyof Index>([
  ["complexType", "types"],
  ["simpleType", "types"],
  ["element", "elements"],
  ["attribute", "attributes"],
  ["group", "groups"],
  ["attributeGroup", "attributeGroups"],
]);

export function indexOf(closure: { readonly documents: readonly SchemaDoc[] }): XsdResult<Index> {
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
      const bucket = SCHEMA_LEVEL.get(local);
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

/** The lexical form of a count: an optional `+` then digits, nothing Number() would widen. */
const COUNT = /^\+?[0-9]+$/;

function countOf(raw: string, at: string): XsdResult<number> {
  if (!COUNT.test(raw)) return xsdFail("refstd-xsd-invalid", `invalid occurrence: ${raw}`, at);
  const value = Number(raw);
  if (!Number.isSafeInteger(value)) return xsdFail("refstd-xsd-invalid", `occurrence out of range: ${raw}`, at);
  return { ok: true, value };
}

export function occurs(element: XmlElement): XsdResult<{ readonly min: number; readonly max: Max }> {
  const at = childLocal(element);
  const minRaw = attr(element, "minOccurs");
  const maxRaw = attr(element, "maxOccurs");
  let min = 1;
  if (minRaw !== null) {
    const parsed = countOf(minRaw, at);
    if (!parsed.ok) return parsed;
    min = parsed.value;
  }
  let max: Max = 1;
  if (maxRaw === "unbounded") max = "unbounded";
  else if (maxRaw !== null) {
    const parsed = countOf(maxRaw, at);
    if (!parsed.ok) return parsed;
    max = parsed.value;
  }
  if (max !== "unbounded" && max < min) return xsdFail("refstd-xsd-invalid", `maxOccurs below minOccurs: ${maxRaw}`, at);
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
