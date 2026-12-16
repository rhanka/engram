import type { MetadataBinding, MetadataBindings } from "../metadata-bind.js";
import { assertStateHasNoExtensions } from "../sparx-ext.js";
import { checkDuplicateIds, deriveSourceId, resolveSparxIds, sparxBindingKey, type SparxDupVerdict, type SparxIdentifier } from "../sparx-ids.js";
import { isRefusal } from "../sparx-ids-dup.js";
import type { XmlElement } from "../xml-read.js";
import { detectXmi } from "./xmi-detect.js";
import { XMI_INVENTORY_PINS, XMI_PINNED_UML_NS, XMI_PINNED_XMI_NS, findXmiConstruct, verifyXmiInventoryPins } from "./xmi-inventory.js";
import {
  admitExtensionElement, attrKey, bindingTargetsFor, collectExtensionIdentifiers, completeExtenderBindings, diagSort, localNameOf, refusedDiag, sealXmiExtensions,
  type XmiAdmitDiagnostic,
} from "./xmi-admit-metadata.js";
import { XMI_SCHEMA_BYTE_EVIDENCE, checkSchemaByteEvidence, schemaPinOf } from "./xmi-schema-pin.js";
import {
  nextScope, resolveXmiType, validateXmiOptions,
  type XmiAdmitOptions, type XmiAdmitResult, type XmiBoundItem,
} from "./xmi-admit-options.js";
import { discountXmiCarrierIds, extractXmiCarrier, withoutXmiCarrierSheets } from "../sparx-carrier-xmi.js";

export type { XmiAdmitOptions, XmiAdmitResult, XmiBoundItem } from "./xmi-admit-options.js";

const XMLNS_NS = "http://www.w3.org/2000/xmlns/";
const STATE_EXPECT = { codec: "xmi", version: "0.1.0" } as const;

const elementKey = (el: XmlElement): string => {
  const local = localNameOf(el.name);
  if (el.namespaceURI === XMI_PINNED_XMI_NS) return `xmi:${local}`;
  return el.namespaceURI === XMI_PINNED_UML_NS ? `uml:${local}` : el.namespaceURI === null ? local : `${el.namespaceURI}:${local}`;
};

