// Advisory hints only. The E4 reader resolves nothing: it never fetches, includes
// or expands. The lexical shapes below are a hint for a codec that knows its own
// vocabulary (C1–C4) — never a guarantee that a document carries no external
// target, and never a refusal. A codec rejects what its vocabulary forbids.
import type { XmlAttribute } from "./xml-namespaces.js";
import { httpUri } from "./xml-literals.js";

const XML = httpUri("www.w3.org/XML/1998/namespace");
const INCLUDE = httpUri("www.w3.org/2001/XInclude");
const XLINK = httpUri("www.w3.org/1999/xlink");
const XSI = httpUri("www.w3.org/2001/XMLSchema-instance");

/** Advisory codes: the lexical names of the refusals they replace. */
export const XML_ADVISORY_CODES = Object.freeze(["external-target-hint", "include-element-hint"] as const);
export type XmlAdvisoryCode = (typeof XML_ADVISORY_CODES)[number];

/** An observation, frozen and ordered: `name` is empty for an element hint. */
export interface XmlAdvisory {
  readonly code: XmlAdvisoryCode;
  readonly owner: string;
  readonly name: string;
}

/** Advisories are diagnostics, not data: repeats are dropped and the list capped. */
export const MAX_XML_ADVISORIES = 32;

export class XmlAdvisoryLog {
  private readonly seen = new Set<string>();
  private readonly list: XmlAdvisory[] = [];

  add(advisories: readonly XmlAdvisory[]): void {
    for (const { code, owner, name } of advisories) {
      if (this.list.length >= MAX_XML_ADVISORIES) return;
      const key = `${code}\u0000${owner}\u0000${name}`;
      if (this.seen.has(key)) continue;
      this.seen.add(key);
      this.list.push(Object.freeze({ code, owner, name }));
    }
  }

  get advisories(): readonly XmlAdvisory[] {
    return Object.freeze([...this.list]);
  }

  /** True once the cap is reached: the caller can skip the scan work. */
  get full(): boolean {
    return this.list.length >= MAX_XML_ADVISORIES;
  }
}

function hint(owner: string, name: string): XmlAdvisory {
  return { code: "external-target-hint", owner, name };
}

function attributeHint(owner: string, attribute: XmlAttribute, local: string): XmlAdvisory | undefined {
  const target = attribute.value.trim();
  if (!target) return undefined;
  const { name, namespaceURI } = attribute;
  if (namespaceURI === XML && local === "base") return hint(owner, name);
  if (namespaceURI === XSI && (local === "schemaLocation" || local === "noNamespaceSchemaLocation")) {
    return hint(owner, name);
  }
  if ((namespaceURI === null || namespaceURI === XLINK) && (local === "href" || local === "src")) {
    return target.startsWith("#") ? undefined : hint(owner, name);
  }
  if (namespaceURI !== null) return undefined;
  if (name === "TargetMode") return target.toLowerCase() === "external" ? hint(owner, name) : undefined;
  return (name === "Target" || name === "target") && /^(?:[a-z][a-z\d+.-]*:|[\\/]{2})/i.test(target)
    ? hint(owner, name)
    : undefined;
}

/** The advisory hints of one start tag, in document order. */
export function elementAdvisories(
  name: string,
  namespaceURI: string | null,
  attributes: readonly XmlAttribute[],
): XmlAdvisory[] {
  const advisories: XmlAdvisory[] = namespaceURI === INCLUDE
    ? [{ code: "include-element-hint", owner: name, name: "" }]
    : [];
  for (const attribute of attributes) {
    const hintOf = attributeHint(name, attribute, attribute.name.slice(attribute.name.indexOf(":") + 1));
    if (hintOf) advisories.push(hintOf);
  }
  return advisories;
}
