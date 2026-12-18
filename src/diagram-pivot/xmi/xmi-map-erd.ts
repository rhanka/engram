import { eaApplications, eaDiagrams } from "./xmi-ea-admit.js";
// M4 — ERD projection of an admitted XMI 2.5.1 file (plan lot M4).
import type { CodecDiagnostic, PivotClass, Refused } from "../port.js";
import type { XmlElement } from "../xml-read.js";
import type { PivotElement, PivotPart, PivotRelation, PivotRelationEnd, PivotView } from "../contract-fields.js";
import type { PivotMetadataEntry } from "../metadata-fields.js";
import type { SparxViewPlacements } from "../sparx-geom.js";
import { deepFreeze, invalid, isRecord, refuse } from "../check-internal.js";
import { sortDiagnostics } from "../order.js";
import { ERD_PROFILE_ID, erdKeyId } from "../erd-profile.js";
import { ERD_ENTITY_TYPE, ERD_FOREIGN_KEY_TYPE } from "../erd-pivot.js";
import type { XmiAdmitResult } from "./xmi-admit.js";
import { nextScope, resolveXmiType } from "./xmi-admit-options.js";
import { localNameOf, refusedDiag } from "./xmi-admit-metadata.js";
import { attr, kids } from "./xmi-map-metadata-helpers.js";
import { projectXmiMetadata, type XmiMetadataSource } from "./xmi-map-metadata.js";
import { projectXmiErdViews, type XmiViewRelationFact } from "./xmi-map-erd-views.js";
import { boolAttr, generalizationFacts, literalFacts, reconcileAssociationEnds, resolveForeignKey, type AssocAttrInfo, type ErdKeyEntry } from "./xmi-map-erd-helpers.js";
import { elementKey, indexSheets, readMultiplicity, resolveTypeRef, subjectOf, type XmiAssocEnd, type XmiSheet } from "./xmi-map-shared.js";

export const XMI_ERD_PROFILE = ERD_PROFILE_ID;
export const XMI_ERD_FIDELITY: PivotClass = "none";
export interface XmiErdProjection {
  readonly status: "ok"; readonly profile: typeof XMI_ERD_PROFILE; readonly fidelity: "none";
  readonly elements: readonly PivotElement[]; readonly relations: readonly PivotRelation[];
  readonly views: readonly PivotView[]; readonly placements: readonly SparxViewPlacements[];
  readonly routing: Readonly<Record<string, string>>;
  readonly metadata: readonly PivotMetadataEntry[]; readonly diagnostics: readonly CodecDiagnostic[];
}
export type XmiErdResult = XmiErdProjection | Refused;
export interface XmiErdOptions { readonly strict?: boolean; readonly mappedTagKeys?: readonly string[] }
interface Fact { readonly kind: "package" | "class" | "assoc" | "enumeration"; readonly el: XmlElement; readonly sourceId: string; readonly key: string; readonly owner?: string; readonly name: string; readonly pos: number }

const DECL_TYPES = new Set(["uml:Stereotype", "uml:DataType", "uml:Enumeration"]);

