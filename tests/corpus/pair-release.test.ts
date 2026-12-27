import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bindArrowProfile } from "../../src/corpus/arrow.js";
import { stageKitTree } from "../../src/corpus/contract-assets.js";
import { configurationPins } from "../../src/corpus/fragment-input.js";
import { writePairReleases, type PairRevision } from "../../src/corpus/pair-release.js";
import { decodeCorpusTables } from "../../src/corpus/verify-row-tables.js";
import { verifyCorpusRows } from "../../src/corpus/verify-rows.js";
import spec from "../fixtures/corpus/c08/pair-set.json" with { type: "json" };

const root = resolve(import.meta.dirname, "../..");
const fixture = join(root, "tests/fixtures/corpus");
const sha = (bytes: Buffer | string) => `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
const pins = { extractor: sha("c08-test-extractor"), grammar: sha("typescript"), ...configurationPins({}), model: null, prompt: null };
const template = readFileSync(join(fixture, "backend-template-v1.json"), "utf8");
type Files = (typeof spec.lineages)[number]["a"];
type Lineage = (typeof spec.lineages)[number];
let scratch: string;
let profile: Awaited<ReturnType<typeof bindArrowProfile>>;

beforeAll(async () => {
  const temp = join(root, ".tmp/tmpdir");
  mkdirSync(temp, { recursive: true });
  scratch = mkdtempSync(join(temp, "pair-release-"));
  const kitDir = join(scratch, "kit");
  mkdirSync(kitDir);
  stageKitTree({ repoRoot: root, kitDir });
  profile = await bindArrowProfile(kitDir);
});
afterAll(() => { if (scratch) rmSync(scratch, { recursive: true, force: true }); });

function git(dir: string, ...args: string[]): Buffer {
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith("GIT_")));
  const date = "2026-12-25T00:00:00Z";
  return execFileSync("git", ["-c", "core.hooksPath=/dev/null", "-c", "commit.gpgSign=false", ...args], {
    cwd: dir, env: { ...env, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null", GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date,
      GIT_AUTHOR_NAME: "Engram Fixture", GIT_AUTHOR_EMAIL: "fixture@engram.invalid",
      GIT_COMMITTER_NAME: "Engram Fixture", GIT_COMMITTER_EMAIL: "fixture@engram.invalid" },
  });
}

function build(lineage: Lineage, mutate?: (dir: string, side: "a" | "b") => void) {
  const dir = mkdtempSync(join(scratch, "build-"));
  git(dir, "init", "-q", "--object-format=sha1");
  const revision = (files: Files, side: "a" | "b"): PairRevision => {
    for (const file of files) {
      const path = join(dir, file.path);
      mkdirSync(dirname(path), { recursive: true });
      copyFileSync(join(fixture, "c08", file.fixture), path);
    }
    mutate?.(dir, side);
    git(dir, "read-tree", "--empty");
    git(dir, "add", "--", ...files.map((file) => file.path));
    git(dir, "commit", "-qm", `Conformance revision ${side}`);
    const commit = git(dir, "rev-parse", "HEAD").toString().trim(), tree = git(dir, "rev-parse", "HEAD^{tree}").toString().trim();
    const sources = files.map(({ path, entityPath }) => {
      const bytes = git(dir, "show", `${commit}:${path}`);
      return { source_ref: `${lineage.scopeRef}:${path}`, path, tree, blob: git(dir, "rev-parse", `${commit}:${path}`).toString().trim(),
        bytes, start: 0, end: bytes.length, entityPath };
    });
    return { commit, sources };
  };
  const a = revision(lineage.a, "a"), b = revision(lineage.b, "b");
  expect(git(dir, "rev-parse", "HEAD^").toString().trim()).toBe(a.commit);
  const releases = writePairReleases({ ...lineage, split: lineage.split as "train" | "validation", dir: join(dir, "releases"),
    profile, pins, template, cutoffRef: spec.cutoffRef, a, b });
  return { a: releases.a, b: releases.b };
}

describe("C08 pair releases", () => {
  it("should seal A before B within each conformance family and withdraw exactly the missing assertion IDs", () => {
    expect(spec.lineages.map(({ split }) => split)).toEqual(["train", "validation"]);
    expect(new Set(spec.lineages.map(({ familyId }) => familyId)).size).toBe(2);
    for (const lineage of spec.lineages) {
      const { a, b } = build(lineage);
      for (const side of [a, b]) {
        expect(side.manifest.source_plan).toMatchObject({ family_id: lineage.familyId, split: lineage.split, permitted_use: spec.permitted_use });
        expect(side.manifest.files).toHaveLength(24);
        expect(verifyCorpusRows(profile, side.dir, side.manifest)).toBe(side.manifest.body.logical_state_digest);
      }
      const rows = (side: typeof a) => decodeCorpusTables(profile, side.dir, side.manifest.files).assertions!;
      const ids = (side: typeof a) => rows(side).map((row) => row.assertion_id);
      const entry = (side: typeof a) => rows(side).filter((row) => row.predicate === "calls" && row.subject_id === lineage.entry.subject_id);
      expect(a.manifest.body.parent).toBeNull();
      expect(a.manifest.lifecycle.withdrawn_assertion_ids).toEqual([]);
      expect(b.manifest.body.parent).toBe(a.manifest.release_id);
      const withdrawn = ids(a).filter((id) => !ids(b).includes(id)).sort();
      expect(withdrawn.length).toBeGreaterThan(0);
      expect(b.manifest.lifecycle.withdrawn_assertion_ids).toEqual(withdrawn);
      expect(entry(a)).toMatchObject([{ object_entity_id: lineage.entry.object_entity_id }]);
      expect(entry(b).map((row) => row.assertion_id)).toEqual(entry(a).map((row) => row.assertion_id));
    }
  });

  it("should reach a different literal in B through two backend supports and retain exact UTF-8 evidence", () => {
    const expected = [["café on the ridge", "garden after rain"], ["lantern by the dock", "moon over the inlet"]];
    for (const [index, lineage] of spec.lineages.entries()) {
      const { a, b } = build(lineage);
      for (const [revision, side] of [a, b].entries()) {
        const tables = decodeCorpusTables(profile, side.dir, side.manifest.files);
        const backend = tables.assertions!.filter((row) => row.predicate === "default_backend" && row.subject_id === lineage.entry.object_entity_id);
        expect(backend).toHaveLength(2);
        expect(new Set(backend.map((row) => row.fact_key)).size).toBe(1);
        expect(new Set(backend.map((row) => row.source_ref)).size).toBe(2);
        expect(tables.assertions!.filter((row) => row.predicate === "calls" && row.subject_id === lineage.entry.object_entity_id))
          .toMatchObject([{ object_entity_id: backend[0]!.object_entity_id }]);
        const literals = tables.assertions!.filter((row) => row.object_kind === "literal");
        const leaves = literals.filter((row) => row.predicate === "returns_literal" && row.subject_id === backend[0]!.object_entity_id);
        expect(leaves.length).toBeGreaterThan(0);
        expect(new Set(leaves.map((row) => Buffer.from(row.literal_bytes as string, "base64url").toString()))).toEqual(new Set([expected[index]![revision]]));
        expect(literals.some((row) => row.predicate === "const_value")).toBe(true);
        for (const row of literals) {
          expect(row).toMatchObject({ object_kind: "literal", object_entity_id: null, literal_datatype: "xsd:string", literal_unit: null, literal_language: null });
          const value = Buffer.from(row.literal_bytes as string, "base64url").toString();
          const links = tables.assertion_evidence!.filter((link) => link.assertion_id === row.assertion_id);
          expect(links.length).toBeGreaterThan(0);
          for (const link of links) {
            const span = tables.evidence!.find((entry) => entry.evidence_id === link.evidence_id)!;
            const rendition = tables.renditions!.find((entry) => entry.rendition_id === span.rendition_id)!;
            expect(span.start).not.toBeNull();
            expect(span.end).not.toBeNull();
            const token = Buffer.from(rendition.bytes as string, "base64url").subarray(Number(span.start), Number(span.end));
            expect(token.toString()).toBe(JSON.stringify(value));
            expect(span.slice_sha256).toBe(sha(token));
          }
        }
      }
    }
  });

  it("should withhold functions with conflicting, mixed, bare, or missing own returns", () => {
    const { a } = build(spec.lineages[0]!, (dir) => {
      const path = join(dir, "route.ts");
      writeFileSync(path, readFileSync(path, "utf8") + `
