// Shared XMI 2.5.1 model, sheet, multiplicity, and association-end helpers for M3/M4.
import type { CodecDiagnostic } from "../port.js";
import type { XmlElement } from "../xml-read.js";
import { invalid } from "../check-internal.js";
import { XMI_PINNED_UML_NS, XMI_PINNED_XMI_NS } from "./xmi-inventory.js";
import { localNameOf } from "./xmi-admit-metadata.js";
import { attr, kids } from "./xmi-map-metadata-helpers.js";

export interface XmiSheet { readonly element: XmlElement; readonly ref: string; readonly kind: "element" | "connector" | "diagram" }
export interface XmiAssocEnd { readonly id: string; readonly el: XmlElement; readonly targetId: string }
export interface XmiMultiplicity { readonly lower: bigint; readonly upper?: bigint; readonly text: string }
export interface XmiTypeRef { readonly id: string; readonly name: string }

const NUM = /^\d+$/;
const DATA_TYPES = new Set(["uml:DataType", "uml:Enumeration"]);

export const elementKey = (el: XmlElement): string =>
  el.namespaceURI === XMI_PINNED_XMI_NS ? `xmi:${localNameOf(el.name)}`
    : el.namespaceURI === XMI_PINNED_UML_NS ? `uml:${localNameOf(el.name)}`
      : el.namespaceURI === null ? localNameOf(el.name) : `${el.namespaceURI}:${localNameOf(el.name)}`;
export const subjectOf = (kind: string, key: string): string => `${kind}/${key.replaceAll("%", "%25").replaceAll("/", "%2F")}`;

// EA can point a connector end at a UMLDI shape. Compare its model
// subject to the association ends, retaining the original ID for view lookup.
export const isEaShape = (el: XmlElement | undefined) => attr(el, "xmi:type")?.endsWith("Shape");
export function connectorSubject(end: XmlElement | undefined, models: ReadonlyMap<string, XmlElement>) {
  const ref = attr(end, "xmi:idref")?.trim() ?? "";
  const el = models.get(ref);
  return isEaShape(el) ? attr(el, "modelElement") : ref;
}

export function indexSheets(root: XmlElement, diags: CodecDiagnostic[]): { byKey: Map<string, XmiSheet[]>; all: XmiSheet[] } {
  const byKey = new Map<string, XmiSheet[]>(), all: XmiSheet[] = [];
  kids(root, "Extension").forEach((ext, x) => {
    for (const [container, local] of [["elements", "element"], ["connectors", "connector"], ["diagrams", "diagram"]] as const) {
      kids(ext, container).forEach((holder) => kids(holder, local).forEach((el, pos) => {
        const ref = `extension[${x}]/${container}/${local}[${pos}]`, id = (attr(el, "xmi:idref") ?? attr(el, "xmi:id") ?? "").trim();
        if (id === "") { diags.push(invalid(ref, `${local} sheet requires non-blank xmi:idref or xmi:id`)); return; }
        const sheet: XmiSheet = { element: el, ref, kind: local }, k = `${local}:${id}`, list = byKey.get(k) ?? [];
        list.push(sheet); byKey.set(k, list); all.push(sheet);
      }));
    }
  });
  return { byKey, all };
}

export function refList(el: XmlElement, name: string): readonly string[] | undefined {
  const ch = kids(el, name), av = attr(el, name);
  if (ch.length > 0 && av !== undefined) return undefined;
  if (ch.length > 0) { const out = ch.map((c) => (attr(c, "xmi:idref") ?? "").trim()); return out.some((r) => r === "") ? undefined : out; }
  if (av === undefined) return [];
  return av.trim() === "" ? undefined : av.trim().split(/\s+/);
}

export function resolvePropType(el: XmlElement, end: XmlElement, expectedKey: "ownedEnd" | "ownedAttribute"): string | undefined {
  if (elementKey(end) !== expectedKey) return undefined;
  const assoc = attr(end, "association")?.trim(), elId = attr(el, "xmi:id")?.trim();
  if (assoc !== undefined && elId !== undefined && assoc !== elId) return undefined;
  const typeKids = kids(end, "type"), attrType = attr(end, "type")?.trim();
  if (typeKids.length > 1 || (attr(end, "type") !== undefined && !attrType)) return undefined;
  const kidRef = typeKids.length === 1 ? (attr(typeKids[0], "xmi:idref") ?? "").trim() : undefined;
  if (typeKids.length === 1 && !kidRef) return undefined;
  if (kidRef !== undefined && attrType !== undefined && kidRef !== attrType) return undefined;
  return kidRef ?? attrType;
}

