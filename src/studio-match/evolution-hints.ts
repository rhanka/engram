import type { ArchivedOntology } from "./archive-types.js";
import { byText, safeText } from "./archive-validation.js";
import { record } from "./e2-validation.js";
import { evoShape } from "./evolution-state.js";
import { needEvo, type EvolutionHints } from "./evolution-types.js";

export type LineageSide = { entities: Map<string, string>; links: Map<string, string> };
export type ExplicitSplit = { target: "entity" | "link"; from: string; to: string[] };
export type ExplicitMerge = { target: "entity" | "link"; from: string[]; to: string };

function readLineageMap(raw: unknown, ids: ReadonlySet<string>): Map<string, string> {
  const out = new Map<string, string>();
  if (raw === undefined) return out;
  needEvo(record(raw), "invalid_lineage");
  for (const [id, lin] of Object.entries(raw as Record<string, unknown>)) {
    needEvo(ids.has(id), "invalid_lineage", { missing: [id] });
    needEvo(safeText(lin), "invalid_lineage");
    out.set(id, lin);
  }
  return out;
}

function readSide(raw: unknown, eIds: ReadonlySet<string>, lIds: ReadonlySet<string>): LineageSide {
  if (raw === undefined) return { entities: new Map(), links: new Map() };
  evoShape(raw, "entities links", "invalid_lineage");
  return { entities: readLineageMap(raw.entities, eIds), links: readLineageMap(raw.links, lIds) };
}

export function parseHints(parent: ArchivedOntology, child: ArchivedOntology, raw?: EvolutionHints) {
  const pEnt = new Set(parent.entities.map(e => e.id)), pLnk = new Set(parent.links.map(l => l.id));
  const cEnt = new Set(child.entities.map(e => e.id)), cLnk = new Set(child.links.map(l => l.id));
  if (raw === undefined) {
    return {
      pLin: { entities: new Map<string, string>(), links: new Map<string, string>() },
      cLin: { entities: new Map<string, string>(), links: new Map<string, string>() },
      splits: [] as ExplicitSplit[], merges: [] as ExplicitMerge[],
    };
  }
  evoShape(raw, "parentLineage childLineage splits merges", "invalid_lineage");
  const pLin = readSide(raw.parentLineage, pEnt, pLnk);
  const cLin = readSide(raw.childLineage, cEnt, cLnk);
  const usedP = { entity: new Set<string>(), link: new Set<string>() };
  const usedC = { entity: new Set<string>(), link: new Set<string>() };
  const claim = (bucket: Set<string>, id: string) => {
    needEvo(!bucket.has(id), "invalid_lineage", { conflicts: [id] });
    bucket.add(id);
  };
  const checkIds = (list: unknown, set: ReadonlySet<string>): string[] => {
    needEvo(Array.isArray(list) && list.length >= 2, "invalid_lineage");
    const ids = [...list] as string[];
    for (const id of ids) needEvo(safeText(id) && set.has(id), "invalid_lineage", { missing: safeText(id) ? [id] : [] });
    return ids.sort(byText);
  };
  const splits: ExplicitSplit[] = [];
  if (raw.splits !== undefined) {
    needEvo(Array.isArray(raw.splits), "invalid_lineage");
    for (const s of raw.splits) {
      evoShape(s, "target from to", "invalid_lineage");
      needEvo(s.target === "entity" || s.target === "link", "invalid_lineage");
      const pSet = s.target === "entity" ? pEnt : pLnk, cSet = s.target === "entity" ? cEnt : cLnk;
      needEvo(safeText(s.from) && pSet.has(s.from), "invalid_lineage", { missing: safeText(s.from) ? [s.from] : [] });
      const to = checkIds(s.to, cSet);
      claim(usedP[s.target], s.from);
      for (const id of to) claim(usedC[s.target], id);
      splits.push({ target: s.target, from: s.from, to });
    }
  }
  const merges: ExplicitMerge[] = [];
  if (raw.merges !== undefined) {
    needEvo(Array.isArray(raw.merges), "invalid_lineage");
    for (const m of raw.merges) {
      evoShape(m, "target from to", "invalid_lineage");
      needEvo(m.target === "entity" || m.target === "link", "invalid_lineage");
      const pSet = m.target === "entity" ? pEnt : pLnk, cSet = m.target === "entity" ? cEnt : cLnk;
      const from = checkIds(m.from, pSet);
      needEvo(safeText(m.to) && cSet.has(m.to), "invalid_lineage", { missing: safeText(m.to) ? [m.to] : [] });
      for (const id of from) claim(usedP[m.target], id);
      claim(usedC[m.target], m.to);
      merges.push({ target: m.target, from, to: m.to });
    }
  }
  return { pLin, cLin, splits, merges };
}

function recordFromMap(map: ReadonlyMap<string, string>): Record<string, string> | undefined {
  if (map.size === 0) return undefined;
  return Object.fromEntries([...map.entries()].sort(([a], [b]) => byText(a, b)));
}

function sideToHints(side: LineageSide) {
  const entities = recordFromMap(side.entities), links = recordFromMap(side.links);
  if (!entities && !links) return undefined;
  return { ...(entities ? { entities } : {}), ...(links ? { links } : {}) };
}

export function canonicalizeHints(
  parent: ArchivedOntology, child: ArchivedOntology, raw?: EvolutionHints,
): EvolutionHints | undefined {
  if (raw === undefined) return undefined;
  const { pLin, cLin, splits, merges } = parseHints(parent, child, raw);
  const parentLineage = sideToHints(pLin), childLineage = sideToHints(cLin);
  const sortedSplits = splits.length
    ? [...splits].sort((a, b) => byText(a.target, b.target) || byText(a.from, b.from)) : undefined;
  const sortedMerges = merges.length
    ? [...merges].sort((a, b) => byText(a.target, b.target) || byText(a.to, b.to)) : undefined;
  if (!parentLineage && !childLineage && !sortedSplits && !sortedMerges) return undefined;
  return {
    ...(parentLineage ? { parentLineage } : {}), ...(childLineage ? { childLineage } : {}),
    ...(sortedSplits ? { splits: sortedSplits } : {}), ...(sortedMerges ? { merges: sortedMerges } : {}),
  };
}
