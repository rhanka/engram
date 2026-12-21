import type { Extraction, GraphNode } from "../authoring/index.js";
import { issue, type Diagnostic } from "./diagnostics.js";
import type { GuidancePolicy } from "./policy.js";
import type { Link, TogafBundle } from "./rows.js";

interface Context extends TogafBundle {
  data: Extraction;
  guidancePolicy: GuidancePolicy;
  ids: Map<string, number>;
  links: Link[];
  findings: Diagnostic[];
  invalid: Set<number>;
}
type Adjacency = Map<string, Set<string>>;
function insert(map: Adjacency, from: string, to: string) {
  if (!map.has(from)) map.set(from, new Set());
  map.get(from)!.add(to);
}

// All finite outgoing bounds in 0.1.0 are foreign keys. Equality checks both the count
// and the identity, including the empty set for a nullable field.
function checkNodes({ data, ids, links, profile, semantics, findings, invalid }: Context) {
  const targets: Adjacency = new Map();
  for (const { active, src, relation, tgt } of links) {
    if (active) insert(targets, JSON.stringify([src, relation]), tgt);
  }
  data.nodes.forEach((n, i) => {
    if (invalid.has(i)) return;
    const refs = profile.node_types[n.node_type!]!.references ?? [];
    const mismatch = refs.some(({ fields, relation }) => {
      const value = n[fields[0]] as string | null;
      const actual = targets.get(JSON.stringify([n.id, relation])) ?? new Set<string>();
      if (value === null) return actual.size !== 0;
      return (ids.get(value) ?? -1) < 0 || actual.size !== 1 || !actual.has(value);
    });
    // Only block kinds have a domain. For all other classes both values are absent.
    const domain = semantics.domains[n.kind as string];
    if (mismatch) findings.push(issue("nodes", i, "togaf-ref-invalid"));
    else if (n.layer !== domain)
      findings.push(issue("nodes", i, "togaf-placement-invalid"));
    else return;
    invalid.add(i);
  });
}

function linkDiagnostic(a: GraphNode, b: GraphNode, { relation, active }: Link, ctx: Context) {
  const spec = ctx.profile.relation_types[relation]!;
  if (!spec.source_types.includes(a.node_type!) || !spec.target_types.includes(b.node_type!))
    return relation === "realizes" ? "togaf-realization-invalid" : "togaf-ends-invalid";
  const specializes = relation === "specializesAbb" || relation === "specializesSbb";
  if (specializes && a.kind !== b.kind) return "togaf-ends-invalid";
  if (a.plateauId && b.plateauId && a.plateauId !== b.plateauId) return "togaf-placement-invalid";
  const ranks = ctx.semantics.ranks;
  const delta = ranks[a.level as string]! - ranks[b.level as string]!;
  if (specializes && delta < 0) return "togaf-level-inversion";
  if (active && relation === "guides" && delta !== 0) {
    if (delta < 0 || ctx.guidancePolicy === "same-level-only") return "togaf-level-inversion";
    return "togaf-guidance-cross-level";
  }
  return undefined;
}

export function checkRelations(ctx: Context) {
  const { data, ids, findings, invalid } = ctx;
  checkNodes(ctx);
  const realizedOrBlocked = new Set<string>(), refinements = new Map<string, Link>();
  for (const link of ctx.links) {
    const { index, src, tgt, relation, active } = link;
    const raw = data.edges[index]!;
    if ([raw.source, raw.target, src, tgt].some(id => (ids.get(id) ?? -1) < 0)) {
      findings.push(issue("edges", index, "togaf-ref-invalid"));
      continue;
    }
    const i = ids.get(src)!, j = ids.get(tgt)!;
    if (invalid.has(i)) continue;
    if (invalid.has(j)) {
      // A resolved but invalid target prevents deciding completeness for this active observation.
      if (active && relation === "realizes") realizedOrBlocked.add(src);
      continue;
    }
    const code = linkDiagnostic(data.nodes[i]!, data.nodes[j]!, link, ctx);
    if (code) findings.push(issue("edges", index, code));
    else if (active) {
      if (relation === "realizes") realizedOrBlocked.add(src);
      if (relation === "specializesAbb" || relation === "specializesSbb") {
        const key = JSON.stringify([src, tgt]);
        if (!refinements.has(key)) refinements.set(key, link);
      }
    }
  }
  cycles([...refinements.values()], findings);
  data.nodes.forEach((n, i) => {
    if (!invalid.has(i) && n.node_type === "SBB" && !realizedOrBlocked.has(n.id))
      findings.push(issue("nodes", i, "togaf-realization-missing"));
  });
}

// Iterative Kosaraju traversal. Classes cannot mix after the end checks.
// Every edge inside a strongly connected component lies on a cycle, including a loop.
function cycles(links: Link[], findings: Diagnostic[]) {
  const parents: Adjacency = new Map(), children: Adjacency = new Map();
  for (const { src, tgt } of links) {
    insert(parents, src, tgt);
    insert(children, tgt, src);
  }
  const seen = new Set<string>(), finish: string[] = [];
  for (const root of parents.keys()) {
    const stack: [string, boolean][] = [[root, false]];
    while (stack.length) {
      const [v, done] = stack.pop()!;
      if (done) finish.push(v);
      else if (!seen.has(v)) {
        seen.add(v);
        stack.push([v, true]);
        for (const parent of parents.get(v) ?? []) stack.push([parent, false]);
      }
    }
  }
  const component = new Map<string, string>();
  for (const root of finish.reverse()) {
    const stack = [root];
    while (stack.length) {
      const v = stack.pop()!;
      if (component.has(v)) continue;
      component.set(v, root);
      for (const child of children.get(v) ?? []) stack.push(child);
    }
  }
  for (const { index, src, tgt } of links) {
    if (component.get(src) === component.get(tgt))
      findings.push(issue("edges", index, "togaf-specialization-cycle"));
  }
}
