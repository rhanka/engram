import type { ConfigurationRow, SelectRow } from "./configuration.js";
import { issue, sortDiagnostics, type MfgDiagnostic } from "./diagnostics.js";
import { inAssemblyScope } from "./interfaces.js";
import type {
  ActsOnInterfaceRow, ActsOnRow, AssemblyPlanRow, ConsumesRow, InterfaceRow,
  ItemKindRef, OperationEdges, OperationRow, UsesToolRow,
} from "./plan-types.js";
import { resolveSlots } from "./rollup-helpers.js";
import { childrenOf, type BomLineRow, type OccurrenceRow } from "./structure-rules.js";
import { cmpRational, parseDecimal, RATIONAL_ZERO } from "./units.js";

/**
 * §3.4 relations 43-46: an `actsOn` occurrence must belong to the plan's assembly scope
 * (mfg-operation-scope-invalid) and a `usesTool` target must be an `itemKind = "tool"` Item.
 * `consumes` validates `quantity > 0` (mfg-range-invalid) as an exact decimal. Unresolvable
 * edge endpoints refuse (mfg-trace-unresolved).
 * Spec gap (§3.4 relation 44): no assembly-scope rule is stated for `consumes` targets, and
 * none for `actsOnInterface`; only ref resolution is enforced for those edges.
 */
export function checkOperationScope(
  operations: readonly OperationRow[],
  plans: readonly AssemblyPlanRow[],
  edges: OperationEdges,
  occurrences: readonly OccurrenceRow[],
  lines: readonly BomLineRow[],
  interfaces: readonly InterfaceRow[],
  items: readonly ItemKindRef[],
): MfgDiagnostic[] {
  const opById = new Map(operations.map(o => [o.id, o]));
  const planById = new Map(plans.map(p => [p.id, p]));
  const occById = new Map(occurrences.map(o => [o.id, o]));
  const lineById = new Map(lines.map(l => [l.id, l]));
  const ifaceIds = new Set(interfaces.map(f => f.id));
  const itemById = new Map(items.map(i => [i.id, i]));
  const children = childrenOf(lines);
  const out: MfgDiagnostic[] = [];
  const scopeOf = (opId: string): string | null => {
    const o = opById.get(opId);
    const p = o === undefined ? undefined : planById.get(o.planId);
    return p === undefined ? null : p.assemblyItemId;
  };
  (edges.actsOn ?? []).forEach((e, i) => {
    const ref = `actsOn[${i}]`;
    const scope = scopeOf(e.src);
    const occ = occById.get(e.dst);
    const line = occ === undefined ? undefined : lineById.get(occ.bomLineId);
    if (scope === null || occ === undefined || line === undefined) {
      out.push(issue("refusal", "mfg-trace-unresolved", "edges", ref));
      return;
    }
    if (!inAssemblyScope(scope, line.parentItemId, children)) {
      out.push(issue("error", "mfg-operation-scope-invalid", "edges", ref));
    }
  });
  (edges.consumes ?? []).forEach((e, i) => {
    const ref = `consumes[${i}]`;
    if (scopeOf(e.src) === null || !lineById.has(e.dst)) {
      out.push(issue("refusal", "mfg-trace-unresolved", "edges", ref));
      return;
    }
    const quantity = parseDecimal(e.quantity);
    if (quantity === null) out.push(issue("refusal", "mfg-decimal-invalid", "edges", ref));
    else if (cmpRational(quantity, RATIONAL_ZERO) <= 0) out.push(issue("error", "mfg-range-invalid", "edges", ref));
  });
  (edges.actsOnInterface ?? []).forEach((e: ActsOnInterfaceRow, i) => {
    if (scopeOf(e.src) === null || !ifaceIds.has(e.dst)) {
      out.push(issue("refusal", "mfg-trace-unresolved", "edges", `actsOnInterface[${i}]`));
    }
  });
  (edges.usesTool ?? []).forEach((e: UsesToolRow, i) => {
    const ref = `usesTool[${i}]`;
    const tool = itemById.get(e.dst);
    if (scopeOf(e.src) === null || tool === undefined) {
      out.push(issue("refusal", "mfg-trace-unresolved", "edges", ref));
      return;
    }
    if (tool.itemKind !== "tool") out.push(issue("error", "mfg-operation-scope-invalid", "edges", ref));
  });
  return sortDiagnostics(out);
}

