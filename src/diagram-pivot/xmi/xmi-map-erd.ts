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
import { localNameOf, refusedDiag } from "./xmi-admit-metadata.js";
import { attr, kids } from "./xmi-map-metadata-helpers.js";
import { projectXmiMetadata, type XmiMetadataSource } from "./xmi-map-metadata.js";
import { projectXmiErdViews, type XmiViewRelationFact } from "./xmi-map-erd-views.js";
import { boolAttr, elementKey, indexSheets, readMultiplicity, resolveEnds, resolveTypeRef, subjectOf, type XmiAssocEnd, type XmiSheet } from "./xmi-map-shared.js";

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
interface Fact { readonly kind: "package" | "class" | "assoc"; readonly el: XmlElement; readonly sourceId: string; readonly key: string; readonly owner?: string; readonly name: string; readonly pos: number }
interface ErdKeyEntry { readonly id: string; readonly key: string; readonly columns: readonly string[]; readonly primary: boolean }

const DECL_TYPES = new Set(["uml:Stereotype", "uml:DataType", "uml:Enumeration"]);

function collect(root: XmlElement, keyOf: ReadonlyMap<string, string>, diags: CodecDiagnostic[]) {
  const facts: Fact[] = [], models = new Map<string, XmlElement>(), partKeyOf = new Map<string, string>();
  let counted = 0;
  const walk = (el: XmlElement, owner: string | undefined, decl: boolean): void => {
    const ek = elementKey(el), id = attr(el, "xmi:id")?.trim();
    const pos = id ? counted++ : undefined;
    if (id) models.set(id, el);
    if (ek === "xmi:Extension") return;
    const key = id ? (keyOf.get(id) ?? `model/${localNameOf(el.name)}/${pos}`) : "", xt = attr(el, "xmi:type");
    if (ek === "ownedAttribute" && id) partKeyOf.set(id, key);
    const nextDecl = decl || (ek === "packagedElement" && xt !== undefined && DECL_TYPES.has(xt));
    let nextOwner = owner;
    if (ek === "packagedElement" && pos !== undefined && !nextDecl) {
      const name = attr(el, "name") ?? "";
      if (xt === "uml:Package") { facts.push({ kind: "package", el, sourceId: id!, key, owner, name, pos }); nextOwner = key; }
      else if (xt === "uml:Class" || xt === "uml:Association") facts.push({ kind: xt === "uml:Class" ? "class" : "assoc", el, sourceId: id!, key, owner, name, pos });
      else diags.push(refusedDiag("graph-codec-out-of-scope", `model[${pos}]`, `packaged element outside ERD profile: ${xt ?? "(none)"}`));
    }
    el.children.forEach((c) => { if (typeof c !== "string") walk(c, nextOwner, nextDecl); });
  };
  walk(root, undefined, false);
  return { facts, models, partKeyOf };
}

