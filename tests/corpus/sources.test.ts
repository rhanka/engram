import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";

import { buildCommittedPlan, buildTinyRepo, sha256Hex } from "../fixtures/corpus/tiny-repo.js";
import { StrictJsonError } from "../../src/corpus/identity.js";
import {
  admitCommittedPlan,
  CommittedPlanError,
  committedPlanShapeOk,
  liveCommittedPlanGit,
  type AdmittedCommittedPlan,
} from "../../src/corpus/sources.js";

const REPO = dirname(dirname(dirname(fileURLToPath(import.meta.url))));

interface ExpectedLite {
  commit: string;
  tree: string;
  sources: { source_ref: string; path: string; blob: string; raw_sha256: string }[];
}
function expected(): ExpectedLite {
  return JSON.parse(readFileSync(join(REPO, "tests/fixtures/corpus/expected-path.json"), "utf8")) as ExpectedLite;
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
  env["GIT_CONFIG_GLOBAL"] = "/dev/null";
  env["GIT_CONFIG_SYSTEM"] = "/dev/null";
  env["GIT_AUTHOR_NAME"] = "engram-corpus-fixture";
  env["GIT_AUTHOR_EMAIL"] = "engram-corpus-fixture@localhost";
  env["GIT_AUTHOR_DATE"] = "2026-01-02T00:00:00+00:00";
  env["GIT_COMMITTER_NAME"] = "engram-corpus-fixture";
  env["GIT_COMMITTER_EMAIL"] = "engram-corpus-fixture@localhost";
  env["GIT_COMMITTER_DATE"] = "2026-01-02T00:00:00+00:00";
  return env;
}
function git(repo: string, ...args: string[]): string {
  return execFileSync("git", args, { cwd: repo, encoding: "utf8", env: cleanEnv() }).trim();
}

const CUTOFF = "2026-01-03T00:00:00Z";
function pins(): { extractor: string; grammar: string; profile: string } {
  return {
    extractor: `sha256:${sha256Hex("corpus-extractor")}`,
    grammar: `sha256:${sha256Hex("corpus-grammar")}`,
    profile: `sha256:${sha256Hex("corpus-profile")}`,
  };
}
function tinyPlan(built: { commit: string; tree: string; blobs: Record<string, string> }): { text: string; notice: Buffer } {
  const notice = readFileSync(join(REPO, "tests/fixtures/corpus/tiny/NOTICE"));
  const plan = buildCommittedPlan(pins(), built, `sha256:${sha256Hex(notice)}`, CUTOFF);
  return { text: JSON.stringify(plan), notice };
}
function mutate(text: string, fn: (doc: Record<string, unknown>) => void): string {
  const doc = JSON.parse(text) as Record<string, unknown>;
  fn(doc);
  return JSON.stringify(doc);
}
function refusal(fn: () => unknown): CommittedPlanError {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(CommittedPlanError);
    return error as CommittedPlanError;
  }
  throw new Error("expected a CommittedPlanError refusal");
}
function extractorOf() {
  const seen: AdmittedCommittedPlan[] = [];
  const extractor = vi.fn((admitted: AdmittedCommittedPlan): string => {
    seen.push(admitted);
    return "extracted";
  });
  return { seen, extractor };
}
function admit(
  text: string,
  dir: string,
  notice: Buffer,
  extractor: (admitted: AdmittedCommittedPlan) => string,
  purpose = "evaluation",
  split = "train",
): string {
  return admitCommittedPlan({ planText: text, repoDir: dir, purpose, split, notice, extractor });
}

function shapeDoc(): Record<string, unknown> {
  const hex = (c: string): string => `sha256:${c.repeat(64)}`;
  return {
    schema: "engram_corpus_committed_plan_v1",
    plan: {
      scope_ref: "tiny",
      purpose_ref: "evaluation",
      permitted_use: "conformance",
      family_id: "tiny-family",
      split: "train",
      cutoff_ref: "2026-01-03T00:00:00Z",
      grouping: "single",
      exclusions: [],
      inputs: [
        {
          source_ref: "tiny:src/entry.ts",
          uri: "git:abc:src/entry.ts",
          tree: "a".repeat(40),
          blob: "b".repeat(40),
          raw_sha256: hex("0"),
          dedup_clusters: [],
        },
      ],
    },
    source_versions: [{ source_ref: "tiny:src/entry.ts", source_version: "c".repeat(40), tree: "a".repeat(40), blob: "b".repeat(40) }],
    notice_sha256: hex("1"),
    cutoff_utc: "2026-01-03T00:00:00Z",
    producer_pins: { extractor: hex("2"), grammar: hex("3"), profile: hex("4") },
  };
}

