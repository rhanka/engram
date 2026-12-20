import { deepFreeze } from "../ontology-profile.js";
import { compare } from "./diagnostics.js";
import { inAssemblyScope } from "./interfaces.js";
import type {
  ActsOnInterfaceRow, ActsOnRow, AssemblyPlanRow, ConsumesRow, OperationRow, UsesToolRow,
} from "./plan-types.js";
import { childrenOf, type BomLineRow, type OccurrenceRow } from "./structure-rules.js";

export interface ViewInput {
  readonly rootItemId: string;
  readonly lines: readonly BomLineRow[];
  readonly occurrences: readonly OccurrenceRow[];
  readonly plans: readonly AssemblyPlanRow[];
  readonly operations: readonly OperationRow[];
  readonly actsOn?: readonly ActsOnRow[];
  readonly consumes?: readonly ConsumesRow[];
  readonly actsOnInterface?: readonly ActsOnInterfaceRow[];
  readonly usesTool?: readonly UsesToolRow[];
}
export interface ManufacturingViewStep {
  readonly operationId: string; readonly sequence: number; readonly operationKind: string;
  readonly label: string; readonly workCentreId: string | null; readonly yieldsItemId: string | null;
  readonly actsOnOccurrenceIds: readonly string[]; readonly consumesLineIds: readonly string[];
  readonly actsOnInterfaceIds: readonly string[]; readonly usesToolItemIds: readonly string[];
}
export interface ManufacturingViewPlan {
  readonly planId: string; readonly assemblyItemId: string;
  readonly steps: readonly ManufacturingViewStep[];
}
export interface ManufacturingView {
  readonly rootItemId: string;
  readonly plans: readonly ManufacturingViewPlan[];
  readonly manufacturingOnlyLineIds: readonly string[];
}
export interface DesignView {
  readonly rootItemId: string;
  readonly lineIds: readonly string[];
  readonly occurrenceIds: readonly string[];
}

const sortedIds = (ids: Iterable<string>): string[] => [...new Set(ids)].sort(compare);

/** In-scope lines: the root's own lines plus lines of nested sub-assemblies (§5.3 projection). */
function scopeLines(input: ViewInput): BomLineRow[] {
  const children = childrenOf(input.lines);
  return input.lines.filter(l => inAssemblyScope(input.rootItemId, l.parentItemId, children));
}

/**
 * §5.3 EBOM view: a computed projection over the single dataset — design-scope lines and their
 * occurrences only. Reachability walks design lines only, so a sub-assembly reachable solely
 * through a `manufacturing-only` line never leaks into the EBOM view. Zero BOM rows are copied
 * into the view (ids only) and nothing is persisted.
 */
export function projectDesignView(input: ViewInput): DesignView {
  const designLines = input.lines.filter(l => l.lineScope === "design");
  const children = childrenOf(designLines);
  const lineIds = sortedIds(
    designLines.filter(l => inAssemblyScope(input.rootItemId, l.parentItemId, children)).map(l => l.id),
  );
  const lineSet = new Set(lineIds);
  const occurrenceIds = sortedIds(input.occurrences.filter(o => lineSet.has(o.bomLineId)).map(o => o.id));
  return deepFreeze({ rootItemId: input.rootItemId, lineIds, occurrenceIds });
}

/**
 * §5.3 MBOM + routing view: the same design occurrences grouped by Operation (`actsOn`,
 * `consumes`, `actsOnInterface`, `usesTool`), manufacturing-only lines, and `yields` /
 * work-centre links — recomputed from the input rows on every call, with zero stored second
 * tree (G0 I-6). Projection assumes an already-validated dataset; it copies no row objects.
 * The control-plan portion of §5.3 (the `verifies` pairs) lives in `listControlPlan`
 * (control-plan.ts), not in this view.
 */
export function projectManufacturingView(input: ViewInput): ManufacturingView {
  const children = childrenOf(input.lines);
  const inScope = (itemId: string) => inAssemblyScope(input.rootItemId, itemId, children);
  const manufacturingOnlyLineIds = sortedIds(
    scopeLines(input).filter(l => l.lineScope === "manufacturing-only").map(l => l.id),
  );
  const targets = (edges: readonly { src: string; dst: string }[] | undefined, opId: string) =>
    sortedIds((edges ?? []).filter(e => e.src === opId).map(e => e.dst));
  const plans = input.plans.filter(p => inScope(p.assemblyItemId)).sort((a, b) => compare(a.id, b.id))
    .map(p => ({
      planId: p.id,
      assemblyItemId: p.assemblyItemId,
      steps: input.operations.filter(o => o.planId === p.id)
        .sort((a, b) => a.sequence - b.sequence || compare(a.id, b.id))
        .map(o => ({
          operationId: o.id, sequence: o.sequence, operationKind: o.operationKind, label: o.label,
          workCentreId: o.workCentreId, yieldsItemId: o.yieldsItemId,
          actsOnOccurrenceIds: targets(input.actsOn, o.id),
          consumesLineIds: targets(input.consumes, o.id),
          actsOnInterfaceIds: targets(input.actsOnInterface, o.id),
          usesToolItemIds: targets(input.usesTool, o.id),
        })),
    }));
  return deepFreeze({ rootItemId: input.rootItemId, plans, manufacturingOnlyLineIds });
}
