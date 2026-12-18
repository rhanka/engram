import { expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { bundle, meta, proof, signal, answer } from "./bundle.js";
import { studioDataset } from "../../studio/src/host/reader.js";

it("exports exactly the reviewed neutral assets", async () => {
  const d = studioDataset(meta, bundle, proof, () => answer);
  const snapshot = { ...meta, version: 1, scene: await d.scene(signal), graph: await d.graph(signal),
    entities: [await d.entity("a", signal), await d.entity("b", signal)], citations: await d.citations("a", signal),
    candidates: await d.queue(0, 1, signal), answer: await d.search!("Who?", signal) };
  const bytes = readFileSync("contracts/studio/fixtures/neutral.json", "utf8");
  expect(bytes).not.toMatch(/private|graph_hash|patch|signature|engram|graphify|fx|pinned/i);
  expect(snapshot).toStrictEqual(JSON.parse(bytes));
});
