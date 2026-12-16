import type { CodecState } from "../port.js";
import type { MetadataBinding, MetadataBindings } from "../metadata-bind.js";
import { assertStateHasNoExtensions, type DocumentExtensionHolder } from "../sparx-ext.js";
import { checkDuplicateIds, resolveSparxIds, type SparxDupVerdict, type SparxIdentifier } from "../sparx-ids.js";
import { isRefusal } from "../sparx-ids-dup.js";
import type { XmlElement } from "../xml-read.js";
import { detectXmi } from "./xmi-detect.js";
import { XMI_INVENTORY_PINS, XMI_PINNED_UML_NS, XMI_PINNED_XMI_NS, findXmiConstruct, verifyXmiInventoryPins, type XmiInventoryPins } from "./xmi-inventory.js";
import {
  admitExtensionElement, attrKey, collectExtensionIdentifiers, diagSort, localNameOf, refusedDiag, sealXmiExtensions,
  type XmiAdmitDiagnostic, type XmiAdmitRefused,
} from "./xmi-admit-metadata.js";

const XMLNS_NS = "http://www.w3.org/2000/xmlns/";
const STATE_EXPECT = { codec: "xmi", version: "0.1.0" } as const;

export interface XmiAdmitOptions {
  readonly strict?: boolean; readonly mappedTagKeys?: readonly string[]; readonly state?: CodecState;
  readonly bindings?: MetadataBindings; readonly tool?: string; readonly derivedIds?: Readonly<Record<string, readonly string[]>>; readonly pins?: XmiInventoryPins;
}
export interface XmiBoundItem {
  readonly sourceId: string; readonly pivotKey: string; readonly part: "model" | "d2-cross-part";
  readonly locations: readonly { readonly part: "model" | "extension"; readonly position: number }[];
}
export type XmiAdmitResult =
  | {
      readonly status: "ok"; readonly target: { readonly xmiVersion: "2.5.1"; readonly umlVersion: "2.5.1"; readonly tool: string };
      readonly root: XmlElement; readonly verdicts: readonly SparxDupVerdict[]; readonly bound: readonly XmiBoundItem[];
      readonly unbound: readonly SparxDupVerdict[]; readonly holder: DocumentExtensionHolder; readonly state?: CodecState; readonly bindings?: MetadataBindings;
    }
  | XmiAdmitRefused;

const elementKey = (el: XmlElement): string => {
  const local = localNameOf(el.name);
  if (el.namespaceURI === XMI_PINNED_XMI_NS) return `xmi:${local}`;
  if (el.namespaceURI === XMI_PINNED_UML_NS) return `uml:${local}`;
  return el.namespaceURI === null ? local : `${el.namespaceURI}:${local}`;
};

