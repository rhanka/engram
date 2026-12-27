import { describe, expect, it } from "vitest";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import {
  ALL_KNOWN_STATE_DIRS,
  clearPathWarningsForTests,
  detectWorktreeStateKind,
  DEFAULT_ENGRAM_STATE_DIR,
  DEFAULT_GRAPHIFY_STATE_DIR,
  LEGACY_GRAPHIFY_STATE_DIR,
  NEXT_GRAPHIFY_STATE_DIR,
  defaultGraphPath,
  defaultManifestPath,
  defaultTranscriptsDir,
  graphifyCompatGraphPath,
  legacyGraphPath,
  resolveGraphInputPath,
  resolveGraphifyPaths,
  resolveWorkingFileInput,
} from "../src/paths.js";

import { requireMigratedState } from "../src/legacy-state-guard.js";
import { migrateLegacyState } from "../src/migrate-state.js";

describe("engram path contract", () => {
  it("uses .engram as the default state root", () => {
    const root = resolve("/tmp/engram-path-contract");
    const paths = resolveGraphifyPaths({ root });

    expect(DEFAULT_ENGRAM_STATE_DIR).toBe(".engram");
    expect(DEFAULT_GRAPHIFY_STATE_DIR).toBe(".graphify");
    expect(LEGACY_GRAPHIFY_STATE_DIR).toBe("graphify-out");
    expect(NEXT_GRAPHIFY_STATE_DIR).toBe(".graphify");
    expect(ALL_KNOWN_STATE_DIRS).toEqual([".engram", ".graphify", "graphify-out"]);
    expect(paths.stateDir).toBe(join(root, ".engram"));
    expect(paths.graph).toBe(join(root, ".engram", "graph.json"));
    expect(paths.report).toBe(join(root, ".engram", "GRAPH_REPORT.md"));
    expect(paths.cacheDir).toBe(join(root, ".engram", "cache"));
    expect(paths.transcriptsDir).toBe(join(root, ".engram", "transcripts"));
  });

  it("groups skill/runtime scratch files under the state root", () => {
    const root = resolve("/tmp/engram-path-contract");
    const paths = resolveGraphifyPaths({ root });

    expect(paths.scratch.detect).toBe(join(root, ".engram", ".engram_detect.json"));
    expect(paths.scratch.runtime).toBe(join(root, ".engram", ".engram_runtime.json"));
    expect(paths.scratch.semanticNew).toBe(join(root, ".engram", ".engram_semantic_new.json"));
    expect(paths.scratch.pdfOcr).toBe(join(root, ".engram", ".engram_pdf_ocr.json"));
  });

  it("groups ontology dataprep profile artifacts under the state root", () => {
    const root = resolve("/tmp/engram-path-contract");
    const paths = resolveGraphifyPaths({ root });

    expect(paths.profile.dir).toBe(join(root, ".engram", "profile"));
    expect(paths.profile.projectConfig).toBe(join(root, ".engram", "profile", "project-config.normalized.json"));
    expect(paths.profile.ontologyProfile).toBe(join(root, ".engram", "profile", "ontology-profile.normalized.json"));
    expect(paths.profile.state).toBe(join(root, ".engram", "profile", "profile-state.json"));
    expect(paths.profile.registriesDir).toBe(join(root, ".engram", "profile", "registries"));
    expect(paths.profile.registryExtraction).toBe(join(root, ".engram", "profile", "registry-extraction.json"));
    expect(paths.profile.semanticDetection).toBe(join(root, ".engram", "profile", "semantic-detection.json"));
    expect(paths.profile.dataprepReport).toBe(join(root, ".engram", "profile", "dataprep-report.md"));
  });

  it("preserves legacy root scratch paths for the current standalone build behavior", () => {
    const root = resolve("/tmp/engram-path-contract");
    const paths = resolveGraphifyPaths({ root });

    expect(paths.legacyRootScratch.detect).toBe(join(root, ".graphify_detect.json"));
    expect(paths.legacyRootScratch.extract).toBe(join(root, ".graphify_extract.json"));
  });

  it("accepts a custom state root without changing callers", () => {
    const root = resolve("/tmp/engram-path-contract");
    const paths = resolveGraphifyPaths({ root, stateDir: "custom-graph-state" });

    expect(paths.stateDir).toBe(join(root, "custom-graph-state"));
    expect(paths.graph).toBe(join(root, "custom-graph-state", "graph.json"));
    expect(paths.scratch.detect).toBe(join(root, "custom-graph-state", ".engram_detect.json"));
  });

  it("requires conversion before reading a legacy working filename", () => {
    const root = mkdtempSync(join(tmpdir(), "engram-working-file-"));
    try {
      const { stateDir, scratch } = resolveGraphifyPaths({ root });
      mkdirSync(stateDir);
      const legacy = join(stateDir, ".graphify_semantic.json");
      expect(resolveWorkingFileInput(scratch.semantic)).toBe(scratch.semantic);
      writeFileSync(legacy, "{}");
      expect(() => resolveWorkingFileInput(scratch.semantic)).toThrow(/engram migrate-state/);
      migrateLegacyState({ root, apply: true });
      expect(existsSync(scratch.semantic)).toBe(true);
      expect(resolveWorkingFileInput(scratch.semantic)).toBe(scratch.semantic);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("provides default path helpers", () => {
    const root = resolve("/tmp/engram-path-contract");

    expect(defaultGraphPath(root)).toBe(join(root, ".engram", "graph.json"));
    expect(graphifyCompatGraphPath(root)).toBe(join(root, ".graphify", "graph.json"));
    expect(legacyGraphPath(root)).toBe(join(root, "graphify-out", "graph.json"));
    expect(defaultManifestPath(root)).toBe(join(root, ".engram", "manifest.json"));
    expect(defaultTranscriptsDir(root)).toBe(join(root, ".engram", "transcripts"));
  });

  it.each([".graphify", "graphify-out"])("requires conversion of %s for implicit graph reads", (oldDir) => {
    const root = mkdtempSync(join(tmpdir(), "engram-path-fallback-"));
    try {
      mkdirSync(join(root, oldDir));
      writeFileSync(join(root, oldDir, "graph.json"), "{}");
      expect(() => resolveGraphInputPath(undefined, root)).toThrow(/engram migrate-state/);

      migrateLegacyState({ root, apply: true });
      mkdirSync(join(root, oldDir));
      writeFileSync(join(root, oldDir, "graph.json"), '{"legacy":true}');
      const graph = join(root, ".engram", "graph.json");
      expect(resolveGraphInputPath(undefined, root)).toBe(graph);
      expect(readFileSync(graph, "utf8")).toBe("{}");

      expect(resolveGraphInputPath(join(root, "custom.json"), root)).toBe(join(root, "custom.json"));
      expect(existsSync(resolveGraphInputPath(join(root, "custom.json"), root))).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("requires conversion of user state even when project state is current", () => {
    const root = mkdtempSync(join(tmpdir(), "engram-home-state-"));
    try {
      const project = join(root, "project");
      const home = join(root, "home");
      mkdirSync(join(project, ".engram"), { recursive: true });
      mkdirSync(join(home, ".graphify", "repos"), { recursive: true });
      writeFileSync(join(home, ".graphify", "repos", "seed"), "cached");
      expect(() => requireMigratedState(project, home)).toThrow(/engram migrate-state --user/);
      expect(() => requireMigratedState(home, home)).toThrow(/engram migrate-state --user/);

      migrateLegacyState({ root: project, userDirectory: home, apply: true });
      expect(() => requireMigratedState(project, home)).not.toThrow();
      expect(readFileSync(join(home, ".engram", "repos", "seed"), "utf8")).toBe("cached");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("distinguishes empty, legacy, current and pending worktrees", () => {
    const root = mkdtempSync(join(tmpdir(), "engram-worktree-kind-"));
    try {
      expect(() => clearPathWarningsForTests()).not.toThrow();
      expect(detectWorktreeStateKind(root)).toBeNull();
      mkdirSync(join(root, "graphify-out"));
      expect(() => detectWorktreeStateKind(root)).toThrow(/graphify-out.*engram migrate-state/);
      mkdirSync(join(root, ".engram"));
      expect(detectWorktreeStateKind(root)).toBe("engram");
      writeFileSync(join(root, ".engram", "config.yml"), "{}");
      writeFileSync(join(root, "graphify-out", "graph.json"), "{}");
      expect(() => resolveGraphInputPath(undefined, root)).toThrow(/graph\.json.*engram migrate-state.*move .*\.engram/i);
      writeFileSync(join(root, ".engram", "graph.json"), "{}");
      mkdirSync(join(root, ".engram-migration-pending"));
      expect(() => resolveGraphInputPath(undefined, root)).toThrow(/migration-pending/);
      expect(() => resolveGraphInputPath(join(root, ".engram", "graph.json"))).toThrow(/migration-pending/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

});
