import { writeXml } from "../xml-write.js";
import type { XmlAttribute, XmlElement } from "../xml-read.js";
import type { CodecDiagnostic } from "../port.js";
import { compareCodePoints } from "../order.js";
import { substituteMetadataIdentifiers, type MetadataBinding, type MetadataBindingContext, type MetadataBindings, type MetadataExtensionFragment } from "../metadata-bind.js";
import { sealDocumentExtensions, type DocumentExtensionHolder, type SparxExtDiagnostic } from "../sparx-ext.js";
import type { SparxDuplicate, SparxIdentifier } from "../sparx-ids.js";
import { XMI_EXTRACTION_POINTS, XMI_PINNED_XMI_NS, XML_NS, XSI_NS, findXmiConstruct } from "./xmi-inventory.js";

export type RefusedCode = Extract<CodecDiagnostic, { readonly kind: "refused" }>["code"];
export type XmiAdmitDiagnostic = CodecDiagnostic | SparxDuplicate | SparxExtDiagnostic;
export type XmiAdmitRefused = { readonly status: "refused"; readonly diagnostics: readonly XmiAdmitDiagnostic[] };

const XMLNS_NS = "http://www.w3.org/2000/xmlns/";
const META_CONTAINERS = new Set(["element", "connector", "diagram", "properties", "notes", "documentation", "tags", "tag", "documents", "document", "constraints", "constraint"]);
const ID_ATTR_LIKE = new Set(["id", "idref", "ref", "subject", "modelElement", "xmi:id", "xmi:idref"]);
const DEFINING_EXT = new Set(["element", "connector", "diagram", "tag"]);
const encoder = new TextEncoder(), decoder = new TextDecoder();

export const localNameOf = (name: string): string => name.slice(name.indexOf(":") + 1);
export function attrKey(attr: XmlAttribute): string {
  const local = localNameOf(attr.name);
  if (attr.namespaceURI === null) return local;
  if (attr.namespaceURI === XMI_PINNED_XMI_NS) return `xmi:${local}`;
  return attr.namespaceURI === XML_NS ? `xml:${local}` : attr.namespaceURI === XSI_NS ? `xsi:${local}` : `${attr.namespaceURI}:${local}`;
}
export const diagSort = (diags: readonly XmiAdmitDiagnostic[]): readonly XmiAdmitDiagnostic[] =>
  [...diags].sort((a, b) => compareCodePoints(a.path ?? "", b.path ?? "") || compareCodePoints(a.code, b.code));
export const refusedDiag = (code: RefusedCode, path: string, message: string): CodecDiagnostic => ({ kind: "refused", code, path, message } as CodecDiagnostic);
const hasIdLikeAttr = (el: XmlElement): boolean => el.attributes.some((a) => a.namespaceURI !== XMLNS_NS && ID_ATTR_LIKE.has(attrKey(a)));
const extKey = (el: XmlElement): string => el.namespaceURI === XMI_PINNED_XMI_NS ? `xmi:${localNameOf(el.name)}` : el.namespaceURI === null ? localNameOf(el.name) : `${el.namespaceURI}:${localNameOf(el.name)}`;

export function admitExtensionElement(el: XmlElement, path: string, strict: boolean, mappedTagKeys: ReadonlySet<string> | undefined, out: XmiAdmitDiagnostic[], inCarrierSheet = false): void {
  const key = extKey(el), entry = findXmiConstruct("extension", key);
  if (!entry) { out.push(refusedDiag(hasIdLikeAttr(el) ? "codec-metadata-binding-opaque" : "graph-codec-out-of-scope", path, `unadmitted extension element: ${key}`)); return; }
  const attrMap = new Map<string, string>();
  for (const attr of el.attributes) {
    if (attr.namespaceURI === XMLNS_NS) continue;
    const ak = attrKey(attr);
    attrMap.set(ak, attr.value);
    if (!entry.attributes.includes(ak)) out.push(refusedDiag(entry.handling === "metadata" ? "codec-metadata-unknown-field" : ID_ATTR_LIKE.has(ak) ? "codec-metadata-binding-opaque" : "graph-codec-out-of-scope", `${path}.@${ak}`, `unadmitted extension attribute: ${ak}`));
  }
  const inSheet = inCarrierSheet || key === "element" || key === "connector";
  if (key === "tag") {
    const tagKey = (attrMap.get("name") ?? attrMap.get("key") ?? "").trim();
    if (!tagKey || attrMap.get("value") === undefined) out.push(refusedDiag("codec-metadata-invalid-value", path, "tag requires non-blank name/key and value"));
    else if (strict && !(inSheet && (tagKey === "engram_id" || tagKey === "engram_hash")) && (!mappedTagKeys || !mappedTagKeys.has(tagKey))) out.push(refusedDiag("codec-metadata-tagged-unmapped", `${path}.${tagKey}`, `unmapped tagged value in strict mode: ${tagKey}`));
  } else if (key === "document" && (!(attrMap.get("title") ?? "").trim() || !(attrMap.get("reference") ?? "").trim())) {
    out.push(refusedDiag("codec-metadata-invalid-value", path, "document requires title and reference"));
  }
  el.children.forEach((child, idx) => {
    if (typeof child === "string") {
      if (child.trim() !== "" && !entry.allowText) {
        out.push(refusedDiag(META_CONTAINERS.has(key) || entry.handling === "metadata" ? "codec-metadata-unknown-field" : "graph-codec-out-of-scope", `${path}.#text[${idx}]`, `unexpected text inside ${key}`));
      }
      return;
    }
    const ck = extKey(child);
    if (!entry.children.includes(ck)) { out.push(refusedDiag(hasIdLikeAttr(child) ? "codec-metadata-binding-opaque" : META_CONTAINERS.has(key) ? "codec-metadata-unknown-field" : "graph-codec-out-of-scope", `${path}.${ck}[${idx}]`, `unadmitted child ${ck} inside ${key}`)); return; }
    admitExtensionElement(child, `${path}.${ck}[${idx}]`, strict, mappedTagKeys, out, inSheet);
  });
}

