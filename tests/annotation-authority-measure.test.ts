import { describe, expect, it } from "vitest";
import { measureAnnotationMerge } from "../src/annotation-authority/measure.js";
import { buildFromJson, buildMerge } from "../src/build.js";
import { mergeSemanticArtifacts } from "../src/skill-runtime.js";
import type { Extraction } from "../src/types.js";

function document(id: string, source_file: string, depth: number): Extraction {
  return {
    nodes: [{ id, label: "North basin", file_type: "document", source_file, depth }],
    edges: [],
    input_tokens: 0,
    output_tokens: 0,
  };
}

describe("annotation merge measurement", () => {
  const register = document("basin", "register.md", 8.2);
  const notes = document("basin", "notes.md", 7.6);

  it("reports the value each build actually kept without modifying either graph", () => {
    const finalized = buildFromJson(mergeSemanticArtifacts(register, notes));
    const built = buildMerge([register, notes]);
    for (const [graph, resolved] of [[finalized, "8.2"], [built, "7.6"]] as const) {
      const before = JSON.stringify(graph.export());
      expect(measureAnnotationMerge([register, notes], graph)).toEqual([{
        kind: "node", id: "basin", field: "depth", resolved,
        values: ["7.6", "8.2"], sourceFiles: ["notes.md", "register.md"],
      }]);
      expect(JSON.stringify(graph.export())).toBe(before);
    }
  });

  it("includes a fragment whose chunk identifier was joined by label", () => {
    const chunk = document("basin_c1", "notes.md", 7.6);
    const built = buildMerge([register, chunk]);
    expect(built.order).toBe(1);
    expect(measureAnnotationMerge([register, chunk], built)).toMatchObject([
      { field: "depth", values: ["7.6", "8.2"] },
    ]);
  });
});
