import { describe, expect, it } from "vitest";
import { join, resolve } from "node:path";
import {
  DEFAULT_ENGRAM_STATE_DIR,
  NEXT_ENGRAM_STATE_DIR,
  defaultGraphPath,
  defaultManifestPath,
  defaultTranscriptsDir,
  resolveEngramPaths,
} from "../src/paths.js";

describe("engram path contract", () => {
  it("keeps .engram as the current default state root", () => {
    const root = resolve("/tmp/engram-path-contract");
    const paths = resolveEngramPaths({ root });

    expect(DEFAULT_ENGRAM_STATE_DIR).toBe(".engram");
    expect(NEXT_ENGRAM_STATE_DIR).toBe(".engram");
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
  });

  it("preserves legacy root scratch paths for the current standalone build behavior", () => {
    const root = resolve("/tmp/engram-path-contract");
    const paths = resolveEngramPaths({ root });

    expect(paths.legacyRootScratch.detect).toBe(join(root, ".engram_detect.json"));
    expect(paths.legacyRootScratch.extract).toBe(join(root, ".engram_extract.json"));
  });

  it("accepts a custom or future state root without changing callers", () => {
    const root = resolve("/tmp/engram-path-contract");
    const paths = resolveEngramPaths({ root, stateDir: NEXT_ENGRAM_STATE_DIR });

    expect(paths.stateDir).toBe(join(root, ".engram"));
    expect(paths.graph).toBe(join(root, ".engram", "graph.json"));
    expect(paths.scratch.detect).toBe(join(root, ".engram", ".engram_detect.json"));
  });

  it("provides default path helpers", () => {
    const root = resolve("/tmp/engram-path-contract");

    expect(defaultGraphPath(root)).toBe(join(root, ".engram", "graph.json"));
    expect(defaultManifestPath(root)).toBe(join(root, ".engram", "manifest.json"));
    expect(defaultTranscriptsDir(root)).toBe(join(root, ".engram", "transcripts"));
  });
});
