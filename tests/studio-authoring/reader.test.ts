import { it, expect } from "vitest";
import { studioDataset } from "../../studio/src/host/reader.js";
import { citationSignatureFromProjection } from "../../src/citations.js";
import { bundle, citation, meta, signal, proof, rejects } from "./bundle.js";

it("projects scene, graph, richer entity sidecar and disambiguated evidence without source paths", async () => {
  const d = studioDataset(meta, bundle);
  expect(Object.keys(d).sort()).toEqual(["citations","display","entity","graph","id","label","modelId","queue",
    "revision","scene","version"]);
  expect(d).toMatchObject({ ...meta, version: 1 });
  expect(await d.scene(signal)).toMatchObject({ layoutId: "grid", dimensions: 2, snapshotId: "seed", multigraph: true,
    nodes: [{ id: "a", label: "Ada", type: "Person", group: "X", shape: "circle", x: 2, y: 3, start: 1, end: 5 },
      { id: "b" }] });
  expect(JSON.stringify(await d.scene(signal))).not.toMatch(/fx|fy|pinned|fixed/);
  expect(await d.graph(signal)).toMatchObject({ nodes: [{ id: "a", communityId: "0" }, { id: "b" }],
    edges: [{ id: "r", source: "a", target: "b", type: "reports", confidence: "EXTRACTED" }] });
  expect(await d.entity("a", signal)).toMatchObject({ description: "sidecar", provisional: true, type: "Person",
    evidenceIds: ["a#1", "a#2"] });
  expect(await d.citations("a", signal)).toEqual({ coverage: "complete",
    items: [{ id: "a#1", quote: "Ada" }, { id: "a#2", quote: "Second" }] });
  expect(await d.entity("unknown", signal)).toBeNull();
});
it("distinguishes unavailable, scene-only, graph-only, stale evidence and parallel edges", async () => {
  const d = studioDataset(meta, { scene: bundle.scene });
  expect(await d.graph(signal)).toBeNull();
  expect(await d.queue(0, 5, signal)).toBeNull();
  expect(await d.entity("a", signal)).toMatchObject({ id: "a", type: "Person" });
  const { links, nodes } = bundle.graph;
  const graph = { nodes, edges: [...links, { ...links[0], id: "r2" }] };
  const raw = { schema: "graphify_ontology_citations_v1", graph_signature: "old", nodes: { a: bundle.entities.a.citations } };
  const g = studioDataset(meta, { graph, citations: raw });
  expect(await g.scene(signal)).toBeNull();
  expect((await g.graph(signal))!.edges.map(e => e.id)).toEqual(["r", "r2"]);
  expect(await g.entity("a", signal)).toMatchObject({ description: "inline" });
  expect(await g.citations("a", signal)).toEqual({ coverage: "partial", items: [{ id: "a#1", quote: "Ada" }] });
  const citations = { ...raw, graph_signature: citationSignatureFromProjection({ a: [citation] }) };
  expect((await studioDataset(meta, { graph, citations }).citations("a", signal))!.items).toHaveLength(2);
  await rejects(() => studioDataset(meta, { graph, citations: { ...raw, schema: "other" } }).citations("a", signal));
});
it("keeps scene inspection available when joins or coordinates are corrupt", async () => {
  for (const mutate of [v => v.graph.nodes.push(v.graph.nodes[0]), v => v.graph.links[0].source = "missing",
    v => v.graph.links[0].target = "missing", v => v.graph.links.push(v.graph.links[0]),
    v => v.graph.nodes.push({ id: "x" }), v => v.graph.nodes = [], v => v.graph.nodes[0].id = "",
    v => v.graph.schema = "wrong", v => v.graph.links = null]) {
    const v = structuredClone(bundle);
    mutate(v);
    const d = studioDataset(meta, v);
    await rejects(() => d.graph(signal));
    expect((await d.scene(signal))!.nodes[0].id).toBe("a");
  }
  for (const key of ["x","y","fx","fy","t","t_end"]) {
    const v = structuredClone(bundle);
    v.scene.nodes[0][key] = Infinity;
    await rejects(() => studioDataset(meta, v).scene(signal));
  }
  await rejects(() => studioDataset(meta, { ...bundle, entities: { a: { id: "b" } } }).entity("a", signal));
  await rejects(() => studioDataset({ ...meta, revision: 1 as unknown as string }, bundle));
  const d = studioDataset(meta, bundle, proof);
  const stop = AbortSignal.abort();
  for (const run of [() => d.scene(stop), () => d.graph(stop), () => d.entity("a", stop),
    () => d.citations("a", stop), () => d.queue(0, 5, stop)]) await rejects(run, "cancellation");
});
it("checks each required identity and the structure of independent optional channels", async () => {
  for (const key of ["id","modelId","revision"]) await rejects(() => studioDataset({ ...meta, [key]: "" }, bundle));
  for (const nodes of [{}, [{ id: "a" }, { id: "new" }], [{ id: 1 }]])
    await rejects(() => studioDataset(meta, { ...bundle, graph: { ...bundle.graph, nodes } }).graph(signal));
  await rejects(() => studioDataset(meta, { graph: { ...bundle.graph, links: [{ ...bundle.graph.links[0], id: "" }] } }).graph(signal));
  for (const citations of [{ count: 1, citations: {} }, { count: 0, citations: [citation] }, { count: 1.2, citations: [] }])
    await rejects(() => studioDataset(meta, { ...bundle, entities: { a: { id: "a", citations } } }).citations("a", signal));
  const inline = studioDataset(meta, { graph: bundle.graph });
  expect((await inline.citations("a", signal))!.coverage).toBe("partial");
  expect((await inline.entity("a", signal))!.id).toBe("a");
  const abort = new AbortController();
  const pending = inline.citations("a", abort.signal);
  abort.abort();
  await rejects(() => pending, "cancellation");
});
it("checks joins even if a mismatched member is isolated and indexes only once", async () => {
  const scene = { nodes: [{ id: "a" }], edges: [] };
  const graph = { nodes: [{ id: "b" }], edges: [] };
  await rejects(() => studioDataset(meta, { scene, graph }).graph(signal));
  await rejects(() => studioDataset(meta, { graph: { nodes: [{ id: "" }], edges: [] } }).graph(signal));
  await rejects(() => studioDataset({ ...meta, modelId: ["foo"] as unknown as string }, {}));
  let reads = 0;
  const d = studioDataset(meta, { scene: { get nodes() { reads++; return scene.nodes; }, edges: [] } });
  expect(await d.entity("a", signal)).toEqual({ id: "a", evidenceIds: [] });
  expect(await d.entity("a", signal)).toEqual({ id: "a", evidenceIds: [] });
  expect(reads).toBe(1);
});
it("ignores stale stores even on a short inline list, preferring a verified sidecar", async () => {
  const nodes = ["c","a","b"].map(id => ({ id, citations: [{ quote: id, source_file: id }] }));
  const projection = Object.fromEntries(nodes.map(n => [n.id, n.citations]));
  const graph = { nodes, links: [] };
  const citations = { schema: "engram_ontology_citations_v1", graph_signature: citationSignatureFromProjection(projection),
    nodes: { a: { count: 1, citations: [{ quote: "raw" }] } } };
  const good = studioDataset(meta, { graph, citations });
  expect((await good.citations("a", signal))!.items[0].quote).toBe("raw");
  const richer = studioDataset(meta, { graph, citations, entities: bundle.entities });
  expect((await richer.citations("a", signal))!.items[1].quote).toBe("Second");
  const unavailable = studioDataset(meta, { scene: bundle.scene, citations });
  expect(await unavailable.citations("a", signal)).toEqual({ coverage: "partial", items: [] });
  const invalid = { id: "a", citations: { count: 1, citations: "x" } };
  await rejects(() => studioDataset(meta, { graph, entities: { a: invalid } }).citations("a", signal));
});
it("checks hydrated topology against the seed and omits unknown endpoint ids", async () => {
  const reverse = { ...bundle.graph.links[0], source: "b", target: "a" };
  for (const links of [[reverse], [], [null]]) {
    const d = studioDataset(meta, { ...bundle, graph: { ...bundle.graph, links } });
    await rejects(() => d.graph(signal));
  }
  const anonymous = { source: "a", target: "b" };
  const d = studioDataset(meta, { graph: { nodes: bundle.graph.nodes, links: [anonymous, anonymous] } });
  expect((await d.graph(signal))!.edges).toEqual([anonymous, anonymous]);
});
