// ERD model-part generation for the XMI 2.5.1 writer (lot M5; split from
// xmi-write.ts per plan section 0): packages, classes, parts, keys,
// multiplicities, associations and foreign-key rules, nested by owner.
import type { CodecDiagnostic } from "../port.js";
import { invalid, isRecord } from "../check-internal.js";
import type { PivotElement, PivotPart, PivotRelation } from "../contract-fields.js";
import type { XmlElement } from "../xml-read.js";
import { erdKeyId } from "../erd-profile.js";
import { refusedDiag } from "./xmi-admit-metadata.js";
import { datatypeDeclarations, ENUMERATION_ATTRS, ERD_ENUMERATION_TYPE, GENERALIZATION_ATTRS, generalizationKids, literalKids, type XmiDeclContext } from "./xmi-write-decls.js";
import { modelMetadataKids } from "./xmi-write-metadata.js";
import { at, boolOf, fkRuleName, kid, parseMultiplicity, strOf, xat, type MetaOf, type XmiAttr } from "./xmi-write-helpers.js";

export interface XmiModelContext extends XmiDeclContext {
  readonly diags: CodecDiagnostic[];
  readonly metaOf: MetaOf;
}
const PART_ATTRS = new Set(["datatype", "datatypeRef", "nullable", "multiplicity", "isID", "isUnique", "isDerived", "isReadOnly", "defaultValue", "visibility"]);
const CLASS_ATTRS = new Set(["keys", "visibility", "isAbstract", ...GENERALIZATION_ATTRS]); const REL_ATTRS = new Set(["pairs", "targetKey", "sourceAggregation", "targetAggregation", "sourceNavigable", "targetNavigable"]);
type DiagFn = (path: string, message: string) => void; const attrsOf = (o: PivotElement | PivotRelation): Record<string, unknown> => (isRecord(o.attributes) ? o.attributes : {});
const multKids = (lower: string, upper: string): XmlElement[] => [
  kid("lowerValue", [xat("type", "uml:LiteralInteger"), at("value", lower)]),
  kid("upperValue", [xat("type", "uml:LiteralUnlimitedNatural"), at("value", upper === "*" ? "-1" : upper)]),
];

function partElement(ctx: XmiModelContext, part: PivotPart, path: string, dtIdOf: (name: string, ref: string | undefined) => string, diag: DiagFn): XmlElement {
  const a = isRecord(part.attributes) ? part.attributes : {};
  for (const k of Object.keys(a)) if (!PART_ATTRS.has(k)) diag(`${path}.attributes.${k}`, `unknown part attribute: ${k}`);
  const attrs: XmiAttr[] = [xat("type", "uml:Property"), xat("id", ctx.guid(part.id)), at("name", typeof part.name === "string" ? part.name : "")]; const kids: XmlElement[] = [];
  const dtRef = strOf(a.datatypeRef)?.trim();
  if (a.datatype !== undefined) { const dt = strOf(a.datatype); if (dt === undefined || dt.trim() === "") diag(`${path}.datatype`, "datatype is a non-blank string"); else kids.push(kid("type", [xat("idref", dtIdOf(dt, dtRef === "" ? undefined : dtRef))])); }
  else if (dtRef !== undefined && dtRef !== "") diag(`${path}.datatypeRef`, "datatypeRef requires a datatype name");
  for (const f of ["isID", "isUnique", "isDerived", "isReadOnly"] as const) {
    const v = boolOf(a[f]); if (a[f] !== undefined && v === undefined) diag(`${path}.${f}`, `${f} is a boolean`);
    else if (v !== undefined && (f !== "isID" || v === true)) attrs.push(at(f, String(v)));
  }
  if (a.visibility !== undefined) { const v = strOf(a.visibility); if (v === undefined || v.trim() === "") diag(`${path}.visibility`, "visibility is a non-blank string"); else attrs.push(at("visibility", v)); }
  const mult = a.multiplicity !== undefined ? parseMultiplicity(a.multiplicity) : undefined;
  if (a.multiplicity !== undefined && mult === undefined) diag(`${path}.multiplicity`, `multiplicity cannot be represented: ${String(a.multiplicity)}`); const nullable = boolOf(a.nullable);
  if (a.nullable !== undefined && nullable === undefined) diag(`${path}.nullable`, "nullable is a boolean");
  let lower = mult?.lower, upper = mult?.upper; if (lower === undefined && nullable !== undefined) { lower = nullable ? "0" : "1"; upper = lower; }
  if (mult !== undefined && nullable !== undefined && (lower === "0") !== nullable) diag(`${path}.multiplicity`, "multiplicity and nullable disagree"); if (lower !== undefined && upper !== undefined) kids.push(...multKids(lower, upper));
  if (a.defaultValue !== undefined) { const v = strOf(a.defaultValue); if (v === undefined) diag(`${path}.defaultValue`, "defaultValue is a string"); else kids.push(kid("defaultValue", [xat("type", "uml:LiteralString"), at("value", v)])); }
  return kid("ownedAttribute", attrs, kids);
}

