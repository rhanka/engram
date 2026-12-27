import { migrateLegacyState } from "../src/migrate-state.js";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import {
  makeDetectionPortable,
  makeExtractionPortable,
  scanPortableGraphifyArtifacts,
} from "../src/portable-artifacts.js";
import type { DetectionResult, Extraction } from "../src/types.js";

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

function tempProject(): string {
  const dir = mkdtempSync(join(tmpdir(), "graphify-portable-"));
  tempDirs.push(dir);
  return dir;
}

describe("portable graphify artifacts", () => {
  it("normalizes extraction source files to repo-relative paths", () => {
    const root = tempProject();
    const extraction: Extraction = {
      nodes: [
        { id: "a", label: "A", file_type: "code", source_file: join(root, "src", "a.ts") },
      ],
      edges: [
        {
          source: "a",
          target: "b",
          relation: "uses",
          confidence: "EXTRACTED",
          source_file: join(root, "src", "a.ts"),
        },
      ],
      hyperedges: [
        {
          id: "h",
          label: "H",
          nodes: ["a", "b"],
          relation: "groups",
          confidence: "INFERRED",
          source_file: join(root, "docs", "h.md"),
        },
      ],
      input_tokens: 0,
      output_tokens: 0,
    };

    const portable = makeExtractionPortable(extraction, root);

    expect(portable.nodes[0]?.source_file).toBe("src/a.ts");
    expect(portable.edges[0]?.source_file).toBe("src/a.ts");
    expect(portable.hyperedges?.[0]?.source_file).toBe("docs/h.md");
    expect(JSON.stringify(portable)).not.toContain(root);
  });

  it("normalizes relative Windows-style source_file separators", () => {
    const root = tempProject();
    const extraction: Extraction = {
      nodes: [
        { id: "a", label: "A", file_type: "code", source_file: "src\\nested\\a.ts" },
      ],
      edges: [
        {
          source: "a",
          target: "b",
          relation: "uses",
          confidence: "EXTRACTED",
          source_file: "src\\nested\\a.ts",
        },
      ],
      hyperedges: [],
      input_tokens: 0,
      output_tokens: 0,
    };

    const portable = makeExtractionPortable(extraction, root);

    expect(portable.nodes[0]?.source_file).toBe("src/nested/a.ts");
    expect(portable.edges[0]?.source_file).toBe("src/nested/a.ts");
  });

  it("normalizes detection file lists to repo-relative paths", () => {
    const root = tempProject();
    const detection: DetectionResult = {
      files: {
        code: [join(root, "src", "a.ts")],
        documents: [join(root, "docs", "readme.md")],
      },
      total_files: 2,
      total_words: 10,
      needs_graph: true,
      warning: null,
      skipped_sensitive: [join(root, ".env")],
      engramignore_patterns: 2,
      scope: {
        requested_mode: "auto",
        resolved_mode: "committed",
        source: "cli",
        root,
        git_root: root,
        head: "abc123",
        candidate_count: 2,
        included_count: 2,
        excluded_untracked_count: 0,
        excluded_ignored_count: 0,
        excluded_sensitive_count: 0,
        missing_committed_count: 0,
        warnings: [],
        recommendation: null,
      },
    };

    const portable = makeDetectionPortable(detection, root);

    expect(portable.files.code).toEqual(["src/a.ts"]);
    expect(portable.files.documents).toEqual(["docs/readme.md"]);
    expect(portable.skipped_sensitive).toEqual([".env"]);
    expect(portable.scope?.root).toBe(".");
    expect(portable.scope?.git_root).toBe(".");
    expect(portable).toHaveProperty("engramignore_patterns", 2);
    expect(portable).not.toHaveProperty("graphifyignore_patterns");
    expect(JSON.stringify(portable)).not.toContain(root);
  });

  it.each([{}, { engramignore_patterns: 3 }])("refuses detection with the legacy key alongside %j", (currentCount) => {
    const root = tempProject();
    const detection = {
      files: {},
      total_files: 0,
      total_words: 0,
      needs_graph: false,
      warning: null,
      skipped_sensitive: [],
      graphifyignore_patterns: 3,
      ...currentCount,
    };
    expect(() => makeDetectionPortable(detection, root)).toThrow(/graphifyignore_patterns.*engram migrate-state.*--apply/);
  });

  it("fails when commit-safe artifacts contain absolute paths", () => {
    const root = tempProject();
    const graphifyDir = join(root, ".engram");
    mkdirSync(graphifyDir, { recursive: true });
    writeFileSync(
      join(graphifyDir, "graph.json"),
      JSON.stringify({
        nodes: [{ id: "a", label: "A", source_file: join(root, "src", "a.ts") }],
        links: [],
      }, null, 2),
      "utf-8",
    );

    const result = scanPortableGraphifyArtifacts(graphifyDir);

    expect(result.ok).toBe(false);
    expect(result.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ path: "graph.json", kind: "absolute_path" }),
      ]),
    );
  });

  it("fails when commit-safe JSON artifacts contain absolute path keys", () => {
    const root = tempProject();
    const graphifyDir = join(root, ".engram");
    mkdirSync(graphifyDir, { recursive: true });
    writeFileSync(
      join(graphifyDir, "manifest.json"),
      JSON.stringify({ [join(root, "src", "a.ts")]: { mtime: 1, hash: "abc" } }, null, 2),
      "utf-8",
    );

    const result = scanPortableGraphifyArtifacts(graphifyDir);

    expect(result.ok).toBe(false);
    expect(result.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ path: "manifest.json", jsonPath: "$.<key>", kind: "absolute_path" }),
      ]),
    );
  });

  it("ignores local lifecycle metadata with absolute worktree paths", () => {
    const root = tempProject();
    const graphifyDir = join(root, ".engram");
    mkdirSync(graphifyDir, { recursive: true });
    writeFileSync(join(graphifyDir, "graph.json"), JSON.stringify({ nodes: [], links: [] }), "utf-8");
    writeFileSync(
      join(graphifyDir, "branch.json"),
      JSON.stringify({ branch: "feature", worktreePath: root }, null, 2),
      "utf-8",
    );
    writeFileSync(
      join(graphifyDir, "worktree.json"),
      JSON.stringify({ gitDir: join(root, ".git") }, null, 2),
      "utf-8",
    );

    const result = scanPortableGraphifyArtifacts(graphifyDir);

    expect(result.ok).toBe(true);
    expect(result.ignoredLocalFiles).toEqual(["branch.json", "worktree.json"]);
  });

  it("ignores local scratch and UAT notes while checking commit-safe text artifacts", () => {
    const root = tempProject();
    const graphifyDir = join(root, ".engram");
    mkdirSync(join(graphifyDir, "scratch"), { recursive: true });
    mkdirSync(join(graphifyDir, "uat"), { recursive: true });
    writeFileSync(join(graphifyDir, "graph.json"), JSON.stringify({ nodes: [], links: [] }), "utf-8");
    writeFileSync(
      join(graphifyDir, "graph.html"),
      [
        "<!doctype html>",
        "<title>graphify - graph.html</title>",
        "<script>",
        "// Build vis datasets",
        "const endpoint = '/api/ontology/graph.json';",
        "</script>",
      ].join("\n"),
      "utf-8",
    );
    writeFileSync(
      join(graphifyDir, "scratch", "notes.md"),
      `local scratch path: ${join(root, "tmp", "note.md")}\n`,
      "utf-8",
    );
    writeFileSync(
      join(graphifyDir, "uat", "routes.md"),
      "Studio route: /studio/ and /api/ontology/scene.json\n",
      "utf-8",
    );

    const result = scanPortableGraphifyArtifacts(graphifyDir);

    expect(result.ok).toBe(true);
    expect(result.checkedFiles).toEqual(["graph.html", "graph.json"]);
    expect(result.ignoredLocalFiles).toEqual(["scratch/notes.md", "uat/routes.md"]);
  });

  it("requires conversion of the describe-pending marker and keeps it local", () => {
    const root = tempProject();
    const graphifyDir = join(root, ".engram");
    mkdirSync(graphifyDir, { recursive: true });
    writeFileSync(join(graphifyDir, "graph.json"), JSON.stringify({ nodes: [], links: [] }), "utf-8");
    writeFileSync(
      join(graphifyDir, ".graphify_describe_pending"),
      `Graph rebuilt by the fast git hook without descriptions/labels. (${join(root, "src")})\n`,
      "utf-8",
    );

    expect(() => scanPortableGraphifyArtifacts(graphifyDir)).toThrow(/engram migrate-state/);
    migrateLegacyState({ root, apply: true });
    const result = scanPortableGraphifyArtifacts(graphifyDir);

    expect(result.ok).toBe(true);
    expect(result.checkedFiles).toEqual(["graph.json"]);
    expect(result.ignoredLocalFiles).toContain(".engram_describe_pending");
  });

  it("checks the project of an absolute current state path", () => {
    const root = tempProject();
    mkdirSync(join(root, ".graphify"));
    expect(() => scanPortableGraphifyArtifacts(join(root, ".", ".engram"))).toThrow(/engram migrate-state/);
  });

  it("ignores dated local snapshots with preexisting absolute manifest keys", () => {
    const root = tempProject();
    const graphifyDir = join(root, ".engram");
    mkdirSync(join(graphifyDir, "2026-06-07"), { recursive: true });
    writeFileSync(join(graphifyDir, "graph.json"), JSON.stringify({ nodes: [], links: [] }), "utf-8");
    writeFileSync(
      join(graphifyDir, "2026-06-07", "manifest.json"),
      JSON.stringify({ [join(root, "src", "old.ts")]: { mtime: 1, hash: "abc" } }, null, 2),
      "utf-8",
    );

    const result = scanPortableGraphifyArtifacts(graphifyDir);

    expect(result.ok).toBe(true);
    expect(result.checkedFiles).toEqual(["graph.json"]);
    expect(result.ignoredLocalFiles).toEqual(["2026-06-07/manifest.json"]);
  });

  it("fails when commit-safe artifacts escape the repository root", () => {
    const root = tempProject();
    const graphifyDir = join(root, ".engram");
    mkdirSync(graphifyDir, { recursive: true });
    writeFileSync(
      join(graphifyDir, "GRAPH_REPORT.md"),
      "Source file: ../outside/secrets.md\n",
      "utf-8",
    );

    const result = scanPortableGraphifyArtifacts(graphifyDir);

    expect(result.ok).toBe(false);
    expect(result.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ path: "GRAPH_REPORT.md", kind: "escaped_root_path" }),
      ]),
    );
  });
});


