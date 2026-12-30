import { describe, expect, it, vi } from "vitest";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";

import { build, buildFromJson, buildMerge } from "../src/build.js";
import { citationToCitedSourceRef, validateCitedSourceRef } from "../src/cited-source-refs.js";
import { buildRegistryIndex, resolveEntityCandidate } from "../src/entity-linking.js";
import { toJson } from "../src/export.js";
import { normalizeOntologyProfile } from "../src/ontology-profile.js";
import { resolveEngramPaths } from "../src/paths.js";
import { normalizeProjectConfig } from "../src/project-config.js";
import { loadProfileRegistries, registryRecordsToExtraction } from "../src/profile-registry.js";
import { validateProfileExtraction } from "../src/profile-validate.js";
import type { Extraction } from "../src/types.js";

const registryPath = resolve("tests/fixtures/registry-evidence/parts.csv");
const sourceFile = "pump-guide.pdf";

function profile() {
  const normalized = normalizeOntologyProfile({
    id: "pump-guide",
    version: 1,
    node_types: { Part: { registry: "parts", linking: { preset: "gazetteer-exact" } } },
    relation_types: {},
    registries: {
      parts: {
        source: "parts",
        id_column: "id",
        label_column: "label",
        alias_columns: ["aliases"],
        node_type: "Part",
      },
    },
    citation_policy: { minimum_granularity: "page", require_source_file: true },
    evidence_policy: { require_evidence_refs: true, min_refs: 1 },
  }, join(resolve("tests/fixtures/registry-evidence"), "profile.yaml"));
  return {
    ...normalized,
    registries: {
      parts: { ...normalized.registries.parts!, bound_source_path: registryPath },
    },
  };
}

function documentaryExtraction(): Extraction {
  return {
    nodes: [
      {
        id: "pump",
        label: "Pump",
        file_type: "document",
        source_file: sourceFile,
        citations: [{ source_file: sourceFile, page: 2, section: "Intake" }],
        evidence_refs: ["ev-1"],
      },
      { id: "valve", label: "Valve", file_type: "document", source_file: sourceFile },
    ],
    edges: [{
      source: "pump",
      target: "valve",
      relation: "feeds",
      confidence: "EXTRACTED",
      source_file: sourceFile,
      evidence_refs: ["ev-1", "ev-2"],
    }],
    evidence: [
      { id: "ev-1", source_file: sourceFile, page: 2, section: "Intake", quote: "The pump feeds the valve." },
      { id: "ev-2", citations: [{ source_file: "pump-diagram.png", page: "01", figure_id: "flow" }] },
      { id: "unused", source_file: sourceFile, page: 3, quote: "An unrelated note." },
    ],
    input_tokens: 0,
    output_tokens: 0,
  };
}