function checkKeys(e: PivotElement, path: string, diag: DiagFn): void {
  const keys = attrsOf(e).keys; if (keys === undefined) return; if (!Array.isArray(keys)) { diag(`${path}.attributes.keys`, "keys is an array"); return; }
  const pk = e.parts.filter((p) => (p.attributes as Record<string, unknown>).isID === true).map((p) => p.id);
  const uk = e.parts.filter((p) => (p.attributes as Record<string, unknown>).isID !== true && (p.attributes as Record<string, unknown>).isUnique === true).map((p) => p.id);
  const expected = [...(pk.length > 0 ? [{ id: erdKeyId(e.entity, pk), key: "pk", columns: pk, primary: true }] : []), ...uk.map((c) => ({ id: erdKeyId(e.entity, [c]), key: `uk-${c}`, columns: [c], primary: false }))];
  const same = keys.length === expected.length && keys.every((k, i) => isRecord(k) && k.id === expected[i]!.id && k.key === expected[i]!.key && k.primary === expected[i]!.primary && Array.isArray(k.columns) && k.columns.length === expected[i]!.columns.length && k.columns.every((c, j) => c === expected[i]!.columns[j]));
  if (!same) diag(`${path}.attributes.keys`, "keys disagree with the part key flags");
}

export function buildErdModel(ctx: XmiModelContext, elements: readonly PivotElement[], relations: readonly PivotRelation[]): XmlElement[] {
  const diag: DiagFn = (path, message) => ctx.diags.push(invalid(path, message)); const oos: DiagFn = (path, message) => ctx.diags.push(refusedDiag("graph-codec-out-of-scope", path, message));
  const byEntity = new Map(elements.map((e) => [e.entity, e] as const));
  const dt = datatypeDeclarations(ctx, new Set(elements.filter((e) => e.type === ERD_ENUMERATION_TYPE).map((e) => ctx.guid(e.entity))));
  elements.forEach((e, i) => {
    const p = `elements[${i}]`, a = attrsOf(e); if (e.type === "package") { for (const k of Object.keys(a)) if (k !== "visibility") diag(`${p}.attributes.${k}`, `unknown package attribute: ${k}`); }
    else if (e.type === ERD_ENUMERATION_TYPE) { for (const k of Object.keys(a)) if (!ENUMERATION_ATTRS.has(k)) diag(`${p}.attributes.${k}`, `unknown enumeration attribute: ${k}`); }
    else if (e.type === "entity") {
      for (const k of Object.keys(a)) if (!CLASS_ATTRS.has(k)) diag(`${p}.attributes.${k}`, `unknown class attribute: ${k}`);
      checkKeys(e, p, diag);
      for (const part of e.parts) if (isRecord(part.attributes) && typeof part.attributes.datatype === "string") dt.idOf(part.attributes.datatype, strOf(part.attributes.datatypeRef));
    } else oos(`${p}.type`, `unsupported ERD element type: ${e.type}`); if (e.owner !== undefined && byEntity.get(e.owner)?.type !== "package") diag(`${p}.owner`, "owner names no package element");
  });
  for (const e of elements) {
    const seen = new Set([e.entity]);
    let cur = e.owner;
    while (cur !== undefined) { if (seen.has(cur)) { diag("elements", `owner cycle at ${cur}`); break; } seen.add(cur); cur = byEntity.get(cur)?.owner; }
  }
  relations.forEach((r, i) => {
    if (r.type !== "association" && r.type !== "foreign-key") oos(`relations[${i}].type`, `unsupported ERD relation type: ${r.type}`);
    if (r.owner !== undefined && byEntity.get(r.owner)?.type !== "package") diag(`relations[${i}].owner`, "owner names no package element");
    for (const k of Object.keys(attrsOf(r))) if (!REL_ATTRS.has(k)) diag(`relations[${i}].attributes.${k}`, `unknown relation attribute: ${k}`);
  }); const ownedEls = new Map<string, PivotElement[]>(), ownedRels = new Map<string, PivotRelation[]>();
  const group = <T extends { owner?: string }>(map: Map<string, T[]>, item: T): void => { if (item.owner !== undefined) map.set(item.owner, [...(map.get(item.owner) ?? []), item]); };
  elements.forEach((e) => group(ownedEls, e)); relations.forEach((r) => group(ownedRels, r)); const emitEl = (e: PivotElement, path: string, visiting: ReadonlySet<string>): XmlElement => {
    const a = attrsOf(e), mine = new Set(visiting).add(e.entity); const kids0: XmlElement[] = []; if (e.type === "package") {
      for (const c of ownedEls.get(e.entity) ?? []) {
        if (mine.has(c.entity)) diag(`${path}.owner`, `owner cycle at ${c.entity}`);
        else kids0.push(emitEl(c, path, mine));
      }
      for (const r of ownedRels.get(e.entity) ?? []) kids0.push(emitRel(ctx, r, byEntity, diag));
    } else if (e.type === ERD_ENUMERATION_TYPE) kids0.push(...literalKids(ctx, e, path, diag));
    else {
      e.parts.forEach((part, j) => kids0.push(partElement(ctx, part, `${path}.parts[${j}]`, dt.idOf, diag)));
      kids0.push(...generalizationKids(ctx, e, path, new Set(byEntity.keys()), diag));
    }
    kids0.push(...modelMetadataKids(ctx.metaOf("entity", e.entity), true, ctx.guid(e.entity)));
    const extra = e.type === "package" ? stringAttr(a, "visibility", path, diag) : e.type === "entity" ? classAttrs(a, path, diag) : [];
    return kid("packagedElement", [xat("type", e.type === "package" ? "uml:Package" : e.type === ERD_ENUMERATION_TYPE ? "uml:Enumeration" : "uml:Class"), xat("id", ctx.guid(e.entity)), ...(typeof e.name === "string" && e.name.trim() !== "" ? [at("name", e.name)] : []), ...extra], kids0);
  }; const out: XmlElement[] = dt.decls();
  for (const e of elements) if (e.owner === undefined) out.push(emitEl(e, `elements.${e.entity}`, new Set()));
  for (const r of relations) if (r.owner === undefined) out.push(emitRel(ctx, r, byEntity, diag));
  return out;
}
function stringAttr(a: Record<string, unknown>, name: string, path: string, diag: DiagFn): XmiAttr[] {
  if (a[name] === undefined) return []; const v = strOf(a[name]); if (v === undefined || v.trim() === "") { diag(`${path}.attributes.${name}`, `${name} is a non-blank string`); return []; }
  return [at(name, v)];
}
function classAttrs(a: Record<string, unknown>, path: string, diag: DiagFn): XmiAttr[] {
  const out = stringAttr(a, "visibility", path, diag);
  if (a.isAbstract !== undefined) { const v = boolOf(a.isAbstract); if (v === undefined) diag(`${path}.attributes.isAbstract`, "isAbstract is a boolean"); else out.push(at("isAbstract", String(v))); }
  return out;
}

