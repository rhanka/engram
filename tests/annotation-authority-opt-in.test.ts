import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { captureAnnotationDocuments } from "../src/annotation-authority/collection.js";
import { buildMerge } from "../src/build.js";
import { normalizeOntologyProfile } from "../src/ontology-profile.js";
import { buildProfileExtractionPrompt } from "../src/profile-prompts.js";

it("preserves graph bytes and omits claim files and prompt fields for projects without the block", () => {
  const root = mkdtempSync(join(process.cwd(), "annotation-opt-in-test-"));
  try {
    const authored = { id: "harbour", version: "1.0.0", node_types: { Permit: {} } };
    writeFileSync(join(root, "engram.yaml"), "profile:\n  path: profile.json\ninputs:\n  corpus: [.]\n");
    writeFileSync(join(root, "profile.json"), JSON.stringify(authored));
    const profile = normalizeOntologyProfile(authored);
    const extraction = {
      nodes: [{ id: "permit", label: "Permit", file_type: "document" as const, source_file: "permit.md" }],
      edges: [], input_tokens: 0, output_tokens: 0,
    };
    const before = JSON.stringify(buildMerge([extraction]).export());
    const stateDir = join(root, ".engram");
    captureAnnotationDocuments(root, stateDir, [extraction]);
    expect(existsSync(stateDir)).toBe(false);
    expect(JSON.stringify(buildMerge([extraction]).export())).toBe(before);
    expect(buildProfileExtractionPrompt({ profile })).not.toContain("## Annotation claims");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
