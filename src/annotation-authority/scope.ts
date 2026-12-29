import type { OntologyCitation } from "../types.js";
import type { QuestionKind } from "./profile.js";

export type Area = { id: string; parent: string | null; name: string };
export type Period = { from: string | null; to: string | null };
export type Basis = { citation: OntologyCitation; reading: "stated" | "interpreted" };
export type Right = {
  id: string; function: string; area: string; period: Period; via: string | null; basis: Basis | null;
  questions: readonly QuestionKind[] | "all"; about: readonly string[] | "all";
};
export type Grant = {
  id: string; source: string; claimKind: string; area: string; period: Period;
  via: string | null; replaces: string | null; basis: Basis | null;
};
export type SourceEdition = {
  id: string; source: string; file: string | null; doc_sha: string | null;
  dated: string | null; area: string | null; replaces: string | null; effective: string | null;
};
export type RightsSnapshot = { areas: Area[]; rights: Right[]; digest: string };

export function day(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function containsDay(period: Period, date: string): boolean {
  return (period.from === null || period.from <= date) && (period.to === null || period.to >= date);
}

export function containsPeriod(outer: Period, inner: Period): boolean {
  return (outer.from === null || inner.from !== null && outer.from <= inner.from)
    && (outer.to === null || inner.to !== null && outer.to >= inner.to);
}

export function areaAncestors(areas: readonly Area[], id: string): string[] {
  const chain: string[] = [];
  let cursor: string | null = id;
  while (cursor !== null) {
    const area = areas.find(candidate => candidate.id === cursor);
    if (!area || chain.includes(cursor)) throw new Error(`Invalid area ancestry for ${id}`);
    chain.push(cursor);
    cursor = area.parent;
  }
  return chain;
}

export function coversList<T>(outer: readonly T[] | "all", inner: readonly T[] | "all"): boolean {
  return outer === "all" || inner !== "all" && inner.every(value => outer.includes(value));
}
