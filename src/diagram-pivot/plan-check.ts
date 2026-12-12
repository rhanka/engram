// plan-check — the plan checks of `codec-port-contract` (r4 §4).
// A plan is refused when an opId repeats, a dependency is unknown or does not
// resolve, an id contradicts the shape of §5.1, an effect or a method leaves its
// closed vocabulary, or an effect contradicts the method it must travel as.
import type { CodecDiagnostic } from "./port.js";
import { EFFECTS, EFFECT_METHOD, HTTP_METHODS } from "./port-plan.js";
import { compareCodePoints } from "./order.js";
import { planInvalid, refuse } from "./check-internal.js";
import { PLAN_ID_PATTERN, IDEMPOTENCY_KEY_PATTERN } from "./port-check.js";
import type { CheckResult, PlanCheckInput } from "./port-check.js";

interface Occurrence {
  readonly id: string;
  readonly path: string;
}

interface Edge {
  readonly id: string;
  readonly path: string;
  readonly dependsOn: readonly string[];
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

/** The ids on a cycle: each reaches itself through at least one edge. A
 * dependant of a cycle is not on it, so it is never named as a cycle member. */
function cyclicIds(edges: readonly Edge[]): string[] {
  const next = new Map<string, readonly string[]>();
  for (const edge of edges) next.set(edge.id, [...new Set([...(next.get(edge.id) ?? []), ...edge.dependsOn])]);
  const reachesItself = (id: string): boolean => {
    const seen = new Set<string>();
    const stack = [...(next.get(id) ?? [])];
    while (stack.length > 0) {
      const node = stack.pop()!;
      if (node === id) return true;
      if (seen.has(node)) continue;
      seen.add(node);
      stack.push(...(next.get(node) ?? []));
    }
    return false;
  };
  return [...next.keys()].filter(reachesItself).sort(compareCodePoints);
}

export function checkPlan(plan: PlanCheckInput): CheckResult {
  const occurrences = occurrencesOf(plan);
  const known = new Set(occurrences.map((occurrence) => occurrence.id));
  const diagnostics: CodecDiagnostic[] = [...duplicateDiagnostics(occurrences)];
  plan.operations.forEach((operation, index) => {
    const at = `operations[${index}]`;
    if (!PLAN_ID_PATTERN.test(operation.opId)) {
      diagnostics.push(planInvalid(`${at}.opId`, "opId is op1 + 26 base32 characters"));
    }
    if (!IDEMPOTENCY_KEY_PATTERN.test(operation.idempotencyKey)) {
      diagnostics.push(planInvalid(`${at}.idempotencyKey`, "idempotencyKey is ik1 + 26 base32 characters"));
    }
    const effect = (EFFECTS as readonly unknown[]).includes(operation.effect);
    const method = (HTTP_METHODS as readonly unknown[]).includes(operation.method);
    if (!effect) diagnostics.push(planInvalid(`${at}.effect`, "effect is read, create, update or delete"));
    if (!method) diagnostics.push(planInvalid(`${at}.method`, "method is GET, POST, PATCH or DELETE"));
    if (effect && method && EFFECT_METHOD[operation.effect] !== operation.method) {
      diagnostics.push(planInvalid(`${at}.method`, `${operation.effect} is sent as ${EFFECT_METHOD[operation.effect]}`));
    }
  });
  plan.deferred.forEach((operation, index) => {
    const at = `deferred[${index}]`;
    if (!PLAN_ID_PATTERN.test(operation.opId)) {
      diagnostics.push(planInvalid(`${at}.opId`, "opId is op1 + 26 base32 characters"));
    }
    if (!(EFFECTS as readonly unknown[]).includes(operation.effect)) {
      diagnostics.push(planInvalid(`${at}.effect`, "effect is read, create, update or delete"));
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
