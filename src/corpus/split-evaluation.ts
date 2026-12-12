// Corpus split evaluation (plan/11 P17, RULINGS §6): components come from the admitted plan, never from the rows.
// A release may only be judged against the membership the plan itself declares: the plan's inputs minus its
// versioned exclusions, its family and its dedup clusters. Every decoded row is then reconciled against that
// membership, so a uniformly wrong split or a missing member is refused instead of passing for lack of a crossing.
// Duplicate membership (in the plan or in the rows) is refused, never collapsed by a Map. Only reconciled
// members are counted, and a violation is recorded only where the decoded rows themselves span two splits:
// a uniform assignment mismatch is a refusal diagnostic, not an invented cross-split component.
import { digestFor } from "./identity.js";
import { SPLITS, SPLIT_COMPONENT_DOMAIN } from "./receipts.js";
import type { CommittedPlanDoc } from "./sources.js";
export interface SplitViolation { id: string; member_ids: string[]; splits: string[]; }
export interface SplitCount { connected_components: string | null; supervision_units: string | null; }
export type SplitBars = Record<string, SplitCount>;
export interface SplitEvaluation { splits: SplitBars; violations: SplitViolation[]; ok: boolean; diagnostics: string[]; }
interface Member { source_ref: string; clusters: string[]; }
export const unobservedSplits = (): SplitBars =>
  Object.fromEntries(SPLITS.map((s) => [s, { connected_components: null, supervision_units: null }]));