export function resolveEnds(el: XmlElement, models: ReadonlyMap<string, XmlElement>): readonly [XmiAssocEnd, XmiAssocEnd] | undefined {
  const clients = refList(el, "client"), suppliers = refList(el, "supplier"), memberRefs = refList(el, "memberEnd"), ownedEnds = kids(el, "ownedEnd");
  if (!clients || !suppliers || !memberRefs) return undefined;
  if (clients.length > 0 || suppliers.length > 0) {
    return clients.length === 1 && suppliers.length === 1 && memberRefs.length === 0 && ownedEnds.length === 0
      ? [{ id: clients[0]!, el, targetId: clients[0]! }, { id: suppliers[0]!, el, targetId: suppliers[0]! }] : undefined;
  }
  if (memberRefs.length !== 2 || new Set(memberRefs).size !== 2) return undefined;
  if (!ownedEnds.every((oe) => memberRefs.includes((attr(oe, "xmi:id") ?? "").trim()))) return undefined;
  const resolved: XmiAssocEnd[] = [];
  for (const ref of memberRefs) {
    const end = models.get(ref); if (!end) return undefined;
    const kind = ownedEnds.includes(end) ? "ownedEnd" : "ownedAttribute";
    if (kind === "ownedAttribute" && attr(end, "association") === undefined) return undefined;
    const t = resolvePropType(el, end, kind); if (t === undefined) return undefined;
    resolved.push({ id: ref, el: end, targetId: t });
  }
  return [resolved[0]!, resolved[1]!];
}

export function readMultiplicity(el: XmlElement, path: string, diags: CodecDiagnostic[]): XmiMultiplicity | undefined {
  const lows = kids(el, "lowerValue"), ups = kids(el, "upperValue");
  if (lows.length === 0 && ups.length === 0) return undefined;
  if (lows.length !== 1 || ups.length !== 1) { diags.push(invalid(path, "multiplicity requires one lowerValue and one upperValue")); return undefined; }
  const lRaw = attr(lows[0], "value")?.trim() ?? "", u0 = attr(ups[0], "value")?.trim() ?? "", uRaw = u0 === "-1" ? "*" : u0;
  if (!NUM.test(lRaw) || (uRaw !== "*" && !NUM.test(uRaw))) { diags.push(invalid(path, "invalid multiplicity bound")); return undefined; }
  const lower = BigInt(lRaw), upper = uRaw === "*" ? undefined : BigInt(uRaw);
  if (upper !== undefined && upper < lower) { diags.push(invalid(path, "multiplicity upper bound cannot be less than lower bound")); return undefined; }
  return { lower, ...(upper !== undefined ? { upper } : {}), text: upper === lower ? `${lower}` : `${lower}..${upper ?? "*"}` };
}

export function resolveTypeRef(el: XmlElement, path: string, models: ReadonlyMap<string, XmlElement>, diags: CodecDiagnostic[], typesOf?: ReadonlyMap<string, string>, allowed: ReadonlySet<string> = DATA_TYPES): XmiTypeRef | undefined {
  const typeKids = kids(el, "type"), attrType = attr(el, "type")?.trim();
  if (typeKids.length > 1 || (attr(el, "type") !== undefined && !attrType)) { diags.push(invalid(path, "invalid type attribute")); return undefined; }
  const kidRef = typeKids.length === 1 ? (attr(typeKids[0], "xmi:idref") ?? "").trim() : undefined;
  if (typeKids.length === 1 && !kidRef) { diags.push(invalid(path, "type element requires xmi:idref")); return undefined; }
  if (kidRef !== undefined && attrType !== undefined && kidRef !== attrType) { diags.push(invalid(path, "conflicting type attribute and child")); return undefined; }
  const ref = kidRef ?? attrType; if (ref === undefined) return undefined;
  const target = models.get(ref), name = target ? attr(target, "name")?.trim() : undefined, xt = typesOf?.get(ref) ?? (target ? attr(target, "xmi:type") : undefined);
  if (!target || !name) { diags.push(invalid(path, `unresolved type reference: ${ref}`)); return undefined; }
  if (elementKey(target) !== "packagedElement" || !xt || !allowed.has(xt)) { diags.push(invalid(path, `invalid datatype classifier for type reference: ${ref}`)); return undefined; }
  return { id: ref, name };
}
