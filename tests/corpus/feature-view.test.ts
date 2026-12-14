import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { admitFeatureView, assertSurfacesClean, buildFeatureSurfaces, featureDigest, FeatureViewError, resolveFeatureEvidence, scanSurfaces } from "../../src/corpus/feature-view.js";
import { configurationPins, FragmentCatalogue, snapshotFragment } from "../../src/corpus/fragment-input.js";
import { gitObjectId } from "../../src/corpus/pilot-objects.js";
import type { AdmittedCommittedPlan } from "../../src/corpus/sources.js";

const sha = (data: string | Buffer): string => `sha256:${createHash("sha256").update(data).digest("hex")}`;
// Planted marks and suffix-only answers are assembled at run time, never spelled in an allowed file.
const suffixMark = ["C06", "SUFFIX", "MARK"].join("-");
const futureMark = ["C06", "FUTURE", "FIX", "MARK"].join("-");
const hiddenMark = ["C06", "HIDDEN", "MARK"].join("-");
const suffixAnswer = ["suffix", "Only", "Answer"].join("");
const futureAnswer = ["future", "Fix", "Answer"].join("");
const hiddenAnswer = ["hidden", "Only", "Answer"].join("");
const MAIN = "src/main.ts", HIDDEN = "src/hidden.ts";
const MAIN_REF = `feat:${MAIN}`, HIDDEN_REF = `feat:${HIDDEN}`;
const PREFIX = "export function alpha() { return 1; }\nexport function entry() { return alpha(); }\n";
const PREFIX_LEN = Buffer.byteLength(PREFIX);
const suffixText = (name: string, mark: string): string => `export function ${name}() { return "${mark}"; }\n`;
const FULL_ONE = PREFIX + suffixText(suffixAnswer, suffixMark);
const FULL_TWO = PREFIX + suffixText(futureAnswer, futureMark);
const HIDDEN_TEXT = suffixText(hiddenAnswer, hiddenMark);
const NOTICE = Buffer.from("c06 fixture notice\n", "utf8");
const CUTOFF = "2026-01-03T00:00:00Z";

