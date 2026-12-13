import type Graph from "graphology";
import { compareIds, planModel, type PlanModel, type PlanOptions } from "./model.js";

function runningPackages(plan: PlanModel): Set<string> {
  return new Set([...plan.nodes.values()]
    .filter(node => node.type === "WorkPackage" && plan.running(node)).map(node => node.id));
}

function readyPackages(plan: PlanModel, running: Set<string>): string[] {
  return [...plan.nodes.values()].filter(node =>
    node.type === "WorkPackage" && !plan.done(node) && !running.has(node.id) &&
    plan.from(node.id).every(edge => edge.relation !== "depends_on" || plan.done(plan.nodes.get(edge.target)!)) &&
    plan.to(node.id).every(edge => edge.relation !== "blocks" || plan.done(plan.nodes.get(edge.source)!)),
  ).map(node => node.id).sort(compareIds);
}

export function readyVsIdle(graph: Graph, opts: PlanOptions = {}) {
  const plan = planModel(graph, opts);
  const running = runningPackages(plan);
  const ready = readyPackages(plan, running);
  const idle = [...plan.nodes.values()].filter(node => node.type === "Resource").map(node => {
    const capacity = plan.number(node, "capacity", 0) ?? 1;
    const used = new Set(plan.to(node.id).filter(edge => edge.relation === "consumes" && running.has(edge.source))
      .map(edge => edge.source)).size;
    const blockedBy = [...new Set(plan.to(node.id)
      .filter(edge => edge.relation === "blocks" && !plan.done(plan.nodes.get(edge.source)!))
      .map(edge => edge.source))].sort(compareIds);
    const { engine, account, kind } = node.attrs;
    const resource = { id: node.id, engine, account, kind, capacity, used, free: capacity - used };
    return blockedBy.length ? { ...resource, blocked: true as const, blockedBy, free: 0 } : resource;
  }).filter(resource => "blocked" in resource || resource.free > 0).sort((a, b) => compareIds(a.id, b.id));
  const idleIds = idle.filter(resource => resource.free > 0).map(resource => resource.id);
  const idleSet = new Set(idleIds);
  const pairs = ready.flatMap(workPackage => {
    const consumes = new Set(plan.from(workPackage).filter(edge => edge.relation === "consumes")
      .map(edge => edge.target));
    const unconstrained = consumes.size === 0;
    const resources = unconstrained ? idleIds : [...consumes].filter(id => idleSet.has(id)).sort(compareIds);
    return resources.map(resource => ({ workPackage, resource, unconstrained }));
  });
  return { ready, idle, pairs, warnings: plan.warnings() };
}

type Ranking = { id: string; score: number; derived: boolean } | { id: string; reason: "no-score" };

export function wsjfRank(graph: Graph, opts: PlanOptions = {}) {
  const plan = planModel(graph, opts);
  const ranked = readyPackages(plan, runningPackages(plan)).map((id): Ranking => {
    const node = plan.nodes.get(id)!;
    const score = plan.number(node, plan.attributes.score);
    if (score !== undefined) return { id, score, derived: false };
    const cost = plan.number(node, plan.attributes.costOfDelay);
    const size = plan.number(node, plan.attributes.jobSize);
    if (cost !== undefined && size !== undefined && size > 0) {
      const derived = cost / size;
      if (Number.isFinite(derived)) return { id, score: derived, derived: true };
      plan.warn(id, plan.attributes.score, "finite derived score");
    }
    return { id, reason: "no-score" };
  });
  ranked.sort((a, b) => {
    if ("score" in a && "score" in b) return b.score - a.score || compareIds(a.id, b.id);
    if ("score" in a) return -1;
    if ("score" in b) return 1;
    return compareIds(a.id, b.id);
  });
  return { ranked, warnings: plan.warnings() };
}
