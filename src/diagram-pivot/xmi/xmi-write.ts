import { EA_TEMPLATE } from "./xmi-ea-admit.js";
import { writeEa } from "./xmi-ea-write.js";
// M5 — XMI 2.5.1 export: writes a projected pivot back to the pinned dialect
// for the ArchiMate and ERD profiles, through the shared XML writer. Tool
// identifiers stay GUID-stable through SH2 bindings (a bound pivot key keeps
// its sourceId across a rename); unbound keys derive deterministically.
// Extension payloads come from the hash-pinned document holder, never state.
import type { CodecDiagnostic } from "../port.js";
import { invalid, isRecord } from "../check-internal.js";
import { compareCodePoints } from "../order.js";
import type { PivotElement, PivotRelation, PivotView } from "../contract-fields.js";
import { readMetadata, type PivotMetadataEntry } from "../metadata-fields.js";
import type { MetadataBindings } from "../metadata-bind.js";
import type { DocumentExtensionHolder } from "../sparx-ext.js";
import type { Placement, SparxViewPlacements } from "../sparx-geom.js";
import { deriveSourceId } from "../sparx-ids.js";
import { ERD_PROFILE_ID } from "../erd-profile.js";
import { writeXml } from "../xml-write.js";
import type { XmlElement } from "../xml-read.js";
import { refusedDiag } from "./xmi-admit-metadata.js";
import { XMLNS_NS, XMI_PINNED_UML_NS, XMI_PINNED_XMI_NS, at, decodeSubject, elem, extenderOf, fkRuleName, forcedStereotype, indexBindings, isArchiEntityType, isArchiRelationType, kid, sameXml, xat } from "./xmi-write-helpers.js";
import { restoreHolderExtensions, sheetChildren, type XmiSheetOptions, type XmiWriteDiagnostic } from "./xmi-write-ext.js";
import { modelMetadataKids, sheetEntryOf } from "./xmi-write-metadata.js";
import { buildDiagrams, resolvePlacements } from "./xmi-write-views.js";
import { buildErdModel } from "./xmi-write-model.js";
import { addXmiCarrier, makeXmiCarrierReproject, planXmiCarrier, sparxXmiSelfCheck, withXmiCarrierTags, type XmiCarrierPlan } from "../sparx-carrier-xmi.js";
import { projectXmiArchi } from "./xmi-map-archi.js";

export const XMI_WRITE_PROFILE_ARCHI = "archimate@2" as const;
export type XmiWriteProfile = typeof XMI_WRITE_PROFILE_ARCHI | typeof ERD_PROFILE_ID;
export interface XmiWriteInput {
  readonly profile: XmiWriteProfile;
  readonly elements: readonly PivotElement[]; readonly relations: readonly PivotRelation[]; readonly views: readonly PivotView[];
  readonly placements?: readonly SparxViewPlacements[]; readonly routing?: Readonly<Record<string, string>>;
  readonly metadata?: readonly PivotMetadataEntry[];
}
export interface XmiWriteOptions {
  readonly bindings?: MetadataBindings; readonly holder?: DocumentExtensionHolder;
  readonly tool?: string; readonly extender?: string; readonly exporterVersion?: string;
  readonly strict?: boolean; readonly mappedTagKeys?: readonly string[]; readonly modelName?: string; readonly carrier?: boolean;
}
export type XmiWriteResult =
  | { readonly status: "ok"; readonly profile: XmiWriteProfile; readonly fidelity: "none"; readonly bytes: Uint8Array }
  | { readonly status: "refused"; readonly diagnostics: readonly XmiWriteDiagnostic[] };

const DIALECT = "xmi-2.5.1" as const; const MODEL_KEY = "model/Model/0";
interface Ctx {
  opts: XmiWriteOptions; tool: string; diags: CodecDiagnostic[];
  metaOf: (kind: string, key: string) => PivotMetadataEntry | undefined;
  guid: (key: string) => string; sourceIds: Set<string>;
}
const refuseAll = (d: readonly XmiWriteDiagnostic[]): XmiWriteResult => ({ status: "refused", diagnostics: [...d].sort((a, b) => compareCodePoints(a.path ?? "", b.path ?? "") || compareCodePoints(a.code, b.code)) });
const attrsOf = (el: PivotElement | PivotRelation): Record<string, unknown> => (isRecord(el.attributes) ? el.attributes : {});