export function admitXmi(bytes: Uint8Array, options?: XmiAdmitOptions): XmiAdmitResult {
  const pinCheck = verifyXmiInventoryPins(options?.pins ?? XMI_INVENTORY_PINS);
  if (pinCheck.status !== "ok") return pinCheck;
  if (options?.state !== undefined) {
    const stateCheck = assertStateHasNoExtensions(options.state, STATE_EXPECT);
    if (stateCheck.status !== "ok") return stateCheck;
  }
  const detected = detectXmi(bytes);
  if (detected.status !== "ok") return detected;
  const { root } = detected;
  const docEl = root.children.find((c): c is XmlElement => typeof c !== "string" && elementKey(c) === "xmi:Documentation");
  const tool = docEl?.attributes.find((a) => a.namespaceURI === null && localNameOf(a.name) === "exporter")?.value.trim() || options?.tool?.trim() || "SparxEA";
  const strict = options?.strict === true, mappedTags = options?.mappedTagKeys ? new Set(options.mappedTagKeys) : undefined;
  const diags: XmiAdmitDiagnostic[] = [], modelIds: SparxIdentifier[] = [], extIds: SparxIdentifier[] = [];
  const extensions: { extender: string; element: XmlElement; extracted: readonly string[] }[] = [];

  const walkModel = (el: XmlElement, path: string): void => {
    const ek = elementKey(el), entry = findXmiConstruct("model", ek);
    if (!entry) { diags.push(refusedDiag("graph-codec-out-of-scope", path, `unadmitted element: ${ek}`)); return; }
    let xmiId: string | undefined, xmiType: string | undefined;
    for (const attr of el.attributes) {
      if (attr.namespaceURI === XMLNS_NS) continue;
      const ak = attrKey(attr);
      if (ak === "xmi:id") xmiId = attr.value;
      if (ak === "xmi:type") xmiType = attr.value;
      if (!entry.attributes.includes(ak)) diags.push(refusedDiag(entry.handling === "metadata" ? "codec-metadata-unknown-field" : "graph-codec-out-of-scope", `${path}.@${ak}`, `unadmitted attribute: ${ak}`));
    }
    if (xmiType !== undefined && entry.xmiTypes && !entry.xmiTypes.includes(xmiType)) diags.push(refusedDiag("graph-codec-out-of-scope", `${path}.@xmi:type`, `unadmitted xmi:type: ${xmiType}`));
    if (xmiId !== undefined) {
      if (xmiId.trim() === "") diags.push(refusedDiag("codec-input-invalid", `${path}.@xmi:id`, "xmi:id must be non-blank"));
      else {
        const pos = modelIds.length, derivedFrom = options?.derivedIds?.[`model:${pos}`] ?? options?.derivedIds?.[xmiId];
        const preset = options?.bindings?.find((b) => b.dialect === "xmi-2.5.1" && b.tool === tool && b.sourceId === xmiId)?.pivotKey;
        modelIds.push({ ref: { dialect: "xmi-2.5.1", tool, extender: "xmi", sourceId: xmiId }, part: "model", pivotKey: preset ?? `model/${localNameOf(el.name)}/${pos}`, ...(derivedFrom ? { derivedFrom } : {}) });
      }
    }
    el.children.forEach((child, idx) => {
      if (typeof child === "string") return;
      const ck = elementKey(child);
      if (!entry.children.includes(ck)) { diags.push(refusedDiag("graph-codec-out-of-scope", `${path}.${ck}[${idx}]`, `unadmitted child ${ck} inside ${ek}`)); return; }
      if (ck === "xmi:Extension") {
        const extender = child.attributes.find((a) => a.namespaceURI === null && localNameOf(a.name) === "extender")?.value.trim() ?? "";
        if (!extender) { diags.push(refusedDiag("codec-metadata-binding-opaque", `${path}.${ck}[${idx}]`, "xmi:Extension requires non-blank extender")); return; }
        admitExtensionElement(child, `${path}.${ck}[${idx}]`, strict, mappedTags, diags);
        const collected = collectExtensionIdentifiers(child, extender, tool, extIds.length);
        diags.push(...collected.opaque);
        extIds.push(...collected.defining);
        extensions.push({ extender, element: child, extracted: collected.extracted });
      } else walkModel(child, `${path}.${ck}[${idx}]`);
    });
  };
  walkModel(root, "xmi:XMI");
  if (diags.length > 0) return { status: "refused", diagnostics: diagSort(diags) };

  const dupRes = checkDuplicateIds([...modelIds, ...extIds.map((item) => ({ ...item, ref: { ...item.ref, extender: "xmi" } }))]);
  if (dupRes.status !== "ok") return dupRes;
  const dupRefusals = dupRes.verdicts.filter(isRefusal).map((v) => v.diagnostic);
  if (dupRefusals.length > 0) return { status: "refused", diagnostics: diagSort(dupRefusals) };

  const bound: XmiBoundItem[] = [], unbound: SparxDupVerdict[] = [], d5Sources: string[] = [];
  for (const verdict of dupRes.verdicts) {
    if (verdict.row === "D2") bound.push({ sourceId: modelIds[verdict.locations.find((l) => l.part === "model")!.position]!.ref.sourceId, pivotKey: verdict.pivotKey, part: "d2-cross-part", locations: verdict.locations });
    else if (verdict.row === "D5") { unbound.push(verdict); const extItem = extIds[verdict.locations[0]!.position]; if (extItem) d5Sources.push(extItem.ref.sourceId); }
  }

  let nextState = options?.state;
  const effectiveBindings: MetadataBinding[] = options?.bindings ? [...options.bindings] : [];
  const derivedExempt = new Set<string>(options?.bindings === undefined ? d5Sources : []);
  if (options?.state !== undefined) {
    const extBySource = new Map(extIds.map((item) => [item.ref.sourceId, item.ref.extender] as const));
    for (const ext of extensions) for (const id of ext.extracted) if (!extBySource.has(id)) extBySource.set(id, ext.extender);
    const resolveInput = modelIds.map((item) => ({ ...item, ref: { ...item.ref, extender: extBySource.get(item.ref.sourceId) ?? item.ref.extender } }));
    const resolved = resolveSparxIds({ expect: STATE_EXPECT, prior: options.state, presented: resolveInput });
    if (resolved.status !== "ok") return resolved;
    nextState = resolved.state;
    resolveInput.forEach((item, idx) => {
      const outcome = resolved.outcomes.find((o) => o.pivotKey === item.pivotKey);
      if (outcome?.binding === "derived") { derivedExempt.add(item.ref.sourceId); return; }
      if (!effectiveBindings.some((b) => b.dialect === "xmi-2.5.1" && b.tool === tool && b.extender === item.ref.extender && b.sourceId === item.ref.sourceId)) {
        effectiveBindings.push({ dialect: "xmi-2.5.1", tool, extender: item.ref.extender, sourceId: item.ref.sourceId, pivotKey: outcome?.pivotKey ?? resolveInput[idx]!.pivotKey });
      }
    });
  }
  const sealingBindings = options?.bindings !== undefined || options?.state !== undefined ? effectiveBindings : undefined;
  const sealed = sealXmiExtensions(extensions, sealingBindings, { dialect: "xmi-2.5.1", tool, derived: [...derivedExempt] });
  if (sealed.status !== "ok") return sealed;
  return {
    status: "ok", target: { xmiVersion: "2.5.1", umlVersion: "2.5.1", tool }, root, verdicts: dupRes.verdicts, bound, unbound, holder: sealed.holder,
    ...(nextState !== undefined ? { state: nextState } : {}), ...(sealingBindings !== undefined ? { bindings: effectiveBindings } : {}),
  };
}