function cleanEnv(): Record<string, string | undefined> {
  const env: Record<string, string | undefined> = { ...process.env };
  for (const k of ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_COMMON_DIR"]) delete env[k];
  env["GIT_CONFIG_GLOBAL"] = "/dev/null"; env["GIT_CONFIG_SYSTEM"] = "/dev/null";
  env["GIT_AUTHOR_NAME"] = "engram-corpus-fixture"; env["GIT_AUTHOR_EMAIL"] = "engram-corpus-fixture@localhost";
  env["GIT_AUTHOR_DATE"] = "2026-01-02T00:00:00+00:00"; env["GIT_COMMITTER_NAME"] = "engram-corpus-fixture";
  env["GIT_COMMITTER_EMAIL"] = "engram-corpus-fixture@localhost"; env["GIT_COMMITTER_DATE"] = "2026-01-02T00:00:00+00:00";
  return env;
}
const git = (repo: string, ...args: string[]): string => execFileSync("git", args, { cwd: repo, encoding: "utf8", env: cleanEnv() }).trim();

interface Built { dir: string; commit: string; tree: string; blobs: Record<string, string>; }
let root: string; let repoOne: Built; let repoTwo: Built;
function buildRepo(name: string, files: Record<string, string>): Built {
  const dir = join(root, name);
  mkdirSync(dir, { recursive: true });
  git(dir, "init", "-q");
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(join(dir, dirname(path)), { recursive: true });
    writeFileSync(join(dir, path), content, "utf8");
  }
  git(dir, "add", "--", ...Object.keys(files));
  git(dir, "commit", "-q", "-m", name);
  const blobs: Record<string, string> = {};
  for (const path of Object.keys(files)) blobs[path] = git(dir, "rev-parse", `HEAD:${path}`);
  return { dir, commit: git(dir, "rev-parse", "HEAD"), tree: git(dir, "rev-parse", "HEAD^{tree}"), blobs };
}
function planTextFor(repo: Built, files: Record<string, string>): string {
  const inputs = Object.keys(files).map((path) => ({
    source_ref: `feat:${path}`, uri: `git:${repo.commit}:${path}`, tree: repo.tree, blob: repo.blobs[path],
    raw_sha256: sha(files[path] as string), dedup_clusters: [] as string[],
  }));
  return JSON.stringify({
    schema: "engram_corpus_committed_plan_v1",
    plan: {
      scope_ref: "feat", purpose_ref: "evaluation", permitted_use: "conformance", family_id: "feat-family",
      split: "train", cutoff_ref: CUTOFF, grouping: "single", exclusions: [], inputs,
    },
    source_versions: inputs.map((i) => ({ source_ref: i.source_ref, source_version: repo.commit, tree: i.tree, blob: i.blob })),
    notice_sha256: sha(NOTICE), cutoff_utc: CUTOFF,
    producer_pins: { extractor: sha("c06-extractor"), grammar: sha("c06-grammar"), profile: configurationPins({}).profile },
  });
}
const FILES_ONE = { [MAIN]: FULL_ONE, [HIDDEN]: HIDDEN_TEXT };
const FILES_TWO = { [MAIN]: FULL_TWO, [HIDDEN]: HIDDEN_TEXT };
type Extractor = (admitted: AdmittedCommittedPlan) => AdmittedCommittedPlan;
function admit(repo: Built, files: Record<string, string>, prefixes: ReadonlyMap<string, number>, extractor?: Extractor): AdmittedCommittedPlan {
  return admitFeatureView({
    planText: planTextFor(repo, files), repoDir: repo.dir, purpose: "evaluation", split: "train", notice: NOTICE,
    prefixes, extractor: extractor ?? ((a) => a),
  });
}
const prefixMap = (): Map<string, number> => new Map([[MAIN_REF, PREFIX_LEN]]);
function forbiddenFor(repo: Built, fullMain: string): string[] {
  return [
    suffixMark, futureMark, hiddenMark, suffixAnswer, futureAnswer, hiddenAnswer,
    repo.blobs[MAIN] as string, repo.blobs[HIDDEN] as string, repo.tree, repo.commit,
    sha(fullMain), sha(FULL_ONE), sha(FULL_TWO), sha(HIDDEN_TEXT),
    Buffer.from(suffixMark, "utf8").toString("base64url"), Buffer.from(suffixMark, "utf8").toString("base64"),
  ];
}
beforeAll(() => {
  const tmp = resolve(".tmp");
  mkdirSync(tmp, { recursive: true });
  root = mkdtempSync(join(tmp, "c06-"));
  repoOne = buildRepo("one", FILES_ONE);
  repoTwo = buildRepo("two", FILES_TWO);
});
afterAll(() => { if (root) rmSync(root, { recursive: true, force: true }); });

test("re-extracts from the authorized prefix only and derives its membership", () => {
  const spy = vi.fn((a: AdmittedCommittedPlan): AdmittedCommittedPlan => a);
  const admitted = admit(repoOne, FILES_ONE, prefixMap(), spy);
  expect(spy).toHaveBeenCalledTimes(1);
  const seen = spy.mock.calls[0]?.[0] as AdmittedCommittedPlan;
  expect(seen.sources).toHaveLength(1);
  const view = seen.sources[0] as AdmittedCommittedPlan["sources"][number];
  expect(view.bytes.toString("utf8")).toBe(PREFIX);
  expect(view.start).toBe(0);
  expect(view.end).toBe(PREFIX_LEN);
  const input = seen.inputs[0] as AdmittedCommittedPlan["inputs"][number];
  expect(input.source_ref).toBe(MAIN_REF);
  expect(input.raw_sha256).toBe(sha(PREFIX));
  expect(input.blob).toBe(gitObjectId("blob", Buffer.from(PREFIX, "utf8")));
  expect(input.blob).not.toBe(repoOne.blobs[MAIN]);
  expect(input.tree).not.toBe(repoOne.tree);
  expect(input.uri.startsWith(`git:${repoOne.commit}:`)).toBe(false);
  expect(input.uri.endsWith(`:prefix:${MAIN}`)).toBe(true);
  expect(input.dedup_clusters).toEqual([]);
  expect(admitted.inputs).toEqual(seen.inputs);
});

test("withholds a planned source that has no authorized prefix", () => {
  const admitted = admit(repoOne, FILES_ONE, prefixMap());
  expect(admitted.sources.map((s) => s.source_ref)).toEqual([MAIN_REF]);
  expect(admitted.inputs.map((i) => i.source_ref)).toEqual([MAIN_REF]);
  expect(JSON.stringify(admitted.inputs)).not.toContain(HIDDEN_REF);
  expect(JSON.stringify(admitted.inputs)).not.toContain(hiddenMark);
});

