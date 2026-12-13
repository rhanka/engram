import type Graph from "graphology";

const defaults = {
  workPackageDoneStages: ["done", "merged", "published", "preprod", "prod"],
  deliverableDoneStates: ["merged", "released", "done"],
  constraintDoneStates: ["resolved", "decided", "closed", "withdrawn"],
  runningState: "running",
  wsjfAttributes: { score: "wsjf", costOfDelay: "cod", jobSize: "job_size" },
};

export interface PlanOptions {
  workPackageDoneStages?: readonly string[];
  deliverableDoneStates?: readonly string[];
  constraintDoneStates?: readonly string[];
  runningState?: string;
  wsjfAttributes?: Partial<typeof defaults.wsjfAttributes>;
}

const nodeTypes = ["Goal", "Outcome", "WorkPackage", "Deliverable", "Resource", "Constraint"] as const;
type NodeType = typeof nodeTypes[number];
type PlanNode = { id: string; type: NodeType; attrs: Record<string, unknown> };
const endpoints = {
  depends_on: [["WorkPackage"], ["WorkPackage"]],
  blocks: [["Constraint", "WorkPackage"], ["WorkPackage", "Resource"]],
  consumes: [["WorkPackage"], ["Resource"]],
  serves_objective: [["WorkPackage", "Deliverable"], ["Goal", "Outcome"]],
  delivers: [["WorkPackage"], ["Deliverable"]],
} satisfies Record<string, [NodeType[], NodeType[]]>;
type Relation = keyof typeof endpoints;
export type PlanEdge = { source: string; target: string; relation: Relation };

export function compareIds(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function planModel(graph: Graph, opts: PlanOptions) {
  const nodes = new Map<string, PlanNode>();
  const incoming = new Map<string, PlanEdge[]>();
  const outgoing = new Map<string, PlanEdge[]>();
  const warnings = new Set<string>();
  const warn = (id: string, attr: string, expected: string) =>
    warnings.add(`${id}: ignored ${attr} (expected ${expected})`);
  graph.forEachNode((id, attrs) => {
    const type = nodeTypes.find(candidate => candidate === attrs.type);
    if (type) {
      nodes.set(id, { id, type, attrs });
      incoming.set(id, []);
      outgoing.set(id, []);
    } else if (attrs.type !== undefined && typeof attrs.type !== "string") {
      warn(id, "type", "string");
    }
  });
  // Engram preserves ordered assertion endpoints even in its undirected graphs.
  graph.forEachEdge((id, attrs, source, target) => {
    const from = nodes.get(source);
    const to = nodes.get(target);
    if (!from || !to) return;
    const { relation } = attrs;
    if (relation !== undefined && typeof relation !== "string") warn(id, "relation", "string");
    if (typeof relation !== "string" || !Object.hasOwn(endpoints, relation)) return;
    const [fromTypes, toTypes]: [NodeType[], NodeType[]] = endpoints[relation as Relation];
    if (!fromTypes.includes(from.type) || !toTypes.includes(to.type)) {
      warn(id, relation, "valid endpoint types");
      return;
    }
    const edge = { source, target, relation: relation as Relation };
    outgoing.get(source)!.push(edge);
    incoming.get(target)!.push(edge);
  });

  function string(node: PlanNode, attr: string): string | undefined {
    const value = node.attrs[attr];
    if (typeof value === "string") return value;
    if (value !== undefined) warn(node.id, attr, "string");
    return undefined;
  }

  function number(node: PlanNode, attr: string, minimum = -Infinity): number | undefined {
    const value = Object.hasOwn(node.attrs, attr) ? node.attrs[attr] : undefined;
    if (typeof value === "number" && Number.isFinite(value) && value >= minimum) return value;
    if (value !== undefined) {
      warn(node.id, attr, minimum === 0 ? "nonnegative finite number" : "finite number");
    }
    return undefined;
  }

  const doneValues = {
    WorkPackage: new Set(opts.workPackageDoneStages ?? defaults.workPackageDoneStages),
    Deliverable: new Set(opts.deliverableDoneStates ?? defaults.deliverableDoneStates),
    Constraint: new Set(opts.constraintDoneStates ?? defaults.constraintDoneStates),
  };

  function done(node: PlanNode): boolean {
    const { type } = node;
    if (type !== "WorkPackage" && type !== "Deliverable" && type !== "Constraint") return false;
    const value = string(node, type === "WorkPackage" ? "stage" : "state");
    return value !== undefined && doneValues[type].has(value);
  }

  const {
    score = defaults.wsjfAttributes.score,
    costOfDelay = defaults.wsjfAttributes.costOfDelay,
    jobSize = defaults.wsjfAttributes.jobSize,
  } = opts.wsjfAttributes ?? {};

  return {
    nodes,
    from: (id: string) => outgoing.get(id) ?? [],
    to: (id: string) => incoming.get(id) ?? [],
    label: (node: PlanNode) => string(node, "label") ?? node.id,
    number,
    done,
    running: (node: PlanNode) => string(node, "state") === (opts.runningState ?? defaults.runningState),
    attributes: { score, costOfDelay, jobSize },
    warn,
    warnings: () => [...warnings].sort(compareIds),
  };
}

export type PlanModel = ReturnType<typeof planModel>;