/** Exports one projected pivot to pinned XMI 2.5.1 bytes, or refuses closed. */
export function writeXmi(input: unknown, options: XmiWriteOptions = {}): XmiWriteResult {
  try { return writeInner(input, options); } catch { return refuseAll([invalid("input", "XMI export could not complete")]); }
}

function writeInner(input: unknown, opts: XmiWriteOptions): XmiWriteResult {
  if (!isRecord(input) || !Array.isArray(input.elements) || !Array.isArray(input.relations) || !Array.isArray(input.views)) {
    return refuseAll([invalid("input", "XMI export input carries elements, relations and views arrays")]);
  }
  const typed = input as unknown as XmiWriteInput, extra: XmiWriteDiagnostic[] = [], profile = typed.profile;
  if (profile !== XMI_WRITE_PROFILE_ARCHI && profile !== ERD_PROFILE_ID) return refuseAll([refusedDiag("graph-codec-out-of-scope", "profile", `unsupported XMI export profile: ${String(profile)}`)]);
  const tool = (opts.tool ?? "").trim() || "SparxEA"; const metaDiags: CodecDiagnostic[] = [];
  if (typed.metadata !== undefined) readMetadata(typed.metadata, "metadata", metaDiags, input as Record<string, unknown>); if (metaDiags.length > 0) return refuseAll(metaDiags); const metaMap = new Map<string, PivotMetadataEntry>();
  for (const entry of typed.metadata ?? []) { const dec = decodeSubject(entry.subject); if (dec) metaMap.set(`${dec.kind}/${dec.key}`, entry); }
  const indexed = indexBindings(opts.bindings, tool);
  if (indexed.conflicts.length > 0) return refuseAll(indexed.conflicts.map((k) => ({ kind: "unverified" as const, code: "codec-binding-conflict" as const, path: "bindings", message: `pivot key is bound from two source identifiers: ${k}` })));
  if (opts.holder?.extensions.some(e => e.id === EA_TEMPLATE)) return writeEa(typed, opts, indexed.byKey);
  const keys = new Set<string>([MODEL_KEY]), sourceIds = new Set<string>(), cache = new Map<string, string>(); const guid = (key: string): string => {
    const hit = cache.get(key); if (hit !== undefined) return hit;
    keys.add(key); const value = indexed.byKey.get(key) ?? deriveSourceId(DIALECT, [key]);
    cache.set(key, value); sourceIds.add(value);
    return value;
  };
  for (const e of typed.elements) { guid(e.entity); for (const p of e.parts ?? []) guid(p.id); }
  for (const r of typed.relations) guid(r.relation);
  for (const v of typed.views) guid(v.view); const extender = (opts.extender ?? "").trim() || "ea";
  const ctx: Ctx = { opts, tool, diags: [], metaOf: (kind, key) => metaMap.get(`${kind}/${key}`), guid, sourceIds };
  const holderRes = opts.holder !== undefined ? restoreHolderExtensions(opts.holder, { tool, extender, keys, sourceIds, bindings: opts.bindings }) : undefined;
  if (holderRes?.status === "refused") return refuseAll(holderRes.diagnostics); const placed = resolvePlacements(typed.placements, typed.views, opts.holder, opts.strict, ctx.diags, extra); const seen = new Set<string>();
  const claim = (key: string, path: string): void => { if (typeof key !== "string" || key.trim() === "") ctx.diags.push(invalid(path, "pivot key is a non-blank string")); else if (seen.has(key)) ctx.diags.push(invalid(path, `duplicate pivot key: ${key}`)); else seen.add(key); };
  typed.elements.forEach((e, i) => { claim(e.entity, `elements[${i}].entity`); (e.parts ?? []).forEach((p, j) => claim(p.id, `elements[${i}].parts[${j}].id`)); });
  typed.relations.forEach((r, i) => claim(r.relation, `relations[${i}].relation`));
  typed.views.forEach((v, i) => claim(v.view, `views[${i}].view`));
  return finish(ctx, typed, profile, placed, holderRes, extra, indexed.byKey, extender);
}

