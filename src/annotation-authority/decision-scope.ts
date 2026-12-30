import type { JsonValue } from "../json-value.js";
import { canonicalBytes } from "../ontology-guardian/canonical.js";
import type { DecisionScope } from "./questions.js";
import { areaAncestors, day, type Area, type Period } from "./scope.js";

export type Qualifiers = Record<string, JsonValue>;
export type DecisionPoint = { area: string; date: string; qualifiers?: Qualifiers };
export const firstDay = "0000-01-01";
const lastDay = "9999-12-31";

export function matchesQualifiers(scope: Qualifiers, point: Qualifiers = {}): boolean {
  return Object.entries(scope).every(([key, value]) =>
    Object.hasOwn(point, key) && canonicalBytes(point[key]) === canonicalBytes(value));
}

function adjacent(date: string, offset: number): string {
  const result = new Date(date);
  result.setUTCDate(result.getUTCDate() + offset);
  return result.toISOString().slice(0, 10);
}

export function periodRuns(periods: readonly Period[], bounds: Period = { from: null, to: null }): Period[] {
  const from = bounds.from ?? firstDay;
  const to = bounds.to ?? lastDay;
  const cuts = new Set([from]);
  for (const period of periods) {
    if (period.from && day(period.from) && period.from > from && period.from <= to) cuts.add(period.from);
    if (period.to && day(period.to) && period.to >= from && period.to < to) cuts.add(adjacent(period.to, 1));
  }
  const starts = [...cuts].sort();
  return starts.map((start, index) => ({
    from: index === 0 ? bounds.from : start,
    to: starts[index + 1] ? adjacent(starts[index + 1]!, -1) : bounds.to,
  }));
}

export function qualifierPoints(qualifiers: readonly Qualifiers[], fixed: Qualifiers = {}): Qualifiers[] {
  const byKey = new Map<string, Map<string, JsonValue>>();
  for (const row of qualifiers) for (const [key, value] of Object.entries(row)) {
    if (Object.hasOwn(fixed, key)) continue;
    const values = byKey.get(key) ?? new Map();
    values.set(canonicalBytes(value), value);
    byKey.set(key, values);
  }
  return [...byKey].sort(([a], [b]) => a.localeCompare(b)).reduce<Qualifiers[]>((points, [key, values]) =>
    points.flatMap(point => [point, ...[...values].sort(([a], [b]) => a.localeCompare(b))
      .map(([, value]) => ({ ...point, [key]: value }))]), [fixed]);
}

export function hasArea(areas: readonly Area[], area: string): boolean {
  return areas.some(candidate => candidate.id === area);
}

export function areasWithin(areas: readonly Area[], area: string): Area[] {
  return areas.filter(candidate => areaAncestors(areas, candidate.id).includes(area))
    .sort((a, b) => areaAncestors(areas, a.id).length - areaAncestors(areas, b.id).length || a.id.localeCompare(b.id));
}

export function mapArea(id: string, from: readonly Area[], to: readonly Area[]): string {
  if (hasArea(to, id)) return id;
  const chain = hasArea(from, id) ? areaAncestors(from, id) : [];
  return chain.find(area => hasArea(to, area)) ?? to.find(area => area.parent === null)!.id;
}

export function validDecisionScope(scope: DecisionScope | undefined, area: string): scope is DecisionScope {
  if (!scope || scope.area !== area || !scope.period || !scope.qualifiers || Array.isArray(scope.qualifiers)
    || typeof scope.qualifiers !== "object") return false;
  const { from, to } = scope.period;
  return (from === null || typeof from === "string" && day(from))
    && (to === null || typeof to === "string" && day(to)) && !(from && to && from > to);
}
