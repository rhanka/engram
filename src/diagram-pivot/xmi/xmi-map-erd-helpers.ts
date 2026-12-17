// Association-end reconciliation and foreign-key validation helpers for M4.
import type { CodecDiagnostic } from "../port.js";
import type { XmlElement } from "../xml-read.js";
import { invalid } from "../check-internal.js";
import { attr, kids } from "./xmi-map-metadata-helpers.js";
import { connectorSubject, elementKey, resolveEnds, type XmiAssocEnd, type XmiSheet } from "./xmi-map-shared.js";

export interface ErdKeyEntry { readonly id: string; readonly key: string; readonly columns: readonly string[]; readonly primary: boolean }
export interface AssocAttrInfo { readonly assoc: string; readonly ownerClassId: string }
export interface ErdLiteralFact { readonly id: string; readonly name: string }
export interface ErdGeneralizationFact { readonly id: string; readonly general: string }

/** Enumeration literals in document order; a literal without a bound
 * identifier cannot be re-emitted GUID-stable, so it is refused by name. */
export const literalFacts = (el: XmlElement, pos: number, nodeKeyOf: ReadonlyMap<string, string>, diags: CodecDiagnostic[]): ErdLiteralFact[] =>
  kids(el, "ownedLiteral").flatMap((lit, idx) => {
    const key = nodeKeyOf.get(attr(lit, "xmi:id")?.trim() ?? "");
    if (key === undefined) { diags.push(invalid(`model[${pos}].ownedLiteral[${idx}]`, "ownedLiteral requires a non-blank xmi:id")); return []; }
    return [{ id: key, name: attr(lit, "name") ?? "" }];
  });

/** Generalizations in document order, both ends as pivot keys. */
export const generalizationFacts = (el: XmlElement, pos: number, nodeKeyOf: ReadonlyMap<string, string>, diags: CodecDiagnostic[]): ErdGeneralizationFact[] =>
  kids(el, "generalization").flatMap((gen, idx) => {
    const id = nodeKeyOf.get(attr(gen, "xmi:id")?.trim() ?? ""), general = nodeKeyOf.get(attr(gen, "general")?.trim() ?? "");
    if (id === undefined || general === undefined) { diags.push(invalid(`model[${pos}].generalization[${idx}]`, "generalization requires xmi:id and a resolvable general")); return []; }
    return [{ id, general }];
  });

export function boolAttr(el: XmlElement, name: string, path: string, diags: CodecDiagnostic[]): boolean | undefined {
  const v = attr(el, name);
  if (v === undefined) return undefined;
  if (v === "true" || v === "false") return v === "true";
  diags.push(invalid(`${path}.@${name}`, `${name} must be true or false`));
  return undefined;
}

