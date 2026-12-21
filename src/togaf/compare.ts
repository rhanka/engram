import type { GraphNode } from "../authoring/index.js";
import { authoredGaps, reviewedSnapshot, type Gap, type Snapshot } from "./decisions.js";
import { ReviewRefusal } from "./annotations.js";
import { invalidContainer, diagnose } from "./diagnostics.js";
import { realizationCoverage } from "./evidence.js";
import { checkGaps, differences, identity, indexSnapshot, type Index } from "./gap-rules.js";
import { createTogafValidator, type TogafBundle } from "./rows.js";

export interface Comparison {
  baselineId: string;
  targetId: string;
  baselineComplete: boolean;
  targetComplete: boolean;
  identityResolved: boolean;
}

function detail(n: GraphNode | null, index: Index, complete: boolean) {
  if (!n) return null;
  const links = index.incident.get(n.id) ?? [];
  const realizations = links.filter(l => l.relation === "realizes");
  const coverage = n.node_type === "ABB" ? realizationCoverage(realizations, n.id, complete) : undefined;
  return { id: n.id, label: n.label, nodeType: n.node_type, lineageId: n.lineageId,
    coverage, confirmedRealizations: realizations.filter(l => l.confirmed).length, realizations, links };
}

function ledger(index: Index, gaps: Gap[], query: Comparison) {
  const { baselineId, targetId, identityResolved } = query;
  const complete = query.baselineComplete === true && query.targetComplete === true && identityResolved === true;
  const authored = authoredGaps(gaps, index.incident, baselineId, targetId);
  const covered = new Set(authored.filter(g => g.kind === "replace").flatMap(g => [g.beforeId, g.afterId]));
  const baseline: GraphNode[] = [], target = new Map<string, GraphNode>();
  for (const n of index.nodes.values()) {
    if (n.plateauId === baselineId) baseline.push(n);
    if (n.plateauId === targetId) target.set(identity(n), n);
  }

  function row(b: GraphNode | null, a: GraphNode | null) {
    const before = detail(b, index, query.baselineComplete), after = detail(a, index, query.targetComplete);
    if (b && a) {
      const reasons = differences(b, a, index, complete);
      const outcome = reasons.length ? "change" : complete ? "retained" : "unknown";
      if (outcome === "unknown") reasons.push("incomplete inventory");
      return { before, after, outcome, reasons };
    }
    const replaced = covered.has((b ?? a)!.id);
    const outcome = replaced ? "replace" : !complete ? "unknown" : b ? "remove" : "add";
    const reason = replaced ? "authored replacement" : !identityResolved ? "unresolved identity"
      : !complete ? "incomplete inventory" : "unmatched lineage";
    return { before, after, outcome, reasons: [reason] };
  }
  const rows = baseline.map(b => {
    const key = identity(b);
    const a = identityResolved === true ? target.get(key) : undefined;
    if (a) target.delete(key);
    return row(b, a ?? null);
  });
  for (const a of target.values()) rows.push(row(null, a));
  const suggestions = rows.flatMap(({ outcome, before, after }) =>
    outcome === "change" || outcome === "add" || outcome === "remove"
      ? [{ kind: outcome, beforeId: before?.id ?? null, afterId: after?.id ?? null }] : []);
  return { baselineId, targetId, rows, authored, suggestions };
}

/** The host authorizes the snapshot and verifies its release pins before opening a comparison. */
export function createTogafComparison(bundle: TogafBundle) {
  const validate = createTogafValidator(bundle);
  return (snapshot: Snapshot, query: Comparison) => {
    const raw = snapshot?.data;
    if (!Array.isArray(raw?.nodes) || !Array.isArray(raw?.edges))
      return { ...validate(raw, snapshot?.bindings), ledger: undefined };
    let reviewed: ReturnType<typeof reviewedSnapshot>;
    try {
      reviewed = reviewedSnapshot(snapshot);
    } catch (error) {
      // Bad IDs can invalidate the evidence projection itself. Recover native orders 2–3 first.
      const { report, native } = validate(raw, snapshot.bindings);
      const early = report.diagnostics.filter(d => d.code === "togaf-shape-invalid" || d.code === "togaf-identity-invalid");
      if (early.length) return { ...diagnose(early), native, ledger: undefined };
      if (!(error instanceof ReviewRefusal)) throw error;
      return { ...diagnose([...error.diagnostics]), native, ledger: undefined };
    }
    const { data, review } = reviewed;
    const { native, report } = validate(data, snapshot.bindings);
    const findings = report.diagnostics.slice();
    const index = indexSnapshot(data, review);
    const gaps = checkGaps(data, index, findings);
    if (!query || typeof query !== "object" || Array.isArray(query))
      return { ...diagnose([...findings, invalidContainer("comparison")]), native, ledger: undefined };
    const { baselineId, targetId } = query;
    const validStates = [baselineId, targetId].every(id => index.nodes.get(id)?.node_type === "Plateau");
    if (!validStates || baselineId === targetId) {
      findings.push({ severity: "error", path: "comparison", subjectRef: "comparison",
        code: validStates ? "togaf-gap-invalid" : "togaf-ref-invalid" });
    }
    const result = diagnose(findings);
    const scope = data.provenance?.partial ? { ...query, baselineComplete: false, targetComplete: false } : query;
    return { ...result, native, ledger: result.report.ok ? ledger(index, gaps, scope) : undefined };
  };
}