function projectClass(fact: Fact, models: ReadonlyMap<string, XmlElement>, partKeyOf: ReadonlyMap<string, string>, partOwnerOf: Map<string, string>, assocAttrs: Map<string, string>, diags: CodecDiagnostic[]) {
  const parts: PivotPart[] = [], pkCols: string[] = [], ukCols: string[] = [];
  kids(fact.el, "ownedAttribute").forEach((prop, idx) => {
    const path = `model[${fact.pos}].ownedAttribute[${idx}]`, pid = attr(prop, "xmi:id")?.trim() ?? "";
    if (!pid) { diags.push(invalid(path, "ownedAttribute requires non-blank xmi:id")); return; }
    const assoc = attr(prop, "association")?.trim();
    if (assoc !== undefined) { assocAttrs.set(pid, assoc); return; }
    const partId = partKeyOf.get(pid)!, dt = resolveTypeRef(prop, path, models, diags), mult = readMultiplicity(prop, path, diags);
    const isID = boolAttr(prop, "isID", path, diags), isUnique = boolAttr(prop, "isUnique", path, diags);
    const isDerived = boolAttr(prop, "isDerived", path, diags), isReadOnly = boolAttr(prop, "isReadOnly", path, diags);
    const defVal = attr(kids(prop, "defaultValue")[0], "value"), vis = attr(prop, "visibility")?.trim();
    partOwnerOf.set(pid, fact.key);
    parts.push({ id: partId, name: attr(prop, "name") ?? "", attributes: { ...(dt !== undefined ? { datatype: dt } : {}), ...(mult ? { nullable: mult.lower === 0 } : {}), ...(mult && (mult.upper === undefined || mult.upper > 1) ? { multiplicity: mult.text } : {}), ...(isID ? { isID: true } : {}), ...(isUnique !== undefined ? { isUnique } : {}), ...(isDerived !== undefined ? { isDerived } : {}), ...(isReadOnly !== undefined ? { isReadOnly } : {}), ...(defVal !== undefined ? { defaultValue: defVal } : {}), ...(vis ? { visibility: vis } : {}) } });
    if (isID) pkCols.push(partId); else if (isUnique) ukCols.push(partId);
  });
  const keys: ErdKeyEntry[] = [...(pkCols.length > 0 ? [{ id: erdKeyId(fact.key, pkCols), key: "pk", columns: pkCols, primary: true }] : []), ...ukCols.map((c) => ({ id: erdKeyId(fact.key, [c]), key: `uk-${c}`, columns: [c], primary: false }))];
  const vis = attr(fact.el, "visibility")?.trim(), isAbstract = boolAttr(fact.el, "isAbstract", `model[${fact.pos}]`, diags);
  const element: PivotElement = { entity: fact.key, ...(fact.owner ? { owner: fact.owner } : {}), profile: XMI_ERD_PROFILE, type: ERD_ENTITY_TYPE, name: fact.name, attributes: { keys, ...(vis ? { visibility: vis } : {}), ...(isAbstract !== undefined ? { isAbstract } : {}) }, parts };
  return { element, pk: keys[0]?.primary ? keys[0] : undefined };
}

function fkPairs(fact: Fact, srcEnt: string, tgtEnt: string, tgtPk: ErdKeyEntry | undefined, partKeyOf: ReadonlyMap<string, string>, partOwnerOf: ReadonlyMap<string, string>, diags: CodecDiagnostic[]) {
  const fkRule = kids(fact.el, "ownedRule").find((r) => attr(r, "kind") === "foreign-key");
  if (!fkRule) return { pairs: [] as readonly [string, string][], hasRule: false };
  const refs = kids(fkRule, "constrainedElement").map((c) => (attr(c, "xmi:idref") ?? "").trim());
  if (refs.length === 0 || refs.length % 2 !== 0) { diags.push(invalid(`model[${fact.pos}]`, "foreign-key rule requires paired constrainedElement refs")); return { pairs: [] as readonly [string, string][], hasRule: true }; }
  const pairs: [string, string][] = [];
  for (let i = 0; i < refs.length; i += 2) {
    const s = refs[i]!, t = refs[i + 1]!, sPart = partKeyOf.get(s), tPart = partKeyOf.get(t);
    if (!sPart || !tPart || partOwnerOf.get(s) !== srcEnt || partOwnerOf.get(t) !== tgtEnt) { diags.push(invalid(`model[${fact.pos}]`, "foreign-key column reference does not match endpoint entity")); return { pairs: [] as readonly [string, string][], hasRule: true }; }
    pairs.push([sPart, tPart]);
  }
  if (tgtPk && (pairs.length !== tgtPk.columns.length || pairs.some(([, tp]) => !tgtPk.columns.includes(tp)))) diags.push(invalid(`model[${fact.pos}]`, "foreign-key columns do not match target primary key arity"));
  return { pairs, hasRule: true };
}

const endInfo = (end: XmiAssocEnd, ownerEl: XmlElement, path: string, diags: CodecDiagnostic[]) => end.el === ownerEl
  ? { mult: undefined, roleName: undefined, agg: undefined, nav: undefined }
  : { mult: readMultiplicity(end.el, path, diags), roleName: attr(end.el, "name")?.trim() || undefined, agg: attr(end.el, "aggregation")?.trim(), nav: boolAttr(end.el, "isNavigable", path, diags) };

