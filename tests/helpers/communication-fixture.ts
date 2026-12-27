import { readFileSync } from "node:fs";
import type { Extraction } from "../../src/types.js";

export const draft = new URL("../../profiles/communication/0.1.0/", import.meta.url);
export const fixture = (): Extraction => JSON.parse(readFileSync(new URL("../fixtures/communication/water.json", import.meta.url), "utf8"));

export function isolatedCut(keep: "talk" | "film"): Extraction {
  const graph = fixture();
  const remove = keep === "talk" ? "film" : "talk";
  const excluded = new Set([graph.nodes.find(n => (n.attributes as { localKey: string }).localKey === remove)!.id]);
  for (const relation of ["hasStep", "hasShot"]) {
    graph.edges.filter(e => e.relation === relation && excluded.has(e.source)).forEach(e => excluded.add(e.target));
  }
  const used = (id: string, relation: string) => graph.edges.some(e => e.target === id && e.relation === relation && !excluded.has(e.source));
  graph.nodes.filter(n => (n.node_type === "DiscourseUnit" && !used(n.id, "usesUnit")) ||
    (n.label === "Recorded voice" && keep === "talk")).forEach(n => excluded.add(n.id));
  graph.nodes = graph.nodes.filter(n => !excluded.has(n.id));
  graph.edges = graph.edges.filter(e => !excluded.has(e.source) && !excluded.has(e.target));
  return graph;
}
