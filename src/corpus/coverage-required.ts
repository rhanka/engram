// Corpus required coverage (plan/11 P17): the plan's admitted sources are the required ranges, and the coverage
// contract (RULINGS §3-§4) is how a release declares them. A digest match proves the rows were not edited after
// sealing; it never proves that every required source is declared included, so the two are evaluated separately.
// Completeness also judges the declared range endpoints: a required source whose declared ranges are absent,
// empty or outside its byte extent is an uncovered required range, even when its coverage row claims included,
// and a source whose byte extent is not established at all is never judged complete.
// A plan-listed exclusion with no coverage row is a permitted metadata-only exclusion (P11 fabricates no row
// for a fragment-less exclusion), accounted for by the plan listing itself; a declared row for it must still be
// excluded with a contract reason.
import type { CommittedPlanDoc } from "./sources.js";
export interface RequiredCoverage { required: string[]; excluded: string[]; }
/** One declared covered range with its endpoints, as a fragment (extract) or an evidence row (verify) declares it. */
export interface DeclaredRange { source_ref: string; start: number; end: number; }
/** The declared ranges of a release and the byte extent of every source they are judged against. */
export interface CoverageRanges { ranges: readonly DeclaredRange[]; extents: Readonly<Record<string, number>>; }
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
/** The ranges a decoded release declares in its evidence rows, against each rendition's byte length. */
export function evidenceRanges(evidence: readonly Record<string, unknown>[], renditions: readonly Record<string, unknown>[]): CoverageRanges {
  const extents: Record<string, number> = {};
  for (const row of renditions) { const n = Number(row["byte_length"]); if (Number.isSafeInteger(n) && n >= 0) extents[String(row["source_ref"])] = n; }
  const ranges: DeclaredRange[] = [];
  for (const row of evidence) if (row["start"] !== null && row["start"] !== undefined && row["end"] !== null && row["end"] !== undefined)
    ranges.push({ source_ref: String(row["source_ref"]), start: Number(row["start"]), end: Number(row["end"]) });
  return { ranges, extents };
}
function rangeGaps(ref: string, declared: CoverageRanges): string[] {
  // The required bound is the source's byte extent. A declaration judged without it would claim completeness the
  // release never established, so an unknown extent is refused rather than skipped over (review r3 M2).
  const extent = declared.extents[ref];
  if (!Number.isSafeInteger(extent)) return [`coverage: ${ref} [0,?): the release establishes no byte extent for the required source, so its declared ranges cannot be judged complete`];
  const bound = Number(extent), gaps: string[] = [];
  let valid = 0;
  for (const range of declared.ranges.filter((r) => r.source_ref === ref)) {
    const bad = !Number.isSafeInteger(range.start) || !Number.isSafeInteger(range.end) || range.start < 0 || range.start >= range.end
      || range.end > bound;
    if (bad) gaps.push(`coverage: ${ref} [${String(range.start)},${String(range.end)}): range endpoints outside the required extent [0,${bound})`);
    else valid += 1;
  }
  if (valid === 0) gaps.push(`coverage: ${ref} [0,${bound}): no declared range covers the required source`);
  return gaps;
}
/** Every required source declared included with valid declared ranges, every declared excluded row excluded with a contract reason. */
export function coverageGaps(rows: readonly Record<string, unknown>[], want: RequiredCoverage, declared?: CoverageRanges): string[] {
  const seen = bySource(rows); const gaps: string[] = [];
  for (const ref of want.required) {
    const claimed = seen.get(ref) ?? [];
    if (claimed.length === 0) gaps.push(`coverage: the plan requires ${ref} and the release carries no coverage row`);
    for (const row of claimed) {
      if (row["status"] !== "included") gaps.push(`coverage: ${ref} is ${String(row["status"])} in the release and included in the plan`);
      if (row["exclusion_reason"] !== null && row["exclusion_reason"] !== undefined) gaps.push(`coverage: ${ref} carries exclusion_reason ${String(row["exclusion_reason"])} and is included in the plan`);
    }
    if (declared !== undefined) gaps.push(...rangeGaps(ref, declared));
  }
  for (const ref of want.excluded) {
    const claimed = seen.get(ref) ?? [];
    // No row at all is the permitted metadata-only exclusion: the plan listing accounts for it, so it is no gap.
    for (const row of claimed) {
      if (row["status"] !== "excluded") { gaps.push(`coverage: ${ref} is ${String(row["status"])} in the release and excluded in the plan`); continue; }
      if (typeof row["exclusion_reason"] !== "string" || row["exclusion_reason"] === "") gaps.push(`coverage: ${ref} is excluded without an exclusion reason`);
    }
  }
  for (const ref of seen.keys()) if (!want.required.includes(ref) && !want.excluded.includes(ref)) gaps.push(`coverage: the release declares ${ref}, which the plan does not name`);
  return gaps.sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)));
}
