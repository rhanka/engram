import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Extraction } from "../src/types.js";
import { loadCommunicationProfile, validateCommunicationShape } from "../src/communication/profile.js";

export const draft = new URL("../profiles/communication/0.1.0/", import.meta.url);
export const fixture = (): Extraction => JSON.parse(readFileSync(new URL("./fixtures/communication/water.json", import.meta.url), "utf8"));
const node = (graph: Extraction, key: string) => graph.nodes.find(n => (n.attributes as { localKey: string }).localKey === key)!;

describe("communication draft shape", () => {
  it("loads the pinned draft and accepts the shared example and each cut", () => {
    const state = loadCommunicationProfile(draft);
    expect(state.semantics.status).toBe("draft");
    expect(Object.keys(state.profile.node_types ?? {})).toHaveLength(13);
    expect(Object.keys(state.profile.relation_types ?? {})).toHaveLength(22);
    expect(state.profile.citation_policy).toMatchObject({ minimum_granularity: "file", require_source_file: false });

    const graph = fixture();
    expect(graph.nodes).toHaveLength(71);
    expect(validateCommunicationShape(graph, state)).toEqual([]);
    for (const [keep, remove, duration, shots] of [["talk", "film", 150_000, 0], ["film", "talk", 90_000, 14]] as const) {
      const cut = fixture();
      const excluded = new Set([node(cut, remove).id]);
      for (const relation of ["hasStep", "hasShot"]) {
        cut.edges.filter(e => e.relation === relation && excluded.has(e.source)).forEach(e => excluded.add(e.target));
      }
      const used = (id: string, relation: string) => cut.edges.some(e => e.target === id && e.relation === relation && !excluded.has(e.source));
      cut.nodes.filter(n => (n.node_type === "DiscourseUnit" && !used(n.id, "usesUnit")) ||
        (n.label === "Recorded voice" && keep === "talk")).forEach(n => excluded.add(n.id));
      cut.nodes = cut.nodes.filter(n => !excluded.has(n.id));
      cut.edges = cut.edges.filter(e => !excluded.has(e.source) && !excluded.has(e.target));
      expect(cut.nodes.filter(n => n.node_type === "Shot")).toHaveLength(shots);
      expect(cut.nodes.filter(n => n.node_type === "DeliveryStep").reduce((sum, n) =>
        sum + (n.attributes as { duration: number }).duration, 0)).toBe(duration);
      expect(validateCommunicationShape(cut, state)).toEqual([]);
    }
  });

  it("refuses a different digest or an invalid authored cardinality", () => {
    const template = readFileSync(new URL("profile.yaml", draft), "utf8");
    const semantics = readFileSync(new URL("semantics.json", draft), "utf8");
    expect(() => loadCommunicationProfile(draft, template, semantics.replace(/[0-9a-f]{64}/, "0".repeat(64))))
      .toThrow("Communication semantics pin mismatch");
    expect(() => loadCommunicationProfile(draft, template.replace("min: 1, max: 1", "min: 2, max: 1"), semantics))
      .toThrow(/cardinality/i);
  });

  it.each([
    ["wrong type", (g: Extraction) => { node(g, "m1").node_type = "Wrong"; }, /Wrong/],
    ["wrong rank", (g: Extraction) => {
      const edge = g.edges.find(e => e.relation === "addressesAudience")!;
      edge.source = node(g, "m1").id;
      edge.target = node(g, "talk").id;
    }, /rank 2 cannot target rank 4/],
    ["wrong endpoint", (g: Extraction) => { g.edges[0]!.target = "commit:outside"; }, /commit:outside/],
    ["wrong cardinality", (g: Extraction) => { g.edges = g.edges.filter(e => e.relation !== "addressesAudience"); }, /addressesAudience/],
    ["missing attribute", (g: Extraction) => { delete (node(g, "e1").attributes as Record<string, unknown>).locator; }, /locator is required/],
  ] as const)("refuses %s", (_name, mutate, expected) => {
    const graph = fixture();
    mutate(graph);
    expect(validateCommunicationShape(graph, loadCommunicationProfile(draft)).join("\n")).toMatch(expected);
  });
});
