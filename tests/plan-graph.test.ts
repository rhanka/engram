import { describe, expect, it } from "vitest";
import { edge, fixture } from "./helpers/plan-graph.js";

describe("plan graph queries", () => {
  it("follows forward blocks and reverse dependencies through three levels", async () => {
    const { graph } = fixture();
    const { blockedBy } = await import("../src/plan-graph/index.js");
    const result = blockedBy(graph, "blocker-A", { workPackageDoneStages: [] });
    expect(result.impacted?.map(({ id, depth }) => [id, depth])).toEqual([
      ["lot-1", 1], ["lot-2", 2], ["lot-3", 3], ["lot-5", 1],
    ]);
    expect(result.impacted?.find(({ id }) => id === "lot-3")?.via).toEqual([
      { source: "blocker-A", target: "lot-1", relation: "blocks" },
      { source: "lot-2", target: "lot-1", relation: "depends_on" },
      { source: "lot-3", target: "lot-2", relation: "depends_on" },
    ]);
    expect(blockedBy(graph, "lot-1")).toMatchObject({ impacted: [], reason: "resolved" });
    expect(blockedBy(graph, "absent")).toMatchObject({ ok: false, reason: "unknown-node" });
  });

  it("reports a done intermediate and stops traversal there", async () => {
    const { graph } = fixture();
    const { blockedBy } = await import("../src/plan-graph/index.js");
    expect(blockedBy(graph, "blocker-A").impacted).toMatchObject([
      { id: "lot-1", depth: 1, done: true }, { id: "lot-5", depth: 1 },
    ]);
    graph.setNodeAttribute("lot-1", "stage", "queued");
    expect(blockedBy(graph, "blocker-A").impacted).toContainEqual(
      expect.objectContaining({ id: "lot-2", depth: 2 }),
    );
  });

  it("finds the critical path through a delivered objective and zeroes done work", async () => {
    const { graph } = fixture();
    const { criticalPath } = await import("../src/plan-graph/index.js");
    expect(criticalPath(graph, "goal-A")).toMatchObject({
      total: 5,
      path: [
        { id: "lot-1", weight: 0, source: "done" },
        { id: "lot-2", weight: 3, source: "remaining_days" },
        { id: "lot-3", weight: 2, source: "job_size" },
      ],
    });
    expect(criticalPath(graph, "lot-1")).toMatchObject({ ok: false, reason: "not-a-goal" });
  });

  it("chooses one dependency branch and ignores cycles outside the objective", async () => {
    const { graph } = fixture([
      edge("lot-3", "depends_on", "lot-6"), edge("lot-4", "depends_on", "lot-4"),
    ]);
    graph.setNodeAttribute("lot-6", "remaining_days", 8);
    graph.setNodeAttribute("lot-3", "remaining_days", null);
    const before = graph.export();
    const { criticalPath } = await import("../src/plan-graph/index.js");
    expect(criticalPath(graph, "goal-A")).toMatchObject({
      total: 10,
      path: [{ id: "lot-6", weight: 8 }, { id: "lot-3", weight: 2 }],
      warnings: [expect.stringContaining("lot-3")],
    });
    expect(graph.export()).toEqual(before);
  });

  it("refuses a dependency cycle in scope", async () => {
    const { graph } = fixture([edge("lot-1", "depends_on", "lot-3")]);
    const { criticalPath } = await import("../src/plan-graph/index.js");
    expect(criticalPath(graph, "goal-A")).toMatchObject({
      ok: false, reason: "cycle", cycle: ["lot-1", "lot-3", "lot-2", "lot-1"],
    });
  });

  it("accounts for capacity and pairs constrained and unconstrained ready work", async () => {
    const { graph } = fixture();
    const { readyVsIdle } = await import("../src/plan-graph/index.js");
    expect(readyVsIdle(graph)).toEqual({
      ready: ["lot-2", "lot-6", "lot-7"],
      idle: [
        { id: "engine-bad", capacity: 1, used: 0, free: 1 },
        { id: "engine-x", capacity: 2, used: 1, free: 1, engine: "x", account: "a", kind: "local" },
      ],
      pairs: [
        { workPackage: "lot-2", resource: "engine-bad", unconstrained: true },
        { workPackage: "lot-2", resource: "engine-x", unconstrained: true },
        { workPackage: "lot-6", resource: "engine-x", unconstrained: false },
        { workPackage: "lot-7", resource: "engine-bad", unconstrained: true },
        { workPackage: "lot-7", resource: "engine-x", unconstrained: true },
      ],
      warnings: [expect.stringContaining("engine-bad")],
    });
  });

  it("ranks ties by ID, derives scores, and uses configured names and predicates", async () => {
    const { graph } = fixture();
    const { wsjfRank, criticalPath } = await import("../src/plan-graph/index.js");
    expect(wsjfRank(graph, { constraintDoneStates: [] })).toMatchObject({
      ranked: [{ id: "lot-2", reason: "no-score" }, { id: "lot-7", reason: "no-score" }],
    });
    graph.setNodeAttribute("blocker-A", "state", "closed");
    expect(wsjfRank(graph)).toMatchObject({
      ranked: [{ id: "lot-5", score: 6, derived: true }, { id: "lot-6", score: 6 },
        { id: "lot-2", reason: "no-score" }, { id: "lot-7", reason: "no-score" }],
      warnings: [expect.stringContaining("lot-7")],
    });
    const opts = { wsjfAttributes: { score: "priority", costOfDelay: "delay", jobSize: "size" } };
    expect(wsjfRank(graph, opts).ranked.slice(0, 2)).toMatchObject([
      { id: "lot-6", score: 9, derived: true }, { id: "lot-5", score: 4 },
    ]);
    expect(criticalPath(graph, "goal-A", opts)).toMatchObject({ total: 4 });
    expect(wsjfRank(graph, { runningState: "queued" }).ranked.map(row => row.id)).not.toContain("lot-7");
  });
});
