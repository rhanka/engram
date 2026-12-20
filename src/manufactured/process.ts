import type { ConfigurationRow } from "./configuration.js";
import { issue, sortDiagnostics, type MfgDiagnostic } from "./diagnostics.js";
import type {
  ActsOnInterfaceRow, ActsOnRow, AssemblyPlanRow, ConsumesRow, ItemKindRef, ItemRow,
  OperationRow, PrecedesRow, UsesToolRow, VerifiesRow, WorkCentreRow,
} from "./plan-types.js";
import { cmpRational, parseDecimal, RATIONAL_ZERO, type Rational } from "./units.js";

export type { AssemblyPlanRow, ItemRow, OperationRow, PrecedesRow, WorkCentreRow } from "./plan-types.js";

/**
 * §3.3 AssemblyPlan: `assemblyItemId` must reference an assembly Item, `configurationId` (when
 * set) must resolve with a matching `rootItemId`, the (assemblyItemId, label) pair is unique,
 * and at least one Operation must reference the plan (mfg-plan-invalid; §2 item 5 assigns this
 * rule to process.ts). Unresolvable refs refuse (mfg-trace-unresolved).
 */
export function checkPlans(
  plans: readonly AssemblyPlanRow[],
  operations: readonly OperationRow[],
  items: readonly ItemRow[],
  configurations: readonly ConfigurationRow[] = [],
): MfgDiagnostic[] {
  const itemById = new Map(items.map(i => [i.id, i]));
  const configById = new Map(configurations.map(c => [c.id, c]));
  const opPlanIds = new Set(operations.map(o => o.planId));
  const seen = new Set<string>();
  const out: MfgDiagnostic[] = [];
  plans.forEach((p, i) => {
    const ref = `AssemblyPlan[${i}]`;
    const key = JSON.stringify([p.assemblyItemId, p.label]);
    if (seen.has(key)) out.push(issue("error", "mfg-identity-duplicate", "nodes", ref));
    else seen.add(key);
    let invalid = false;
    const item = itemById.get(p.assemblyItemId);
    if (item === undefined) out.push(issue("refusal", "mfg-trace-unresolved", "nodes", ref));
    else if (item.itemKind !== "assembly") invalid = true;
    if (p.configurationId !== null) {
      const config = configById.get(p.configurationId);
      if (config === undefined) out.push(issue("refusal", "mfg-trace-unresolved", "nodes", ref));
      else if (config.rootItemId !== p.assemblyItemId) invalid = true;
    }
    if (!opPlanIds.has(p.id)) invalid = true;
    if (invalid) out.push(issue("error", "mfg-plan-invalid", "nodes", ref));
  });
  return sortDiagnostics(out);
}

/** Shared L4/L5 predicate: parse and validate an Operation's operators and optional durationMinutes (§3.3). */
export function validateOperationEffort(o: Pick<OperationRow, "operators" | "durationMinutes">): {
  readonly operatorsValid: boolean;
  readonly duration: Rational | null;
  readonly durationStatus: "missing" | "invalid-decimal" | "negative" | "ok";
} {
  const operatorsValid = Number.isInteger(o.operators) && o.operators >= 1;
  if (o.durationMinutes === null) return { operatorsValid, duration: null, durationStatus: "missing" };
  const duration = parseDecimal(o.durationMinutes);
  if (duration === null) return { operatorsValid, duration: null, durationStatus: "invalid-decimal" };
  return { operatorsValid, duration, durationStatus: cmpRational(duration, RATIONAL_ZERO) < 0 ? "negative" : "ok" };
}

/**
 * §3.3 Operation: `planId` must resolve, `sequence >= 1` defines the total order, the
 * (planId, sequence) pair is unique, `operators >= 1`, `durationMinutes >= 0` as an exact
 * decimal, and `workCentreId` / `yieldsItemId` must resolve when set.
 */