export function collectExtensionIdentifiers(
  ext: XmlElement, extender: string, tool: string, basePos: number,
): { readonly defining: readonly SparxIdentifier[]; readonly extracted: readonly string[]; readonly opaque: readonly XmiAdmitDiagnostic[] } {
  const defining: SparxIdentifier[] = [], extracted: string[] = [], opaque: XmiAdmitDiagnostic[] = [];
  const visit = (el: XmlElement, path: string): void => {
    const local = localNameOf(el.name), attrs = new Map<string, string>();
    for (const a of el.attributes) if (a.namespaceURI !== XMLNS_NS) attrs.set(attrKey(a), a.value);
    for (const ep of XMI_EXTRACTION_POINTS) if (ep.element === local && attrs.has(ep.attribute)) {
      const val = attrs.get(ep.attribute)!;
      if (val.trim() === "") opaque.push(refusedDiag("codec-metadata-binding-opaque", `${path}.@${ep.attribute}`, "blank extraction identifier"));
      else extracted.push(val);
    }
    if (DEFINING_EXT.has(local)) {
      for (const idAttr of ["xmi:id", "xmi:idref"] as const) {
        const id = attrs.get(idAttr);
        if (id !== undefined && id.trim() !== "") defining.push({ ref: { dialect: "xmi-2.5.1", tool, extender, sourceId: id }, part: "extension", pivotKey: `ext/${local}/${basePos + defining.length}` });
      }
    }
    el.children.forEach((child, idx) => { if (typeof child !== "string") visit(child, `${path}.${localNameOf(child.name)}[${idx}]`); });
  };
  visit(ext, "extension");
  return { defining, extracted, opaque };
}

/** Pivot targets bound for one source identifier across the given extenders. */
export function bindingTargetsFor(bindings: MetadataBindings | undefined, tool: string, sourceId: string, refs: ReadonlySet<string>): Set<string> {
  return new Set((bindings ?? []).filter((b) => b.dialect === "xmi-2.5.1" && b.tool === tool && refs.has(b.extender) && b.sourceId === sourceId).map((b) => b.pivotKey));
}
/** Completes per-extender bindings for a consistently resolved multi-extender
 * identifier; a proven derived identifier is exempt and never bound. */
export function completeExtenderBindings(list: MetadataBinding[], tool: string, sourceId: string, pivotKey: string, refs: ReadonlySet<string>, exempt: ReadonlySet<string>): void {
  if (exempt.has(sourceId)) return;
  for (const extender of refs)
    if (!list.some((b) => b.dialect === "xmi-2.5.1" && b.tool === tool && b.extender === extender && b.sourceId === sourceId))
      list.push({ dialect: "xmi-2.5.1", tool, extender, sourceId, pivotKey });
}

export function sealXmiExtensions(
  extensions: readonly { readonly extender: string; readonly element: XmlElement; readonly extracted: readonly string[] }[],
  bindings: MetadataBindings | undefined, context: MetadataBindingContext,
): { readonly status: "ok"; readonly holder: DocumentExtensionHolder } | XmiAdmitRefused {
  const fragments: MetadataExtensionFragment[] = [];
  for (const item of extensions) {
    const hasXmi = item.element.attributes.some((a) => a.namespaceURI === XMLNS_NS && a.name === "xmlns:xmi");
    const root: XmlElement = hasXmi ? item.element : { ...item.element, attributes: [{ name: "xmlns:xmi", value: XMI_PINNED_XMI_NS, namespaceURI: XMLNS_NS }, ...item.element.attributes] };
    const written = writeXml(root); if (written.status !== "ok") return written;
    fragments.push({ extender: item.extender, text: decoder.decode(written.bytes), identifiers: item.extracted });
  }
  let sealedTexts = fragments.map((f) => f.text);
  if (bindings !== undefined) { const sub = substituteMetadataIdentifiers(fragments, bindings, context); if (sub.status !== "ok") return sub; sealedTexts = sub.fragments.map((f) => f.text); }
  const counts = new Map<string, number>(); for (const item of extensions) counts.set(item.extender, (counts.get(item.extender) ?? 0) + 1);
  return sealDocumentExtensions(extensions.map((item, idx) => ({ id: (counts.get(item.extender) ?? 0) > 1 ? `${item.extender}#${idx}` : item.extender, namespace: XMI_PINNED_XMI_NS, bytes: encoder.encode(sealedTexts[idx]!) })));
}
