import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";

import { buildCommittedPlan, buildTinyRepo, sha256Hex } from "../fixtures/corpus/tiny-repo.js";
import {
  admitCommittedPlan,
  liveCommittedPlanGit,
  type AdmittedCommittedPlan,
} from "../../src/corpus/sources.js";
import {
  checkSplitPreflight,
  SplitRefusalError,
  type SplitAdmission,
  type SplitGrouping,
  type SplitLink,
} from "../../src/corpus/split.js";

const REPO = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const CUTOFF = "2026-01-03T00:00:00Z";
const ENTRY = "tiny:src/entry.ts";
const ROUTE = "tiny:src/route.ts";
const EXTRA = "tiny:src/extra.ts";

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
function gitBytes(repo: string, ...args: string[]): Buffer {
  return execFileSync("git", args, { cwd: repo, encoding: "buffer", env: cleanEnv() }) as Buffer;
}

function admittedTiny(): { plan: AdmittedCommittedPlan; at: string } {
  const built = buildTinyRepo(scratch("corpus-p04-"));
  const notice = readFileSync(join(REPO, "tests/fixtures/corpus/tiny/NOTICE"));
  const pins = {
    extractor: `sha256:${sha256Hex("corpus-extractor")}`,
    grammar: `sha256:${sha256Hex("corpus-grammar")}`,
    profile: `sha256:${sha256Hex("corpus-profile")}`,
  };
  const text = JSON.stringify(buildCommittedPlan(pins, built, `sha256:${sha256Hex(notice)}`, CUTOFF));
  let plan!: AdmittedCommittedPlan;
  admitCommittedPlan({ planText: text, repoDir: built.dir, purpose: "evaluation", split: "train", notice, extractor: (a) => { plan = a; return "ok"; } });
  return { plan, at: liveCommittedPlanGit().commitTime(built.dir, built.commit) };
}

function threeFilePlan(): { plan: AdmittedCommittedPlan; at: string } {
  const built = buildTinyRepo(scratch("corpus-p04-three-"));
  writeFileSync(join(built.dir, "src/extra.ts"), "export const extra = 1;\n");
  git(built.dir, "add", "src/extra.ts");
  git(built.dir, "commit", "-q", "-m", "third source");
  const commit = git(built.dir, "rev-parse", "HEAD");
  const tree = git(built.dir, "rev-parse", "HEAD^{tree}");
  const blobOf = (path: string): string => git(built.dir, "rev-parse", `HEAD:${path}`);
  const rawOf = (blob: string): string => `sha256:${sha256Hex(gitBytes(built.dir, "cat-file", "blob", blob))}`;
  const paths = ["src/entry.ts", "src/route.ts", "src/extra.ts"];
  const notice = readFileSync(join(REPO, "tests/fixtures/corpus/tiny/NOTICE"));
  const pins = {
    extractor: `sha256:${sha256Hex("corpus-extractor")}`,
    grammar: `sha256:${sha256Hex("corpus-grammar")}`,
    profile: `sha256:${sha256Hex("corpus-profile")}`,
  };
  const doc = {
    schema: "engram_corpus_committed_plan_v1",
    plan: {
      scope_ref: "tiny",
      purpose_ref: "evaluation",
      permitted_use: "conformance",
      family_id: "tiny-family",
      split: "train",
      cutoff_ref: CUTOFF,
      grouping: "single",
      exclusions: [],
      inputs: paths.map((path) => ({
        source_ref: `tiny:${path}`,
        uri: `git:${commit}:${path}`,
        tree,
        blob: blobOf(path),
        raw_sha256: rawOf(blobOf(path)),
        dedup_clusters: [],
      })),
    },
    source_versions: paths.map((path) => ({ source_ref: `tiny:${path}`, source_version: commit, tree, blob: blobOf(path) })),
    notice_sha256: `sha256:${sha256Hex(notice)}`,
    cutoff_utc: CUTOFF,
    producer_pins: pins,
  };
  const text = JSON.stringify(doc);
  let plan!: AdmittedCommittedPlan;
  admitCommittedPlan({ planText: text, repoDir: built.dir, purpose: "evaluation", split: "train", notice, extractor: (a) => { plan = a; return "ok"; } });
  return { plan, at: liveCommittedPlanGit().commitTime(built.dir, commit) };
}
function grouping(refs: string[], at: string, opts?: Partial<SplitGrouping>): SplitGrouping {
  return {
    families: Object.fromEntries(refs.map((r) => [r, "tiny-family"])),
    splits: Object.fromEntries(refs.map((r) => [r, "train"])),
    committedAt: Object.fromEntries(refs.map((r) => [r, at])),
    links: [],
    exclusions: [],
    ...opts,
  };
}
function refusalOf(fn: () => unknown): SplitRefusalError {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(SplitRefusalError);
    return error as SplitRefusalError;
  }
  throw new Error("expected a SplitRefusalError");
}
function extractorOf() {
  const seen: SplitAdmission[] = [];
  const extractor = vi.fn((admission: SplitAdmission): string => {
    seen.push(admission);
    return "split-ok";
  });
  return { seen, extractor };
}

