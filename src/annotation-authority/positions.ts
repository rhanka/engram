import { canonDecimal } from "../decimal.js";
import type { JsonValue } from "../json-value.js";
import { canonicalBytes, digestOfPreimage } from "../ontology-guardian/canonical.js";
import type { AnnotationAuthorityClaim } from "./claims.js";
import type { ClaimKind } from "./profile.js";
import { areaAncestors, day, type Area, type Period } from "./scope.js";

export type Position = {
  id: string; subject: string; kind: string; value: JsonValue; area: string;
  period: Period; qualifiers: AnnotationAuthorityClaim["qualifiers"]; claims: AnnotationAuthorityClaim[];
};
export type ConflictType = "value" | "area" | "period" | "authority";
export type Conflict = { id: string; sides: readonly [Position, Position]; area: string; types: ConflictType[] };

export function compareIds(a: { id: string }, b: { id: string }): number {
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

export function canonicalValue(value: JsonValue, compare: ClaimKind["compare"]): JsonValue {
  if (compare === "decimal") {
    return typeof value === "number" || typeof value === "string" ? canonDecimal(String(value), true) : null;
  }
  if (compare === "date") return typeof value === "string" && day(value) ? value : null;
  if (compare === "record") return typeof value === "string" && value !== "" ? value : null;
  return value;
}

export function formPositions(claims: readonly AnnotationAuthorityClaim[], compare: ClaimKind["compare"]) {
  const positions = new Map<string, Position>();
  const incomplete: AnnotationAuthorityClaim[] = [];
  for (const claim of [...claims].sort(compareIds)) {
    const value = canonicalValue(claim.value, compare);
    if (value === null || !claim.area || claim.incomplete.length > 0) {
      incomplete.push(value === null ? { ...claim, incomplete: [...claim.incomplete, "value"] } : claim);
      continue;
    }
    const fields = { subject: claim.subject, kind: claim.kind, value, area: claim.area,
      period: claim.period, qualifiers: claim.qualifiers };
    const id = digestOfPreimage(fields);
    const position = positions.get(id) ?? { ...fields, id, claims: [] };
    if (!position.claims.some(other => other.id === claim.id)) position.claims.push(claim);
    positions.set(id, position);
  }
  return { positions: [...positions.values()].sort(compareIds), incomplete };
}

export function comparePositions(left: Position, right: Position, areas: readonly Area[]): Conflict | null {
  if (left.subject !== right.subject || left.kind !== right.kind
    || canonicalBytes(left.value) === canonicalBytes(right.value)) return null;
  for (const [key, value] of Object.entries(left.qualifiers)) {
    if (Object.hasOwn(right.qualifiers, key) && canonicalBytes(value) !== canonicalBytes(right.qualifiers[key])) return null;
  }
  const area = areaAncestors(areas, left.area).includes(right.area) ? left.area
    : areaAncestors(areas, right.area).includes(left.area) ? right.area : null;
  if (!area) return null;
  const a = left.period;
  const b = right.period;
  if (a.to !== null && b.from !== null && a.to < b.from || b.to !== null && a.from !== null && b.to < a.from) return null;
  const types: ConflictType[] = [];
  if (left.area !== right.area) types.push("area");
  if (a.from !== b.from || a.to !== b.to) types.push("period");
  if (!types.length) types.push("value");
  const sides = compareIds(left, right) <= 0 ? [left, right] as const : [right, left] as const;
  return { id: digestOfPreimage(sides.map(side => side.id)), sides, area, types };
}
