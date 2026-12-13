import { forbiddenRefusal } from "./bounds.js";
import { malformed, XmlFailure } from "./xml-limits.js";
import type { XmlRawAttribute } from "./xml-tags.js";

const XML = "http://www.w3.org/XML/1998/namespace";
const XMLNS = "http://www.w3.org/2000/xmlns/";
const XINCLUDE = "http://www.w3.org/2001/XInclude";
const XLINK = "http://www.w3.org/1999/xlink";
const XSI = "http://www.w3.org/2001/XMLSchema-instance";

export interface XmlAttribute extends XmlRawAttribute {
  readonly namespaceURI: string | null;
}

export interface NamespaceScope {
  readonly parent: NamespaceScope | undefined;
  readonly bindings: ReadonlyMap<string, string>;
}

const NO_ATTRIBUTES: readonly XmlAttribute[] = Object.freeze([]);

function declarationPrefix(name: string): string | undefined {
  if (name === "xmlns") return "";
  return name.startsWith("xmlns:") ? name.slice(6) : undefined;
}

function bindingsFor(attributes: readonly XmlRawAttribute[], parent: NamespaceScope | undefined): NamespaceScope | undefined {
  let bindings: Map<string, string> | undefined;

  for (const { name, value } of attributes) {
    const prefix = declarationPrefix(name);
    if (prefix === undefined) continue;
    if (prefix === "xmlns" || value === XMLNS || (prefix === "xml") !== (value === XML) || (prefix && !value)) {
      return malformed("invalid XML namespace declaration");
    }
    bindings ??= new Map();
    if (bindings.has(prefix)) return malformed("duplicate XML namespace declaration");
    bindings.set(prefix, value);
  }
  return bindings ? { parent, bindings } : parent;
}

function resolvePrefix(prefix: string, scope: NamespaceScope | undefined): string | null {
  if (prefix === "xml") return XML;
  for (let current = scope; current; current = current.parent) {
    const uri = current.bindings.get(prefix);
    if (uri !== undefined) return uri || null;
  }
  if (prefix) return malformed(`unbound namespace prefix: ${prefix}`);
  return null;
}

function externalTarget({ name, value, namespaceURI }: XmlAttribute, local: string): boolean {
  const target = value.trim();
  if (!target) return false;
  if (namespaceURI === XML && local === "base") return true;
  if (namespaceURI === XSI && (local === "schemaLocation" || local === "noNamespaceSchemaLocation")) return true;
  if ((namespaceURI === null || namespaceURI === XLINK) && (local === "href" || local === "src")) {
    return !target.startsWith("#");
  }
  if (namespaceURI !== null) return false;
  if (name === "TargetMode") return target.toLowerCase() === "external";
  return (name === "Target" || name === "target") && /^(?:[a-z][a-z\d+.-]*:|[\\/]{2})/i.test(target);
}

export function resolveElement(
  name: string,
  raw: readonly XmlRawAttribute[],
  parent: NamespaceScope | undefined,
): { namespaceURI: string | null; attributes: readonly XmlAttribute[]; scope: NamespaceScope | undefined } {
  const scope = raw.length ? bindingsFor(raw, parent) : parent;
  const colon = name.indexOf(":");
  const namespaceURI = resolvePrefix(colon < 0 ? "" : name.slice(0, colon), scope);
  if (namespaceURI === XINCLUDE) throw new XmlFailure(forbiddenRefusal("xinclude"));
  if (!raw.length) return { namespaceURI, attributes: NO_ATTRIBUTES, scope };

  const expandedNames = new Set<string>();
  const attributes = raw.map(({ name, value }) => {
    const colon = name.indexOf(":");
    const local = name.slice(colon + 1);
    const namespaceURI = declarationPrefix(name) !== undefined ? XMLNS
      : colon < 0 ? null : resolvePrefix(name.slice(0, colon), scope);
    const key = `${namespaceURI ?? ""}\0${local}`;
    if (expandedNames.has(key)) return malformed("duplicate XML attribute");
    expandedNames.add(key);
    const attribute = { name, value, namespaceURI };
    if (externalTarget(attribute, local)) throw new XmlFailure(forbiddenRefusal("external-target"));
    return attribute;
  });
  return { namespaceURI, attributes, scope };
}
