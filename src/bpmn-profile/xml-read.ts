// D1 — the BPMN semantic XML reader (semver note r2 §3 "BPMN (§6)", §6 row D1): a namespace-aware parse,
// the pinned `bpmn@2` descriptor, NX-1..NX-4 then N-1..N-7, closed refusals and never a throw. DI is refused
// on purpose (the E lots admit it); only the pinned declarations and the `xsi:type` naming an element's own
// type survive NX, so S-3 refuses every other attribute and declaration, exactly as NX-1 and NX-4 require.
import { readXml, type XmlElement } from "../diagram-pivot/xml-read.js";
import { loadBpmnDescriptor, type BpmnDescriptor, type FlattenedSlot } from "./descriptor.js";
import { BPMN_XML_NAMESPACE, XSI_XML_NAMESPACE, normalizeXmlTree } from "./nx.js";
import { BPMN_PROFILE_ID, BPMN_RESOURCE_SHA256 } from "./pins-constants.js";
import { getTreeIndex } from "./tree-index.js";
import { validateBpmnTree } from "./tree-normal-form.js";
import { isContainmentSlot, type BpmnTreeIndex, type BpmnTreeRuleCode } from "./tree-types.js";

/** The pinned descriptor identity: `bpmn@2` (BPMN_PROFILE_ID), tagAlias `lowerCase`, typePrefix `t`, this digest. */
const PREFIX = BPMN_PROFILE_ID.slice(0, BPMN_PROFILE_ID.indexOf("@")), TYPE_PREFIX = "t", DESCRIPTOR_SHA256 = BPMN_RESOURCE_SHA256["resources/bpmn/json/bpmn.json"];
export type BpmnXmlRefusalCode = "malformed-xml" | "external-entity" | "descriptor-mismatch" | "descriptor-digest-mismatch" | "unsupported-namespace" | "unsupported-element" | "invalid-tree";
export interface BpmnXmlReadOptions { readonly descriptor?: BpmnDescriptor; readonly descriptorBytes?: string; readonly sha256Hex?: (text: string) => string }
type Node = Record<string, unknown>; export type BpmnXmlReadResult = { readonly ok: true; readonly tree: Node } | { readonly ok: false; readonly code: BpmnXmlRefusalCode; readonly path: string; readonly message: string; readonly rule?: BpmnTreeRuleCode };
/** Thrown to unwind to the single refusal return; readBpmnXml never lets it escape. */
class Refusal { constructor(readonly result: BpmnXmlReadResult) {} }
function stop(code: BpmnXmlRefusalCode, path: string, message: string): never { throw new Refusal({ ok: false, code, path, message }); }
const localName = (name: string): string => name.slice(name.lastIndexOf(":") + 1), upperFirst = (name: string): string => name[0]!.toUpperCase() + name.slice(1);
const textOf = (el: XmlElement): string => el.children.filter((c): c is string => typeof c === "string").join("");
/** W-5 writes `bpmn:t<TypeName>`, so any other `xsi:type` value names no descriptor type. */
const typeOf = (el: XmlElement): string | undefined => { const raw = el.attributes.find((a) => a.namespaceURI === XSI_XML_NAMESPACE && localName(a.name) === "type")?.value;
  const bare = raw === undefined ? "" : localName(raw); return bare.startsWith(TYPE_PREFIX) ? bare.slice(TYPE_PREFIX.length) : undefined; };
/** Boolean and Integer literals; an unparsable literal stays text, so S-4 names it. */
const scalarValue = (slot: FlattenedSlot, text: string): unknown => slot.type === "Boolean" ? (text === "true" ? true : text === "false" ? false : text) : slot.type === "Integer" && /^-?[0-9]+$/.test(text) && Number.isSafeInteger(Number(text)) ? Number(text) : text;