type HolderOk = Extract<ReturnType<typeof restoreHolderExtensions>, { status: "ok" }>;
function finish(ctx: Ctx, input: XmiWriteInput, profile: XmiWriteProfile, placed: ReadonlyMap<string, Readonly<Record<string, Placement>>>, holderRes: HolderOk | undefined, extra: readonly XmiWriteDiagnostic[], byKey: ReadonlyMap<string, string>, extender: string): XmiWriteResult {
  const modelKids = profile === XMI_WRITE_PROFILE_ARCHI ? buildArchiModel(ctx, input) : buildErdModel(ctx, input.elements, input.relations);
  const holderDiagrams = new Map<string, string>(), boundIds = new Set(byKey.values());
  let diagIdx = 0;
  for (const root of holderRes?.rawRoots ?? []) for (const c of root.children) {
    if (typeof c === "string" || c.namespaceURI !== null || c.name !== "diagrams") continue;
    for (const d of c.children) if (typeof d !== "string" && d.namespaceURI === null && d.name === "diagram") {
      const viewKey = `view/${diagIdx++}`, id = d.attributes.find((a) => a.name === "xmi:id")?.value?.trim();
      if (id && (!boundIds.has(id) || byKey.get(viewKey) === id)) holderDiagrams.set(viewKey, id);
    }
  }
  const diagrams = buildDiagrams({
    views: input.views, relations: input.relations, knownEntities: new Set(input.elements.map((e) => e.entity)), placements: placed, routing: input.routing, guid: ctx.guid,
    diagramIdOf: (viewKey) => { if (byKey.has(viewKey)) return ctx.guid(viewKey); const held = holderDiagrams.get(viewKey); if (held !== undefined) { ctx.sourceIds.add(held); return held; } return ctx.guid(viewKey); },
    sheetKids: (viewKey) => sheetChildren(ctx.metaOf("view", viewKey), `view/${viewKey}`, sheetOptsOf(ctx), ctx.diags),
  }, ctx.diags); const containers: XmlElement[] = [];
  const planned = profile === XMI_WRITE_PROFILE_ARCHI && ctx.diags.length === 0 && ctx.opts.carrier === true ? planXmiCarrier(input) : undefined;
  const carrierPlan: XmiCarrierPlan | undefined = planned?.status === "ok" ? planned.plan : undefined;
  if (planned !== undefined && planned.status !== "ok") ctx.diags.push(...planned.diagnostics);
  const elementSheets = input.elements.map((e) => withXmiCarrierTags(kid("element", [xat("idref", ctx.guid(e.entity)), ...(e.name.trim() !== "" ? [at("name", e.name)] : [])], sheetChildren(sheetEntryOf(ctx.metaOf("entity", e.entity), true), `entity/${e.entity}`, sheetOptsOf(ctx, forcedStereotype(ctx.metaOf, e)), ctx.diags)), carrierPlan, e.entity));
  if (carrierPlan !== undefined) addXmiCarrier(carrierPlan, modelKids, elementSheets, ctx.guid);
  if (elementSheets.length > 0) containers.push(kid("elements", [], elementSheets)); const connectorSheets = input.relations.map((r) => {
    const fk = profile === ERD_PROFILE_ID ? fkRuleName(ctx.metaOf, r) : undefined;
    const kids0 = [kid("source", [xat("idref", ctx.guid(r.ends[0]!.entity))]), kid("target", [xat("idref", ctx.guid(r.ends[1]!.entity))]), ...sheetChildren(sheetEntryOf(ctx.metaOf("relation", r.relation), false), `relation/${r.relation}`, sheetOptsOf(ctx, forcedStereotype(ctx.metaOf, r), fk?.skipText), ctx.diags)];
    return withXmiCarrierTags(kid("connector", [xat("idref", ctx.guid(r.relation)), ...(r.name !== undefined && r.name !== "" ? [at("name", r.name)] : [])], kids0), carrierPlan, r.relation);
  }); if (connectorSheets.length > 0) containers.push(kid("connectors", [], connectorSheets)); if (diagrams.length > 0) containers.push(kid("diagrams", [], diagrams));
  const generated = containers.length > 0 ? elem("xmi:Extension", XMI_PINNED_XMI_NS, [at("xmlns:xmi", XMI_PINNED_XMI_NS, XMLNS_NS), at("extender", extender)], containers) : undefined;
  const strippedAll = (holderRes?.stripped ?? []).filter((r) => extenderOf(r) !== extender || r.children.some((c) => typeof c !== "string" || c.trim() !== ""));
  if (ctx.diags.length > 0 || extra.length > 0) return refuseAll([...ctx.diags, ...extra]);
  const extensionEls: XmlElement[] = []; if (generated !== undefined) {
    const raw = holderRes?.rawRoots.find((r) => extenderOf(r) === extender);
    extensionEls.push(generated); if (!(raw !== undefined && sameXml(raw, generated))) extensionEls.push(...strippedAll.filter((r) => extenderOf(r) === extender));
    extensionEls.push(...strippedAll.filter((r) => extenderOf(r) !== extender));
  } else extensionEls.push(...strippedAll); const model = elem("uml:Model", XMI_PINNED_UML_NS, [xat("type", "uml:Model"), xat("id", ctx.guid(MODEL_KEY)), at("name", (ctx.opts.modelName ?? "").trim() || "Root")], modelKids);
  const doc = elem("xmi:Documentation", XMI_PINNED_XMI_NS, [at("exporter", ctx.tool), at("exporterVersion", (ctx.opts.exporterVersion ?? "").trim() || "2.5.1")]);
  const root = elem("xmi:XMI", XMI_PINNED_XMI_NS, [at("xmlns:xmi", XMI_PINNED_XMI_NS, XMLNS_NS), at("xmlns:uml", XMI_PINNED_UML_NS, XMLNS_NS), xat("version", "2.5.1")], [doc, model, ...extensionEls]); const written = writeXml(root);
  if (written.status !== "ok") return refuseAll(written.diagnostics);
  if (carrierPlan === undefined) return { status: "ok", profile, fidelity: "none", bytes: written.bytes };
  const checked = sparxXmiSelfCheck({ bytes: written.bytes, envelope: carrierPlan.envelope, reproject: makeXmiCarrierReproject(projectXmiArchi) });
  return checked.status === "ok" ? { status: "ok", profile, fidelity: "none", bytes: written.bytes } : refuseAll(checked.diagnostics);
}
function sheetOptsOf(ctx: Ctx, forced?: string, skip?: string): XmiSheetOptions {
  return { forcedStereotype: forced, strict: ctx.opts.strict, mappedTagKeys: ctx.opts.mappedTagKeys, skipConstraintText: skip, leakIds: ctx.sourceIds };
}
function buildArchiModel(ctx: Ctx, input: XmiWriteInput): XmlElement[] {
  const diag = (path: string, message: string): void => { ctx.diags.push(invalid(path, message)); }; const oos = (path: string, message: string): void => { ctx.diags.push(refusedDiag("graph-codec-out-of-scope", path, message)); };
  const known = new Set(input.elements.map((e) => e.entity)), out: XmlElement[] = [];
  input.elements.forEach((e, i) => {
    const p = `elements[${i}]`; if (e.profile !== "archimate@2") oos(`${p}.profile`, `ArchiMate export element carries profile ${e.profile}`);
    if (!isArchiEntityType(e.type)) oos(`${p}.type`, `unknown ArchiMate element type: ${e.type}`); if ((e.parts ?? []).length > 0) oos(`${p}.parts`, "ArchiMate elements cannot carry parts in the admitted XMI subset");
    if (Object.keys(attrsOf(e)).length > 0) oos(`${p}.attributes`, "ArchiMate element attributes cannot be represented in the admitted XMI subset");
    if (e.owner !== undefined) oos(`${p}.owner`, "ArchiMate element owner cannot be represented in the admitted XMI subset");
    out.push(kid("packagedElement", [xat("type", "uml:Class"), xat("id", ctx.guid(e.entity)), ...(typeof e.name === "string" && e.name.trim() !== "" ? [at("name", e.name)] : [])], modelMetadataKids(ctx.metaOf("entity", e.entity), true)));
  });
  input.relations.forEach((r, i) => {
    const p = `relations[${i}]`; if (r.profile !== "archimate@2") oos(`${p}.profile`, `ArchiMate export relation carries profile ${r.profile}`);
    if (!isArchiRelationType(r.type)) oos(`${p}.type`, `unknown ArchiMate relation type: ${r.type}`);
    if (Object.keys(attrsOf(r)).length > 0) oos(`${p}.attributes`, "ArchiMate relation attributes cannot be represented in the admitted XMI subset");
    if (!known.has(r.ends[0]!.entity) || !known.has(r.ends[1]!.entity)) diag(p, "relation end names no exported element");
    out.push(kid("packagedElement", [xat("type", "uml:Dependency"), xat("id", ctx.guid(r.relation)), ...(r.name !== undefined && r.name !== "" ? [at("name", r.name)] : [])],
      [kid("client", [xat("idref", ctx.guid(r.ends[0]!.entity))]), kid("supplier", [xat("idref", ctx.guid(r.ends[1]!.entity))]), ...modelMetadataKids(ctx.metaOf("relation", r.relation), false)]));
  });
  return out;
}