function collect(root: XmlElement, keyOf: ReadonlyMap<string, string>, diags: CodecDiagnostic[]) {
  const facts: Fact[] = [], models = new Map<string, XmlElement>(), partKeyOf = new Map<string, string>();
  const nodeKeyOf = new Map<string, string>(), typesOf = new Map<string, string>();
  let counted = 0;
  const walk = (el: XmlElement, owner: string | undefined, decl: boolean, ns: ReadonlyMap<string, string>): void => {
    const ek = elementKey(el), id = attr(el, "xmi:id")?.trim(), scope = nextScope(ns, el);
    const pos = id ? counted++ : undefined;
    if (id) models.set(id, el);
    if (ek === "xmi:Extension") return;
    const key = id ? (keyOf.get(id) ?? `model/${localNameOf(el.name)}/${pos}`) : "", rawXt = attr(el, "xmi:type");
    const xt = rawXt ? (resolveXmiType(rawXt, scope) ?? rawXt) : undefined;
    if (id) { nodeKeyOf.set(id, key); if (xt) typesOf.set(id, xt); }
    if (ek === "ownedAttribute" && id) partKeyOf.set(id, key);
    const nextDecl = decl || (ek === "packagedElement" && xt !== undefined && DECL_TYPES.has(xt));
    let nextOwner = owner;
    if (ek === "packagedElement" && pos !== undefined && xt === "uml:Enumeration") facts.push({ kind: "enumeration", el, sourceId: id!, key, owner, name: attr(el, "name") ?? "", pos });
    else if (ek === "packagedElement" && pos !== undefined && !nextDecl) {
      const name = attr(el, "name") ?? "";
      if (xt === "uml:Package") { facts.push({ kind: "package", el, sourceId: id!, key, owner, name, pos }); nextOwner = key; }
      else if (xt === "uml:Class" || xt === "uml:Association") facts.push({ kind: xt === "uml:Class" ? "class" : "assoc", el, sourceId: id!, key, owner, name, pos });
      else diags.push(refusedDiag("graph-codec-out-of-scope", `model[${pos}]`, `packaged element outside ERD profile: ${xt ?? "(none)"}`));
    }
    el.children.forEach((c) => { if (typeof c !== "string") walk(c, nextOwner, nextDecl, scope); });
  };
  walk(root, undefined, false, new Map());
  const stereotypes = [...eaApplications(root, "EAUML"), ...eaApplications(root, "thecustomprofile")];
  const bases = (name: string, key: string) => new Set(stereotypes.filter(e => localNameOf(e.name) === name).map(e => attr(e, key)!));
  const pk = bases("PK", "base_Property"), fk = bases("FK", "base_Property"), entities = bases("entity", "base_Class");
  if (eaDiagrams(root).length) {
    if (facts.some(f => f.kind === "class" && !entities.has(f.sourceId))) diags.push(refusedDiag("graph-codec-out-of-scope", "entity", "expected ERD entity application"));
    for (const ref of [...pk, ...fk]) if (!partKeyOf.has(ref)) diags.push(invalid("base_Property", "unresolved key attribute"));
    const primitives = kids(root, "Extension").flatMap(e => kids(e, "primitivetypes"));
    while (primitives.length) {
      const type = primitives.pop()!, id = attr(type, "xmi:id");
      primitives.push(...kids(type, "packagedElement"));
      if (id) { models.set(id, type); typesOf.set(id, "uml:DataType"); nodeKeyOf.set(id, "primitive/" + nodeKeyOf.size); }
    }
  }
  return { facts, models, partKeyOf, nodeKeyOf, typesOf, pk, fk };
}

function projectClass(
  fact: Fact, pk: Set<string>, fk: Set<string>, models: ReadonlyMap<string, XmlElement>, partKeyOf: ReadonlyMap<string, string>, nodeKeyOf: ReadonlyMap<string, string>,
  typesOf: ReadonlyMap<string, string>, partOwnerOf: Map<string, string>, assocAttrs: Map<string, AssocAttrInfo>, diags: CodecDiagnostic[],
) {
  const parts: PivotPart[] = [], pkCols: string[] = [], ukCols: string[] = [];
  kids(fact.el, "ownedAttribute").forEach((prop, idx) => {
    const path = `model[${fact.pos}].ownedAttribute[${idx}]`, pid = attr(prop, "xmi:id")?.trim() ?? "";
    if (!pid) { diags.push(invalid(path, "ownedAttribute requires non-blank xmi:id")); return; }
    const assoc = attr(prop, "association")?.trim();
    if (assoc !== undefined) { assocAttrs.set(pid, { assoc, ownerClassId: fact.sourceId }); return; }
    const partId = partKeyOf.get(pid)!, dt = resolveTypeRef(prop, path, models, diags, typesOf), mult = readMultiplicity(prop, path, diags);
    const isID = pk.has(pid) || boolAttr(prop, "isID", path, diags), isUnique = boolAttr(prop, "isUnique", path, diags);
    const isDerived = boolAttr(prop, "isDerived", path, diags), isReadOnly = boolAttr(prop, "isReadOnly", path, diags);
    const defVal = attr(kids(prop, "defaultValue")[0], "value"), vis = attr(prop, "visibility")?.trim();
    partOwnerOf.set(pid, fact.key);
    parts.push({ id: partId, name: attr(prop, "name") ?? "", attributes: { ...(dt !== undefined ? { datatype: dt.name, datatypeRef: nodeKeyOf.get(dt.id)! } : {}), ...(mult ? { nullable: mult.lower === 0n, multiplicity: mult.text } : {}), ...(fk.has(pid) ? { isFK: true } : {}), ...(isID ? { isID: true } : {}), ...(isUnique !== undefined ? { isUnique } : {}), ...(isDerived !== undefined ? { isDerived } : {}), ...(isReadOnly !== undefined ? { isReadOnly } : {}), ...(defVal !== undefined ? { defaultValue: defVal } : {}), ...(vis ? { visibility: vis } : {}) } });
    if (isID) pkCols.push(partId); else if (isUnique) ukCols.push(partId);
  });
  const keys: ErdKeyEntry[] = [...(pkCols.length > 0 ? [{ id: erdKeyId(fact.key, pkCols), key: "pk", columns: pkCols, primary: true }] : []), ...ukCols.map((c) => ({ id: erdKeyId(fact.key, [c]), key: `uk-${c}`, columns: [c], primary: false }))];
  const vis = attr(fact.el, "visibility")?.trim(), isAbstract = boolAttr(fact.el, "isAbstract", `model[${fact.pos}]`, diags), generalizations = generalizationFacts(fact.el, fact.pos, nodeKeyOf, diags);
  const element: PivotElement = { entity: fact.key, ...(fact.owner ? { owner: fact.owner } : {}), profile: XMI_ERD_PROFILE, type: ERD_ENTITY_TYPE, name: fact.name, attributes: { keys, ...(vis ? { visibility: vis } : {}), ...(isAbstract !== undefined ? { isAbstract } : {}), ...(generalizations.length > 0 ? { generalizations } : {}) }, parts };
  return { element, keys };
}

