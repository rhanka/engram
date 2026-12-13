import { expect, it } from "vitest";
import { blockedBy, readyVsIdle } from "../src/plan-graph/index.js";
import { edge, fixture } from "./helpers/plan-graph.js";

it("reports blocked resources without following their consumers", () => {
  const { graph } = fixture([
    edge("blocker-A", "blocks", "engine-x"),
    edge("blocker-A", "blocks", "engine-y"),
  ]);
  const { impacted, warnings } = blockedBy(graph, "blocker-A");
  expect(impacted).toMatchObject([
    { id: "engine-x", type: "Resource", depth: 1 },
    { id: "engine-y", type: "Resource", depth: 1 },
    { id: "lot-1" },
    { id: "lot-5" },
  ]);
  expect(warnings).toEqual([]);
});

it("reports unfinished resource blockers and restores pairing when they finish", () => {
  const { graph } = fixture([
    edge("blocker-A", "blocks", "engine-x"),
    edge("lot-5", "blocks", "engine-x"),
    edge("blocker-B", "blocks", "engine-x"),
    edge("blocker-A", "blocks", "engine-y"),
    edge("goal-A", "blocks", "engine-bad"),
  ]);
  const result = readyVsIdle(graph);
  expect(result.idle).toMatchObject([
    { id: "engine-bad", free: 1 },
    { id: "engine-x", used: 1, free: 0, blocked: true, blockedBy: ["blocker-A", "lot-5"] },
    { id: "engine-y", used: 1, free: 0, blocked: true, blockedBy: ["blocker-A"] },
  ]);
  expect(result.ready).toContain("lot-6");
  expect(result.pairs.map(pair => pair.resource)).toEqual(["engine-bad", "engine-bad"]);
  expect(result.warnings).toEqual([
    expect.stringContaining("valid endpoint types"),
    expect.stringContaining("engine-bad: ignored capacity"),
  ]);

  graph.setNodeAttribute("blocker-A", "state", "resolved");
  graph.setNodeAttribute("lot-5", "stage", "done");
  expect(readyVsIdle(graph)).toMatchObject({
    idle: [{ id: "engine-bad" }, { id: "engine-x", free: 1 }],
    pairs: expect.arrayContaining([{ workPackage: "lot-6", resource: "engine-x", unconstrained: false }]),
  });
});
