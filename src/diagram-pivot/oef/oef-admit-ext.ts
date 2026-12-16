// engram.sparx-bridge/0.1 — definition collection and extension sealing for
// closed admission (lot O2, round 1), split from oef-admit.ts at its
// counted-line ceiling. Definitions are collected only from the admitted
// vocabulary: collection stops at an opaque (foreign) boundary, so markup
// inside a sealed extension can never influence property routing outside
// it. Sealing preserves the complete effective namespace context of the
// subtree root — inherited bindings included, prefixes used only inside
// QName attribute values included — so the sealed bytes reparse standalone
// and shadowed prefixes keep the binding their source position gave them.
import type { CodecDiagnostic } from "../port.js";
import { writeXml } from "../xml-write.js";
import type { XmlAttribute, XmlElement } from "../xml-read.js";
import type { OefDefinition } from "./oef-admit-metadata.js";
import { OEF_NAMESPACE } from "./oef-detect.js";

export type OefNamespaces = ReadonlyMap<string, string>;
const XMLNS = "http://www.w3.org/2000/xmlns/";
const local = (name: string): string => name.slice(name.indexOf(":") + 1);
const prefixOf = (name: string): string => (name.includes(":") ? name.slice(0, name.indexOf(":")) : "");
const textOf = (node: XmlElement): string => node.children.filter((child): child is string => typeof child === "string").join("");
const plainAttr = (node: XmlElement, name: string): string | undefined =>
  node.attributes.find((one) => one.namespaceURI === null && local(one.name) === name)?.value;
const declaredPrefix = (name: string): string | null => (name === "xmlns" ? "" : name.startsWith("xmlns:") ? name.slice(6) : null);

/** Property definitions are read before properties, so a definition-typed
 * property keeps its declared name and kind wherever it appears. Only a
 * `propertyDefinition` under `propertyDefinitions` in the admitted
 * namespace counts, and collection never descends into foreign markup. */
export function collectDefinitions(root: XmlElement): ReadonlyMap<string, OefDefinition> {
  const out = new Map<string, OefDefinition>();
  const visit = (node: XmlElement, parentName: string, parentNamespace: string | null): void => {
    if (node.namespaceURI !== OEF_NAMESPACE) return;
    const name = local(node.name);
    if (name === "propertyDefinition" && parentName === "propertyDefinitions" && parentNamespace === OEF_NAMESPACE) {
      const id = plainAttr(node, "identifier");
      const declared = node.children.find((child): child is XmlElement => typeof child !== "string" && child.namespaceURI === OEF_NAMESPACE && local(child.name) === "name");
      if (id !== undefined) out.set(id, { name: declared ? textOf(declared) : id, type: plainAttr(node, "type") ?? "string" });
    }
    for (const child of node.children) if (typeof child !== "string") visit(child, name, node.namespaceURI);
  };
  visit(root, "", null);
  return out;
}

/** The effective bindings at `node`: the inherited map overridden by the
 * declarations the node itself carries (the reader keeps them as
 * `xmlns`-namespace attributes). */
export function namespaceAt(node: XmlElement, inherited: OefNamespaces): Map<string, string> {
  const out = new Map(inherited);
  for (const attribute of node.attributes) { const prefix = declaredPrefix(attribute.name); if (prefix !== null) out.set(prefix, attribute.value); }
  return out;
}

const NCNAME = /^[A-Za-z_][\w.-]*$/;
/** The declarations a sealed subtree needs to stand alone, beyond the ones
 * its own copied attributes already carry: every prefix its element or
 * attribute names use (bound as the reader resolved them, shallowest
 * first), and every prefix a QName-valued attribute value uses, bound as
 * the subtree root effectively binds it. A declaration copied inside the
 * subtree still shadows the root binding below its own element. */
function declarations(root: XmlElement, atRoot: OefNamespaces): XmlAttribute[] {
  const declaredOnRoot = new Set<string>();
  for (const attribute of root.attributes) { const prefix = declaredPrefix(attribute.name); if (prefix !== null) declaredOnRoot.add(prefix); }
  const added = new Set<string>(), out: XmlAttribute[] = [];
  const add = (prefix: string, uri: string | null | undefined): void => {
    if (!uri || prefix === "xml" || prefix === "xmlns" || declaredOnRoot.has(prefix) || added.has(prefix)) return;
    added.add(prefix);
    out.push({ name: prefix === "" ? "xmlns" : `xmlns:${prefix}`, value: uri, namespaceURI: XMLNS });
  };
  const scan = (one: XmlElement): void => {
    add(prefixOf(one.name), one.namespaceURI);
    for (const attribute of one.attributes) {
      if (attribute.namespaceURI === XMLNS) continue;
      add(prefixOf(attribute.name), attribute.namespaceURI);
      for (const token of attribute.value.split(/\s+/)) {
        const cut = token.indexOf(":");
        if (cut > 0 && NCNAME.test(token.slice(0, cut)) && NCNAME.test(token.slice(cut + 1))) add(token.slice(0, cut), atRoot.get(token.slice(0, cut)));
      }
    }
    for (const child of one.children) if (typeof child !== "string") scan(child);
  };
  scan(root);
  return out;
}

export type OefSealResult = { readonly status: "ok"; readonly bytes: Uint8Array } | { readonly status: "refused"; readonly diagnostics: readonly CodecDiagnostic[] };
/** A foreign subtree is pinned whole, never walked: its vocabulary is not ours. */
export function sealForeign(node: XmlElement, atRoot: OefNamespaces): OefSealResult {
  const written = writeXml({ name: node.name, namespaceURI: node.namespaceURI, attributes: [...node.attributes, ...declarations(node, atRoot)], children: node.children });
  return written.status === "ok" ? { status: "ok", bytes: written.bytes } : { status: "refused", diagnostics: written.diagnostics };
}
