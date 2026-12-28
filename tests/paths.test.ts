import { describe, expect, it } from "vitest";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import {
  detectWorktreeStateKind,
  DEFAULT_ENGRAM_STATE_DIR,
  defaultGraphPath,
  defaultManifestPath,
  defaultTranscriptsDir,
  resolveGraphInputPath,
  resolveEngramPaths,
} from "../src/paths.js";


describe("engram path contract", () => {
  it("uses .engram as the default state root", () => {
    const root = resolve("/tmp/engram-path-contract");
    const paths = resolveEngramPaths({ root });

    expect(DEFAULT_ENGRAM_STATE_DIR).toBe(".engram");
    expect(paths.stateDir).toBe(join(root, ".engram"));
    expect(paths.graph).toBe(join(root, ".engram", "graph.json"));
    expect(paths.report).toBe(join(root, ".engram", "GRAPH_REPORT.md"));
    expect(paths.cacheDir).toBe(join(root, ".engram", "cache"));
    expect(paths.transcriptsDir).toBe(join(root, ".engram", "transcripts"));
  });

  it("groups skill/runtime scratch files under the state root", () => {
    const root = resolve("/tmp/engram-path-contract");
    const paths = resolveEngramPaths({ root });

    expect(paths.scratch.detect).toBe(join(root, ".engram", ".engram_detect.json"));
    expect(paths.scratch.runtime).toBe(join(root, ".engram", ".engram_runtime.json"));
    expect(paths.scratch.semanticNew).toBe(join(root, ".engram", ".engram_semantic_new.json"));
    expect(paths.scratch.pdfOcr).toBe(join(root, ".engram", ".engram_pdf_ocr.json"));
  });

  it("groups ontology dataprep profile artifacts under the state root", () => {
    const root = resolve("/tmp/engram-path-contract");
    const paths = resolveEngramPaths({ root });

    expect(paths.profile.dir).toBe(join(root, ".engram", "profile"));
    expect(paths.profile.projectConfig).toBe(join(root, ".engram", "profile", "project-config.normalized.json"));
    expect(paths.profile.ontologyProfile).toBe(join(root, ".engram", "profile", "ontology-profile.normalized.json"));
    expect(paths.profile.state).toBe(join(root, ".engram", "profile", "profile-state.json"));
    expect(paths.profile.registriesDir).toBe(join(root, ".engram", "profile", "registries"));
    expect(paths.profile.registryExtraction).toBe(join(root, ".engram", "profile", "registry-extraction.json"));
    expect(paths.profile.semanticDetection).toBe(join(root, ".engram", "profile", "semantic-detection.json"));
    expect(paths.profile.dataprepReport).toBe(join(root, ".engram", "profile", "dataprep-report.md"));
  });

  it("keeps the removed scratch alias out of the path contract", () => {
    const root = resolve("/tmp/engram-path-contract");
    const paths = resolveEngramPaths({ root });

    expect(paths).not.toHaveProperty("legacyRootScratch");
  });

  it("accepts a custom state root without changing callers", () => {
    const root = resolve("/tmp/engram-path-contract");
    const paths = resolveEngramPaths({ root, stateDir: "custom-graph-state" });

    expect(paths.stateDir).toBe(join(root, "custom-graph-state"));
    expect(paths.graph).toBe(join(root, "custom-graph-state", "graph.json"));
    expect(paths.scratch.detect).toBe(join(root, "custom-graph-state", ".engram_detect.json"));
  });

  it("provides default path helpers", () => {
    const root = resolve("/tmp/engram-path-contract");

    expect(defaultGraphPath(root)).toBe(join(root, ".engram", "graph.json"));
    expect(defaultManifestPath(root)).toBe(join(root, ".engram", "manifest.json"));
    expect(defaultTranscriptsDir(root)).toBe(join(root, ".engram", "transcripts"));
  });

  it("resolves the default graph and an explicit path", () => {
    const root = mkdtempSync(join(tmpdir(), "engram-path-input-"));
    try {
      mkdirSync(join(root, ".engram"));
      const graph = join(root, ".engram", "graph.json");
      writeFileSync(graph, "{}");
      expect(resolveGraphInputPath(undefined, root)).toBe(graph);
      expect(readFileSync(graph, "utf8")).toBe("{}");

      expect(resolveGraphInputPath(join(root, "custom.json"), root)).toBe(join(root, "custom.json"));
      expect(existsSync(resolveGraphInputPath(join(root, "custom.json"), root))).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("distinguishes empty and current worktrees", () => {
    const root = mkdtempSync(join(tmpdir(), "engram-worktree-kind-"));
    try {
      expect(detectWorktreeStateKind(root)).toBeNull();
      mkdirSync(join(root, ".engram"));
      expect(detectWorktreeStateKind(root)).toBe("engram");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

});
