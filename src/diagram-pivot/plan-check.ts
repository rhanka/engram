// plan-check — the plan checks of `codec-port-contract` (r4 §4).
// A plan is refused when an opId repeats, a dependency is unknown or cyclic, an
// id contradicts the shape of §5.1, or an effect contradicts its closed method.
import type { CodecDiagnostic } from "./port.js";
import { EFFECT_METHOD } from "./port-plan.js";
import { compareCodePoints } from "./order.js";
import { planInvalid, refuse } from "./check-internal.js";
import { PLAN_ID_PATTERN, IDEMPOTENCY_KEY_PATTERN } from "./port-check.js";
import type { CheckResult, PlanCheckInput } from "./port-check.js";

interface Occurrence {
  readonly id: string;
  readonly path: string;
}

function occurrencesOf(plan: PlanCheckInput): Occurrence[] {
  const occurrences: Occurrence[] = [];
  plan.operations.forEach((operation, index) => {
    occurrences.push({ id: operation.opId, path: `operations[${index}].opId` });
  });
  plan.deferred.forEach((operation, index) => {
    occurrences.push({ id: operation.opId, path: `deferred[${index}].opId` });
  });
  return occurrences.sort((left, right) => compareCodePoints(left.path, right.path));
}

function duplicateDiagnostics(occurrences: readonly Occurrence[]): CodecDiagnostic[] {
  const counts = new Map<string, number>();
  for (const occurrence of occurrences) counts.set(occurrence.id, (counts.get(occurrence.id) ?? 0) + 1);
  const diagnostics: CodecDiagnostic[] = [];
  const reported = new Set<string>();
  for (const occurrence of occurrences) {
    const count = counts.get(occurrence.id) ?? 0;
    if (count < 2 || reported.has(occurrence.id)) continue;
    reported.add(occurrence.id);
    diagnostics.push(planInvalid(occurrence.path, `opId appears ${count} times in one plan: ${occurrence.id}`));
  }
  return diagnostics;
}

interface Edge {
  readonly id: string;
  readonly path: string;
  readonly dependsOn: readonly string[];
}

function edgesOf(plan: PlanCheckInput, known: ReadonlySet<string>, diagnostics: CodecDiagnostic[]): Edge[] {
  const edges: Edge[] = [];
  const add = (edge: Edge): void => {
    edges.push(edge);
    for (const dependency of edge.dependsOn) {
      if (!known.has(dependency)) diagnostics.push(planInvalid(edge.path, `unknown dependency: ${dependency}`));
    }
  };
  plan.operations.forEach((operation, index) => {
    add({ id: operation.opId, path: `operations[${index}].dependsOn`, dependsOn: operation.dependsOn });
  });
  plan.deferred.forEach((operation, index) => {
    add({ id: operation.opId, path: `deferred[${index}].dependsOn`, dependsOn: operation.dependsOn });
  });
  return edges;
}

/** Kahn's algorithm over unique ids; every remaining id sits on a cycle. */
function cyclicIds(edges: readonly Edge[]): string[] {
  const ids = [...new Set(edges.map((edge) => edge.id))].sort(compareCodePoints);
  const pending = new Map<string, number>(ids.map((id) => [id, 0]));
  const dependants = new Map<string, string[]>(ids.map((id) => [id, []]));
  for (const edge of edges) {
    for (const dependency of new Set(edge.dependsOn)) {
      if (!pending.has(dependency) || !pending.has(edge.id)) continue;
      pending.set(edge.id, (pending.get(edge.id) ?? 0) + 1);
      dependants.get(dependency)?.push(edge.id);
    }
  }
  const ready = ids.filter((id) => pending.get(id) === 0);
  while (ready.length > 0) {
    const id = ready.shift()!;
    for (const dependant of dependants.get(id) ?? []) {
      const remaining = (pending.get(dependant) ?? 0) - 1;
      pending.set(dependant, remaining);
      if (remaining === 0) ready.push(dependant);
    }
  }
  return ids.filter((id) => (pending.get(id) ?? 0) > 0);
}

export function checkPlan(plan: PlanCheckInput): CheckResult {
  const occurrences = occurrencesOf(plan);
  const known = new Set(occurrences.map((occurrence) => occurrence.id));
  const diagnostics: CodecDiagnostic[] = [...duplicateDiagnostics(occurrences)];
  plan.operations.forEach((operation, index) => {
    if (!PLAN_ID_PATTERN.test(operation.opId)) {
      diagnostics.push(planInvalid(`operations[${index}].opId`, "opId is op1 + 26 base32 characters"));
    }
    if (!IDEMPOTENCY_KEY_PATTERN.test(operation.idempotencyKey)) {
      diagnostics.push(planInvalid(`operations[${index}].idempotencyKey`, "idempotencyKey is ik1 + 26 base32 characters"));
    }
    if (EFFECT_METHOD[operation.effect] !== operation.method) {
      diagnostics.push(planInvalid(
        `operations[${index}].method`,
        `${operation.effect} is sent as ${EFFECT_METHOD[operation.effect]}`,
      ));
    }
  });
  plan.deferred.forEach((operation, index) => {
    if (!PLAN_ID_PATTERN.test(operation.opId)) {
      diagnostics.push(planInvalid(`deferred[${index}].opId`, "opId is op1 + 26 base32 characters"));
    }
  });
  const edges = edgesOf(plan, known, diagnostics);
  const cyclic = cyclicIds(edges);
  if (cyclic.length > 0) {
    const first = edges.find((edge) => edge.id === cyclic[0]);
    diagnostics.push(planInvalid(first?.path ?? "operations[0].dependsOn", `dependency cycle: ${cyclic.join(", ")}`));
  }
  return diagnostics.length === 0 ? { status: "ok" } : refuse(diagnostics);
}
