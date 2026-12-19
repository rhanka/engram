// D1 — the XML-to-tree half of the reader (spec §6, §7.5): attributes that no slot declares become
// `$attrs`, so S-3 refuses them; a scalar or reference child carries text and nothing else; and a singleton
// slot occurs once, so no malformed input vanishes into an overwritten value before validation.
import type { XmlElement } from "../diagram-pivot/xml-read.js";
import type { FlattenedSlot } from "./descriptor.js";
import { XSI_XML_NAMESPACE } from "./nx.js";
import { isContainmentSlot, type BpmnTreeIndex } from "./tree-types.js";
import { PINNED_TYPE_PREFIX } from "./xml-pinned.js";
import { stop } from "./xml-refusal.js";

type Node = Record<string, unknown>;
interface BuildContext { readonly index: BpmnTreeIndex; readonly ns: string }

const localName = (name: string): string => name.slice(name.lastIndexOf(":") + 1);
const upperFirst = (name: string): string => name[0]!.toUpperCase() + name.slice(1);
const textOf = (el: XmlElement): string => el.children.filter((c): c is string => typeof c === "string").join("");
/** W-5 writes `bpmn:t<TypeName>`, so any other `xsi:type` value names no descriptor type. */
function typeOf(el: XmlElement): string | undefined {
  const raw = el.attributes.find((a) => a.namespaceURI === XSI_XML_NAMESPACE && localName(a.name) === "type")?.value;
  const bare = raw === undefined ? "" : localName(raw);
  return bare.startsWith(PINNED_TYPE_PREFIX) ? bare.slice(PINNED_TYPE_PREFIX.length) : undefined;
}
/** Boolean and Integer literals; an unparsable literal stays text, so S-4 names it. */
const scalarValue = (slot: FlattenedSlot, text: string): unknown => slot.type === "Boolean" ? (text === "true" ? true : text === "false" ? false : text) : slot.type === "Integer" && /^-?[0-9]+$/.test(text) && Number.isSafeInteger(Number(text)) ? Number(text) : text;

/** Reads a scalar or reference child's text, refusing every attribute and nested element it cannot keep. */
function scalarChildText(child: XmlElement, path: string): string {
  for (const a of child.attributes) stop("malformed-element", `${path}.@${localName(a.name)}`, `attribute ${a.name} on a scalar slot element`);
  const nested = child.children.find((c): c is XmlElement => typeof c !== "string");
  if (nested !== undefined) stop("malformed-element", `${path}.${localName(nested.name)}`, `element ${nested.name} in a scalar slot element`);
  return textOf(child);
}

/** Sets one slot value, refusing a second occurrence of a slot that holds a single value. */
function assign(node: Node, slot: FlattenedSlot, value: unknown, path: string): void {
  if (slot.isMany) { ((node[slot.name] ??= []) as unknown[]).push(value); return; }
  if (Object.hasOwn(node, slot.name)) stop("duplicate-slot", path, `duplicate ${slot.name}`);
  node[slot.name] = value;
}

function buildTree(el: XmlElement, type: string, ctx: BuildContext, path: string): Node {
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
    if (slot !== undefined && !isContainmentSlot(slot, ctx.index.enums)) { assign(node, slot, scalarValue(slot, scalarChildText(child, childPath)), childPath); continue; }
    const childType = typeOf(child) ?? (slot !== undefined && slot.type !== "Element" ? slot.type : upperFirst(local));
    if (!ctx.index.allTypes.has(childType)) stop("unsupported-element", childPath, `unknown type ${childType}`);
    const fitted = kids.filter((s) => isContainmentSlot(s, ctx.index.enums) && (s.type === "Element" || ctx.index.isSubtype(childType, s.type)));
    const target = kids.includes(slot!) ? slot! : fitted.length === 1 ? fitted[0]! : stop("unsupported-element", childPath, `${childType} has no slot in ${type}`);
    assign(node, target, buildTree(child, childType, ctx, childPath), childPath);
  }
  const body = text.join("");
  if (body.trim().length > 0) assign(node, kids.find((s) => s.isBody) ?? stop("unsupported-element", path, `${el.name} carries text`), body, path);
  return node;
}

/** Builds the normalized tree of the document element, pinning its namespace and its element type. */
export function buildBpmnTree(root: XmlElement, ns: string, index: BpmnTreeIndex): Node {
  if (root.namespaceURI !== ns) stop("unsupported-namespace", "$", `foreign document element ${root.name}`);
  return buildTree(root, typeOf(root) ?? upperFirst(localName(root.name)), { index, ns }, "$");
}