test("scans clean on every feature surface and the scanner catches a planted probe", () => {
  const admitted = admit(repoOne, FILES_ONE, prefixMap());
  const surfaces = buildFeatureSurfaces(admitted);
  const forbidden = forbiddenFor(repoOne, FULL_ONE);
  expect(scanSurfaces(surfaces, forbidden)).toEqual([]);
  expect(scanSurfaces({ inputs: admitted.inputs }, forbidden)).toEqual([]);
  expect(() => assertSurfacesClean(surfaces, forbidden)).not.toThrow();
  expect(scanSurfaces({ probe: suffixMark }, [suffixMark])).toEqual(["probe"]);
  expect(scanSurfaces({ probe: sha(suffixMark) }, [suffixMark])).toEqual(["probe"]);
  expect(scanSurfaces({ probe: Buffer.from(suffixMark, "utf8").toString("base64url") }, [suffixMark])).toEqual(["probe"]);
  let caught: unknown;
  try { assertSurfacesClean({ probe: suffixMark }, [suffixMark]); } catch (error) { caught = error; }
  expect(caught).toBeInstanceOf(FeatureViewError);
  expect((caught as FeatureViewError).code).toBe("corpus-feature-canary");
  expect((caught as Error).message).not.toContain(suffixMark);
});

test("keeps the feature digest and surfaces identical under a suffix change and a later fix", () => {
  const one = admit(repoOne, FILES_ONE, prefixMap());
  const two = admit(repoTwo, FILES_TWO, prefixMap());
  expect(featureDigest(two)).toBe(featureDigest(one));
  expect(buildFeatureSurfaces(two)).toEqual(buildFeatureSurfaces(one));
  expect(scanSurfaces(buildFeatureSurfaces(two), forbiddenFor(repoTwo, FULL_TWO))).toEqual([]);
});

test("leaves no derived answer of the original blob on the feature side", () => {
  const surfaces = buildFeatureSurfaces(admit(repoOne, FILES_ONE, prefixMap()));
  expect(surfaces.aliases.map((a) => a.name)).toEqual(["alpha", "entry"]);
  expect(surfaces.postings.map((p) => p.token)).toContain("alpha");
  expect(surfaces.postings.map((p) => p.token)).toContain("entry");
  expect(surfaces.postings.map((p) => p.token)).not.toContain(suffixAnswer);
  expect(surfaces.postings.map((p) => p.token)).not.toContain(hiddenAnswer);
  expect(surfaces.excerpts).toEqual([{ source_ref: MAIN_REF, key: sha(PREFIX), text: PREFIX }]);
  expect(surfaces.rows).toHaveLength(1);
  expect(surfaces.rows[0]).toMatchObject({ source_ref: MAIN_REF, raw_sha256: sha(PREFIX), byte_length: String(PREFIX_LEN) });
  expect(surfaces.fragments).toHaveLength(1);
  expect(surfaces.fragments[0]?.input_digest).toBe(sha(PREFIX));
  expect(surfaces.fragments[0]?.covered_ranges).toEqual([{ sourceRef: MAIN_REF, startUtf8: 0, endUtf8: PREFIX_LEN }]);
  expect(scanSurfaces(surfaces, forbiddenFor(repoOne, FULL_ONE))).toEqual([]);
});

test("resolves evidence inside the prefix and refuses handles past it", () => {
  const admitted = admit(repoOne, FILES_ONE, prefixMap());
  const surfaces = buildFeatureSurfaces(admitted);
  const alpha = surfaces.evidenceHandles.find((h) => h.token === "alpha");
  expect(alpha).toBeDefined();
  expect(resolveFeatureEvidence(admitted, alpha as NonNullable<typeof alpha>).toString("utf8")).toBe("alpha");
  const past = { ...(alpha as NonNullable<typeof alpha>), end: String(PREFIX_LEN + 1) };
  expect(() => resolveFeatureEvidence(admitted, past)).toThrow(/corpus-feature-evidence/);
  const forged = { ...(alpha as NonNullable<typeof alpha>), slice_sha256: sha("forged slice") };
  expect(() => resolveFeatureEvidence(admitted, forged)).toThrow(/corpus-feature-evidence/);
  const foreign = { ...(alpha as NonNullable<typeof alpha>), source_ref: HIDDEN_REF };
  expect(() => resolveFeatureEvidence(admitted, foreign)).toThrow(/corpus-feature-evidence/);
  for (const handle of surfaces.evidenceHandles) {
    expect(Number(handle.end)).toBeLessThanOrEqual(PREFIX_LEN);
    expect(handle.source_sha256).toBe(sha(PREFIX));
  }
});