describe("P03 source bytes", () => {
  it("the committed plan of the tiny fixture is accepted under engram_corpus_committed_plan_v1", () => {
    expect(committedPlanShapeOk(shapeDoc())).toBe(true);
  });

  it("the same plan labelled graphlm_source_plan_v1 is refused", () => {
    const doc = shapeDoc();
    doc["schema"] = "graphlm_source_plan_v1";
    expect(committedPlanShapeOk(doc)).toBe(false);
  });

  it("a plan missing a required key is refused", () => {
    const doc = shapeDoc();
    delete (doc["plan"] as Record<string, unknown>)["split"];
    expect(committedPlanShapeOk(doc)).toBe(false);
  });

  it("a plan with an extra key is refused", () => {
    const doc = shapeDoc();
    (doc["plan"] as Record<string, unknown>)["extra"] = 1;
    expect(committedPlanShapeOk(doc)).toBe(false);
  });

  it("a plan with no inputs is refused", () => {
    const doc = shapeDoc();
    (doc["plan"] as Record<string, unknown>)["inputs"] = [];
    expect(committedPlanShapeOk(doc)).toBe(false);
  });

  it("a plan with a malformed digest is refused", () => {
    const doc = shapeDoc();
    doc["notice_sha256"] = "9e42";
    expect(committedPlanShapeOk(doc)).toBe(false);
  });

  it("a plan with a split outside the closed enum is refused", () => {
    const doc = shapeDoc();
    (doc["plan"] as Record<string, unknown>)["split"] = "dev";
    expect(committedPlanShapeOk(doc)).toBe(false);
  });

  it("a non-object document is refused", () => {
    expect(committedPlanShapeOk(null)).toBe(false);
    expect(committedPlanShapeOk("engram_corpus_committed_plan_v1")).toBe(false);
    expect(committedPlanShapeOk([])).toBe(false);
  });

  it("a malformed producer pin digest is refused", () => {
    const doc = shapeDoc();
    (doc["producer_pins"] as Record<string, unknown>)["extractor"] = "nope";
    expect(committedPlanShapeOk(doc)).toBe(false);
  });

  it("an empty scope and a duplicated dedup cluster are refused", () => {
    const empty = shapeDoc();
    (empty["plan"] as Record<string, unknown>)["scope_ref"] = "";
    expect(committedPlanShapeOk(empty)).toBe(false);
    const duped = shapeDoc();
    (((duped["plan"] as Record<string, unknown>)["inputs"] as Record<string, unknown>[])[0] as Record<string, unknown>)["dedup_clusters"] = ["c", "c"];
    expect(committedPlanShapeOk(duped)).toBe(false);
  });

  it("a source_version that is not a commit OID is refused", () => {
    const doc = shapeDoc();
    ((doc["source_versions"] as Record<string, unknown>[])[0] as Record<string, unknown>)["source_version"] = "HEAD";
    expect(committedPlanShapeOk(doc)).toBe(false);
    const tree = shapeDoc();
    const treeInput = ((tree["plan"] as Record<string, unknown>)["inputs"] as Record<string, unknown>[])[0] as Record<string, unknown>;
    treeInput["tree"] = "xyz";
    expect(committedPlanShapeOk(tree)).toBe(false);
  });

  it("each source_ref resolves one commit, its tree, a repository-relative path and the matching blob in that tree", () => {
    const exp = expected();
    const built = buildTinyRepo(scratch("corpus-p03-accept-"));
    expect(built.commit).toBe(exp.commit);
    expect(built.tree).toBe(exp.tree);
    const { text, notice } = tinyPlan(built);
    const { seen, extractor } = extractorOf();
    const out = admit(text, built.dir, notice, extractor);
    expect(out).toBe("extracted");
    expect(extractor).toHaveBeenCalledTimes(1);
    const admitted = seen[0] as AdmittedCommittedPlan;
    expect(admitted.inputSchema).toBe("engram_corpus_committed_plan_v1");
    expect(admitted.inputSha256).toBe(`sha256:${sha256Hex(text)}`);
    expect(admitted.cutoffUtc).toBe(CUTOFF);
    expect(admitted.inputs.length).toBe(2);
    const first = admitted.inputs[0] as { source_ref: string; uri: string; tree: string; blob: string; raw_sha256: string };
    expect(first.source_ref).toBe("tiny:src/entry.ts");
    expect(first.uri).toBe(`git:${exp.commit}:src/entry.ts`);
    expect(first.tree).toBe(exp.tree);
    expect(first.blob).toBe(exp.sources[0]?.blob);
    expect(first.raw_sha256).toBe(`sha256:${exp.sources[0]?.raw_sha256}`);
    expect(admitted.sources.length).toBe(2);
    const view = admitted.sources[0] as { source_ref: string; path: string; bytes: Buffer; start: number; end: number };
    expect(view.source_ref).toBe("tiny:src/entry.ts");
    expect(view.path).toBe("src/entry.ts");
    expect(view.bytes.toString("utf8")).toBe(readFileSync(join(REPO, "tests/fixtures/corpus/tiny/src/entry.ts"), "utf8"));
    expect(view.start).toBe(0);
    expect(view.end).toBe(view.bytes.length);
  });

  it("the closed source_plan.inputs is derived in sorted source-row order", () => {
    const built = buildTinyRepo(scratch("corpus-p03-sorted-"));
    const { text, notice } = tinyPlan(built);
    const shuffled = mutate(text, (doc) => {
      const plan = doc["plan"] as Record<string, unknown>;
      plan["inputs"] = [...(plan["inputs"] as unknown[])].reverse();
      doc["source_versions"] = [...(doc["source_versions"] as unknown[])].reverse();
    });
    const { seen, extractor } = extractorOf();
    admit(shuffled, built.dir, notice, extractor);
    const admitted = seen[0] as AdmittedCommittedPlan;
    expect(admitted.inputs.map((i) => i.source_ref)).toEqual(["tiny:src/entry.ts", "tiny:src/route.ts"]);
  });

  it("a duplicate object key is refused by the strict intake", () => {
    const built = buildTinyRepo(scratch("corpus-p03-dupkey-"));
    const { text, notice } = tinyPlan(built);
    const duped = text.replace("{", '{"schema":"engram_corpus_committed_plan_v1",');
    const { extractor } = extractorOf();
    expect(() => admit(duped, built.dir, notice, extractor)).toThrow(StrictJsonError);
    expect(() => admit(duped, built.dir, notice, extractor)).toThrow(/duplicate-key/);
    expect(extractor).not.toHaveBeenCalled();
  });

  it("the same plan labelled graphlm_source_plan_v1 is refused before any extractor call", () => {
    const built = buildTinyRepo(scratch("corpus-p03-l11-"));
    const { text, notice } = tinyPlan(built);
    const relabelled = mutate(text, (doc) => {
      doc["schema"] = "graphlm_source_plan_v1";
    });
    const { extractor } = extractorOf();
    const error = refusal(() => admit(relabelled, built.dir, notice, extractor));
    expect(error.code).toBe("corpus-plan-schema");
    expect(error.message).toMatch(/graphlm_source_plan_v1/);
    expect(extractor).not.toHaveBeenCalled();
  });

  it("a dirty worktree file cannot alter the accepted bytes", () => {
    const exp = expected();
    const built = buildTinyRepo(scratch("corpus-p03-dirty-"));
    writeFileSync(join(built.dir, "src/entry.ts"), `${readFileSync(join(built.dir, "src/entry.ts"), "utf8")}\n// dirty\n`);
    const { text, notice } = tinyPlan(built);
    const { seen, extractor } = extractorOf();
    admit(text, built.dir, notice, extractor);
    const view = (seen[0] as AdmittedCommittedPlan).sources[0] as { bytes: Buffer };
    expect(`sha256:${sha256Hex(view.bytes)}`).toBe(`sha256:${exp.sources[0]?.raw_sha256}`);
    expect(view.bytes.toString("utf8")).toBe(readFileSync(join(REPO, "tests/fixtures/corpus/tiny/src/entry.ts"), "utf8"));
  });

  it("a symbolic link that leaves the plan cannot alter the accepted bytes", () => {
    const exp = expected();
    const built = buildTinyRepo(scratch("corpus-p03-symlink-"));
    const outside = join(scratch("corpus-p03-outside-"), "outside.txt");
    writeFileSync(outside, "outside\n");
    unlinkSync(join(built.dir, "src/entry.ts"));
    symlinkSync(outside, join(built.dir, "src/entry.ts"));
    const { text, notice } = tinyPlan(built);
    const { seen, extractor } = extractorOf();
    admit(text, built.dir, notice, extractor);
    const view = (seen[0] as AdmittedCommittedPlan).sources[0] as { bytes: Buffer };
    expect(`sha256:${sha256Hex(view.bytes)}`).toBe(`sha256:${exp.sources[0]?.raw_sha256}`);
  });

  it("a mismatched digest cannot alter the accepted bytes", () => {
    const built = buildTinyRepo(scratch("corpus-p03-digest-"));
    const { text, notice } = tinyPlan(built);
    const tampered = mutate(text, (doc) => {
      const inputs = (doc["plan"] as Record<string, unknown>)["inputs"] as Record<string, unknown>[];
      (inputs[0] as Record<string, unknown>)["raw_sha256"] = `sha256:${sha256Hex("tampered")}`;
    });
    const { extractor } = extractorOf();
    const error = refusal(() => admit(tampered, built.dir, notice, extractor));
    expect(error.code).toBe("corpus-digest-mismatch");
    expect(error.sources).toEqual(["tiny:src/entry.ts"]);
    expect(extractor).not.toHaveBeenCalled();
  });

  it("a committed symbolic link is refused as a non-member of the tree", () => {
    const built = buildTinyRepo(scratch("corpus-p03-treelink-"));
    const outside = join(scratch("corpus-p03-treelink-out-"), "outside.txt");
    writeFileSync(outside, "outside\n");
    unlinkSync(join(built.dir, "src/entry.ts"));
    symlinkSync(outside, join(built.dir, "src/entry.ts"));
    git(built.dir, "add", "src/entry.ts");
    git(built.dir, "commit", "-q", "-m", "link");
    const linked = {
      dir: built.dir,
      commit: git(built.dir, "rev-parse", "HEAD"),
      tree: git(built.dir, "rev-parse", "HEAD^{tree}"),
      blobs: {
        "src/entry.ts": git(built.dir, "rev-parse", "HEAD:src/entry.ts"),
        "src/route.ts": git(built.dir, "rev-parse", "HEAD:src/route.ts"),
      } as Record<string, string>,
    };
    const { text, notice } = tinyPlan(linked);
    const { extractor } = extractorOf();
    const error = refusal(() => admit(text, linked.dir, notice, extractor));
    expect(error.code).toBe("corpus-tree-membership");
    expect(error.sources).toEqual(["tiny:src/entry.ts"]);
    expect(extractor).not.toHaveBeenCalled();
  });

  it("a uri that does not supply the input path under the resolved commit is refused", () => {
    const built = buildTinyRepo(scratch("corpus-p03-uri-"));
    const { text, notice } = tinyPlan(built);
    const tampered = mutate(text, (doc) => {
      const inputs = (doc["plan"] as Record<string, unknown>)["inputs"] as Record<string, unknown>[];
      (inputs[0] as Record<string, unknown>)["uri"] = `git:${"2".repeat(40)}:src/entry.ts`;
    });
    const { extractor } = extractorOf();
    const error = refusal(() => admit(tampered, built.dir, notice, extractor));
    expect(error.code).toBe("corpus-uri-mismatch");
    expect(error.sources).toEqual(["tiny:src/entry.ts"]);
    expect(extractor).not.toHaveBeenCalled();
  });

  it("a uri whose path the source_ref does not name is refused", () => {
    const built = buildTinyRepo(scratch("corpus-p03-uri-path-"));
    const { text, notice } = tinyPlan(built);
    const tampered = mutate(text, (doc) => {
      const inputs = (doc["plan"] as Record<string, unknown>)["inputs"] as Record<string, unknown>[];
      (inputs[0] as Record<string, unknown>)["uri"] = `git:${built.commit}:other.ts`;
    });
    const { extractor } = extractorOf();
    const error = refusal(() => admit(tampered, built.dir, notice, extractor));
    expect(error.code).toBe("corpus-source-ref-mismatch");
    expect(error.sources).toEqual(["tiny:src/entry.ts"]);
    expect(extractor).not.toHaveBeenCalled();
  });

  it("a source_ref with no source_version row is refused", () => {
    const built = buildTinyRepo(scratch("corpus-p03-noversion-"));
    const { text, notice } = tinyPlan(built);
    const dropped = mutate(text, (doc) => {
      doc["source_versions"] = (doc["source_versions"] as unknown[]).slice(0, 1);
    });
    const { extractor } = extractorOf();
    const error = refusal(() => admit(dropped, built.dir, notice, extractor));
    expect(error.code).toBe("corpus-source-version-missing");
    expect(error.sources).toEqual(["tiny:src/route.ts"]);
    expect(extractor).not.toHaveBeenCalled();
  });

  it("a commit that does not resolve is refused", () => {
    const built = buildTinyRepo(scratch("corpus-p03-nocommit-"));
    const { text, notice } = tinyPlan(built);
    const ghost = "1".repeat(40);
    const tampered = mutate(text, (doc) => {
      const plan = doc["plan"] as Record<string, unknown>;
      const inputs = plan["inputs"] as Record<string, unknown>[];
      (inputs[0] as Record<string, unknown>)["uri"] = `git:${ghost}:src/entry.ts`;
      doc["source_versions"] = (doc["source_versions"] as unknown[]).map((v) =>
        (v as Record<string, unknown>)["source_ref"] === "tiny:src/entry.ts"
          ? { ...(v as Record<string, unknown>), source_version: ghost }
          : v,
      );
    });
    const { extractor } = extractorOf();
    const error = refusal(() => admit(tampered, built.dir, notice, extractor));
    expect(error.code).toBe("corpus-git-resolution");
    expect(error.sources).toEqual(["tiny:src/entry.ts"]);
    expect(extractor).not.toHaveBeenCalled();
  });

  it("a wrong notice digest is refused with the sources named", () => {
    const built = buildTinyRepo(scratch("corpus-p03-notice-"));
    const { text } = tinyPlan(built);
    const wrong = Buffer.from("wrong notice\n", "utf8");
    const { extractor } = extractorOf();
    const error = refusal(() => admit(text, built.dir, wrong, extractor));
    expect(error.code).toBe("corpus-notice-mismatch");
    expect(error.sources).toEqual(["tiny:src/entry.ts", "tiny:src/route.ts"]);
    expect(error.message).toMatch(/tiny:src\/entry\.ts/);
    expect(extractor).not.toHaveBeenCalled();
  });

  it("a purpose outside the plan is refused with the sources named", () => {
    const built = buildTinyRepo(scratch("corpus-p03-purpose-"));
    const { text, notice } = tinyPlan(built);
    const { extractor } = extractorOf();
    const error = refusal(() => admit(text, built.dir, notice, extractor, "training", "train"));
    expect(error.code).toBe("corpus-purpose-mismatch");
    expect(error.sources).toEqual(["tiny:src/entry.ts", "tiny:src/route.ts"]);
    expect(error.message).toMatch(/evaluation/);
    expect(extractor).not.toHaveBeenCalled();
  });

  it("a split outside the plan is refused with the sources named", () => {
    const built = buildTinyRepo(scratch("corpus-p03-split-"));
    const { text, notice } = tinyPlan(built);
    const { extractor } = extractorOf();
    const error = refusal(() => admit(text, built.dir, notice, extractor, "evaluation", "test"));
    expect(error.code).toBe("corpus-split-mismatch");
    expect(error.sources).toEqual(["tiny:src/entry.ts", "tiny:src/route.ts"]);
    expect(error.message).toMatch(/train/);
    expect(extractor).not.toHaveBeenCalled();
  });

  it("a commit after the cutoff is refused with the source named", () => {
    const built = buildTinyRepo(scratch("corpus-p03-cutoff-"));
    const notice = readFileSync(join(REPO, "tests/fixtures/corpus/tiny/NOTICE"));
    const plan = buildCommittedPlan(pins(), built, `sha256:${sha256Hex(notice)}`, "2026-01-01T00:00:00Z");
    const { extractor } = extractorOf();
    const error = refusal(() => admit(JSON.stringify(plan), built.dir, notice, extractor));
    expect(error.code).toBe("corpus-cutoff-exceeded");
    expect(error.sources).toEqual(["tiny:src/entry.ts"]);
    expect(extractor).not.toHaveBeenCalled();
  });

  it("a cutoff that is not a date is refused", () => {
    const built = buildTinyRepo(scratch("corpus-p03-badcutoff-"));
    const { text, notice } = tinyPlan(built);
    const bad = mutate(text, (doc) => {
      doc["cutoff_utc"] = "not-a-date";
    });
    const { extractor } = extractorOf();
    const error = refusal(() => admit(bad, built.dir, notice, extractor));
    expect(error.code).toBe("corpus-cutoff-invalid");
    expect(extractor).not.toHaveBeenCalled();
  });

  it("a duplicated source_ref is refused", () => {
    const built = buildTinyRepo(scratch("corpus-p03-dupref-"));
    const { text, notice } = tinyPlan(built);
    const duped = mutate(text, (doc) => {
      const plan = doc["plan"] as Record<string, unknown>;
      plan["inputs"] = [...(plan["inputs"] as unknown[]), ...(plan["inputs"] as unknown[]).slice(0, 1)];
    });
    const { extractor } = extractorOf();
    const error = refusal(() => admit(duped, built.dir, notice, extractor));
    expect(error.code).toBe("corpus-source-ref-duplicate");
    expect(error.sources).toEqual(["tiny:src/entry.ts"]);
    expect(extractor).not.toHaveBeenCalled();
  });

  it("two source_version rows for one source_ref are refused", () => {
    const built = buildTinyRepo(scratch("corpus-p03-dupversion-"));
    const { text, notice } = tinyPlan(built);
    const duped = mutate(text, (doc) => {
      doc["source_versions"] = [...(doc["source_versions"] as unknown[]), ...(doc["source_versions"] as unknown[]).slice(0, 1)];
    });
    const { extractor } = extractorOf();
    const error = refusal(() => admit(duped, built.dir, notice, extractor));
    expect(error.code).toBe("corpus-source-version-duplicate");
    expect(error.sources).toEqual(["tiny:src/entry.ts"]);
    expect(extractor).not.toHaveBeenCalled();
  });

  it("a commit that resolves to another tree is refused", () => {
    const exp = expected();
    const built = buildTinyRepo(scratch("corpus-p03-tree-"));
    const { text, notice } = tinyPlan(built);
    writeFileSync(join(built.dir, "notes.txt"), "Unrelated control file.\n");
    git(built.dir, "add", "notes.txt");
    git(built.dir, "commit", "-q", "-m", "control");
    const moved = git(built.dir, "rev-parse", "HEAD^{tree}");
    expect(moved).not.toBe(exp.tree);
    const tampered = mutate(text, (doc) => {
      const plan = doc["plan"] as Record<string, unknown>;
      for (const input of plan["inputs"] as Record<string, unknown>[]) input["tree"] = moved;
      for (const version of doc["source_versions"] as Record<string, unknown>[]) version["tree"] = moved;
    });
    const { extractor } = extractorOf();
    const error = refusal(() => admit(tampered, built.dir, notice, extractor));
    expect(error.code).toBe("corpus-tree-mismatch");
    expect(error.sources).toEqual(["tiny:src/entry.ts"]);
    expect(extractor).not.toHaveBeenCalled();
  });

  it("a source_version that names a moving ref is refused before any extractor call", () => {
    const built = buildTinyRepo(scratch("corpus-p03-head-"));
    const { text, notice } = tinyPlan(built);
    const moved = mutate(text, (doc) => {
      for (const v of doc["source_versions"] as Record<string, unknown>[]) v["source_version"] = "HEAD";
      for (const i of (doc["plan"] as Record<string, unknown>)["inputs"] as Record<string, unknown>[]) {
        i["uri"] = String(i["uri"]).replace(/^git:[0-9a-f]{40}:/, "git:HEAD:");
      }
    });
    const { extractor } = extractorOf();
    const error = refusal(() => admit(moved, built.dir, notice, extractor));
    expect(error.code).toBe("corpus-plan-shape");
    expect(extractor).not.toHaveBeenCalled();
  });

  it("an orphan source_version row is refused with the ghost named", () => {
    const built = buildTinyRepo(scratch("corpus-p03-orphan-"));
    const { text, notice } = tinyPlan(built);
    const ghosted = mutate(text, (doc) => {
      (doc["source_versions"] as unknown[]).push({ source_ref: "tiny:ghost.ts", source_version: "d".repeat(40), tree: "e".repeat(40), blob: "f".repeat(40) });
    });
    const { extractor } = extractorOf();
    const error = refusal(() => admit(ghosted, built.dir, notice, extractor));
    expect(error.code).toBe("corpus-source-version-orphan");
    expect(error.sources).toEqual(["tiny:ghost.ts"]);
    expect(extractor).not.toHaveBeenCalled();
  });

  it("a cutoff_ref that diverges from cutoff_utc is refused with the sources named", () => {
    const built = buildTinyRepo(scratch("corpus-p03-cutref-"));
    const { text, notice } = tinyPlan(built);
    const diverged = mutate(text, (doc) => {
      (doc["plan"] as Record<string, unknown>)["cutoff_ref"] = "1999-01-01T00:00:00Z";
    });
    const { extractor } = extractorOf();
    const error = refusal(() => admit(diverged, built.dir, notice, extractor));
    expect(error.code).toBe("corpus-cutoff-ref-mismatch");
    expect(error.sources).toEqual(["tiny:src/entry.ts", "tiny:src/route.ts"]);
    expect(extractor).not.toHaveBeenCalled();
  });

  it("an inputs blob that lies about the tree blob is refused", () => {
    const built = buildTinyRepo(scratch("corpus-p03-inputblob-"));
    const { text, notice } = tinyPlan(built);
    const lied = mutate(text, (doc) => {
      const inputs = (doc["plan"] as Record<string, unknown>)["inputs"] as Record<string, unknown>[];
      (inputs[0] as Record<string, unknown>)["blob"] = "d".repeat(40);
    });
    const { extractor } = extractorOf();
    const error = refusal(() => admit(lied, built.dir, notice, extractor));
    expect(error.code).toBe("corpus-blob-mismatch");
    expect(error.sources).toEqual(["tiny:src/entry.ts"]);
    expect(extractor).not.toHaveBeenCalled();
  });

  it("a uri that escapes the plan root is refused with corpus-path-escape", () => {
    const built = buildTinyRepo(scratch("corpus-p03-escape-"));
    const { text, notice } = tinyPlan(built);
    const escaped = mutate(text, (doc) => {
      const plan = doc["plan"] as Record<string, unknown>;
      const inputs = plan["inputs"] as Record<string, unknown>[];
      (inputs[0] as Record<string, unknown>)["uri"] = `git:${built.commit}:../outside`;
      (inputs[0] as Record<string, unknown>)["source_ref"] = "tiny:../outside";
      for (const v of doc["source_versions"] as Record<string, unknown>[]) {
        if (v["source_ref"] === "tiny:src/entry.ts") v["source_ref"] = "tiny:../outside";
      }
    });
    const { extractor } = extractorOf();
    const error = refusal(() => admit(escaped, built.dir, notice, extractor));
    expect(error.code).toBe("corpus-path-escape");
    expect(error.sources).toEqual(["tiny:../outside"]);
    expect(extractor).not.toHaveBeenCalled();
  });

  it("a blob that overflows the read buffer is refused with corpus-blob-too-large", () => {
    const built = buildTinyRepo(scratch("corpus-p03-huge-"));
    const { text, notice } = tinyPlan(built);
    const live = liveCommittedPlanGit();
    const overflow = new Error("stdout maxBuffer length exceeded");
    const git = { ...live, readBlob: (): Buffer => { throw overflow; } };
    const { extractor } = extractorOf();
    const error = refusal(() => admitCommittedPlan({ planText: text, repoDir: built.dir, purpose: "evaluation", split: "train", notice, extractor, git }));
    expect(error.code).toBe("corpus-blob-too-large");
    expect(error.sources).toEqual(["tiny:src/entry.ts"]);
    expect(extractor).not.toHaveBeenCalled();
  });

  it("an executable regular file is admitted", () => {
    const built = buildTinyRepo(scratch("corpus-p03-exec-"));
    const { text, notice } = tinyPlan(built);
    const live = liveCommittedPlanGit();
    const git = {
      ...live,
      treeEntry: (repoDir: string, tree: string, path: string) => {
        const entry = live.treeEntry(repoDir, tree, path);
        return entry === null ? null : { mode: "100755", blob: entry.blob };
      },
    };
    const { seen, extractor } = extractorOf();
    const out = admitCommittedPlan({ planText: text, repoDir: built.dir, purpose: "evaluation", split: "train", notice, extractor, git });
    expect(out).toBe("extracted");
    expect((seen[0] as AdmittedCommittedPlan).sources).toHaveLength(2);
  });

  it("the same plan labelled graphlm_source_plan_v1 fails the published L11 schema", async () => {
    const built = buildTinyRepo(scratch("corpus-p03-l11schema-"));
    const { text } = tinyPlan(built);
    const relabelled = JSON.parse(mutate(text, (doc) => {
      doc["schema"] = "graphlm_source_plan_v1";
    })) as unknown;
    const { default: Ajv2020 } = await import("ajv/dist/2020.js");
    const l11 = JSON.parse(readFileSync(join(REPO, "tests/fixtures/corpus/l04/schemas/source-plan-v1.json"), "utf8"));
    const ajv = new Ajv2020({ allErrors: true, strict: true, validateFormats: false });
    const validate = ajv.compile(l11) as (doc: unknown) => boolean;
    expect(validate(relabelled)).toBe(false);
  });
});

