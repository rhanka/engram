import { mkdtempSync, readFileSync, rmSync } from "node:fs";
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

const scratchDirs: string[] = [];
afterEach(() => {
  while (scratchDirs.length > 0) rmSync(scratchDirs.pop() as string, { recursive: true, force: true });
});
function scratch(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  scratchDirs.push(dir);
  return dir;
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
    expect(admission.components).toEqual([[ENTRY], [ROUTE]]);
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
});
