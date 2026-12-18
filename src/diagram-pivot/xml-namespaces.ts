import type { XmlNameTable } from "./xml-intern.js";
import { httpUri } from "./xml-literals.js";
import { malformed } from "./xml-limits.js";
import type { XmlRawAttribute } from "./xml-tags.js";

const XML = httpUri("www.w3.org/XML/1998/namespace");
const XMLNS = httpUri("www.w3.org/2000/xmlns/");

export interface XmlAttribute extends XmlRawAttribute {
  readonly namespaceURI: string | null;
}

const NO_ATTRIBUTES: readonly XmlAttribute[] = Object.freeze([]);
const NO_DECLARATIONS: readonly (readonly [string, string])[] = Object.freeze([]);

/** The in-scope bindings of one document. A declaration pushes on its element
 * and that element's end pops it, so a lookup reads the top of one stack: O(1),
 * with the memory bounded by the declarations of the open path (depth ×
 * attributesPerElement) — nothing accumulates per resolution. */
export class NamespaceBindings {
  private readonly stacks = new Map<string, string[]>();
  private readonly frames: Array<readonly (readonly [string, string])[]> = [];

  /** The number of live prefixes: an empty stack is dropped, so this stays
   * bounded by the open path however long the document is. */
  get size(): number {
    return this.stacks.size;
  }

  /** Validates every declaration before it pushes, so a refused one leaves no
   * frame; an element without a declaration allocates nothing but its slot. */
  open(attributes: readonly XmlRawAttribute[]): void {
    let declared: Array<readonly [string, string]> | undefined;
    let seen: Set<string> | undefined;
    for (const { name, value } of attributes) {
      const prefix = declarationPrefix(name);
      if (prefix === undefined) continue;
      if (prefix === "xmlns" || value === XMLNS || (prefix === "xml") !== (value === XML) || (prefix && !value)) {
        return malformed("invalid XML namespace declaration");
      }
      seen ??= new Set();
      if (seen.has(prefix)) return malformed("duplicate XML namespace declaration");
      seen.add(prefix);
      if (!declared) declared = [];
      declared.push([prefix, value]);
    }
    this.frames.push(declared ?? NO_DECLARATIONS);
    if (!declared) return;
    for (const [prefix, value] of declared) {
      const stack = this.stacks.get(prefix);
      if (stack) stack.push(value);
      else this.stacks.set(prefix, [value]);
    }
  }

  close(): void {
    const declared = this.frames.pop();
    if (!declared) return malformed("unbalanced XML namespace scope");
    for (const [prefix] of declared) {
      const stack = this.stacks.get(prefix);
      if (!stack) continue;
      stack.pop();
      if (!stack.length) this.stacks.delete(prefix);
    }
  }

  resolve(prefix: string): string | null {
    if (prefix === "xml") return XML;
    const stack = this.stacks.get(prefix);
    if (stack && stack.length) return stack[stack.length - 1]! || null;
    if (prefix) return malformed(`unbound namespace prefix: ${prefix}`);
    return null;
  }
}

function declarationPrefix(name: string): string | undefined {
  if (name === "xmlns") return "";
  return name.startsWith("xmlns:") ? name.slice(6) : undefined;
}

/** Resolves one start tag: its element name and every attribute, deduplicated by
 * (namespace id, local name) so no key carries a URI. */
export function resolveElement(
  name: string,
  raw: readonly XmlRawAttribute[],
  namespace: NamespaceBindings,
  table: XmlNameTable,
): { namespaceURI: string | null; attributes: readonly XmlAttribute[] } {
  const colon = name.indexOf(":");
  const namespaceURI = namespace.resolve(colon < 0 ? "" : name.slice(0, colon));
  if (!raw.length) return { namespaceURI, attributes: NO_ATTRIBUTES };

  const expanded = new Map<number, Set<string>>();
  const attributes = raw.map(({ name: attributeName, value }) => {
    const split = attributeName.indexOf(":");
    const local = attributeName.slice(split + 1);
    const attributeURI = declarationPrefix(attributeName) !== undefined ? XMLNS
      : split < 0 ? null : namespace.resolve(attributeName.slice(0, split));
    const id = table.idOf(attributeURI);
    let locals = expanded.get(id);
    if (!locals) {
      locals = new Set();
      expanded.set(id, locals);
    }
    if (locals.has(local)) return malformed("duplicate XML attribute");
    locals.add(local);
    return { name: attributeName, value, namespaceURI: attributeURI };
  });
  return { namespaceURI, attributes };
}