function buildTree(el: XmlElement, type: string, ctx: { readonly index: BpmnTreeIndex; readonly ns: string }, path: string): Node {
  const info = ctx.index.typeMap.get(type) ?? stop("unsupported-element", path, `no usable descriptor type ${type}`);
  const node: Node = { $type: `${ctx.index.prefix}:${type}` }, attrs: Record<string, string> = {}, text: string[] = [], kids = [...info.slots.values()];
  for (const a of el.attributes) {
    const slot = a.namespaceURI === null ? info.slots.get(a.name) : undefined;
    if (slot?.isAttr) node[a.name] = scalarValue(slot, a.value);
    else attrs[a.namespaceURI === XSI_XML_NAMESPACE && localName(a.name) === "type" ? "xsi:type" : a.name] = a.value;
  }
  if (Object.keys(attrs).length > 0) node.$attrs = attrs;
  for (const child of el.children) {
    if (typeof child === "string") { text.push(child); continue; }
    const local = localName(child.name), slot = info.slots.get(local), childPath = `${path}.${local}`;
    if (child.namespaceURI !== ctx.ns) stop("unsupported-namespace", childPath, `foreign element ${child.name}`);
    if (slot !== undefined && !isContainmentSlot(slot, ctx.index.enums)) { const value = scalarValue(slot, textOf(child));
      if (!slot.isMany) node[slot.name] = value; else ((node[slot.name] ??= []) as unknown[]).push(value); continue; }
    const childType = typeOf(child) ?? (slot !== undefined && slot.type !== "Element" ? slot.type : upperFirst(local));
    if (!ctx.index.allTypes.has(childType)) stop("unsupported-element", childPath, `unknown type ${childType}`);
    const fitted = kids.filter((s) => isContainmentSlot(s, ctx.index.enums) && (s.type === "Element" || ctx.index.isSubtype(childType, s.type)));
    const target = kids.includes(slot!) ? slot! : fitted.length === 1 ? fitted[0]! : stop("unsupported-element", childPath, `${childType} has no slot here`);
    const value = buildTree(child, childType, ctx, childPath); if (!target.isMany) node[target.name] = value; else ((node[target.name] ??= []) as unknown[]).push(value);
  }
  const body = text.join(""); if (body.trim().length > 0) node[(kids.find((s) => s.isBody) ?? stop("unsupported-element", path, `${el.name} carries text`)).name] = body;
  return node;
}

/** Reads BPMN semantic XML into the normalized tree that the profile tables, M-A and the lowerer consume. */
export function readBpmnXml(bytes: Uint8Array, options?: BpmnXmlReadOptions): BpmnXmlReadResult {
  try {
    const descriptor = options?.descriptor ?? loadBpmnDescriptor();
    if (descriptor.uri !== BPMN_XML_NAMESPACE || descriptor.prefix !== PREFIX || descriptor.xml.tagAlias !== "lowerCase" || descriptor.xml.typePrefix !== TYPE_PREFIX) {
      stop("descriptor-mismatch", "$", "the reader admits the pinned bpmn@2 descriptor only");
    }
    if ((options?.descriptor !== undefined || options?.descriptorBytes !== undefined) && options.sha256Hex?.(options.descriptorBytes ?? "") !== DESCRIPTOR_SHA256) {
      stop("descriptor-digest-mismatch", "$", "a supplied descriptor must carry its pinned bytes");
    }
    const parsed = readXml(bytes);
    if (parsed.status === "refused") {
      const first = parsed.diagnostics[0]!;
      stop(first.code === "codec-read-forbidden" ? "external-entity" : "malformed-xml", first.path ?? "xml", first.message);
    }
    if (parsed.root.namespaceURI !== descriptor.uri) stop("unsupported-namespace", "$", `foreign document element ${parsed.root.name}`);
    const index = getTreeIndex(), ctx = { index, ns: descriptor.uri }, type = typeOf(parsed.root) ?? upperFirst(localName(parsed.root.name));
    const tree = normalizeXmlTree(buildTree(parsed.root, type, ctx, "$")) as Node, [finding] = validateBpmnTree(tree, { index }).findings;
    return finding === undefined ? { ok: true, tree } : { ok: false, code: "invalid-tree", path: finding.path, message: finding.message, rule: finding.code };
  } catch (error) {
    if (error instanceof Refusal) return error.result;
    throw error;
  }
}