function conflicting(flag: boolean) { if (flag) return "a"; return "b"; }
function mixed(flag: boolean) { if (flag) return 4; return "c"; }
function bare(flag: boolean) { if (flag) return; return "d"; }
function nestedOnly() { function inner() { return "e"; } inner(); }
`);
    });
    const tables = decodeCorpusTables(profile, a.dir, a.manifest.files);
    const returned = tables.assertions!.filter((row) => row.predicate === "returns_literal").map((row) => row.subject_id);
    expect(new Set(returned)).toEqual(new Set(["route_blue", "route_green"]));
    const primaryBlue = tables.assertions!.find((row) => row.predicate === "returns_literal" && row.subject_id === "route_blue" && row.source_ref === "c08-train:route.ts");
    expect(tables.assertion_evidence!.filter((link) => link.assertion_id === primaryBlue?.assertion_id)).toHaveLength(2);
  });

  it("should reproduce manifest and Arrow shard bytes for both revisions", () => {
    for (const lineage of spec.lineages) {
      const first = build(lineage), second = build(lineage);
      for (const side of ["a", "b"] as const) {
        for (const path of ["manifest.json", ...first[side].manifest.files.map((file) => file.path)]) {
          expect(readFileSync(join(second[side].dir, path)).equals(readFileSync(join(first[side].dir, path))), path).toBe(true);
        }
      }
    }
  });
});
