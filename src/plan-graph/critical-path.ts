import type Graph from "graphology";
import { compareIds, planModel, type PlanModel, type PlanOptions } from "./model.js";

function weight(plan: PlanModel, id: string) {
  const node = plan.nodes.get(id)!;
  const label = plan.label(node);
  if (plan.done(node)) return { id, label, weight: 0, source: "done" };
  for (const source of ["remaining_days", plan.attributes.jobSize]) {
    const value = plan.number(node, source);
    if (value !== undefined) return { id, label, weight: value, source };
  }
  return { id, label, weight: 1, source: "default" };
}

function criticalScope(plan: PlanModel, goalId: string): string[] {
  const scope = new Set<string>();
  for (const edge of plan.to(goalId)) {
    if (edge.relation !== "serves_objective") continue;
    scope.add(edge.source);
    for (const delivery of plan.to(edge.source)) {
      if (delivery.relation === "delivers") scope.add(delivery.source);
    }
  }
  return [...scope].sort(compareIds);
}

export function criticalPath(graph: Graph, goalId: string, opts: PlanOptions = {}) {
  const plan = planModel(graph, opts);
  const goal = plan.nodes.get(goalId);
  if (goal?.type !== "Goal" && goal?.type !== "Outcome") {
    return { ok: false, reason: "not-a-goal", warnings: plan.warnings() } as const;
  }

  const scores = new Map<string, { total: number; previous?: string; step: ReturnType<typeof weight> }>();
  const active = new Map<string, number>();
  const dependencies = (id: string) => plan.from(id).filter(edge => edge.relation === "depends_on")
    .map(edge => edge.target).sort(compareIds);
  const frame = (id: string) => ({ id, deps: dependencies(id), next: 0 });
  // Each stack frame scores its node after all its dependencies have been scored.
  for (const seed of criticalScope(plan, goalId)) {
    if (scores.has(seed)) continue;
    const stack = [frame(seed)];
    active.set(seed, 0);
    while (stack.length) {
      const current = stack[stack.length - 1]!;
      const dependency = current.deps[current.next++];
      if (dependency !== undefined) {
        const start = active.get(dependency);
        if (start !== undefined) {
          const cycle = stack.slice(start).map(item => item.id);
          const first = cycle.indexOf([...cycle].sort(compareIds)[0]!);
          const ordered = [...cycle.slice(first), ...cycle.slice(0, first)];
          ordered.push(ordered[0]!);
          return { ok: false, reason: "cycle", cycle: ordered, warnings: plan.warnings() } as const;
        }
        if (!scores.has(dependency)) {
          active.set(dependency, stack.length);
          stack.push(frame(dependency));
        }
        continue;
      }

      let previous: string | undefined;
      let predecessorTotal = -Infinity;
      for (const dep of current.deps) {
        const { total } = scores.get(dep)!;
        if (previous === undefined || total > predecessorTotal) {
          previous = dep;
          predecessorTotal = total;
        }
      }
      const step = weight(plan, current.id);
      const total = step.weight + (previous === undefined ? 0 : predecessorTotal);
      scores.set(current.id, { step, total, previous });
      active.delete(current.id);
      stack.pop();
    }
  }

  let end: string | undefined;
  let total = 0;
  for (const id of [...scores.keys()].sort(compareIds)) {
    const candidate = scores.get(id)!;
    if (end === undefined || candidate.total > total) {
      end = id;
      total = candidate.total;
    }
  }
  const path: Array<ReturnType<typeof weight>> = [];
  for (let id = end; id !== undefined;) {
    const score = scores.get(id)!;
    path.push(score.step);
    id = score.previous;
  }
  return { ok: true, path: path.reverse(), total, warnings: plan.warnings() } as const;
}