test("admits the prefix fragment and refuses a fragment frozen from the full blob", () => {
  const admitted = admit(repoOne, FILES_ONE, prefixMap());
  const surfaces = buildFeatureSurfaces(admitted);
  const catalogue = new FragmentCatalogue(admitted);
  expect(catalogue.admitFragment(surfaces.fragments[0], MAIN_REF).status).toBe("stored");
  const pins = (surfaces.fragments[0] as NonNullable<(typeof surfaces.fragments)[number]>).pins;
  const full = snapshotFragment({
    fragment_id: "full:probe", origin: MAIN_REF, mode: "ast", sourceBytes: Buffer.from(FULL_ONE, "utf8"),
    extraction: { nodes: [], edges: [] }, diagnostics: [],
    coveredRanges: [{ sourceRef: MAIN_REF, startUtf8: 0, endUtf8: Buffer.byteLength(FULL_ONE) }], pins,
  });
  expect(() => catalogue.admitFragment(full, MAIN_REF)).toThrow(/corpus-fragment-bad-digest/);
});

test("refuses bad prefix lengths and a split character before any extraction", () => {
  for (const length of [0, -1, 1.5, Buffer.byteLength(FULL_ONE) + 1]) {
    const spy = vi.fn((a: AdmittedCommittedPlan): AdmittedCommittedPlan => a);
    expect(() => admit(repoOne, FILES_ONE, new Map([[MAIN_REF, length]]), spy)).toThrow(/corpus-prefix-range/);
    expect(spy).not.toHaveBeenCalled();
  }
  const accented = "export function alpha() { return \"é\"; }\n" + suffixText(suffixAnswer, suffixMark);
  const repo = buildRepo("accent", { [MAIN]: accented, [HIDDEN]: HIDDEN_TEXT });
  const files = { [MAIN]: accented, [HIDDEN]: HIDDEN_TEXT };
  const at = Buffer.byteLength(accented.slice(0, accented.indexOf("é")), "utf8");
  const spy = vi.fn((a: AdmittedCommittedPlan): AdmittedCommittedPlan => a);
  expect(() => admit(repo, files, new Map([[MAIN_REF, at + 1]]), spy)).toThrow(/corpus-prefix-boundary/);
  expect(spy).not.toHaveBeenCalled();
  const whole = admit(repo, files, new Map([[MAIN_REF, at + 2]]));
  expect(whole.sources[0]?.bytes.toString("utf8")).toContain("é");
});

test("refuses a prefix for an unknown source before any extraction", () => {
  const spy = vi.fn((a: AdmittedCommittedPlan): AdmittedCommittedPlan => a);
  const prefixes = new Map<string, number>([[MAIN_REF, PREFIX_LEN], ["feat:src/absent.ts", 1]]);
  expect(() => admit(repoOne, FILES_ONE, prefixes, spy)).toThrow(/corpus-prefix-unknown/);
  expect(spy).not.toHaveBeenCalled();
});

test("derives membership even when the authorized prefix is the whole blob", () => {
  const admitted = admit(repoOne, FILES_ONE, new Map([[MAIN_REF, Buffer.byteLength(FULL_ONE)]]));
  expect(admitted.sources[0]?.bytes.toString("utf8")).toBe(FULL_ONE);
  expect(admitted.inputs[0]?.raw_sha256).toBe(sha(FULL_ONE));
  expect(admitted.inputs[0]?.blob).toBe(repoOne.blobs[MAIN]);
  expect(admitted.inputs[0]?.tree).not.toBe(repoOne.tree);
  expect(admitted.inputs[0]?.uri).not.toContain(repoOne.commit);
});

test("the allowed files carry no canary or derived answer", () => {
  const forbidden = [...forbiddenFor(repoOne, FULL_ONE), ...forbiddenFor(repoTwo, FULL_TWO)];
  for (const rel of ["src/corpus/feature-view.ts", "src/corpus/sources.ts", "tests/corpus/feature-view.test.ts"]) {
    expect(scanSurfaces({ [rel]: readFileSync(rel, "utf8") }, forbidden)).toEqual([]);
  }
});
