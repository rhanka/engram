import { createHash } from "node:crypto";
import { list, requireInput, text } from "./e2-validation.js";
import { grades, type EvidenceBand } from "./evidence.js";

/** Seeded random ordering without replacement over distinct, stable candidate IDs. */
export function sampleAudit(ids: readonly string[], count: number, seed: number): string[] {
  requireInput(list(ids), "invalid_sample");
  requireInput(Number.isSafeInteger(count) && count >= 0 && Number.isSafeInteger(seed), "invalid_sample");
  const ranked = new Map<string, string>();
  for (const id of ids) {
    requireInput(text(id) && !ranked.has(id), "invalid_sample");
    ranked.set(id, createHash("sha256").update(JSON.stringify([seed, id])).digest("hex"));
  }
  return [...ranked].sort(([a, x], [b, y]) => x < y ? -1 : x > y ? 1 : a < b ? -1 : 1)
    .slice(0, count).map(([id]) => id);
}

export function capFinding(
  sourceGrades: readonly EvidenceBand[], required: readonly (EvidenceBand | null)[],
): { sourceGrades: EvidenceBand[]; band: EvidenceBand } {
  requireInput(list(sourceGrades) && sourceGrades.length > 0 && list(required), "invalid_assessment");
  let weakest = grades.length - 1;
  for (const grade of sourceGrades) {
    requireInput(grades.includes(grade), "invalid_assessment");
    weakest = Math.min(weakest, grades.indexOf(grade));
  }
  for (const grade of required) {
    requireInput(grade === null || grades.includes(grade), "invalid_assessment");
    weakest = Math.min(weakest, grades.indexOf(grade ?? "Unknown"));
  }
  return { sourceGrades: [...sourceGrades], band: grades[weakest]! };
}