describe("P03 source bytes guard", () => {
  it("the hand-written check and the schema file agree on the accepting plan and every refusal vector", async () => {
    const { default: Ajv2020 } = await import("ajv/dist/2020.js");
    const schemaDoc = JSON.parse(readFileSync(join(REPO, "contracts/engram-corpus-committed-plan-v1.json"), "utf8"));
    const l04 = JSON.parse(readFileSync(join(REPO, "tests/fixtures/corpus/l04/schemas/fixture-release-v1.json"), "utf8"));
    const oidNode = { type: "string", pattern: "^[0-9a-f]{40}([0-9a-f]{24})?$" };
    const wantPlan = structuredClone(l04["properties"]["source_plan"]);
    wantPlan["properties"]["inputs"]["items"]["properties"]["tree"] = oidNode;
    wantPlan["properties"]["inputs"]["items"]["properties"]["blob"] = oidNode;
    const wantVersions = structuredClone(l04["properties"]["source_versions"]);
    for (const key of ["source_version", "tree", "blob"]) wantVersions["items"]["properties"][key] = oidNode;
    expect(schemaDoc["properties"]["plan"]).toEqual(wantPlan);
    expect(schemaDoc["properties"]["source_versions"]).toEqual(wantVersions);
    const ajv = new Ajv2020({ allErrors: true, strict: true });
    const validate = ajv.compile(schemaDoc) as (doc: unknown) => boolean;
    const vectors: [string, unknown][] = [
      ["accept", shapeDoc()],
      ["label", { ...shapeDoc(), schema: "graphlm_source_plan_v1" }],
      ["missing-key", (() => { const d = shapeDoc(); delete (d["plan"] as Record<string, unknown>)["split"]; return d; })()],
      ["extra-key", (() => { const d = shapeDoc(); (d["plan"] as Record<string, unknown>)["extra"] = 1; return d; })()],
      ["extra-version-key", (() => { const d = shapeDoc(); ((d["source_versions"] as Record<string, unknown>[])[0] as Record<string, unknown>)["extra"] = 1; return d; })()],
      ["no-inputs", (() => { const d = shapeDoc(); (d["plan"] as Record<string, unknown>)["inputs"] = []; return d; })()],
      ["bad-digest", (() => { const d = shapeDoc(); d["notice_sha256"] = "9e42"; return d; })()],
      ["bad-pin", (() => { const d = shapeDoc(); (d["producer_pins"] as Record<string, unknown>)["extractor"] = "nope"; return d; })()],
      ["empty-scope", (() => { const d = shapeDoc(); (d["plan"] as Record<string, unknown>)["scope_ref"] = ""; return d; })()],
      ["dup-cluster", (() => { const d = shapeDoc(); (((d["plan"] as Record<string, unknown>)["inputs"] as Record<string, unknown>[])[0] as Record<string, unknown>)["dedup_clusters"] = ["c", "c"]; return d; })()],
      ["bad-version-oid", (() => { const d = shapeDoc(); ((d["source_versions"] as Record<string, unknown>[])[0] as Record<string, unknown>)["source_version"] = "HEAD"; return d; })()],
      ["bad-tree-oid", (() => { const d = shapeDoc(); (((d["plan"] as Record<string, unknown>)["inputs"] as Record<string, unknown>[])[0] as Record<string, unknown>)["tree"] = "xyz"; return d; })()],
      ["bad-split", (() => { const d = shapeDoc(); (d["plan"] as Record<string, unknown>)["split"] = "dev"; return d; })()],
      ["null", null],
    ];
    expect(validate(vectors[0]?.[1])).toBe(true);
    expect(committedPlanShapeOk(vectors[0]?.[1])).toBe(true);
    for (const [name, doc] of vectors) {
      expect([name, validate(doc)]).toEqual([name, committedPlanShapeOk(doc)]);
    }
  });
});
