import { issue, sortDiagnostics, type MfgDiagnostic } from "./diagnostics.js";
import type { FeatureRow, InterfaceRow, ItemKindRef } from "./plan-types.js";
import { childrenOf, reachable, type BomLineRow, type OccurrenceRow } from "./structure-rules.js";

export type { FeatureRow, InterfaceRow, ItemKindRef } from "./plan-types.js";

/** True iff `itemId` is `scope` itself or a nested component of it (§3.3 assembly scope). */
export function inAssemblyScope(scope: string, itemId: string, children: Map<string, string[]>): boolean {
  return itemId === scope || reachable(scope, itemId, children);
}

/**
 * §3.3 Interface: `assemblyItemId` must reference an assembly Item; both occurrences must
 * belong to that assembly scope and differ; each via feature must belong to the corresponding
 * occurrence's component item (mfg-interface-scope-invalid). Unresolvable refs refuse
 * (mfg-trace-unresolved). Independent fields are all checked so a `refusal` is never masked
 * behind an `error`; only checks depending on an unresolved ref are skipped.
 */
export function checkInterfaces(
  interfaces: readonly InterfaceRow[],
  occurrences: readonly OccurrenceRow[],
  lines: readonly BomLineRow[],
  items: readonly ItemKindRef[],
  features: readonly FeatureRow[] = [],
): MfgDiagnostic[] {
  const children = childrenOf(lines);
  const occById = new Map(occurrences.map(o => [o.id, o]));
  const lineById = new Map(lines.map(l => [l.id, l]));
  const itemById = new Map(items.map(i => [i.id, i]));
  const featById = new Map(features.map(f => [f.id, f]));
  const out: MfgDiagnostic[] = [];
  interfaces.forEach((row, i) => {
    const ref = `Interface[${i}]`;
    const fail = (severity: "error" | "refusal", code: "mfg-interface-scope-invalid" | "mfg-trace-unresolved") => {
      out.push(issue(severity, code, "nodes", ref));
    };
    const assembly = itemById.get(row.assemblyItemId);
    if (assembly === undefined) fail("refusal", "mfg-trace-unresolved");
    else if (assembly.itemKind !== "assembly") fail("error", "mfg-interface-scope-invalid");
    if (row.aOccurrenceId === row.bOccurrenceId) fail("error", "mfg-interface-scope-invalid");
    const sides = [[row.aOccurrenceId, row.aFeatureId], [row.bOccurrenceId, row.bFeatureId]] as const;
    for (const [occId, featId] of sides) {
      const occ = occById.get(occId);
      const line = occ === undefined ? undefined : lineById.get(occ.bomLineId);
      if (occ === undefined || line === undefined) { fail("refusal", "mfg-trace-unresolved"); continue; }
      if (assembly !== undefined && assembly.itemKind === "assembly"
        && !inAssemblyScope(row.assemblyItemId, line.parentItemId, children)) {
        fail("error", "mfg-interface-scope-invalid");
      }
      if (featId !== null) {
        const feat = featById.get(featId);
        if (feat === undefined) fail("refusal", "mfg-trace-unresolved");
        else if (feat.itemId !== line.componentItemId) fail("error", "mfg-interface-scope-invalid");
      }
    }
    if (row.fastenerLineId !== null && !lineById.has(row.fastenerLineId)) {
      fail("refusal", "mfg-trace-unresolved");
    }
  });
  return sortDiagnostics(out);
}