import { loadGraphFromData as mlLoad } from "../src/graph.js";
import { makeGraphPortable as mlPortable } from "../src/portable-artifacts.js";
import { buildFromJson as mlBuild } from "../src/build.js";
import { mergeExtractionsWithCitations as mlBatch } from "../src/extract-git.js";
import { edge as mlEdge, extraction as mlExtraction, rows as mlRows, expectFixedPoint as mlFixed, expectObservations as mlObs, observation as mlObservation } from "./helpers/multi-links.js";
describe("L0-C portable",()=>{
 it("R4-makeExtractionPortable-between-batch-and-build-noop-on-captured",()=>{
  const fresh=mlExtraction([mlEdge({source_file:"/repo/f.ts",source_location:"L1"})]);
  const captured=mlBatch([fresh]).extraction;
  expect(captured.edges[0].evidence_observations).toEqual([mlObservation(fresh.edges[0])]);
  const before=JSON.stringify(captured.edges);
  const portable=makeExtractionPortable(captured,"/repo");
  expect(JSON.stringify(portable.edges)).toBe(before);
  const G=mlBuild(portable,{root:"/repo"});
  expect(mlRows(G)[0].source_file).toBe("/repo/f.ts");mlObs(mlRows(G)[0],[mlObservation(fresh.edges[0])]);mlFixed(G,captured.edges);
 });
 it("fresh portability agrees with direct build preparation",()=>{
  const fresh=mlExtraction([mlEdge({source_file:"/repo/f.ts"})]);
  const portable=makeExtractionPortable(fresh,"/repo");
  expect(portable.edges[0].source_file).toBe("f.ts");
  expect(mlRows(mlBuild(portable))[0].source_file).toBe(mlRows(mlBuild(fresh,{root:"/repo"}))[0].source_file);
  expect(fresh.edges[0].source_file).toBe("/repo/f.ts");
 });
 it("M2-portable-reload-fixed-point",()=>{
  const rec={source_file:"/repo/f.ts",confidence:"EXTRACTED",source_location:"L1"};
  const G=mlLoad({nodes:[{id:"a"},{id:"b"}],links:[{source:"a",target:"b",relation:"calls",source_file:"/repo/f.ts",evidence_observations:[rec]}]});
  const projected=mlPortable(G,"/repo");
  expect(mlRows(projected)[0].source_file).toBe("/repo/f.ts");mlObs(mlRows(projected)[0],[rec]);mlFixed(projected);
 });
});

describe("L0-C fresh preparation API",()=>{
 it("fresh portability equals the production preparation helper",async()=>{
  const core=await import("../src/graph.js");
  const prepare=(core as Record<string,any>).prepareFreshExtraction;
  expect(prepare,"src/graph.ts prepareFreshExtraction export").toBeTypeOf("function");
  const fresh=mlExtraction([mlEdge({source_file:"/repo/f.ts"})]);
  expect(makeExtractionPortable(fresh,"/repo").edges).toEqual(prepare(fresh,{root:"/repo"}).edges);
 });
});