export function reconcileAssociationEnds(
  factEl: XmlElement, factId: string, factPos: number, models: ReadonlyMap<string, XmlElement>,
  matched: readonly XmiSheet[], assocAttrs: ReadonlyMap<string, AssocAttrInfo>, classOf: ReadonlyMap<string, string>, diags: CodecDiagnostic[],
): { readonly e0: XmiAssocEnd; readonly e1: XmiAssocEnd; readonly srcEnt: string; readonly tgtEnt: string } | undefined {
  const endsRaw = resolveEnds(factEl, models);
  if (!endsRaw || endsRaw[0].el === factEl || endsRaw[1].el === factEl) { diags.push(invalid(`model[${factPos}]`, "association requires two valid ends")); return undefined; }
  const dirs: { sr: string; tr: string }[] = [];
  for (const s of matched) {
    const srcs = kids(s.element, "source"), tgts = kids(s.element, "target");
    if (srcs.length > 1 || tgts.length > 1) { diags.push(invalid(s.ref, "connector sheet has multiple source or target endpoints")); return undefined; }
    if (srcs.length !== tgts.length) { diags.push(invalid(s.ref, "connector sheet requires both source and target")); return undefined; }
    if (srcs.length === 1) {
      const sr = connectorSubject(srcs[0], models), tr = connectorSubject(tgts[0], models);
      if (!sr || !tr) { diags.push(invalid(s.ref, "connector source and target require non-blank xmi:idref")); return undefined; }
      dirs.push({ sr, tr });
    }
  }
  let [e0, e1] = endsRaw;
  if (dirs.length > 0) {
    const first = dirs[0]!;
    if (dirs.some((d) => d.sr !== first.sr || d.tr !== first.tr)) { diags.push(invalid(`model[${factPos}]`, "conflicting connector source/target sheets")); return undefined; }
    // Forward match must precede reversal so self-associations (A -> A) keep memberEnd order.
    if (e0.targetId === first.sr && e1.targetId === first.tr) { /* keep [e0, e1] */ }
    else if (e0.targetId === first.tr && e1.targetId === first.sr) [e0, e1] = [e1, e0];
    else { diags.push(invalid(`model[${factPos}]`, "connector source/target disagrees with association ends")); return undefined; }
  }
  const srcEnt = classOf.get(e0.targetId), tgtEnt = classOf.get(e1.targetId);
  if (!srcEnt || !tgtEnt) { diags.push(invalid(`model[${factPos}]`, "association end must target a projected class")); return undefined; }
  for (const [end, oppTargetId] of [[e0, e1.targetId], [e1, e0.targetId]] as const) {
    const ek = elementKey(end.el);
    if (ek === "ownedAttribute") {
      const owned = assocAttrs.get(end.id);
      if (!owned || owned.assoc !== factId || owned.ownerClassId !== oppTargetId) {
        diags.push(invalid(`model[${factPos}]`, "association attribute end must be owned by opposite class")); return undefined;
      }
    } else if (ek !== "ownedEnd") { diags.push(invalid(`model[${factPos}]`, "association end must be ownedEnd or class ownedAttribute")); return undefined; }
  }
  return { e0, e1, srcEnt, tgtEnt };
}

export function resolveForeignKey(
  factPos: number, factEl: XmlElement, isFkStereo: boolean, srcEnt: string, tgtEnt: string,
  tgtKeys: readonly ErdKeyEntry[], partKeyOf: ReadonlyMap<string, string>, partOwnerOf: ReadonlyMap<string, string>, diags: CodecDiagnostic[],
): { readonly isFk: boolean; readonly pairs: readonly [string, string][]; readonly targetKey?: string } {
  const fkRules = kids(factEl, "ownedRule").filter((r) => attr(r, "kind") === "foreign-key");
  if (fkRules.length > 1) { diags.push(invalid(`model[${factPos}]`, "association allows at most one foreign-key rule")); return { isFk: true, pairs: [] }; }
  const fkRule = fkRules[0];
  if (!fkRule) {
    if (isFkStereo) diags.push(invalid(`model[${factPos}]`, "foreign-key stereotype requires a foreign-key rule with column pairs"));
    return { isFk: isFkStereo, pairs: [] };
  }
  const refs = kids(fkRule, "constrainedElement").map((c) => (attr(c, "xmi:idref") ?? "").trim());
  if (refs.length === 0 || refs.length % 2 !== 0) {
    diags.push(invalid(`model[${factPos}]`, "foreign-key rule requires paired constrainedElement refs")); return { isFk: true, pairs: [] };
  }
  const pairs: [string, string][] = [];
  for (let i = 0; i < refs.length; i += 2) {
    const s = refs[i]!, t = refs[i + 1]!, sPart = partKeyOf.get(s), tPart = partKeyOf.get(t);
    if (!sPart || !tPart || partOwnerOf.get(s) !== srcEnt || partOwnerOf.get(t) !== tgtEnt) {
      diags.push(invalid(`model[${factPos}]`, "foreign-key column reference does not match endpoint entity")); return { isFk: true, pairs: [] };
    }
    pairs.push([sPart, tPart]);
  }
  if (new Set(pairs.map(([sp]) => sp)).size !== pairs.length || new Set(pairs.map(([, tp]) => tp)).size !== pairs.length) {
    diags.push(invalid(`model[${factPos}]`, "foreign-key columns must be distinct")); return { isFk: true, pairs: [] };
  }
  const tgtCols = new Set(pairs.map(([, tp]) => tp));
  const matchedKey = tgtKeys.find((k) => k.columns.length === pairs.length && k.columns.every((c) => tgtCols.has(c)));
  if (!matchedKey) { diags.push(invalid(`model[${factPos}]`, "foreign-key columns must exactly cover a target candidate key")); return { isFk: true, pairs: [] }; }
  return { isFk: true, pairs, targetKey: matchedKey.id };
}