describe("P04 split preflight", () => {
  it("the one-family, one-split plan of the tiny fixture passes", () => {
    const { plan, at } = admittedTiny();
    const { seen, extractor } = extractorOf();
    const out = checkSplitPreflight(plan, grouping([ENTRY, ROUTE], at), extractor);
    expect(out).toBe("split-ok");
    expect(extractor).toHaveBeenCalledTimes(1);
    const admission = seen[0] as SplitAdmission;
    expect(admission.members.map((m) => m.source_ref)).toEqual([ENTRY, ROUTE]);
    expect(admission.members[0]).toEqual({ source_ref: ENTRY, family: "tiny-family", split: "train", committedAt: at, parents: [] });
    expect(admission.components).toEqual([[ENTRY, ROUTE]]);
    expect(admission.sources.map((s) => s.source_ref)).toEqual([ENTRY, ROUTE]);
  });

  it("a missing family assignment is quarantined and the refusal names the source", () => {
    const { plan, at } = admittedTiny();
    const { extractor } = extractorOf();
    const error = refusalOf(() => checkSplitPreflight(plan, grouping([ENTRY, ROUTE], at, { families: { [ENTRY]: "tiny-family", [ROUTE]: null } }), extractor));
    expect(error.name).toBe("SplitRefusalError");
    expect(error.code).toBe("corpus-split-family-missing");
    expect(error.disposition).toBe("quarantine");
    expect(error.sources).toEqual([ROUTE]);
    expect(extractor).not.toHaveBeenCalled();
  });

  it("a missing split assignment is refused and the extractor is not called", () => {
    const { plan, at } = admittedTiny();
    const { extractor } = extractorOf();
    const error = refusalOf(() => checkSplitPreflight(plan, grouping([ENTRY, ROUTE], at, { splits: { [ENTRY]: "train", [ROUTE]: undefined } }), extractor));
    expect(error.code).toBe("corpus-split-assignment-missing");
    expect(error.disposition).toBe("refused");
    expect(error.sources).toEqual([ROUTE]);
    expect(extractor).not.toHaveBeenCalled();
  });

  it("a missing commit time is refused and the extractor is not called", () => {
    const { plan, at } = admittedTiny();
    const { extractor } = extractorOf();
    const error = refusalOf(() => checkSplitPreflight(plan, grouping([ENTRY, ROUTE], at, { committedAt: { [ENTRY]: at, [ROUTE]: undefined } }), extractor));
    expect(error.code).toBe("corpus-split-time-missing");
    expect(error.disposition).toBe("refused");
    expect(error.sources).toEqual([ROUTE]);
    expect(extractor).not.toHaveBeenCalled();
  });

  it("the versioned boilerplate exclusions are applied before grouping", () => {
    const { plan, at } = admittedTiny();
    const { seen, extractor } = extractorOf();
    const out = checkSplitPreflight(
      plan,
      grouping([ENTRY, ROUTE], at, {
        splits: { [ENTRY]: "train", [ROUTE]: "test" },
        tags: { [ROUTE]: ["boilerplate/v3"] },
        exclusions: ["boilerplate/v3"],
        links: [{ kind: "fork", a: ENTRY, b: ROUTE }],
      }),
      extractor,
    );
    expect(out).toBe("split-ok");
    const admission = seen[0] as SplitAdmission;
    expect(admission.members.map((m) => m.source_ref)).toEqual([ENTRY]);
    expect(admission.components).toEqual([[ENTRY]]);
    expect(admission.sources.map((s) => s.source_ref)).toEqual([ENTRY]);
  });

  it("a retained exact duplicate in one split passes", () => {
    const { plan, at } = admittedTiny();
    const { seen, extractor } = extractorOf();
    checkSplitPreflight(
      plan,
      grouping([ENTRY, ROUTE], at, { links: [{ kind: "exact-duplicate", a: ENTRY, b: ROUTE, retained: true }] }),
      extractor,
    );
    expect((seen[0] as SplitAdmission).components).toEqual([[ENTRY, ROUTE]]);
  });

  it("a link kind outside the closed set is refused", () => {
    const { plan, at } = admittedTiny();
    const { extractor } = extractorOf();
    const error = refusalOf(() =>
      checkSplitPreflight(plan, grouping([ENTRY, ROUTE], at, { links: [{ kind: "clone", a: ENTRY, b: ROUTE } as unknown as SplitLink] }), extractor),
    );
    expect(error.code).toBe("corpus-split-unknown-link");
    expect(error.sources).toEqual([ENTRY, ROUTE]);
    expect(extractor).not.toHaveBeenCalled();
  });

  it("a link that names a source outside the plan is refused", () => {
    const { plan, at } = admittedTiny();
    const { extractor } = extractorOf();
    const error = refusalOf(() =>
      checkSplitPreflight(plan, grouping([ENTRY, ROUTE], at, { links: [{ kind: "fork", a: ENTRY, b: "tiny:missing.ts" }] }), extractor),
    );
    expect(error.code).toBe("corpus-split-unknown-link");
    expect(error.sources).toEqual([ENTRY, "tiny:missing.ts"]);
    expect(extractor).not.toHaveBeenCalled();
  });

  it("a renamed exact duplicate in another split is refused and both sources are named", () => {
    const { plan, at } = admittedTiny();
    const { extractor } = extractorOf();
    const error = refusalOf(() =>
      checkSplitPreflight(
        plan,
        grouping([ENTRY, ROUTE], at, {
          splits: { [ENTRY]: "train", [ROUTE]: "test" },
          links: [{ kind: "exact-duplicate", a: ENTRY, b: ROUTE, retained: true }],
        }),
        extractor,
      ),
    );
    expect(error.code).toBe("corpus-split-duplicate-across-splits");
    expect(error.disposition).toBe("refused");
    expect(error.sources).toEqual([ENTRY, ROUTE]);
    expect(extractor).not.toHaveBeenCalled();
  });

  it("an unretained duplicate carries no retained edge and passes", () => {
    const { plan, at } = admittedTiny();
    const { seen, extractor } = extractorOf();
    const out = checkSplitPreflight(
      plan,
      grouping([ENTRY, ROUTE], at, {
        families: { [ENTRY]: "fam-a", [ROUTE]: "fam-b" },
        links: [{ kind: "exact-duplicate", a: ENTRY, b: ROUTE, retained: false }],
      }),
      extractor,
    );
    expect(out).toBe("split-ok");
    expect((seen[0] as SplitAdmission).components).toEqual([[ENTRY], [ROUTE]]);
  });

  it("a transitive clone or fork that crosses splits is refused and the crossing component is named", () => {
    const { plan, at } = threeFilePlan();
    const { extractor } = extractorOf();
    const error = refusalOf(() =>
      checkSplitPreflight(
        plan,
        grouping([ENTRY, ROUTE, EXTRA], at, {
          splits: { [ENTRY]: "train", [ROUTE]: "train", [EXTRA]: "test" },
          links: [
            { kind: "fork", a: ENTRY, b: ROUTE },
            { kind: "derivative", a: ROUTE, b: EXTRA },
          ],
        }),
        extractor,
      ),
    );
    expect(error.code).toBe("corpus-split-component-crosses-splits");
    expect(error.disposition).toBe("refused");
    expect(error.sources).toEqual([ENTRY, EXTRA, ROUTE]);
    expect(error.component).toEqual([ENTRY, EXTRA, ROUTE]);
    expect(extractor).not.toHaveBeenCalled();
  });

  it("one connected component in one split passes with three sources", () => {
    const { plan, at } = threeFilePlan();
    const { seen, extractor } = extractorOf();
    checkSplitPreflight(
      plan,
      grouping([ENTRY, ROUTE, EXTRA], at, {
        links: [
          { kind: "fork", a: ENTRY, b: ROUTE },
          { kind: "derivative", a: ROUTE, b: EXTRA },
        ],
      }),
      extractor,
    );
    expect((seen[0] as SplitAdmission).components).toEqual([[ENTRY, EXTRA, ROUTE]]);
  });

  it("a source after the cutoff is refused with the source named", () => {
    const { plan, at } = admittedTiny();
    const { extractor } = extractorOf();
    const error = refusalOf(() =>
      checkSplitPreflight(plan, grouping([ENTRY, ROUTE], at, { committedAt: { [ENTRY]: at, [ROUTE]: "2026-02-01T00:00:00Z" } }), extractor),
    );
    expect(error.code).toBe("corpus-split-cutoff-exceeded");
    expect(error.disposition).toBe("refused");
    expect(error.sources).toEqual([ROUTE]);
    expect(extractor).not.toHaveBeenCalled();
  });

  it("an unresolved required parent is refused with the source named", () => {
    const { plan, at } = admittedTiny();
    const { extractor } = extractorOf();
    const error = refusalOf(() =>
      checkSplitPreflight(plan, grouping([ENTRY, ROUTE], at, { parents: { [ENTRY]: ["tiny:missing.ts"] } }), extractor),
    );
    expect(error.code).toBe("corpus-split-parent-unresolved");
    expect(error.disposition).toBe("refused");
    expect(error.sources).toEqual([ENTRY]);
    expect(extractor).not.toHaveBeenCalled();
  });

  it("an excluded parent is not required", () => {
    const { plan, at } = admittedTiny();
    const { seen, extractor } = extractorOf();
    const out = checkSplitPreflight(
      plan,
      grouping([ENTRY, ROUTE], at, {
        tags: { [ROUTE]: ["boilerplate/v3"] },
        exclusions: ["boilerplate/v3"],
        parents: { [ENTRY]: [ROUTE] },
      }),
      extractor,
    );
    expect(out).toBe("split-ok");
    expect((seen[0] as SplitAdmission).members.map((m) => m.source_ref)).toEqual([ENTRY]);
  });

  it("sources that share a family but sit in different splits are refused with the component named", () => {
    const { plan, at } = admittedTiny();
    const { extractor } = extractorOf();
    const error = refusalOf(() => checkSplitPreflight(plan, grouping([ENTRY, ROUTE], at, { splits: { [ENTRY]: "train", [ROUTE]: "test" } }), extractor));
    expect(error.code).toBe("corpus-split-component-crosses-splits");
    expect(error.disposition).toBe("refused");
    expect(error.sources).toEqual([ENTRY, ROUTE]);
    expect(error.component).toEqual([ENTRY, ROUTE]);
    expect(extractor).not.toHaveBeenCalled();
  });

  it("a retained near-duplicate edge that crosses splits is refused with the component named", () => {
    const { plan, at } = admittedTiny();
    const { extractor } = extractorOf();
    const error = refusalOf(() =>
      checkSplitPreflight(
        plan,
        grouping([ENTRY, ROUTE], at, {
          families: { [ENTRY]: "fam-a", [ROUTE]: "fam-b" },
          splits: { [ENTRY]: "train", [ROUTE]: "test" },
          links: [{ kind: "near-duplicate", a: ENTRY, b: ROUTE }],
        }),
        extractor,
      ),
    );
    expect(error.code).toBe("corpus-split-component-crosses-splits");
    expect(error.disposition).toBe("refused");
    expect(error.sources).toEqual([ENTRY, ROUTE]);
    expect(error.component).toEqual([ENTRY, ROUTE]);
    expect(extractor).not.toHaveBeenCalled();
  });

  it("a family edge inside one split gives a single component", () => {
    const { plan, at } = admittedTiny();
    const { seen, extractor } = extractorOf();
    checkSplitPreflight(
      plan,
      grouping([ENTRY, ROUTE], at, {
        families: { [ENTRY]: "fam-a", [ROUTE]: "fam-b" },
        links: [{ kind: "family", a: ENTRY, b: ROUTE }],
      }),
      extractor,
    );
    expect((seen[0] as SplitAdmission).components).toEqual([[ENTRY, ROUTE]]);
  });

  it("a grouping that re-splits the admitted train plan to test is refused with the source named", () => {
    const { plan, at } = admittedTiny();
    expect(plan.planSplit).toBe("train");
    expect(plan.familyId).toBe("tiny-family");
    expect(plan.producerPins.extractor).toMatch(/^sha256:[0-9a-f]{64}$/);
    const { extractor } = extractorOf();
    const error = refusalOf(() => checkSplitPreflight(plan, grouping([ENTRY, ROUTE], at, { splits: { [ENTRY]: "test", [ROUTE]: "test" } }), extractor));
    expect(error.code).toBe("corpus-split-plan-mismatch");
    expect(error.disposition).toBe("refused");
    expect(error.sources).toEqual([ENTRY]);
    expect(extractor).not.toHaveBeenCalled();
  });

  it("an all-excluded plan is refused with the sources named", () => {
    const { plan, at } = admittedTiny();
    const { extractor } = extractorOf();
    const error = refusalOf(() =>
      checkSplitPreflight(plan, grouping([ENTRY, ROUTE], at, { tags: { [ENTRY]: ["boilerplate/v3"], [ROUTE]: ["boilerplate/v3"] }, exclusions: ["boilerplate/v3"] }), extractor),
    );
    expect(error.code).toBe("corpus-split-all-excluded");
    expect(error.disposition).toBe("refused");
    expect(error.sources).toEqual([ENTRY, ROUTE]);
    expect(extractor).not.toHaveBeenCalled();
  });
});