export function admitXmi(bytes: Uint8Array, options?: XmiAdmitOptions): XmiAdmitResult {
  const optCheck = validateXmiOptions(options);
  if (optCheck) return optCheck;
  const pins = options?.pins === undefined ? XMI_INVENTORY_PINS : options.pins;
  const pinCheck = verifyXmiInventoryPins(pins);
  if (pinCheck.status !== "ok") return pinCheck;
  const schemaBytes = options?.schemaByteEvidence ?? XMI_SCHEMA_BYTE_EVIDENCE;
  const schemaCheck = checkSchemaByteEvidence(pins.descriptorDigest, schemaBytes);
  if (schemaCheck !== undefined) return schemaCheck;
  if (options?.state !== undefined) {
    const stateCheck = assertStateHasNoExtensions(options.state, STATE_EXPECT);
    if (stateCheck.status !== "ok") return stateCheck;
  }
  const detected = detectXmi(bytes);
  if (detected.status !== "ok") return detected;
  const { root } = detected, carrierIds = extractXmiCarrier(root).carrierIds;
  const docEl = root.children.find((c): c is XmlElement => typeof c !== "string" && elementKey(c) === "xmi:Documentation");
  const tool = docEl?.attributes.find((a) => a.namespaceURI === null && localNameOf(a.name) === "exporter")?.value.trim() || options?.tool?.trim() || "SparxEA";
  const strict = options?.strict === true, mappedTags = options?.mappedTagKeys ? new Set(options.mappedTagKeys) : undefined;
  const diags: XmiAdmitDiagnostic[] = [], extIds: SparxIdentifier[] = [];
  const rawModel: { pos: number; local: string; xmiId: string; derivedFrom?: readonly string[]; parentPos?: number; subKey?: string }[] = [];
  const extensions: { extender: string; element: XmlElement; extracted: readonly string[] }[] = [];

  const walkModel = (el: XmlElement, path: string, ns: ReadonlyMap<string, string>, assocPos?: number, assocCounts?: { end: number; fk: number }): void => {
    const ek = elementKey(el), entry = findXmiConstruct("model", ek);
    if (!entry) { diags.push(refusedDiag("graph-codec-out-of-scope", path, `unadmitted element: ${ek}`)); return; }
    const scope = nextScope(ns, el);
    let xmiId: string | undefined, xmiType: string | undefined, resolvedType: string | undefined;
    for (const attr of el.attributes) {
      if (attr.namespaceURI === XMLNS_NS) continue;
      const ak = attrKey(attr);
      if (ak === "xmi:id") xmiId = attr.value;
      if (ak === "xmi:type") xmiType = attr.value;
      if (!entry.attributes.includes(ak)) diags.push(refusedDiag(entry.handling === "metadata" ? "codec-metadata-unknown-field" : "graph-codec-out-of-scope", `${path}.@${ak}`, `unadmitted attribute: ${ak}`));
    }
    if (xmiType !== undefined && entry.xmiTypes) {
      resolvedType = resolveXmiType(xmiType, scope);
      if (!resolvedType || !entry.xmiTypes.includes(resolvedType)) diags.push(refusedDiag("graph-codec-out-of-scope", `${path}.@xmi:type`, `unadmitted xmi:type: ${xmiType}`));
    }
    let nextAssocPos: number | undefined, nextAssocCounts: { end: number; fk: number } | undefined;
    if (xmiId !== undefined && !carrierIds.has(xmiId)) {
      if (xmiId.trim() === "") diags.push(refusedDiag("codec-input-invalid", `${path}.@xmi:id`, "xmi:id must be non-blank"));
      else {
        const pos = rawModel.length, kindAttr = el.attributes.find((a) => a.namespaceURI === null && localNameOf(a.name) === "kind")?.value;
        const subKey = assocPos !== undefined && assocCounts !== undefined
          ? (ek === "ownedEnd" ? `end/${assocCounts.end++}` : ek === "ownedRule" && kindAttr === "foreign-key" ? (assocCounts.fk++ === 0 ? "rule" : `rule/${assocCounts.fk - 1}`) : undefined)
          : undefined;
        rawModel.push({ pos, local: localNameOf(el.name), xmiId, derivedFrom: options?.derivedIds?.[`model:${pos}`] ?? options?.derivedIds?.[xmiId], ...(subKey !== undefined ? { parentPos: assocPos, subKey } : {}) });
        if (ek === "packagedElement" && resolvedType === "uml:Association") { nextAssocPos = pos; nextAssocCounts = { end: 0, fk: 0 }; }
      }
    }
    el.children.forEach((child, idx) => {
      if (typeof child === "string") {
        if (child.trim() !== "" && !entry.allowText) diags.push(refusedDiag(entry.handling === "metadata" ? "codec-metadata-unknown-field" : "graph-codec-out-of-scope", `${path}.#text[${idx}]`, `unexpected text inside ${ek}`));
        return;
      }
      const ck = elementKey(child);
      if (!entry.children.includes(ck)) { diags.push(refusedDiag("graph-codec-out-of-scope", `${path}.${ck}[${idx}]`, `unadmitted child ${ck} inside ${ek}`)); return; }
      if (ck === "xmi:Extension") {
        const extender = child.attributes.find((a) => a.namespaceURI === null && localNameOf(a.name) === "extender")?.value.trim() ?? "";
        if (!extender) { diags.push(refusedDiag("codec-metadata-binding-opaque", `${path}.${ck}[${idx}]`, "xmi:Extension requires non-blank extender")); return; }
        admitExtensionElement(child, `${path}.${ck}[${idx}]`, strict, strict ? new Set([...(mappedTags ?? []), "engram_id", "engram_hash"]) : mappedTags, diags);
        const collected = discountXmiCarrierIds(collectExtensionIdentifiers(child, extender, tool, extIds.length), carrierIds);
        diags.push(...collected.opaque);
        extIds.push(...collected.defining);
        extensions.push({ extender, element: child, extracted: collected.extracted });
      } else walkModel(child, `${path}.${ck}[${idx}]`, scope, nextAssocPos, nextAssocCounts);
    });
  };
  walkModel(root, "xmi:XMI", new Map());
  if (diags.length > 0) return { status: "refused", diagnostics: diagSort(diags) };

  const refsBySource = new Map<string, Set<string>>();
  const addRef = (id: string, ext: string): void => { const s = refsBySource.get(id) ?? new Set<string>(); s.add(ext); refsBySource.set(id, s); };
  for (const item of extIds) addRef(item.ref.sourceId, item.ref.extender);
  for (const ext of extensions) for (const id of ext.extracted) addRef(id, ext.extender);
  const modelIds: SparxIdentifier[] = [];
  for (const { pos, local, xmiId, derivedFrom, parentPos, subKey } of rawModel) {
    const refs = refsBySource.get(xmiId), extender = refs !== undefined && refs.size === 1 ? [...refs][0]! : "xmi";
    const preset = options?.bindings?.find((b) => b.dialect === "xmi-2.5.1" && b.tool === tool && b.extender === extender && b.sourceId === xmiId)?.pivotKey;
    const multiTargets = refs !== undefined && refs.size > 1 ? bindingTargetsFor(options?.bindings, tool, xmiId, refs) : undefined;
    const defaultKey = parentPos !== undefined && subKey !== undefined ? `${modelIds[parentPos]!.pivotKey}/${subKey}` : `model/${local}/${pos}`;
    modelIds.push({ ref: { dialect: "xmi-2.5.1", tool, extender, sourceId: xmiId }, part: "model", pivotKey: preset ?? (multiTargets?.size === 1 ? [...multiTargets][0]! : defaultKey), ...(derivedFrom ? { derivedFrom } : {}) });
  }

  const derivedSources = modelIds.filter((i) => i.derivedFrom !== undefined && deriveSourceId("xmi-2.5.1", i.derivedFrom) === i.ref.sourceId).map((i) => i.ref.sourceId); const conflicts = modelIds.flatMap((item) => {
    const refs = refsBySource.get(item.ref.sourceId);
    if (refs === undefined || refs.size <= 1) return [];
    const targets = bindingTargetsFor(options?.bindings, tool, item.ref.sourceId, refs);
    const xmiTarget = options?.bindings?.find((b) => b.dialect === "xmi-2.5.1" && b.tool === tool && b.extender === "xmi" && b.sourceId === item.ref.sourceId)?.pivotKey;
    if (xmiTarget !== undefined) targets.add(xmiTarget);
    return targets.size > 1 ? [refusedDiag("codec-metadata-binding-opaque", `model.${item.ref.sourceId}`, `identifier ${item.ref.sourceId} is bound to conflicting pivot keys by multiple extenders: ${[...targets].sort().join(", ")}`)] : [];
  }); if (conflicts.length > 0 && options?.state !== undefined) return { status: "refused", diagnostics: diagSort(conflicts) };
  const dupRes = checkDuplicateIds([...modelIds, ...extIds].map((item) => ({ ...item, ref: { ...item.ref, extender: "xmi" } })));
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
  const completeMulti = (): void => { for (const item of modelIds) { const refs = refsBySource.get(item.ref.sourceId); if (refs !== undefined && refs.size > 1) completeExtenderBindings(effectiveBindings, tool, item.ref.sourceId, item.pivotKey, refs, new Set([...derivedExempt, ...derivedSources])); } };
  if (options?.state !== undefined) {
    const resolved = resolveSparxIds({ expect: STATE_EXPECT, prior: options.state, presented: modelIds });
    if (resolved.status !== "ok") return resolved;
    nextState = resolved.state;
    modelIds.forEach((item, idx) => {
      const outcome = resolved.outcomes.find((o) => o.key === sparxBindingKey(item.ref));
      if (outcome?.binding === "derived") { derivedExempt.add(item.ref.sourceId); return; }
      if (!effectiveBindings.some((b) => b.dialect === "xmi-2.5.1" && b.tool === tool && b.extender === item.ref.extender && b.sourceId === item.ref.sourceId)) {
        effectiveBindings.push({ dialect: "xmi-2.5.1", tool, extender: item.ref.extender, sourceId: item.ref.sourceId, pivotKey: outcome?.pivotKey ?? modelIds[idx]!.pivotKey });
      }
    });
    completeMulti();
  } else if (options?.bindings !== undefined) completeMulti();
  const sealingBindings = options?.bindings !== undefined || options?.state !== undefined ? effectiveBindings : undefined;
  const sealed = sealXmiExtensions(withoutXmiCarrierSheets(extensions, carrierIds), sealingBindings, { dialect: "xmi-2.5.1", tool, derived: [...derivedExempt] });
  if (sealed.status !== "ok") return sealed;
  return {
    status: "ok", target: { xmiVersion: "2.5.1", umlVersion: "2.5.1", tool }, schemaPin: schemaPinOf(pins.descriptorDigest, schemaBytes),
    root, verdicts: dupRes.verdicts, bound, unbound, holder: sealed.holder,
    ...(nextState !== undefined ? { state: nextState } : {}), ...(sealingBindings !== undefined ? { bindings: effectiveBindings } : {}),
  };
}