export function projectXmiErd(admitted: XmiAdmitResult, options: XmiErdOptions = {}): XmiErdResult {
  try {
    if (!isRecord(admitted)) return refuse([invalid("admitted", "admitted XMI input is required")]);
    if (admitted.status !== "ok") return refuse(Array.isArray(admitted.diagnostics) ? admitted.diagnostics as CodecDiagnostic[] : [invalid("admitted", "admission refused")]);
    const root = admitted.root;
    if (!isRecord(root) || typeof root.name !== "string" || !Array.isArray(root.attributes) || !Array.isArray(root.children)) return refuse([invalid("admitted.root", "admitted XML root is required")]);
    const diags: CodecDiagnostic[] = [], { byKey: sheets, all: allSheets } = indexSheets(root, diags), keyOf = new Map<string, string>();
    for (const b of admitted.bindings ?? []) if (b.dialect === "xmi-2.5.1" && b.extender === "xmi") keyOf.set(b.sourceId, b.pivotKey);
    for (const b of admitted.bound ?? []) keyOf.set(b.sourceId, b.pivotKey);
    const { facts, models, partKeyOf } = collect(root, keyOf, diags);
    const elements: PivotElement[] = [], relations: PivotRelation[] = [], viewRelations: XmiViewRelationFact[] = [], sources: XmiMetadataSource[] = [];
    const consumed = new Set<XmiSheet>(), entityOf = new Map<string, string>(), relationOf = new Map<string, string>(), pkByEntity = new Map<string, ErdKeyEntry>(), partOwnerOf = new Map<string, string>(), assocAttrs = new Map<string, string>(), usedAssocAttrs = new Map<string, string>();
    for (const f of facts.filter((o) => o.kind !== "assoc")) {
      const matched = sheets.get(`element:${f.sourceId}`) ?? []; matched.forEach((s) => consumed.add(s));
      entityOf.set(f.sourceId, f.key);
      if (f.kind === "package") { const vis = attr(f.el, "visibility")?.trim(); elements.push({ entity: f.key, ...(f.owner ? { owner: f.owner } : {}), profile: XMI_ERD_PROFILE, type: "package", name: f.name, attributes: { ...(vis ? { visibility: vis } : {}) }, parts: [] }); }
      else { const built = projectClass(f, models, partKeyOf, partOwnerOf, assocAttrs, diags); elements.push(built.element); if (built.pk) pkByEntity.set(f.key, built.pk); }
      sources.push({ subject: subjectOf("entity", f.key), kind: "entity", parts: [{ element: f.el, ref: `model[${f.pos}]` }, ...matched.map((s) => ({ element: s.element, ref: s.ref }))] });
    }
    for (const f of facts.filter((o) => o.kind === "assoc")) {
      const matched = sheets.get(`connector:${f.sourceId}`) ?? []; matched.forEach((s) => consumed.add(s));
      const endsRaw = resolveEnds(f.el, models);
      if (!endsRaw) { diags.push(invalid(`model[${f.pos}]`, "association requires two valid ends")); continue; }
      const connSrc = matched.map((s) => attr(kids(s.element, "source")[0], "xmi:idref")?.trim()).find(Boolean), connTgt = matched.map((s) => attr(kids(s.element, "target")[0], "xmi:idref")?.trim()).find(Boolean);
      let [e0, e1] = endsRaw;
      if (connSrc && connTgt) { if (e0.targetId === connTgt && e1.targetId === connSrc) [e0, e1] = [e1, e0]; else if (e0.targetId !== connSrc || e1.targetId !== connTgt) { diags.push(invalid(`model[${f.pos}]`, "connector source/target disagrees with association ends")); continue; } }
      const srcEnt = entityOf.get(e0.targetId), tgtEnt = entityOf.get(e1.targetId);
      if (!srcEnt || !tgtEnt) { diags.push(invalid(`model[${f.pos}]`, "association end names no projected entity")); continue; }
      usedAssocAttrs.set(e0.id, f.sourceId); usedAssocAttrs.set(e1.id, f.sourceId);
      const i0 = endInfo(e0, f.el, `model[${f.pos}].end[0]`, diags), i1 = endInfo(e1, f.el, `model[${f.pos}].end[1]`, diags);
      const sts = [...new Set(matched.map((s) => attr(kids(s.element, "properties")[0], "stereotype")?.trim() ?? "").filter(Boolean))];
      if (sts.length > 1) diags.push(invalid(`model[${f.pos}]`, `conflicting stereotypes on ${f.sourceId}: ${sts.join(", ")}`));
      const st = sts[0]?.toLowerCase(), tgtPk = pkByEntity.get(tgtEnt), fk = fkPairs(f, srcEnt, tgtEnt, tgtPk, partKeyOf, partOwnerOf, diags);
      const isFk = st === "fk" || st === "foreign-key" || fk.hasRule, relType = isFk ? ERD_FOREIGN_KEY_TYPE : "association";
      const ends: readonly [PivotRelationEnd, PivotRelationEnd] = [{ role: "source", entity: srcEnt, ...(i0.mult ? { multiplicity: i0.mult.text } : {}), ...(i0.roleName ? { roleName: i0.roleName } : {}) }, { role: "target", entity: tgtEnt, ...(i1.mult ? { multiplicity: i1.mult.text } : {}), ...(i1.roleName ? { roleName: i1.roleName } : {}) }];
      relationOf.set(f.sourceId, f.key);
      relations.push({ relation: f.key, ...(f.owner ? { owner: f.owner } : {}), profile: XMI_ERD_PROFILE, type: relType, ...(f.name ? { name: f.name } : {}), attributes: { ...(fk.pairs.length > 0 ? { pairs: fk.pairs } : {}), ...(isFk && tgtPk ? { targetKey: tgtPk.id } : {}), ...(i0.agg ? { sourceAggregation: i0.agg } : {}), ...(i1.agg ? { targetAggregation: i1.agg } : {}), ...(i0.nav !== undefined ? { sourceNavigable: i0.nav } : {}), ...(i1.nav !== undefined ? { targetNavigable: i1.nav } : {}) }, ends });
      viewRelations.push({ key: f.key, type: relType, ends: [srcEnt, tgtEnt] });
      sources.push({ subject: subjectOf("relation", f.key), kind: "relation", parts: [{ element: f.el, ref: `model[${f.pos}]` }, ...matched.map((s) => ({ element: s.element, ref: s.ref }))] });
    }
    for (const [pid, assoc] of assocAttrs) if (usedAssocAttrs.get(pid) !== assoc) diags.push(invalid("ownedAttribute", `unreferenced association attribute: ${pid}`));
    const views = projectXmiErdViews({ root, entityOf, relationOf, relations: viewRelations }, diags);
    for (const d of views.diagrams) { allSheets.filter((s) => s.element === d.element).forEach((s) => consumed.add(s)); sources.push({ subject: subjectOf("view", d.view), kind: "view", parts: [{ element: d.element, ref: d.ref }] }); }
    for (const sheet of allSheets) if (!consumed.has(sheet)) diags.push(invalid(sheet.ref, `unconsumed extension sheet: ${sheet.ref}`));
    const metadata = projectXmiMetadata(sources, options);
    if (metadata.status !== "ok") diags.push(...metadata.diagnostics);
    if (diags.length > 0) return refuse(sortDiagnostics(diags));
    return deepFreeze({ status: "ok", profile: XMI_ERD_PROFILE, fidelity: XMI_ERD_FIDELITY as "none", elements, relations, views: views.views, placements: views.placements, routing: views.routing, metadata: metadata.status === "ok" ? metadata.entries : [], diagnostics: metadata.status === "ok" ? metadata.diagnostics : [] });
  } catch { return refuse([invalid("admitted", "ERD projection failed")]); }
}
