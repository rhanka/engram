import { diagnostic } from "./ops.js";
import type { CandidateState, EditDiagnostic, PlanContext } from "./mirror.js";
import { fieldError, geometry, lookup, relation, reserved, rolesMatch } from "./ontology.js";

// Check for a path back to the new source without recursive stack growth.
function closes(graph: Map<string, string[]>, source: string, target: string) {
  const pending = new Set([target]);
  for (const node of pending) {
    if (node === source) return true;
    for (const next of graph.get(node) ?? []) pending.add(next);
  }
  return false;
}

// Core checks native attributes, retained views and placement. The host supplies
// authority, freshness and round-trip proofs from the private prospective state.
export function validateOntology(candidate: CandidateState, c: PlanContext): EditDiagnostic[] {
  const { semantic, companion } = candidate;
  const { types, facts } = companion;
  const out: EditDiagnostic[] = [];
  const issue = (code: string, path: string, ...refs: string[]) => out.push(diagnostic(c, code, path, refs));
  if (!candidate.complete) issue("incomplete-snapshot", "complete");
  if (!candidate.exportable) issue("unsafe-commit", "exportable");
  if (companion.version !== 1) issue("unsupported-version", "version");

  const hierarchy = new Map<string, string[]>();
  for (const key of Object.keys(types).sort()) {
    const rule = types[key]!;
    if (reserved.includes(key)) issue("reserved-type", "type", key);
    if (rule.parent !== undefined) {
      if (!Object.hasOwn(types, rule.parent)) issue("unknown-parent", "parent", key);
      if (closes(hierarchy, key, rule.parent)) issue("cycle", "parent", key);
      hierarchy.set(key, [rule.parent]);
    }
    if (relation(rule) && (!Object.hasOwn(types, rule.source) || !Object.hasOwn(types, rule.target)))
      issue("unknown-type", "ends", key);
    for (const field of Object.keys(rule.fields).sort()) {
      if (geometry.includes(field)) issue("reserved-field", field, key);
      if (c.native(rule.native, field, "") !== undefined) issue("ambiguous-field", field, key);
    }
  }

  const keys = new Set<string>();
  const evidence = new Set(c.evidence);
  const graphs = new Map<string, Map<string, string[]>>();
  for (const id of Object.keys(semantic).sort()) {
    if (!facts[id]) issue("unmapped", "companion", id);
  }
  for (const id of Object.keys(facts).sort()) {
    const f = facts[id]!;
    const model = semantic[id];
    if (!model) { issue("unmapped", "semantic", id); continue; }
    const rule = lookup(types, f.type);
    if (!rule) { issue("unknown-type", "type", id); continue; }
    if (model.type !== rule.native) issue("profile-mismatch", "type", id);
    const key = JSON.stringify([id.split(":")[0], f.sourceKey]);
    if (!f.sourceKey) issue("invalid-key", "sourceKey", id);
    if (keys.has(key)) issue("duplicate-key", "sourceKey", id);
    keys.add(key);
    if (!c.allowed(f)) issue("policy", "status", id);
    if (f.evidence.some(ref => !evidence.has(ref))) issue("stale-evidence", "evidence", id);
    for (const name of Object.keys(f.fields).sort()) {
      const error = fieldError(rule, name, f.fields[name]!);
      if (error) issue(error, name, id);
    }
    for (const name of Object.keys({ ...model.attributes, ...f.fields }).sort()) {
      const provenance = lookup(f.provenance, name);
      if (!provenance) issue("missing-provenance", name, id);
      else if (provenance.some(ref => !evidence.has(ref))) issue("stale-evidence", name, id);
    }
    if (!relation(rule)) continue;
    const source = f.source!, target = f.target!;
    const left = lookup(facts, source), right = lookup(facts, target);
    if (!left || !right) { issue("unresolved-ref", "ends", id); continue; }
    if (left.type !== rule.source || right.type !== rule.target) issue("relation-matrix", "ends", id);
    if (!rolesMatch(rule, f)) issue("role-mismatch", "roles", id);
    if (model.source !== source || model.target !== target) issue("lossy-mapping", "ends", id);
    if (left.partition !== f.partition || right.partition !== f.partition) issue("partition", "ends", id);
    const graph = graphs.get(f.type) ?? new Map<string, string[]>();
    const edges = graph.get(source) ?? [];
    if (edges.length >= (rule.maxOutgoing ?? Infinity)) issue("cardinality", "source", id);
    if (rule.acyclic && closes(graph, source, target)) issue("cycle", "ends", id);
    edges.push(target);
    graph.set(source, edges);
    graphs.set(f.type, graph);
  }
  for (const kind of ["bindings", "decisions"] as const) {
    for (const item of companion[kind]) {
      if (!c.current(item, kind)) issue("stale-record", kind, item.id);
    }
  }
  for (const ref of candidate.crowded) out.push({ severity: "warning", opIndex: c.opIndex, refs: [ref],
    path: "label", code: "crowded-label", message: "Label is crowded", recovery: "Show the full text." });
  return out;
}
