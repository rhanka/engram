import { expect, it } from "vitest";
import { updateClaimDocuments } from "../src/annotation-authority/collection.js";
import type { GraphNode } from "../src/types.js";

const node = (id: string, source_file: string, depth: number): GraphNode => ({
  id, source_file, depth, file_type: "document", label: id,
});

it("captures each fragment before deduplication and replaces only re-extracted documents", () => {
  const old = updateClaimDocuments([], [
    { nodes: [node("basin", "a.md", 30), node("basin", "unchanged.md", 45)], edges: [] },
    { nodes: [node("basin", "a.md", 35), node("basin", "gone.md", 12)], edges: [] },
  ]);
  expect(old.find(doc => doc.file === "a.md")?.nodes.map(item => item.depth)).toEqual([30, 35]);
  const updated = updateClaimDocuments(old, [{ nodes: [node("basin", "a.md", 15)], edges: [] }], {
    deleted: ["gone.md"],
  });
  expect(updated.map(doc => [doc.file, doc.nodes.map(item => item.depth)])).toEqual([
    ["a.md", [15]], ["unchanged.md", [45]],
  ]);
});
