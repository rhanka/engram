import { assertionIdentityOf } from "../relation-remap.js";
import type { Extraction, GraphNode } from "../types.js";
import { gapOf, type Gap, type Review } from "./decisions.js";
import { issue, type Diagnostic } from "./diagnostics.js";
import type { ReviewedLink } from "./evidence.js";

export function indexSnapshot(data: Extraction, review: Review) {
  const nodes = new Map(data.nodes.map(n => [n.id, n]));
  const incident = new Map<string, ReviewedLink[]>();
  for (const link of review.links) {
    for (const id of new Set([link.source, link.target])) {
      const list = incident.get(id) ?? [];
      list.push(link);
      incident.set(id, list);
    }
  }
  return { nodes, incident, review };
}
export type Index = ReturnType<typeof indexSnapshot>;

function overflow(n: GraphNode, links: ReviewedLink[], side: "before" | "after") {
  const abb = side + "Abb", sbb = side + "Sbb";
  if (n[abb + "Id"] !== null && n[sbb + "Id"] !== null) return true;
  // The review index already unions repeated observations of each effective triple.
  return links.filter(l => l.source === n.id && l.active && (l.relation === abb || l.relation === sbb)).length > 1;
}

const excluded = new Set(["abbAt", "sbbAt", "baseline", "target", "beforeAbb", "beforeSbb",
  "afterAbb", "afterSbb", "addresses"]);
export const identity = (n: GraphNode) => JSON.stringify([n.node_type, n.lineageId ?? n.id]);

function signatures(n: GraphNode, index: Index) {
  const set = new Set<string>();
  for (const l of index.incident.get(n.id) ?? []) {
    if (!l.active || excluded.has(l.relation)) continue;
    const outgoing = l.source === n.id;
    const other = index.nodes.get(outgoing ? l.target : l.source)!;
    set.add(JSON.stringify([l.relation, outgoing, identity(other)]));
  }
  return set;
}

export function differences(before: GraphNode, after: GraphNode, index: Index, compareLinks: boolean) {
  const fields = ["kind", "layer", "level", "contract", "implementationRef"];
  const reasons = fields.filter(f => before[f] !== after[f]);
  if (compareLinks) {
    const left = signatures(before, index), right = signatures(after, index);
    if (left.size !== right.size || [...left].some(key => !right.has(key))) reasons.push("links");
  }
  return reasons;
}

function validGap(g: Gap, index: Index) {
  const b = g.beforeId === null ? null : index.nodes.get(g.beforeId)!;
  const a = g.afterId === null ? null : index.nodes.get(g.afterId)!;
  const decision = index.review.decisionFor(g);
  if (decision.conflict || g.baselineId === g.targetId ||
    (b && b.plateauId !== g.baselineId) || (a && a.plateauId !== g.targetId)) return false;
  if (g.kind === "add") return !b && !!a;
  if (g.kind === "remove") return !!b && !a;
  if (!b || !a || b.node_type !== a.node_type) return false;
  if (g.kind === "replace") return b.lineageId !== a.lineageId && decision.replacementApproved;
  return b.lineageId === a.lineageId && differences(b, a, index, true).length > 0;
}

// Invalid dependencies cannot prove or disprove a material change. Keep independent failures.
function blockedSubjects(data: Extraction, findings: Diagnostic[]) {
  const blocked = new Set<string | null>(), invalidLinks = new Set<string | null>();
  for (const d of findings) {
    if (d.severity !== "error") continue;
    const i = Number(d.subjectRef.split("[")[1]!.slice(0, -1));
    if (d.path === "nodes") blocked.add(data.nodes[i]!.id);
    else {
      const e = data.edges[i]!;
      const { src, tgt, relation } = assertionIdentityOf(e.source, e.target, e);
      if (excluded.has(relation)) blocked.add(src);
      else {
        invalidLinks.add(src);
        invalidLinks.add(tgt);
      }
    }
  }
  return { blocked, invalidLinks };
}

export function checkGaps(data: Extraction, index: Index, findings: Diagnostic[]) {
  const { blocked, invalidLinks } = blockedSubjects(data, findings), gaps: Gap[] = [];
  data.nodes.forEach((n, i) => {
    if (n.node_type !== "Gap") return;
    const links = index.incident.get(n.id) ?? [];
    if (overflow(n, links, "before") || overflow(n, links, "after")) {
      findings.push(issue("nodes", i, "togaf-gap-endpoints-invalid"));
      return;
    }
    const g = gapOf(n);
    if ([g.id, g.baselineId, g.targetId, g.beforeId, g.afterId].some(id => blocked.has(id))) return;
    if (g.kind === "change" && [g.beforeId, g.afterId].some(id => invalidLinks.has(id))) return;
    if (!validGap(g, index)) findings.push(issue("nodes", i, "togaf-gap-invalid"));
    gaps.push(g);
  });
  return gaps;
}