const endInfo = (end: XmiAssocEnd, path: string, diags: CodecDiagnostic[]) =>
  ({ mult: readMultiplicity(end.el, path, diags), roleName: attr(end.el, "name")?.trim() || undefined, agg: attr(end.el, "aggregation")?.trim(), nav: boolAttr(end.el, "isNavigable", path, diags) });

export function projectXmiErd(admitted: XmiAdmitResult, options: XmiErdOptions = {}): XmiErdResult {
  try {
    if (!isRecord(admitted)) return refuse([invalid("admitted", "admitted XMI input is required")]);
    if (admitted.status !== "ok") return refuse(Array.isArray(admitted.diagnostics) ? admitted.diagnostics as CodecDiagnostic[] : [invalid("admitted", "admission refused")]);
    const root = admitted.root;
    if (!isRecord(root) || typeof root.name !== "string" || !Array.isArray(root.attributes) || !Array.isArray(root.children)) return refuse([invalid("admitted.root", "admitted XML root is required")]);
    const diags: CodecDiagnostic[] = [], { byKey: sheets, all: allSheets } = indexSheets(root, diags), keyOf = new Map<string, string>();
    for (const b of admitted.bindings ?? []) if (b.dialect === "xmi-2.5.1" && b.extender === "xmi") keyOf.set(b.sourceId, b.pivotKey);
    for (const b of admitted.bound ?? []) keyOf.set(b.sourceId, b.pivotKey);
    const { facts, models, partKeyOf, nodeKeyOf, typesOf, pk, fk } = collect(root, keyOf, diags);
    const elements: PivotElement[] = [], relations: PivotRelation[] = [], viewRelations: XmiViewRelationFact[] = [], sources: XmiMetadataSource[] = [];
    const consumed = new Set<XmiSheet>(), entityOf = new Map<string, string>(), classOf = new Map<string, string>(), relationOf = new Map<string, string>();
    const keysByEntity = new Map<string, readonly ErdKeyEntry[]>(), partOwnerOf = new Map<string, string>(), assocAttrs = new Map<string, AssocAttrInfo>(), usedAssocAttrs = new Map<string, string>();
    for (const f of facts.filter((o) => o.kind !== "assoc")) {
      const matched = sheets.get(`element:${f.sourceId}`) ?? []; matched.forEach((s) => consumed.add(s));
      entityOf.set(f.sourceId, f.key);
      if (f.kind === "package") { const vis = attr(f.el, "visibility")?.trim(); elements.push({ entity: f.key, ...(f.owner ? { owner: f.owner } : {}), profile: XMI_ERD_PROFILE, type: "package", name: f.name, attributes: { ...(vis ? { visibility: vis } : {}) }, parts: [] }); }
      else if (f.kind === "enumeration") elements.push({ entity: f.key, ...(f.owner ? { owner: f.owner } : {}), profile: XMI_ERD_PROFILE, type: "enumeration", name: f.name, attributes: { literals: literalFacts(f.el, f.pos, nodeKeyOf, diags) }, parts: [] });
      else { classOf.set(f.sourceId, f.key); const built = projectClass(f, pk, fk, models, partKeyOf, nodeKeyOf, typesOf, partOwnerOf, assocAttrs, diags); elements.push(built.element); keysByEntity.set(f.key, built.keys); }
      sources.push({ subject: subjectOf("entity", f.key), kind: "entity", parts: [{ element: f.el, ref: `model[${f.pos}]` }, ...matched.map((s) => ({ element: s.element, ref: s.ref }))] });
    }
    for (const f of facts.filter((o) => o.kind === "assoc")) {
      const matched = sheets.get(`connector:${f.sourceId}`) ?? []; matched.forEach((s) => consumed.add(s));
      const ends = reconcileAssociationEnds(f.el, f.sourceId, f.pos, models, matched, assocAttrs, classOf, diags);
      if (!ends) continue;
      const { e0, e1, srcEnt, tgtEnt } = ends;
      usedAssocAttrs.set(e0.id, f.sourceId); usedAssocAttrs.set(e1.id, f.sourceId);
      const i0 = endInfo(e0, `model[${f.pos}].end[0]`, diags), i1 = endInfo(e1, `model[${f.pos}].end[1]`, diags);
      const sts = [...new Set(matched.map((s) => attr(kids(s.element, "properties")[0], "stereotype")?.trim() ?? "").filter(Boolean))];
      if (sts.length > 1) diags.push(invalid(`model[${f.pos}]`, `conflicting stereotypes on ${f.sourceId}: ${sts.join(", ")}`));
      const st = sts[0]?.toLowerCase(), fk = resolveForeignKey(f.pos, f.el, st === "fk" || st === "foreign-key", srcEnt, tgtEnt, keysByEntity.get(tgtEnt) ?? [], partKeyOf, partOwnerOf, diags);
      const relType = fk.isFk ? ERD_FOREIGN_KEY_TYPE : "association";
      const relEnds: readonly [PivotRelationEnd, PivotRelationEnd] = [{ role: "source", entity: srcEnt, ...(i0.mult ? { multiplicity: i0.mult.text } : {}), ...(i0.roleName ? { roleName: i0.roleName } : {}) }, { role: "target", entity: tgtEnt, ...(i1.mult ? { multiplicity: i1.mult.text } : {}), ...(i1.roleName ? { roleName: i1.roleName } : {}) }];
      relationOf.set(f.sourceId, f.key);
      relations.push({ relation: f.key, ...(f.owner ? { owner: f.owner } : {}), profile: XMI_ERD_PROFILE, type: relType, ...(f.name ? { name: f.name } : {}), attributes: { ...(fk.pairs.length > 0 ? { pairs: fk.pairs } : {}), ...(fk.targetKey ? { targetKey: fk.targetKey } : {}), ...(i0.agg ? { sourceAggregation: i0.agg } : {}), ...(i1.agg ? { targetAggregation: i1.agg } : {}), ...(i0.nav !== undefined ? { sourceNavigable: i0.nav } : {}), ...(i1.nav !== undefined ? { targetNavigable: i1.nav } : {}) }, ends: relEnds });
      viewRelations.push({ key: f.key, type: relType, ends: [srcEnt, tgtEnt] });
      sources.push({ subject: subjectOf("relation", f.key), kind: "relation", parts: [{ element: f.el, ref: `model[${f.pos}]` }, ...matched.map((s) => ({ element: s.element, ref: s.ref }))] });
    }
    for (const [pid, info] of assocAttrs) if (usedAssocAttrs.get(pid) !== info.assoc) diags.push(invalid("ownedAttribute", `unreferenced association attribute: ${pid}`));
    const views = projectXmiErdViews({ root, entityOf, relationOf, relations: viewRelations }, diags);
    for (const d of views.diagrams) { allSheets.filter((s) => s.element === d.element).forEach((s) => consumed.add(s)); sources.push({ subject: subjectOf("view", d.view), kind: "view", parts: [{ element: d.element, ref: d.ref }] }); }
    for (const sheet of allSheets) if (!consumed.has(sheet)) diags.push(invalid(sheet.ref, `unconsumed extension sheet: ${sheet.ref}`));
    const metadata = projectXmiMetadata(sources, options);
    if (metadata.status !== "ok") diags.push(...metadata.diagnostics);
    if (diags.length > 0) return refuse(sortDiagnostics(diags));
    return deepFreeze({ status: "ok", profile: XMI_ERD_PROFILE, fidelity: XMI_ERD_FIDELITY as "none", elements, relations, views: views.views, placements: views.placements, routing: views.routing, metadata: metadata.status === "ok" ? metadata.entries : [], diagnostics: metadata.status === "ok" ? metadata.diagnostics : [] });
  } catch { return refuse([invalid("admitted", "ERD projection failed")]); }
}
