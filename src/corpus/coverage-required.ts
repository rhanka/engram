// Corpus required coverage (plan/11 P17): the plan's admitted sources are the required ranges, and the coverage
// contract (RULINGS §3-§4) is how a release declares them. A digest match proves the rows were not edited after
// sealing; it never proves that every required source is declared included, so the two are evaluated separately.
import type { CommittedPlanDoc } from "./sources.js";
export interface RequiredCoverage { required: string[]; excluded: string[]; }
const bySource = (rows: readonly Record<string, unknown>[]): Map<string, Record<string, unknown>[]> => {
  const out = new Map<string, Record<string, unknown>[]>();
  for (const row of rows) { const ref = String(row["source_ref"]); out.set(ref, [...(out.get(ref) ?? []), row]); }
  return out;
};
/** The plan's required ranges: every admitted source, less the versioned exclusion policy's members. */
export function requiredCoverage(doc: CommittedPlanDoc): RequiredCoverage {
  const excluded = new Set(doc.plan.exclusions);
  return { required: doc.plan.inputs.map((i) => i.source_ref).filter((r) => !excluded.has(r)).sort(), excluded: [...doc.plan.exclusions].sort() };
}
/** Every required source declared included, every excluded source declared excluded with a contract reason. */
export function coverageGaps(rows: readonly Record<string, unknown>[], want: RequiredCoverage): string[] {
  const seen = bySource(rows); const gaps: string[] = [];
  for (const ref of want.required) {
    const claimed = seen.get(ref) ?? [];
    if (claimed.length === 0) { gaps.push(`coverage: the plan requires ${ref} and the release carries no coverage row`); continue; }
    for (const row of claimed) {
      if (row["status"] !== "included") gaps.push(`coverage: ${ref} is ${String(row["status"])} in the release and included in the plan`);
      if (row["exclusion_reason"] !== null && row["exclusion_reason"] !== undefined) gaps.push(`coverage: ${ref} carries exclusion_reason ${String(row["exclusion_reason"])} and is included in the plan`);
    }
  }
  for (const ref of want.excluded) {
    const claimed = seen.get(ref) ?? [];
    if (claimed.length === 0) { gaps.push(`coverage: the plan excludes ${ref} and the release carries no coverage row declaring it excluded`); continue; }
    for (const row of claimed) {
      if (row["status"] !== "excluded") { gaps.push(`coverage: ${ref} is ${String(row["status"])} in the release and excluded in the plan`); continue; }
      if (typeof row["exclusion_reason"] !== "string" || row["exclusion_reason"] === "") gaps.push(`coverage: ${ref} is excluded without an exclusion reason`);
    }
  }
  for (const ref of seen.keys()) if (!want.required.includes(ref) && !want.excluded.includes(ref)) gaps.push(`coverage: the release declares ${ref}, which the plan does not name`);
  return gaps.sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)));
}
