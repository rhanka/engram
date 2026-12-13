import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { afterEach, describe, expect, it } from "vitest";

import { extract } from "../../src/extract.js";
import {
  DERIVATION,
  PRODUCER,
  TINY_DIR,
  addControlFile,
  buildCommittedPlan,
  buildTinyRepo,
  calleeRanges,
  derivePathIds,
  exportPack,
  sha256Hex,
} from "../fixtures/corpus/tiny-repo.js";

const REPO = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const EXPECTED_PATH = join(REPO, "tests/fixtures/corpus/expected-path.json");

interface Hop {
  subject_id: string;
  predicate: string;
  object_entity_id: string;
  slot_key: null;
  source_ref: string;
  utf8: [string, string];
  utf16: [string, string];
  slice: string;
  slice_sha256: string;
  occurrence: string;
  role: string;
  conversion: null;
  evidence_id: string;
  fact_key: string;
  assertion_id: string;
}

interface ExpectedPath {
  scope: string;
  sources: { source_ref: string; path: string; blob: string; raw_sha256: string }[];
  commit: string;
  tree: string;
  notice_sha256: string;
  entities: { entry: string; dispatch: string; blue: string };
  bindings: { caller: string; symbol: string; callee: string }[];
  producer: string;
  derivation: string;
  single_valued: string[];
  hops: Hop[];
}

function expected(): ExpectedPath {
  return JSON.parse(readFileSync(EXPECTED_PATH, "utf8")) as ExpectedPath;
}

function fileSha(exp: ExpectedPath, sourceRef: string): string {
  const found = exp.sources.find((s) => s.source_ref === sourceRef);
  if (!found) throw new Error(`unknown-source:${sourceRef}`);
  return found.raw_sha256;
}

const scratchDirs: string[] = [];
afterEach(() => {
  while (scratchDirs.length > 0) rmSync(scratchDirs.pop() as string, { recursive: true, force: true });
});

function scratch(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  scratchDirs.push(dir);
  return dir;
}