export function checkOperations(
  operations: readonly OperationRow[],
  plans: readonly AssemblyPlanRow[],
  workCentres: readonly WorkCentreRow[] = [],
  items: readonly ItemKindRef[] = [],
): MfgDiagnostic[] {
  const planIds = new Set(plans.map(p => p.id));
  const wcIds = new Set(workCentres.map(w => w.id));
  const itemIds = new Set(items.map(i => i.id));
  const seen = new Set<string>();
  const out: MfgDiagnostic[] = [];
  operations.forEach((o, i) => {
    const ref = `Operation[${i}]`;
    if (!planIds.has(o.planId)) out.push(issue("refusal", "mfg-trace-unresolved", "nodes", ref));
    const key = JSON.stringify([o.planId, o.sequence]);
    if (seen.has(key)) out.push(issue("error", "mfg-identity-duplicate", "nodes", ref));
    else seen.add(key);
    const effort = validateOperationEffort(o);
    let range = !Number.isInteger(o.sequence) || o.sequence < 1 || !effort.operatorsValid;
    if (effort.durationStatus === "invalid-decimal") out.push(issue("refusal", "mfg-decimal-invalid", "nodes", ref));
    else if (effort.durationStatus === "negative") range = true;
    if (range) out.push(issue("error", "mfg-range-invalid", "nodes", ref));
    if (o.workCentreId !== null && !wcIds.has(o.workCentreId)) {
      out.push(issue("refusal", "mfg-trace-unresolved", "nodes", ref));
    }
    if (o.yieldsItemId !== null && !itemIds.has(o.yieldsItemId)) {
      out.push(issue("refusal", "mfg-trace-unresolved", "nodes", ref));
    }
  });
  return sortDiagnostics(out);
}

/**
 * §3.4 relation 42 (precedes): both operations share the same plan and
 * `src.sequence < dst.sequence` (mfg-precedence-order-conflict). A strictly increasing
 * sequence on every edge forbids cycles outright, so no separate cycle walk is needed.
 */
export function checkPrecedence(
  precedes: readonly PrecedesRow[],
  operations: readonly OperationRow[],
): MfgDiagnostic[] {
  const byId = new Map(operations.map(o => [o.id, o]));
  const out: MfgDiagnostic[] = [];
  precedes.forEach((e, i) => {
    const ref = `precedes[${i}]`;
    const src = byId.get(e.src);
    const dst = byId.get(e.dst);
    if (src === undefined || dst === undefined) {
      out.push(issue("refusal", "mfg-trace-unresolved", "edges", ref));
      return;
    }
    if (src.planId !== dst.planId || !(src.sequence < dst.sequence)) {
      out.push(issue("error", "mfg-precedence-order-conflict", "edges", ref));
    }
  });
  return sortDiagnostics(out);
}

/**
 * §3.4 relations 42-47: every join-table relation declares `key: [src, dst]`, so a duplicate
 * (src, dst) edge is refused with mfg-identity-duplicate (§8.3). Endpoint resolution is left
 * to the per-relation checks.
 */
export function checkJoinDuplicates(edges: {
  readonly precedes?: readonly PrecedesRow[];
  readonly actsOn?: readonly ActsOnRow[];
  readonly consumes?: readonly ConsumesRow[];
  readonly actsOnInterface?: readonly ActsOnInterfaceRow[];
  readonly usesTool?: readonly UsesToolRow[];
  readonly verifies?: readonly VerifiesRow[];
}): MfgDiagnostic[] {
  const out: MfgDiagnostic[] = [];
  for (const [name, rows] of Object.entries(edges)) {
    const seen = new Set<string>();
    (rows ?? []).forEach((e, i) => {
      const key = JSON.stringify([e.src, e.dst]);
      if (seen.has(key)) out.push(issue("error", "mfg-identity-duplicate", "edges", `${name}[${i}]`));
      else seen.add(key);
    });
  }
  return sortDiagnostics(out);
}