/**
 * §8.3 / §14: every resolved Occurrence and BomLine of a plan's assembly must be covered by
 * one of the plan's Operations, else the warning mfg-uninstalled-occurrence is reported.
 * Coverage counts only `actsOn` edges with `role = "install"` (§14 "installs every resolved
 * Occurrence"); `inspect`/`remove` edges do not install. A sub-assembly that has its own
 * AssemblyPlan is reported by that plan, never flattened into the parent plan's scope.
 * "Resolved" follows §6.3 selection (L3 resolveSlots reuse): required lines, selected optional
 * lines, and chosen one-of defaults; unresolved one-of envelopes are not reported. A line is
 * covered when consumed or when any of its occurrences is installed. When both
 * `plan.configurationId` and `configuration` are set and differ, the mismatch refuses
 * (mfg-trace-unresolved) and no coverage is reported.
 */
export function reportUninstalled(
  plan: AssemblyPlanRow,
  operations: readonly OperationRow[],
  actsOn: readonly ActsOnRow[],
  consumes: readonly ConsumesRow[],
  occurrences: readonly OccurrenceRow[],
  lines: readonly BomLineRow[],
  configuration: ConfigurationRow | null = null,
  selects: readonly SelectRow[] = [],
  plans: readonly AssemblyPlanRow[] = [],
): MfgDiagnostic[] {
  const out: MfgDiagnostic[] = [];
  if (plan.configurationId !== null && configuration !== null && configuration.id !== plan.configurationId) {
    return [issue("refusal", "mfg-trace-unresolved", "nodes", `AssemblyPlan:${plan.id}`)];
  }
  const scope = plan.assemblyItemId;
  const planOpIds = new Set(operations.filter(o => o.planId === plan.id).map(o => o.id));
  const installed = new Set(
    actsOn.filter(e => planOpIds.has(e.src) && e.role === "install").map(e => e.dst),
  );
  const consumed = new Set(consumes.filter(e => planOpIds.has(e.src)).map(e => e.dst));
  const selected = new Set(configuration === null ? [] : selects.filter(s => s.src === configuration.id).map(s => s.dst));
  const plannedAssemblies = new Set(plans.filter(p => p.id !== plan.id).map(p => p.assemblyItemId));
  const byParent = new Map<string, BomLineRow[]>();
  for (const l of lines) {
    if (l.parentItemId !== scope) continue; // direct lines only: no sub-assembly flattening
    byParent.set(l.parentItemId, [...(byParent.get(l.parentItemId) ?? []), l]);
  }
  const resolved = new Set<string>();
  for (const group of byParent.values()) {
    for (const slot of resolveSlots(group, selected)) {
      if (slot.length === 1) resolved.add(slot[0]!.id);
    }
  }
  occurrences.forEach((o, i) => {
    const line = lines.find(l => l.id === o.bomLineId);
    if (line === undefined || !resolved.has(line.id)) return;
    if (plannedAssemblies.has(line.componentItemId)) return; // own plan reports it
    if (!installed.has(o.id)) {
      out.push(issue("warning", "mfg-uninstalled-occurrence", "nodes", `Occurrence[${i}]`));
    }
  });
  lines.forEach((l, i) => {
    if (!resolved.has(l.id) || plannedAssemblies.has(l.componentItemId)) return;
    const covered = consumed.has(l.id) || occurrences.some(o => o.bomLineId === l.id && installed.has(o.id));
    if (!covered) out.push(issue("warning", "mfg-uninstalled-occurrence", "nodes", `BomLine[${i}]`));
  });
  return sortDiagnostics(out);
}
