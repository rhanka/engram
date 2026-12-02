// Corpus split preflight: rights and connected retained components (plan/11 P04).
import type { AdmittedCommittedPlan, SourceByteView } from "./sources.js";
export type SplitLinkKind = "family" | "fork" | "exact-duplicate" | "near-duplicate" | "derivative";
export interface SplitLink { kind: SplitLinkKind; a: string; b: string; retained?: boolean; }
export interface SplitGrouping {
  families: Record<string, string | null | undefined>;
  splits: Record<string, string | undefined>;
  parents?: Record<string, string[] | undefined>;
  committedAt: Record<string, string | undefined>;
  tags?: Record<string, string[] | undefined>;
  links: SplitLink[];
  exclusions: string[];
}
export interface SplitMember { source_ref: string; family: string; split: string; committedAt: string; parents: string[]; }
export interface SplitAdmission { members: SplitMember[]; components: string[][]; sources: SourceByteView[]; }
export class SplitRefusalError extends Error {
  constructor(readonly code: string, readonly disposition: "quarantine" | "refused", readonly sources: string[], detail: string, readonly component?: string[]) { super(`${sources.join(",")}: ${detail} [${code}]`); this.name = "SplitRefusalError"; }
}
// GraphLM supplies every family, split, parent, time, tag, link and exclusion: this check chooses none of
// them. Versioned boilerplate exclusions drop members before grouping; every check runs before the extractor.
export function checkSplitPreflight<T>(plan: AdmittedCommittedPlan, grouping: SplitGrouping, extractor: (admission: SplitAdmission) => T): T {
  const refs = plan.inputs.map((i) => i.source_ref);
  const dropped = new Set(refs.filter((ref) => (grouping.tags?.[ref] ?? []).some((t) => grouping.exclusions.includes(t))));
  const kept = refs.filter((ref) => !dropped.has(ref));
  if (kept.length === 0) throw new SplitRefusalError("corpus-split-all-excluded", "refused", [...refs], "every source is excluded");
  const keptSet = new Set(kept);
  const splitOf = new Map<string, string>();
  const cutoffMs = Date.parse(plan.cutoffUtc);
  const members: SplitMember[] = kept.map((ref) => {
    const family = grouping.families[ref] ?? null;
    if (typeof family !== "string" || family === "") throw new SplitRefusalError("corpus-split-family-missing", "quarantine", [ref], "missing family assignment");
    const split = grouping.splits[ref];
    if (typeof split !== "string" || split === "") throw new SplitRefusalError("corpus-split-assignment-missing", "refused", [ref], "no split assignment supplied");
    const at = grouping.committedAt[ref];
    if (typeof at !== "string" || at === "") throw new SplitRefusalError("corpus-split-time-missing", "refused", [ref], "no commit time supplied");
    const atMs = Date.parse(at);
    if (!Number.isFinite(atMs) || atMs > cutoffMs) throw new SplitRefusalError("corpus-split-cutoff-exceeded", "refused", [ref], `commit ${at} is after ${plan.cutoffUtc}`);
    const parents = (grouping.parents?.[ref] ?? []).filter((p) => !dropped.has(p));
    for (const p of parents) if (!keptSet.has(p)) throw new SplitRefusalError("corpus-split-parent-unresolved", "refused", [ref], `required parent ${p} is unresolved`);
    splitOf.set(ref, split);
    return { source_ref: ref, family, split, committedAt: at, parents };
  });
  const kinds = new Set(["family", "fork", "exact-duplicate", "near-duplicate", "derivative"]);
  for (const link of grouping.links) {
    if (!kinds.has(link.kind)) throw new SplitRefusalError("corpus-split-unknown-link", "refused", [link.a, link.b], `unknown link kind ${link.kind}`);
    const aIn = keptSet.has(link.a) || dropped.has(link.a);
    const bIn = keptSet.has(link.b) || dropped.has(link.b);
    if (!aIn || !bIn) throw new SplitRefusalError("corpus-split-unknown-link", "refused", [link.a, link.b], "link names a source outside the plan");
  }
  const live = grouping.links.filter((l) => (l.retained ?? true) && keptSet.has(l.a) && keptSet.has(l.b));
  for (const link of live) {
    if (link.kind === "exact-duplicate" && splitOf.get(link.a) !== splitOf.get(link.b)) throw new SplitRefusalError("corpus-split-duplicate-across-splits", "refused", [link.a, link.b].sort(), "retained exact duplicate spans two splits");
  }
  const parent = new Map<string, string>(kept.map((r) => [r, r]));
  const find = (x: string): string => {
    const p = parent.get(x) as string;
    if (p === x) return x;
    const r = find(p);
    parent.set(x, r);
    return r;
  };
  const byFamily = new Map<string, string[]>();
  for (const m of members) byFamily.set(m.family, [...(byFamily.get(m.family) ?? []), m.source_ref]);
  for (const group of byFamily.values()) for (let i = 1; i < group.length; i++) parent.set(find(group[0] as string), find(group[i] as string));
  for (const link of live) parent.set(find(link.a), find(link.b));
  const groups = new Map<string, string[]>();
  for (const r of kept) {
    const k = find(r);
    groups.set(k, [...(groups.get(k) ?? []), r]);
  }
  const components = [...groups.values()].map((c) => c.sort()).sort((a, b) => ((a[0] as string) < (b[0] as string) ? -1 : 1));
  for (const c of components) {
    if (new Set(c.map((r) => splitOf.get(r))).size > 1) throw new SplitRefusalError("corpus-split-component-crosses-splits", "refused", c, "connected component crosses splits", c);
  }
  for (const m of members) if (m.split !== plan.planSplit) throw new SplitRefusalError("corpus-split-plan-mismatch", "refused", [m.source_ref], `split ${m.split} does not match the admitted plan split ${plan.planSplit}`);
  return extractor({ members, components, sources: plan.sources.filter((s) => keptSet.has(s.source_ref)) });
}