/** The plan's real membership: its inputs minus the versioned exclusion policy, deduplicated, sorted by source. */
function membersOf(doc: CommittedPlanDoc): Member[] {
  const excluded = new Set(doc.plan.exclusions); const seen = new Set<string>();
  return doc.plan.inputs.filter((i) => !excluded.has(i.source_ref) && !seen.has(i.source_ref) && seen.add(i.source_ref))
    .map((i) => ({ source_ref: i.source_ref, clusters: [...i.dedup_clusters] })).sort((a, b) => (a.source_ref < b.source_ref ? -1 : 1));
}
/** One family names every member, and each dedup cluster unions the members that declare it (P04's grouping). */
function componentsOf(members: Member[]): string[][] {
  const parent = new Map<string, string>(members.map((m) => [m.source_ref, m.source_ref]));
  const find = (x: string): string => { const p = parent.get(x) as string; if (p === x) return x; const r = find(p); parent.set(x, r); return r; };
  const union = (a: string, b: string): void => { parent.set(find(a), find(b)); };
  const anchor = members[0]?.source_ref;
  if (anchor !== undefined) for (const m of members) union(m.source_ref, anchor);
  const byCluster = new Map<string, string>();
  for (const m of members) for (const c of m.clusters) { const known = byCluster.get(c); if (known === undefined) byCluster.set(c, m.source_ref); else union(known, m.source_ref); }
  const groups = new Map<string, string[]>();
  for (const m of members) { const k = find(m.source_ref); groups.set(k, [...(groups.get(k) ?? []), m.source_ref]); }
  return [...groups.values()].map((c) => c.sort()).sort((a, b) => ((a[0] as string) < (b[0] as string) ? -1 : 1));
}
const isSplitName = (s: string): boolean => (SPLITS as readonly string[]).includes(s);
/** Reconcile the decoded release rows against the plan membership, then evaluate the plan's own components. */
export function evaluateSplit(doc: CommittedPlanDoc | null, tables: Record<string, Record<string, unknown>[]>): SplitEvaluation {
  const diagnostics: string[] = []; const violations: SplitViolation[] = [];
  if (doc === null) return { splits: unobservedSplits(), violations, ok: false, diagnostics: ["split: the source plan could not be read, so no split was evaluated"] };
  const members = membersOf(doc);
  if (members.length === 0) return { splits: unobservedSplits(), violations, ok: false, diagnostics: ["split: the plan admits no member"] };
  let ok = true;
  const planCounts = new Map<string, number>();
  for (const i of doc.plan.inputs) planCounts.set(i.source_ref, (planCounts.get(i.source_ref) ?? 0) + 1);
  for (const [ref, n] of planCounts) if (n > 1) { ok = false; diagnostics.push(`split: the plan admits ${ref} ${n} times (duplicate membership)`); }
  const required = new Set(members.map((m) => m.source_ref));
  const rowsByRef = new Map<string, Record<string, unknown>[]>();
  for (const row of tables["sources"] ?? []) { const ref = String(row["source_ref"]); rowsByRef.set(ref, [...(rowsByRef.get(ref) ?? []), row]); }
  const reconciled = new Set<string>();
  for (const m of members) {
    const ref = m.source_ref, rows = rowsByRef.get(ref) ?? [];
    if (rows.length === 0) { ok = false; diagnostics.push(`split: the release does not carry the plan member ${ref}`); continue; }
    if (rows.length > 1) { ok = false; diagnostics.push(`split: the release carries ${ref} ${rows.length} times (duplicate membership)`); continue; }
    if ((planCounts.get(ref) ?? 0) > 1) continue; // already refused above: a duplicated plan membership reconciles nothing
    const row = rows[0] as Record<string, unknown>; let rowOk = true;
    if (row["split"] !== doc.plan.split) { ok = false; rowOk = false; diagnostics.push(`split: ${ref} is ${String(row["split"])} in the release and ${doc.plan.split} in the plan`); }
    if (row["family_id"] !== doc.plan.family_id) { ok = false; rowOk = false; diagnostics.push(`split: ${ref} carries family ${String(row["family_id"])} and the plan declares ${doc.plan.family_id}`); }
    const clusters = Array.isArray(row["dedup_clusters"]) ? (row["dedup_clusters"] as unknown[]).map(String) : [];
    const planned = doc.plan.inputs.find((i) => i.source_ref === ref)?.dedup_clusters ?? [];
    if (clusters.join(",") !== [...planned].join(",")) { ok = false; rowOk = false; diagnostics.push(`split: ${ref} carries dedup clusters [${clusters.join(",")}] and the plan declares [${planned.join(",")}]`); }
    if (rowOk) reconciled.add(ref);
  }
  for (const ref of rowsByRef.keys()) if (!required.has(ref)) { ok = false; diagnostics.push(`split: the release carries ${ref}, which the plan ${doc.plan.exclusions.includes(ref) ? "excludes" : "does not admit"}`); }
  const perSplit = new Map<string, number>(SPLITS.map((s) => [s, 0]));
  for (const component of componentsOf(members)) {
    const decoded = new Set<string>();
    for (const ref of component) for (const row of rowsByRef.get(ref) ?? []) { const s = String(row["split"]); if (isSplitName(s)) decoded.add(s); }
    if (decoded.size > 1) violations.push({ id: digestFor(SPLIT_COMPONENT_DOMAIN, component), member_ids: component, splits: [...decoded].sort() });
    else if (component.every((ref) => reconciled.has(ref))) perSplit.set(doc.plan.split, (perSplit.get(doc.plan.split) ?? 0) + 1);
  }
  violations.sort((a, b) => (a.id < b.id ? -1 : 1));
  const units = new Map<string, number>(SPLITS.map((s) => [s, 0]));
  for (const row of tables["assertions"] ?? []) if (reconciled.has(String(row["source_ref"]))) units.set(doc.plan.split, (units.get(doc.plan.split) ?? 0) + 1);
  const splits = Object.fromEntries(SPLITS.map((s) => [s, { connected_components: String(perSplit.get(s) ?? 0), supervision_units: String(units.get(s) ?? 0) }]));
  if (violations.length > 0) { ok = false; diagnostics.push(`split: ${violations.length} connected component(s) touch more than one split: ${violations.map((v) => v.member_ids.join(",")).join("; ")}`); }
  return { splits, violations, ok, diagnostics };
}