function emitRel(ctx: XmiModelContext, r: PivotRelation, byEntity: ReadonlyMap<string, PivotElement>, diag: DiagFn): XmlElement {
  const p = `relations.${r.relation}`, a = attrsOf(r); const src = byEntity.get(r.ends[0]!.entity), tgt = byEntity.get(r.ends[1]!.entity);
  if (src?.type !== "entity" || tgt?.type !== "entity") diag(p, "association end names no class element");
  const endId = (i: number): string => ctx.guid(`${r.relation}/end/${i}`);
  const kids: XmlElement[] = [kid("memberEnd", [xat("idref", endId(0))]), kid("memberEnd", [xat("idref", endId(1))])];
  r.ends.forEach((end, i) => {
    const attrs: XmiAttr[] = [xat("type", "uml:Property"), xat("id", endId(i))]; if (end.roleName !== undefined) attrs.push(at("name", end.roleName));
    attrs.push(at("type", ctx.guid(end.entity)), at("association", ctx.guid(r.relation))); const agg = strOf(a[i === 0 ? "sourceAggregation" : "targetAggregation"]);
    if (agg !== undefined) attrs.push(at("aggregation", agg)); const nav = boolOf(a[i === 0 ? "sourceNavigable" : "targetNavigable"]); if (nav !== undefined) attrs.push(at("isNavigable", String(nav))); const ek: XmlElement[] = [];
    if (end.multiplicity !== undefined) { const m = parseMultiplicity(end.multiplicity); if (m === undefined) diag(`${p}.ends[${i}].multiplicity`, `multiplicity cannot be represented: ${end.multiplicity}`); else ek.push(...multKids(m.lower, m.upper)); }
    kids.push(kid("ownedEnd", attrs, ek));
  }); const pairs = a.pairs; if (r.type === "foreign-key" && Array.isArray(pairs) && pairs.length > 0) {
    const validPairs: (readonly [string, string])[] = [];
    let pairsOk = true;
    for (const pair of pairs) {
      if (!Array.isArray(pair) || pair.length !== 2 || typeof pair[0] !== "string" || typeof pair[1] !== "string") { diag(`${p}.attributes.pairs`, "foreign-key pairs are [sourcePart, targetPart] string pairs"); pairsOk = false; continue; }
      if (!src?.parts.some((x) => x.id === pair[0]) || !tgt?.parts.some((x) => x.id === pair[1])) { diag(`${p}.attributes.pairs`, "foreign-key pair part belongs to no endpoint class"); pairsOk = false; continue; }
      validPairs.push([pair[0], pair[1]]);
    }
    const pkCols = tgt?.parts.filter((x) => (x.attributes as Record<string, unknown>).isID === true).map((x) => x.id) ?? [];
    if (pairsOk && pkCols.length > 0 && (validPairs.length !== pkCols.length || validPairs.some(([, t]) => !pkCols.includes(t)))) diag(`${p}.attributes.pairs`, "foreign-key columns do not match target primary key arity");
    if (a.targetKey !== undefined && pairsOk && tgt !== undefined && strOf(a.targetKey) !== erdKeyId(tgt.entity, validPairs.map(([, t]) => t))) diag(`${p}.attributes.targetKey`, "targetKey disagrees with the foreign-key pairs");
    const rule = fkRuleName(ctx.metaOf, r); if (rule !== undefined && validPairs.length > 0) {
      const ruleId = ctx.guid(`${r.relation}/rule`);
      kids.push(kid("ownedRule", [xat("type", "uml:Constraint"), xat("id", ruleId), at("name", rule.name), at("kind", "foreign-key")],
        validPairs.flatMap(([s, t]) => [kid("constrainedElement", [xat("idref", ctx.guid(s))]), kid("constrainedElement", [xat("idref", ctx.guid(t))])])));
    }
  } else if (Array.isArray(pairs) && pairs.length > 0) {
    diag(`${p}.attributes.pairs`, "column pairs belong to a foreign-key relation only");
  }
  kids.push(...modelMetadataKids(ctx.metaOf("relation", r.relation), false, ctx.guid(r.relation)));
  return kid("packagedElement", [xat("type", "uml:Association"), xat("id", ctx.guid(r.relation)), ...(r.name !== undefined && r.name !== "" ? [at("name", r.name)] : [])], kids);
}
