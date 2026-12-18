import { isDeepStrictEqual } from "node:util";
import { canonicalBytes } from "../ontology-guardian/canonical.js";
import type { ArchiveEntity, ArchiveLink, ArchivedOntology, FieldDeclaration, PredicateDeclaration } from "./archive-types.js";
import { byText } from "./archive-validation.js";
import { parseHints, type ExplicitMerge, type ExplicitSplit } from "./evolution-hints.js";
import { sortChanges } from "./evolution-state.js";
import { EvolutionRefusal, type EvolutionChange, type EvolutionHints } from "./evolution-types.js";

type RecordItem = ArchiveEntity | ArchiveLink;

function diffPatch<T extends object>(a: T, b: T, keys: readonly (keyof T)[]): [Partial<T>, Partial<T>] | null {
  const before: Partial<T> = {}, after: Partial<T> = {};
  let changed = false;
  for (const key of keys) {
    if (!isDeepStrictEqual(a[key], b[key])) { before[key] = a[key]; after[key] = b[key]; changed = true; }
  }
  return changed ? [before, after] : null;
}

function diffDecls<T extends FieldDeclaration | PredicateDeclaration>(
  target: "class" | "predicate", pItems: readonly T[], cItems: readonly T[], keys: readonly (keyof T)[], out: EvolutionChange[],
) {
  const pMap = new Map(pItems.map(x => [x.id, x])), cMap = new Map(cItems.map(x => [x.id, x]));
  for (const [id, p] of pMap) {
    const c = cMap.get(id);
    if (!c) out.push({ kind: "remove", target, before: p } as EvolutionChange);
    else {
      const patch = diffPatch(p, c, keys);
      if (patch) out.push({ kind: "field_edit", target, id, before: patch[0], after: patch[1] } as EvolutionChange);
    }
  }
  for (const [id, c] of cMap) if (!pMap.has(id)) out.push({ kind: "add", target, after: c } as EvolutionChange);
}

function diffRecords<T extends RecordItem>(
  target: "entity" | "link", pItems: readonly T[], cItems: readonly T[], keys: readonly (keyof T)[],
  pLin: ReadonlyMap<string, string>, cLin: ReadonlyMap<string, string>,
  splits: readonly ExplicitSplit[], merges: readonly ExplicitMerge[], out: EvolutionChange[],
) {
  const pMap = new Map(pItems.map(x => [x.id, x])), cMap = new Map(cItems.map(x => [x.id, x]));
  const doneP = new Set<string>(), doneC = new Set<string>();
  for (const s of splits) if (s.target === target) {
    doneP.add(s.from); for (const id of s.to) doneC.add(id);
    out.push({ kind: "split", target, lineageId: pLin.get(s.from) ?? s.from, from: s.from, to: s.to,
      before: pMap.get(s.from)!, after: s.to.map(id => cMap.get(id)!) } as EvolutionChange);
  }
  for (const m of merges) if (m.target === target) {
    for (const id of m.from) doneP.add(id); doneC.add(m.to);
    out.push({ kind: "merge", target, lineageId: cLin.get(m.to) ?? m.to, from: m.from, to: m.to,
      before: m.from.map(id => pMap.get(id)!), after: cMap.get(m.to)! } as EvolutionChange);
  }
  const pGroups = new Map<string, string[]>(), cGroups = new Map<string, string[]>();
  const allLin = new Set<string>();
  const groupKey = (id: string, map: ReadonlyMap<string, string>) => {
    const lin = map.get(id);
    return lin === undefined ? `id:${id}` : `lineage:${lin}`;
  };
  for (const item of pItems) if (!doneP.has(item.id)) {
    const key = groupKey(item.id, pLin); allLin.add(key);
    pGroups.set(key, [...(pGroups.get(key) ?? []), item.id]);
  }
  for (const item of cItems) if (!doneC.has(item.id)) {
    const key = groupKey(item.id, cLin); allLin.add(key);
    cGroups.set(key, [...(cGroups.get(key) ?? []), item.id]);
  }
  for (const key of allLin) {
    const ps = (pGroups.get(key) ?? []).sort(byText), cs = (cGroups.get(key) ?? []).sort(byText);
    const lin = key.startsWith("lineage:") ? key.slice(8) : key.slice(3);
    if (ps.length === 0 && cs.length === 1) out.push({ kind: "add", target, after: cMap.get(cs[0]!)! } as EvolutionChange);
    else if (ps.length === 1 && cs.length === 0) out.push({ kind: "remove", target, before: pMap.get(ps[0]!)! } as EvolutionChange);
    else if (ps.length === 1 && cs.length === 1) {
      const p = pMap.get(ps[0]!)!, c = cMap.get(cs[0]!)!;
      if (p.id === c.id) {
        const patch = diffPatch(p, c, keys);
        if (patch) out.push({ kind: "field_edit", target, id: p.id, before: patch[0], after: patch[1] } as EvolutionChange);
      } else out.push({ kind: "rename", target, lineageId: lin, from: p.id, to: c.id, before: p, after: c } as EvolutionChange);
    } else if (ps.length === 1 && cs.length >= 2) {
      out.push({ kind: "split", target, lineageId: lin, from: ps[0]!, to: cs, before: pMap.get(ps[0]!)!, after: cs.map(id => cMap.get(id)!) } as EvolutionChange);
    } else if (ps.length >= 2 && cs.length === 1) {
      out.push({ kind: "merge", target, lineageId: lin, from: ps, to: cs[0]!, before: ps.map(id => pMap.get(id)!), after: cMap.get(cs[0]!)! } as EvolutionChange);
    } else throw new EvolutionRefusal("invalid_lineage", { conflicts: [lin] });
  }
}

export function diffStates(parent: ArchivedOntology, child: ArchivedOntology, hints?: EvolutionHints): EvolutionChange[] {
  const { pLin, cLin, splits, merges } = parseHints(parent, child, hints);
  const out: EvolutionChange[] = [];
  if (parent.profile !== child.profile) out.push({ kind: "field_edit", target: "profile", before: parent.profile, after: child.profile });
  diffDecls("class", parent.classes, child.classes, ["fields"], out);
  diffDecls("predicate", parent.predicates, child.predicates, ["fields", "roles"], out);
  diffRecords("entity", parent.entities, child.entities, ["type", "label", "fields"], pLin.entities, cLin.entities, splits, merges, out);
  diffRecords("link", parent.links, child.links, ["type", "ends", "qualifiers", "grade", "evidence"], pLin.links, cLin.links, splits, merges, out);
  for (const [target, pList, cList] of [["alias", parent.aliases, child.aliases], ["link_alignment", parent.linkAlignments, child.linkAlignments]] as const) {
    const pSet = new Map<string, unknown>(pList.map(x => [canonicalBytes(x), x] as const));
    const cSet = new Map<string, unknown>(cList.map(x => [canonicalBytes(x), x] as const));
    for (const [k, v] of pSet) if (!cSet.has(k)) out.push({ kind: "remove", target, before: v } as EvolutionChange);
    for (const [k, v] of cSet) if (!pSet.has(k)) out.push({ kind: "add", target, after: v } as EvolutionChange);
  }
  return sortChanges(out);
}