describe("registry and citation regressions", () => {
  it("loads homonymous records as distinct nodes and resolves each semicolon-separated alias", () => {
    const normalized = profile();
    const registries = loadProfileRegistries(normalized);
    const nodes = registryRecordsToExtraction(registries, normalized).nodes;
    expect(nodes.map(node => node.registry_record_id)).toEqual(["P-1", "P-2"]);
    expect(nodes[0]?.aliases).toEqual(["Inlet valve", "Feed valve"]);

    const normalize = (value: string) => value.toLowerCase();
    const index = buildRegistryIndex("parts", null, "test", normalize, registries.parts!);
    const candidate = { node_type: "Part", detector: "lexicon", source_file: sourceFile, page: 2 } as const;
    expect(resolveEntityCandidate({ ...candidate, raw_span: "Intake valve", offsets: { start: 0, end: 12 } }, index, normalize, "exact"))
      .toMatchObject({ resolution: "ambiguous", candidateIds: ["P-1", "P-2"] });
    expect(resolveEntityCandidate({ ...candidate, raw_span: "Feed valve", offsets: { start: 0, end: 10 } }, index, normalize, "exact"))
      .toMatchObject({ resolution: "linked", registryRecordId: "P-1" });
  });

  it("accepts a registry-attested node under an evidence policy and still checks documentary nodes", () => {
    const normalized = profile();
    const registryExtraction: Extraction = {
      nodes: [{
        id: "registry_parts_P_1",
        label: "Intake valve",
        file_type: "document",
        source_file: registryPath,
        node_type: "Part",
        registry_id: "parts",
        registry_record_id: "P-1",
      }],
      edges: [],
      input_tokens: 0,
      output_tokens: 0,
    };
    const context = { profile: normalized, registryExtraction };
    expect(validateProfileExtraction(registryExtraction, context).valid).toBe(true);

    const [node] = registryExtraction.nodes;
    const documentary = { ...node!, registry_id: undefined, registry_record_id: undefined };
    expect(validateProfileExtraction({ ...registryExtraction, nodes: [documentary] }, context).issues)
      .toContainEqual(expect.objectContaining({ code: "missing_evidence_ref" }));
    const unknown = { ...node!, registry_record_id: "missing" };
    expect(validateProfileExtraction({ ...registryExtraction, nodes: [unknown] }, context).issues)
      .toContainEqual(expect.objectContaining({ code: "unknown_registry_record_ref" }));
  });

  it("writes referenced citations and quotes on nodes and edges in graph.json", () => {
    const dir = mkdtempSync(resolve("tests/fixtures/registry-evidence/.graph-"));
    const graphPath = join(dir, "graph.json");
    try {
      const extraction = documentaryExtraction();
      const expected = { source_file: sourceFile, page: 2, section: "Intake", quote: "The pump feeds the valve." };
      const graph = buildFromJson(extraction);
      toJson(graph, new Map(), graphPath);
      const serialized = JSON.parse(readFileSync(graphPath, "utf8"));
      expect(serialized.nodes).toContainEqual(expect.objectContaining({ id: "pump", citations: [expected] }));
      expect(serialized.links[0].citations).toHaveLength(2);
      expect(serialized.links[0].citations).toEqual(expect.arrayContaining([
        { source_file: "pump-diagram.png", page: 1, figure_id: "flow" },
        expected,
      ]));
      expect(extraction.nodes[0]?.citations?.[0]?.quote).toBeUndefined();
      expect(build([extraction]).getNodeAttribute("pump", "citations")).toEqual([expected]);
      expect(buildMerge([extraction], { graphPath: join(dir, "missing.json") })
        .getNodeAttribute("pump", "citations")).toEqual([expected]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("uses the environment state directory as a fallback to explicit paths and config", () => {
    vi.stubEnv("ENGRAM_STATE_DIR", "custom-state");
    try {
      const root = resolve("tests/fixtures/registry-evidence");
      const configPath = join(root, "engram.yaml");
      const config = { profile: { path: "profile.yaml" }, inputs: { corpus: ["."] } };
      expect(resolveEngramPaths({ root }).stateDir).toBe(join(root, "custom-state"));
      expect(resolveEngramPaths({ root, stateDir: "explicit" }).stateDir).toBe(join(root, "explicit"));
      expect(normalizeProjectConfig(config, configPath).outputs.state_dir).toBe(join(root, "custom-state"));
      expect(normalizeProjectConfig({ ...config, outputs: { state_dir: "configured" } }, configPath).outputs.state_dir)
        .toBe(join(root, "configured"));
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("normalizes a standalone image to page one and validates PDF page numbers", () => {
    const image = { source_file: "pump.PNG", sourceUrl: "https://example.test/pump.PNG", quote: "Intake" };
    const pdf = { ...image, source_file: sourceFile, sourceUrl: "https://example.test/pump.pdf" };
    expect(citationToCitedSourceRef(image).page).toBe(1);
    expect(citationToCitedSourceRef({ ...pdf, page: "02" }).page).toBe(2);
    expect(citationToCitedSourceRef({ ...pdf, page: "2oops" }).page).toBeUndefined();
    expect(validateCitedSourceRef(citationToCitedSourceRef({ ...image, page: 2 })).ok).toBe(false);
    expect(validateCitedSourceRef(citationToCitedSourceRef({ ...pdf, page: 2 })).ok).toBe(true);

    const extraction = documentaryExtraction();
    extraction.nodes[0]!.node_type = "Part";
    extraction.nodes[0]!.citations = [{ ...image, page: 2 }];
    extraction.edges = [];
    expect(validateProfileExtraction(extraction, { profile: profile() }).issues)
      .toContainEqual(expect.objectContaining({ code: "invalid_citation_page" }));
  });
});