function cleanEnv(): Record<string, string | undefined> {
  const env: Record<string, string | undefined> = { ...process.env };
  for (const k of ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_COMMON_DIR"]) delete env[k];
  env.GIT_CONFIG_GLOBAL = "/dev/null"; env.GIT_CONFIG_SYSTEM = "/dev/null";
  return env;
}

function git(repo: string, ...args: string[]): string {
  return execFileSync("git", args, {
    cwd: repo,
    encoding: "utf8",
    env: cleanEnv(),
  }).trim();
}

function gitBytes(repo: string, ...args: string[]): Buffer {
  return execFileSync("git", args, { cwd: repo, encoding: "buffer", env: cleanEnv() }) as Buffer;
}

describe("P02 committed fixture", () => {
  it("two independent builds give the same commit, tree and blob OIDs, equal to expected-path.json", () => {
    const exp = expected();
    const a = buildTinyRepo(scratch("corpus-p02-a-"));
    const b = buildTinyRepo(scratch("corpus-p02-b-"));
    const rel = relative(REPO, a.dir);
    expect(rel.startsWith(`..${sep}`) || rel.startsWith(`.tmp${sep}`)).toBe(true);
    expect(a.commit).toBe(b.commit);
    expect(a.tree).toBe(b.tree);
    expect(a.blobs).toEqual(b.blobs);
    expect(a.commit).toBe(exp.commit);
    expect(a.tree).toBe(exp.tree);
    expect(a.blobs).toEqual({
      "src/entry.ts": exp.sources[0]?.blob,
      "src/route.ts": exp.sources[1]?.blob,
    });
  });

  it("the object pack imports into an empty Git repository and yields the same commit, tree and blobs", () => {
    const exp = expected();
    const built = buildTinyRepo(scratch("corpus-p02-pack-"));
    const pack = join(scratch("corpus-p02-packfile-"), "tiny-A.bundle");
    exportPack(built, pack);
    const home = scratch("corpus-p02-import-");
    const clone = join(home, "imported");
    git(home, "init", "-q", "imported");
    git(clone, "fetch", pack, "HEAD");
    expect(git(clone, "rev-parse", "FETCH_HEAD")).toBe(exp.commit);
    expect(git(clone, "rev-parse", "FETCH_HEAD^{tree}")).toBe(exp.tree);
    const rows = git(clone, "ls-tree", "-r", "FETCH_HEAD").split("\n").sort();
    expect(rows).toEqual(
      [`100644 blob ${exp.sources[0]?.blob}\tsrc/entry.ts`, `100644 blob ${exp.sources[1]?.blob}\tsrc/route.ts`].sort(),
    );
  });

  it("src/entry.ts imports the named dispatch export from ./route and calls dispatch() inside the entry function; src/route.ts defines blue, green and dispatch, carries the JSDoc block tag on the dispatch declaration, and dispatch returns blue() in its single direct return", () => {
    const entry = readFileSync(join(TINY_DIR, "src/entry.ts"), "utf8");
    const route = readFileSync(join(TINY_DIR, "src/route.ts"), "utf8");
    expect(entry).toMatch(/import\s*\{\s*dispatch\s*\}\s*from\s*["']\.\/route["']/);
    const entryBody = entry.match(/export function entry\(\)[^{]*\{([\s\S]*?)\n\}/)?.[1] ?? "";
    expect(entryBody).toMatch(/dispatch\(\)/);
    for (const name of ["blue", "green", "dispatch"]) {
      expect(route).toMatch(new RegExp(`export function ${name}\\(`));
    }
    expect(route).toMatch(/\/\*\* @defaultBackend \*\/\nexport function dispatch\(\)/);
    const dispatchBody = route.match(/export function dispatch\(\)[^{]*\{([\s\S]*?)\n\}/)?.[1] ?? "";
    expect(dispatchBody.match(/return\b/g)?.length ?? 0).toBe(1);
    expect(dispatchBody).toMatch(/return blue\(\);/);
  });

  it("both callee ranges slice to the expected tokens and SHA-256 digests, as UTF-8 byte ranges and as UTF-16 code-unit ranges", () => {
    const exp = expected();
    const ranges = calleeRanges();
    const cases: [Hop, Buffer, { token: string; start: number; end: number; sliceSha256: string }][] = [
      [exp.hops[0] as Hop, readFileSync(join(TINY_DIR, "src/entry.ts")), ranges.entry],
      [exp.hops[1] as Hop, readFileSync(join(TINY_DIR, "src/route.ts")), ranges.route],
    ];
    for (const [hop, bytes, range] of cases) {
      const [u8s, u8e] = [Number(hop.utf8[0]), Number(hop.utf8[1])];
      const [u16s, u16e] = [Number(hop.utf16[0]), Number(hop.utf16[1])];
      expect(bytes.subarray(u8s, u8e).toString("utf8")).toBe(hop.slice);
      expect(bytes.toString("utf8").slice(u16s, u16e)).toBe(hop.slice);
      expect(range.token).toBe(hop.slice);
      expect(range.start).toBe(u8s);
      expect(range.end).toBe(u8e);
      expect(sha256Hex(hop.slice)).toBe(hop.slice_sha256);
      expect(range.sliceSha256).toBe(hop.slice_sha256);
    }
  });

  it("the expected fact, evidence and assertion IDs are reproduced by the helper's own derivation from the frozen preimages, with single_valued=[] and both slot keys null", () => {
    const exp = expected();
    expect(exp.single_valued).toEqual([]);
    expect(exp.producer).toBe(PRODUCER);
    expect(exp.derivation).toBe(DERIVATION);
    expect(exp.hops.length).toBe(2);
    for (const hop of exp.hops) {
      expect(hop.predicate).toBe("calls");
      expect(hop.slot_key).toBeNull();
      expect(hop.conversion).toBeNull();
      const derived = derivePathIds({
        scope: exp.scope,
        subject: hop.subject_id,
        object: hop.object_entity_id,
        sourceRef: hop.source_ref,
        fileSha: fileSha(exp, hop.source_ref),
        start: hop.utf8[0],
        end: hop.utf8[1],
        role: hop.role,
        occurrence: hop.occurrence,
      });
      expect(derived.evidence).toBe(hop.evidence_id);
      expect(derived.fact).toBe(hop.fact_key);
      expect(derived.assertion).toBe(hop.assertion_id);
    }
  });

  it("an unrelated third-file commit changes the commit and the tree and leaves both blobs, both ranges and every expected ID identical", () => {
    const exp = expected();
    const built = buildTinyRepo(scratch("corpus-p02-ctrl-"));
    const after = addControlFile(built);
    expect(after.commit).not.toBe(built.commit);
    expect(after.tree).not.toBe(built.tree);
    expect(after.blobs).toEqual(built.blobs);
    expect(after.blobs).toEqual({
      "src/entry.ts": exp.sources[0]?.blob,
      "src/route.ts": exp.sources[1]?.blob,
    });
    for (const hop of exp.hops) {
      const path = hop.source_ref === "tiny:src/entry.ts" ? "src/entry.ts" : "src/route.ts";
      const blob = (after.blobs[path] as string) ?? "";
      const bytes = gitBytes(after.dir, "cat-file", "blob", blob);
      const [u8s, u8e] = [Number(hop.utf8[0]), Number(hop.utf8[1])];
      expect(bytes.subarray(u8s, u8e).toString("utf8")).toBe(hop.slice);
      expect(sha256Hex(bytes)).toBe(fileSha(exp, hop.source_ref));
      const derived = derivePathIds({
        scope: exp.scope,
        subject: hop.subject_id,
        object: hop.object_entity_id,
        sourceRef: hop.source_ref,
        fileSha: sha256Hex(bytes),
        start: hop.utf8[0],
        end: hop.utf8[1],
        role: hop.role,
        occurrence: hop.occurrence,
      });
      expect(derived.evidence).toBe(hop.evidence_id);
      expect(derived.fact).toBe(hop.fact_key);
      expect(derived.assertion).toBe(hop.assertion_id);
    }
  });

  it("the committed-plan builder binds the frozen commit, tree and blobs and emits prefixed digests", () => {
    const exp = expected();
    const built = buildTinyRepo(scratch("corpus-p02-plan-"));
    const pins = { extractor: "sha256:00", grammar: "sha256:11", profile: "sha256:22" };
    const notice = `sha256:${exp.notice_sha256}`;
    const cutoff = "2026-01-03T00:00:00Z";
    const plan = buildCommittedPlan(pins, built, notice, cutoff) as Record<string, unknown>;
    expect(Object.keys(plan).sort()).toEqual(
      ["cutoff_utc", "notice_sha256", "plan", "producer_pins", "schema", "source_versions"].sort(),
    );
    expect(plan["schema"]).toBe("engram_corpus_committed_plan_v1");
    const inner = plan["plan"] as Record<string, unknown>;
    expect(Object.keys(inner).sort()).toEqual(
      ["cutoff_ref", "exclusions", "family_id", "grouping", "inputs", "permitted_use", "purpose_ref", "scope_ref", "split"].sort(),
    );
    expect(inner["scope_ref"]).toBe(exp.scope);
    expect(inner["cutoff_ref"]).toBe(cutoff);
    const inputs = inner["inputs"] as { source_ref: string; uri: string; tree: string; blob: string; raw_sha256: string }[];
    expect(inputs.length).toBe(2);
    for (const [i, path] of ["src/entry.ts", "src/route.ts"].entries()) {
      const row = inputs[i] as { source_ref: string; uri: string; tree: string; blob: string; raw_sha256: string };
      expect(row.source_ref).toBe(`tiny:${path}`);
      expect(row.uri).toBe(`git:${built.commit}:${path}`);
      expect(row.tree).toBe(built.tree);
      expect(row.blob).toBe(built.blobs[path]);
      expect(row.raw_sha256).toMatch(/^sha256:[0-9a-f]{64}$/);
      expect(row.raw_sha256).toBe(`sha256:${fileSha(exp, `tiny:${path}`)}`);
    }
    expect(plan["notice_sha256"]).toBe(notice);
    expect(plan["notice_sha256"]).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(plan["cutoff_utc"]).toBe(cutoff);
    expect(plan["producer_pins"]).toEqual(pins);
    const versions = plan["source_versions"] as { source_ref: string; source_version: string; tree: string; blob: string }[];
    expect(versions.length).toBe(2);
    for (const [i, path] of ["src/entry.ts", "src/route.ts"].entries()) {
      expect(versions[i]?.source_ref).toBe(`tiny:${path}`);
      expect(versions[i]?.source_version).toBe(built.commit);
      expect(versions[i]?.tree).toBe(built.tree);
      expect(versions[i]?.blob).toBe(built.blobs[path]);
    }
  });

  it("the three frozen entity IDs are the node IDs the ordinary extraction assigns to entry, dispatch and blue on the receiving head", async () => {
    const exp = expected();
    const dir = scratch("corpus-p02-extract-");
    mkdirSync(join(dir, "src"), { recursive: true });
    cpSync(join(TINY_DIR, "src/entry.ts"), join(dir, "src/entry.ts"));
    cpSync(join(TINY_DIR, "src/route.ts"), join(dir, "src/route.ts"));
    const extraction = await extract([join(dir, "src/entry.ts"), join(dir, "src/route.ts")]);
    const byLabel = new Map(extraction.nodes.map((n) => [n.label, n.id] as const));
    expect(byLabel.get("entry()")).toBe(exp.entities.entry);
    expect(byLabel.get("dispatch()")).toBe(exp.entities.dispatch);
    expect(byLabel.get("blue()")).toBe(exp.entities.blue);
  });

  it("the fixture helper and the test import nothing from src/corpus", () => {
    const banned = ["src", "corpus"].join("/");
    for (const rel of ["tests/fixtures/corpus/tiny-repo.ts", "tests/corpus/tiny-repo.test.ts"]) {
      const text = readFileSync(join(REPO, rel), "utf8");
      expect(text.length).toBeGreaterThan(0);
      const hit = new RegExp(`from\\s+["'][^"']*${banned}[^"']*["']|import\\s*\\([^)]*${banned}[^)]*\\)|require\\s*\\([^)]*${banned}[^)]*\\)|export\\s+[^;]*from\\s+["'][^"']*${banned}[^"']*["']`);
      expect(hit.test(text)).toBe(false);
    }
  });
});
