import { SOURCE_RANKS } from "./profile.js";
import { makeQuestion } from "./questions.js";
import { areaAncestors, containsDay, containsPeriod, type Grant } from "./scope.js";
import type { AuthorityTables } from "./tables.js";

export type Rank = (typeof SOURCE_RANKS)[number] | "unknown";
export type SourceRank = { rank: Rank; grants: Grant[] };
export type GrantDecision = (grant: Grant) => string | null;

export function rankQuestion(grant: Grant, scopeRef: string) {
  const answers = grant.basis?.reading === "stated" ? SOURCE_RANKS : SOURCE_RANKS.slice(1);
  return makeQuestion({
    kind: "source-rank", scopeRef, key: grant.id, about: grant.claimKind, area: grant.area,
    inputs: grant, answers, evidence: grant, citations: grant.basis ? [grant.basis.citation] : [],
  });
}

export function rankSource(at: { source: string; kind: string; area: string; date: string; tables: AuthorityTables },
  decision: GrantDecision): SourceRank {
  const { grants, snapshot } = at.tables;
  const ancestors = areaAncestors(snapshot.areas, at.area);
  const byId = new Map(grants.map(grant => [grant.id, grant]));
  const answers = new Map(grants.map(grant => [grant.id, decision(grant)]));
  function answer(grant: Grant): Rank {
    const code = answers.get(grant.id);
    if (code === "contributing" || code === "excluded") return code;
    return code === "reference" && grant.basis?.reading === "stated" ? code : "unknown";
  }
  function active(grant: Grant, visited: ReadonlySet<string>): boolean {
    if (visited.has(grant.id) || answer(grant) === "unknown" || grant.claimKind !== at.kind
      || !ancestors.includes(grant.area) || !containsDay(grant.period, at.date)) return false;
    const grantAreas = areaAncestors(snapshot.areas, grant.area);
    if (grants.some(other => other.replaces === grant.id && other.id !== grant.id && other.claimKind === at.kind
      && (other.period.from === null || other.period.from <= at.date) && answer(other) !== "unknown"
      && grantAreas.includes(other.area))) return false;
    if (grant.via === null) return true;
    const parent = byId.get(grant.via);
    return !!grant.basis && !!parent && answer(parent) === "reference"
      && grantAreas.includes(parent.area) && containsPeriod(parent.period, grant.period)
      && active(parent, new Set([...visited, grant.id]));
  }

  const live = grants.filter(grant => grant.source === at.source && active(grant, new Set()));
  for (const area of ancestors) {
    const fitting = live.filter(grant => grant.area === area);
    if (!fitting.length) continue;
    const ranks = new Set(fitting.map(answer));
    return { rank: ranks.size === 1 ? answer(fitting[0]!) : "unknown", grants: fitting };
  }
  return { rank: "unknown", grants: [] };
}
