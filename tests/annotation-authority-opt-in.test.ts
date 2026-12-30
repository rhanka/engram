import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { captureAnnotationDocuments } from "../src/annotation-authority/collection.js";
import { buildMerge } from "../src/build.js";
import { normalizeOntologyProfile } from "../src/ontology-profile.js";
import { buildProfileExtractionPrompt } from "../src/profile-prompts.js";
import { linkEntities } from "../src/entity-linking.js";
import { compileOntologyOutputs } from "../src/ontology-output.js";
import { generateOntologyReconciliationCandidates } from "../src/ontology-reconciliation.js";
import type { OntologyPatchContext } from "../src/ontology-patch.js";
import type { RegistryRecord } from "../src/types.js";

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

it("preserves occurrence, alias and candidate queue bytes when a disabled workspace has an authority journal", async () => {
  const root = mkdtempSync(join(process.cwd(), "annotation-opt-in-outputs-"));
  try {
    const profile = normalizeOntologyProfile({
      id: "harbour", version: 1,
      node_types: { Permit: { registry: "permits", linking: {
        preset: "gazetteer-exact", partition_from: { source_frontmatter: "municipality" },
      } } },
      registries: { permits: {
        source: "permits", id_column: "id", label_column: "label", node_type: "Permit", partition_column: "municipality",
      } },
      outputs: { ontology: { occurrence_node_types: ["Permit"] } },
    }, join(root, "profile.yaml"));
    const file = join(root, "notice.md");
    writeFileSync(file, "---\nmunicipality: compton\n---\n\nLe code C-15 est applicable.\n");
    const record: RegistryRecord = { id: "P-014", label: "C-15", aliases: [], registryId: "permits",
      nodeType: "Permit", partition: "compton", sourceFile: "permits.csv", raw: {} };
    const extraction = {
      nodes: [{ id: "primary", label: "Original Permit", aliases: ["Permit"], node_type: "Permit",
        file_type: "document" as const, source_file: "permit.md" }],
      edges: [], input_tokens: 0, output_tokens: 0,
    };
    const nodes: OntologyPatchContext["nodes"] = [
      { id: "primary", label: "Original Permit", type: "Permit", status: "validated",
        registry_id: "permits", registry_partition: "compton",
        aliases: ["Permit"], normalized_terms: ["original permit", "permit"], source_refs: ["permit.md"] },
      { id: "secondary", label: "Permit", type: "Permit", status: "candidate",
        registry_id: "permits", registry_partition: "compton",
        aliases: [], normalized_terms: ["permit"], source_refs: ["copy.md"] },
    ];
    const render = async (output: string) => {
      const outputDir = join(root, output);
      const linked = await linkEntities({ root, profile, registries: { permits: [record] }, sourceFiles: [file] });
      const { occurrences } = linked;
      expect(occurrences, JSON.stringify(linked)).toMatchObject([{ registry_record_id: "P-014" }]);
      compileOntologyOutputs({ outputDir, authorityRoot: root, extraction, profile, occurrences,
        config: { enabled: true, canonical_node_types: ["Permit"], occurrence_node_types: ["Permit"] } });
      const config = { rootDir: root, stateDir: join(root, ".engram"), graphHash: "test-graph", profile, nodes,
        relations: [], evidenceRefs: new Set(["permit.md", "copy.md"]) } as OntologyPatchContext;
      const queue = generateOntologyReconciliationCandidates(config, { generatedAt: "2026-04-01T00:00:00.000Z" });
      expect(queue.candidate_count).toBe(1);
      const aliases = readFileSync(join(outputDir, "aliases.json"), "utf8");
      expect(aliases).toContain('"term": "Permit"');
      return [aliases, readFileSync(join(outputDir, "occurrences.json"), "utf8"), JSON.stringify(queue)];
    };
    const baseline = await render("baseline");
    writeFileSync(join(root, "annotation-authority.jsonl"), "disabled workspace must not read this journal\n");
    expect(await render("with-journal")).toEqual(baseline);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
