import { afterEach } from "vitest";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { buildMerge } from "../../src/build.js";
import { toJson } from "../../src/export.js";
import { loadGraphFromData } from "../../src/graph.js";
import { assertValid } from "../../src/validate.js";
import type { Extraction, GraphEdge, GraphNode } from "../../src/types.js";

const source_file = "plan.md";
const node = (id: string, type: string, attrs = {}): GraphNode =>
  ({ id, type, label: id, file_type: "document", source_file, ...attrs });
export const edge = (source: string, relation: string, target: string): GraphEdge =>
  ({ source, target, relation, source_file, confidence: "EXTRACTED" });
const fragment: Extraction = {
  nodes: [
    node("goal-A", "Goal"), node("deliverable-A", "Deliverable", { state: "released" }),
    node("lot-1", "WorkPackage", { stage: "done", remaining_days: 50 }),
    node("lot-2", "WorkPackage", { remaining_days: 3, job_size: 5 }),
    node("lot-3", "WorkPackage", { job_size: 2 }),
    node("lot-4", "WorkPackage", { state: "running" }),
    node("lot-5", "WorkPackage", { cod: 12, job_size: 2, priority: 4 }),
    node("lot-6", "WorkPackage", { wsjf: 6, delay: 18, size: 2 }),
    node("lot-7", "WorkPackage", { wsjf: "bad", state: "queued" }),
    node("blocker-A", "Constraint"), node("blocker-B", "Constraint", { state: "resolved" }),
    node("engine-x", "Resource", { capacity: 2, engine: "x", account: "a", kind: "local" }),
    node("engine-y", "Resource"), node("engine-z", "Resource", { capacity: 0 }),
    node("engine-bad", "Resource", { capacity: -1 }),
  ],
  edges: [
    edge("lot-2", "depends_on", "lot-1"), edge("lot-3", "depends_on", "lot-2"),
    edge("lot-3", "delivers", "deliverable-A"), edge("deliverable-A", "serves_objective", "goal-A"),
    edge("lot-2", "serves_objective", "goal-A"),
    edge("blocker-A", "blocks", "lot-1"), edge("blocker-A", "blocks", "lot-5"),
    edge("blocker-B", "blocks", "lot-6"), edge("lot-4", "consumes", "engine-x"),
    edge("lot-4", "consumes", "engine-y"), edge("lot-6", "consumes", "engine-x"),
    edge("lot-6", "consumes", "engine-y"),
  ],
  input_tokens: 0, output_tokens: 0,
};
let dir: string | undefined;
export function fixture(extraEdges: GraphEdge[] = []) {
  mkdirSync(".tmp", { recursive: true });
  dir = mkdtempSync(join(process.cwd(), ".tmp", "plan-graph-"));
  const graphPath = join(dir, "graph.json");
  const extraction = { ...fragment, edges: [...fragment.edges, ...extraEdges] };
  assertValid(extraction);
  const built = buildMerge([extraction], { graphPath });
  toJson(built, new Map(), graphPath, { force: true });
  return { graphPath, graph: loadGraphFromData(JSON.parse(readFileSync(graphPath, "utf8"))) };
}

afterEach(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
  dir = undefined;
});
