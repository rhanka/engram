import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { admitFeatureView, assertSurfacesClean, buildFeatureSurfaces, featureDigest, FeatureViewError, resolveFeatureEvidence, scanSurfaces } from "../../src/corpus/feature-view.js";
import { configurationPins, FragmentCatalogue, snapshotFragment } from "../../src/corpus/fragment-input.js";
import { gitObjectId } from "../../src/corpus/pilot-objects.js";
import { admitCommittedPlan, CommittedPlanError, isPrefixAdmission, liveCommittedPlanGit, prefixAdmissionSnapshot, type AdmittedCommittedPlan } from "../../src/corpus/sources.js";

const sha = (data: string | Buffer): string => `sha256:${createHash("sha256").update(data).digest("hex")}`;
// Planted marks and suffix-only answers are assembled at run time, never spelled in an allowed file.
const suffixMark = ["C06", "SUFFIX", "MARK"].join("-");
const futureMark = ["C06", "FUTURE", "FIX", "MARK"].join("-");
const hiddenMark = ["C06", "HIDDEN", "MARK"].join("-");
const suffixAnswer = ["suffix", "Only", "Answer"].join("");
const futureAnswer = ["future", "Fix", "Answer"].join("");
const hiddenAnswer = ["hidden", "Only", "Answer"].join("");
const hiddenAltAnswer = ["hidden", "Rival", "Answer"].join("");
const FIXED_ENTRY = ["fixed", "Entry"].join("");
const MAIN = "src/main.ts", HIDDEN = "src/hidden.ts";
const MAIN_REF = `feat:${MAIN}`, HIDDEN_REF = `feat:${HIDDEN}`;
// The withheld artifact is a test, not an ordinary module: it carries the answer it expects.
const HIDDEN_TEST = ["tests", "hidden", "entry.test.ts"].join("/");
const HIDDEN_TEST_REF = `feat:${HIDDEN_TEST}`;
const POST_CUTOFF = "2026-02-01T00:00:00+00:00";
const PREFIX = "export function alpha() { return 1; }\nexport function entry() { return alpha(); }\n";
const PREFIX_LEN = Buffer.byteLength(PREFIX);
const suffixText = (name: string, mark: string): string => `export function ${name}() { return "${mark}"; }\n`;
const hiddenTestText = (answer: string): string => [
  `// withheld artifact ${hiddenMark}`,
  'import { expect, test } from "vitest";',
  'import { entry } from "../../src/main.js";',
  `test("entry answers", () => { expect(entry()).toBe("${answer}"); });`,
].join("\n");
const FULL_ONE = PREFIX + suffixText(suffixAnswer, suffixMark);
const FULL_TWO = PREFIX + suffixText(futureAnswer, futureMark);
const FIXED_ONE = PREFIX + suffixText(futureAnswer, futureMark) + `export function ${FIXED_ENTRY}() { return alpha(); }\n`;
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
const gitAt = (date: string, repo: string, ...args: string[]): string =>
  execFileSync("git", args, { cwd: repo, encoding: "utf8", env: { ...cleanEnv(), GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } }).trim();

interface Built { dir: string; commit: string; tree: string; blobs: Record<string, string>; }
let root: string; let repoOne: Built; let repoTwo: Built; let repoAlt: Built; let repoFuture: { base: Built; head: Built };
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
// A real later descendant commit, dated after the cutoff: the plan still pins the pre-cutoff commit.
function buildFuture(repo: Built, date: string, files: Record<string, string>): { base: Built; head: Built } {
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(join(repo.dir, dirname(path)), { recursive: true });
    writeFileSync(join(repo.dir, path), content, "utf8");
  }
  gitAt(date, repo.dir, "add", "--", ...Object.keys(files));
  gitAt(date, repo.dir, "commit", "-q", "-m", "future fix");
  const blobs = { ...repo.blobs };
  for (const path of Object.keys(files)) blobs[path] = git(repo.dir, "rev-parse", `HEAD:${path}`);
  const head = { dir: repo.dir, commit: git(repo.dir, "rev-parse", "HEAD"), tree: git(repo.dir, "rev-parse", "HEAD^{tree}"), blobs };
  return { base: repo, head };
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
const FILES_ONE = { [MAIN]: FULL_ONE, [HIDDEN]: HIDDEN_TEXT, [HIDDEN_TEST]: hiddenTestText(hiddenAnswer) };
const FILES_TWO = { [MAIN]: FULL_TWO, [HIDDEN]: HIDDEN_TEXT, [HIDDEN_TEST]: hiddenTestText(hiddenAnswer) };
const FILES_ALT = { [MAIN]: FULL_ONE, [HIDDEN]: HIDDEN_TEXT, [HIDDEN_TEST]: hiddenTestText(hiddenAltAnswer) };
const FILES_FIXED = { [MAIN]: FIXED_ONE, [HIDDEN]: HIDDEN_TEXT, [HIDDEN_TEST]: hiddenTestText(hiddenAnswer) };
type Extractor = (admitted: AdmittedCommittedPlan) => AdmittedCommittedPlan;
function admit(repo: Built, files: Record<string, string>, prefixes: ReadonlyMap<string, number>, extractor?: Extractor): AdmittedCommittedPlan {
  return admitFeatureView({
    planText: planTextFor(repo, files), repoDir: repo.dir, purpose: "evaluation", split: "train", notice: NOTICE,
    prefixes, extractor: extractor ?? ((a) => a),
  });
}
const prefixMap = (): Map<string, number> => new Map([[MAIN_REF, PREFIX_LEN]]);
const codeOf = (fn: () => unknown): string => {
  try { fn(); } catch (error) { return error instanceof FeatureViewError ? error.code : `untyped:${String(error)}`; }
  return "no-throw";
};
function forbiddenFor(repo: Built, fullMain: string): string[] {
  return [
    suffixMark, futureMark, hiddenMark, suffixAnswer, futureAnswer, hiddenAnswer, hiddenAltAnswer, HIDDEN_TEST, HIDDEN_TEST_REF,
    repo.blobs[MAIN] as string, repo.blobs[HIDDEN] as string, repo.blobs[HIDDEN_TEST] as string, repo.tree, repo.commit,
    sha(fullMain), sha(FULL_ONE), sha(FULL_TWO), sha(HIDDEN_TEXT), sha(hiddenTestText(hiddenAnswer)),
    Buffer.from(suffixMark, "utf8").toString("base64url"), Buffer.from(suffixMark, "utf8").toString("base64"),
  ];
}
beforeAll(() => {
  const tmp = resolve(".tmp");
  mkdirSync(tmp, { recursive: true });
  root = mkdtempSync(join(tmp, "c06-"));
  repoOne = buildRepo("one", FILES_ONE);
  repoTwo = buildRepo("two", FILES_TWO);
  repoAlt = buildRepo("alt", FILES_ALT);
  repoFuture = buildFuture(buildRepo("future", FILES_ONE), POST_CUTOFF, { [MAIN]: FIXED_ONE });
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

test("scans clean on every feature surface and the scanner catches a planted probe", async () => {
  const admitted = admit(repoOne, FILES_ONE, prefixMap());
  const surfaces = await buildFeatureSurfaces(admitted);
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

test("keeps the feature digest and surfaces identical under a suffix change and a later fix", async () => {
  const one = admit(repoOne, FILES_ONE, prefixMap());
  const two = admit(repoTwo, FILES_TWO, prefixMap());
  expect(featureDigest(two)).toBe(featureDigest(one));
  const surfacesOne = await buildFeatureSurfaces(one);
  const surfacesTwo = await buildFeatureSurfaces(two);
  expect(surfacesTwo).toEqual(surfacesOne);
  expect(scanSurfaces(surfacesTwo, forbiddenFor(repoTwo, FULL_TWO))).toEqual([]);
});

test("leaves no derived answer of the original blob on the feature side", async () => {
  const surfaces = await buildFeatureSurfaces(admit(repoOne, FILES_ONE, prefixMap()));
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

test("resolves evidence inside the prefix and refuses handles past it", async () => {
  const admitted = admit(repoOne, FILES_ONE, prefixMap());
  const surfaces = await buildFeatureSurfaces(admitted);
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

test("admits the prefix fragment and refuses a fragment frozen from the full blob", async () => {
  const admitted = admit(repoOne, FILES_ONE, prefixMap());
  const surfaces = await buildFeatureSurfaces(admitted);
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

test("derives a prefix-only admission identity that ignores the changed suffix", () => {
  const one = admit(repoOne, FILES_ONE, prefixMap());
  const two = admit(repoTwo, FILES_TWO, prefixMap());
  expect(one.inputSha256).toMatch(/^sha256:[0-9a-f]{64}$/);
  expect(one.inputSha256).not.toBe(sha(planTextFor(repoOne, FILES_ONE)));
  expect(one.inputSha256).not.toBe(sha(planTextFor(repoTwo, FILES_TWO)));
  expect(two.inputSha256).toBe(one.inputSha256);
  expect(two).toEqual(one);
  expect(JSON.stringify(two)).toBe(JSON.stringify(one));
});

test("refuses a feature view without authorized prefixes and an unrestricted plan", async () => {
  const args = { planText: planTextFor(repoOne, FILES_ONE), repoDir: repoOne.dir, purpose: "evaluation", split: "train", notice: NOTICE };
  const spy = vi.fn((a: AdmittedCommittedPlan): AdmittedCommittedPlan => a);
  expect(codeOf(() => admitFeatureView({ ...args, extractor: spy } as never))).toBe("corpus-feature-prefix");
  expect(codeOf(() => admitFeatureView({ ...args, prefixes: undefined, extractor: spy } as never))).toBe("corpus-feature-prefix");
  expect(codeOf(() => admitFeatureView({ ...args, prefixes: new Map<string, number>(), extractor: spy } as never))).toBe("corpus-feature-prefix");
  expect(spy).not.toHaveBeenCalled();
  const unrestricted = admitCommittedPlan({ ...args, extractor: (a: AdmittedCommittedPlan) => a });
  expect(unrestricted.sources[0]?.bytes.toString("utf8")).toBe(FULL_ONE);
  await expect(buildFeatureSurfaces(unrestricted)).rejects.toThrow(/corpus-feature-unrestricted/);
  expect(codeOf(() => featureDigest(unrestricted))).toBe("corpus-feature-unrestricted");
  const prefix = await buildFeatureSurfaces(admit(repoOne, FILES_ONE, prefixMap()));
  const handle = prefix.evidenceHandles[0] as NonNullable<(typeof prefix.evidenceHandles)[number]>;
  expect(codeOf(() => resolveFeatureEvidence(unrestricted, handle))).toBe("corpus-feature-unrestricted");
  const copy = { ...admit(repoOne, FILES_ONE, prefixMap()) };
  await expect(buildFeatureSurfaces(copy)).rejects.toThrow(/corpus-feature-unrestricted/);
});

test("isolates a later descendant commit that fixes the file after the cutoff", async () => {
  const before = admit(repoOne, FILES_ONE, prefixMap());
  const after = admit(repoFuture.base, FILES_ONE, prefixMap());
  expect(after.sources.map((s) => s.source_ref)).toEqual([MAIN_REF]);
  expect(featureDigest(after)).toBe(featureDigest(before));
  const surfaces = await buildFeatureSurfaces(after);
  expect(surfaces).toEqual(await buildFeatureSurfaces(before));
  expect(surfaces.aliases.map((a) => a.name)).toEqual(["alpha", "entry"]);
  const payload = JSON.stringify(surfaces);
  expect(payload).not.toContain(FIXED_ENTRY);
  expect(payload).not.toContain(futureMark);
  const forbidden = [...forbiddenFor(repoFuture.base, FULL_ONE), futureMark, futureAnswer, FIXED_ENTRY, sha(FIXED_ONE), repoFuture.head.commit, repoFuture.head.tree, repoFuture.head.blobs[MAIN] as string];
  expect(scanSurfaces(surfaces, forbidden)).toEqual([]);
  expect(scanSurfaces({ inputs: after.inputs, sources: after.sources.map((s) => ({ source_ref: s.source_ref, path: s.path, tree: s.tree, blob: s.blob })) }, forbidden)).toEqual([]);
  expect(() => admit(repoFuture.head, FILES_FIXED, prefixMap())).toThrow(/corpus-cutoff-exceeded/);
});

test("withholds a hidden test artifact that carries an answer", async () => {
  const spy = vi.fn((a: AdmittedCommittedPlan): AdmittedCommittedPlan => a);
  const admitted = admit(repoOne, FILES_ONE, prefixMap(), spy);
  const seen = spy.mock.calls[0]?.[0] as AdmittedCommittedPlan;
  expect(seen.sources.map((s) => s.source_ref)).toEqual([MAIN_REF]);
  expect(seen.inputs.map((i) => i.source_ref)).toEqual([MAIN_REF]);
  const surfaces = await buildFeatureSurfaces(admitted);
  expect(scanSurfaces(surfaces, [...forbiddenFor(repoOne, FULL_ONE), hiddenAnswer, hiddenAltAnswer, hiddenMark])).toEqual([]);
  expect(JSON.stringify({ inputs: admitted.inputs, surfaces })).not.toContain(HIDDEN_TEST);
  const alt = admit(repoAlt, FILES_ALT, prefixMap());
  expect(alt.inputSha256).toBe(admitted.inputSha256);
  expect(alt).toEqual(admitted);
  expect(await buildFeatureSurfaces(alt)).toEqual(surfaces);
  expect(featureDigest(alt)).toBe(featureDigest(admitted));
});

test("derives fragment nodes and edges from the authorized prefix only", async () => {
  const admitted = admit(repoOne, FILES_ONE, prefixMap());
  const surfaces = await buildFeatureSurfaces(admitted);
  const fragment = surfaces.fragments[0] as NonNullable<(typeof surfaces.fragments)[number]>;
  expect(fragment.payload.nodes.map((n) => n.label)).toEqual(["alpha", "entry"]);
  expect(fragment.payload.nodes.map((n) => n.id)).toEqual([`${MAIN_REF}#alpha`, `${MAIN_REF}#entry`]);
  expect(fragment.payload.nodes.every((n) => n.file_type === "code" && n.source_file === MAIN)).toBe(true);
  const located = fragment.payload.nodes.map((n) => String(n.source_location));
  expect(located).toEqual(["bytes:16-21", "bytes:54-59"]);
  expect(located.every((l) => Number(l.split("-")[1]) <= PREFIX_LEN)).toBe(true);
  expect(fragment.payload.edges).toHaveLength(1);
  expect(fragment.payload.edges[0]).toMatchObject({
    source: `${MAIN_REF}#entry`, target: `${MAIN_REF}#alpha`, relation: "calls", confidence: "EXTRACTED", source_file: MAIN,
  });
  const payload = JSON.stringify(fragment.payload);
  expect(payload).toContain("alpha");
  expect(payload).toContain("entry");
  expect(payload).not.toContain(suffixAnswer);
  expect(payload).not.toContain(hiddenAnswer);
  expect(new FragmentCatalogue(admitted).admitFragment(fragment, MAIN_REF).status).toBe("stored");
  expect(scanSurfaces({ fragments: surfaces.fragments }, forbiddenFor(repoOne, FULL_ONE))).toEqual([]);
});

test("scans binary and top-level key representations instead of dropping them", () => {
  const binary = Buffer.from(suffixMark, "utf8");
  expect(scanSurfaces({ probe: binary }, [suffixMark])).toEqual(["probe"]);
  expect(scanSurfaces({ probe: { deep: binary } }, [suffixMark])).toEqual(["probe"]);
  expect(scanSurfaces({ excerpts: [{ text: binary }] }, [suffixMark])).toEqual(["excerpts"]);
  expect(scanSurfaces({ [suffixMark]: 1 }, [suffixMark])).toEqual(["key#0"]);
  expect(scanSurfaces({ probe: { type: "Buffer", data: ["not-bytes"] } }, [suffixMark])).toEqual([]);
  const caught = (() => { try { assertSurfacesClean({ [suffixMark]: 1 }, [suffixMark]); } catch (error) { return error as FeatureViewError; } return null; })();
  expect(caught?.code).toBe("corpus-feature-canary");
  expect((caught as Error).message).not.toContain(suffixMark);
});

test("refuses a handle whose token does not match the resolved bytes", async () => {
  const admitted = admit(repoOne, FILES_ONE, prefixMap());
  const surfaces = await buildFeatureSurfaces(admitted);
  const alpha = surfaces.evidenceHandles.find((h) => h.token === "alpha") as NonNullable<(typeof surfaces.evidenceHandles)[number]>;
  expect(resolveFeatureEvidence(admitted, alpha).toString("utf8")).toBe("alpha");
  expect(() => resolveFeatureEvidence(admitted, { ...alpha, token: "alphx" })).toThrow(/corpus-feature-evidence/);
  expect(() => resolveFeatureEvidence(admitted, { ...alpha, token: "" })).toThrow(/corpus-feature-evidence/);
});

test("Object.assign of an unrestricted admission changes no feature surface", async () => {
  const prefix = admit(repoOne, FILES_ONE, prefixMap());
  const before = await buildFeatureSurfaces(prefix);
  const digest = featureDigest(prefix);
  const unrestricted = admitCommittedPlan({
    planText: planTextFor(repoOne, FILES_ONE), repoDir: repoOne.dir, purpose: "evaluation", split: "train", notice: NOTICE, extractor: (a) => a,
  });
  Object.assign(prefix, unrestricted);
  prefix.sources[0]?.bytes.fill(88);
  const after = await buildFeatureSurfaces(prefix);
  expect(after).toEqual(before);
  expect(featureDigest(prefix)).toBe(digest);
  expect(scanSurfaces(after, forbiddenFor(repoOne, FULL_ONE))).toEqual([]);
  const alpha = after.evidenceHandles.find((h) => h.token === "alpha") as NonNullable<(typeof after.evidenceHandles)[number]>;
  expect(resolveFeatureEvidence(prefix, alpha).toString("utf8")).toBe("alpha");
  const fresh = admit(repoOne, FILES_ONE, prefixMap());
  const freshBefore = await buildFeatureSurfaces(fresh);
  fresh.sources[0]?.bytes.fill(88);
  const freshInput = fresh.inputs[0];
  if (freshInput) freshInput.raw_sha256 = sha("mutated input");
  expect(await buildFeatureSurfaces(fresh)).toEqual(freshBefore);
});

test("scans a Buffer-shaped plain object as an ordinary object", () => {
  expect(scanSurfaces({ probe: { type: "Buffer", data: [65], leak: suffixMark } }, [suffixMark])).toEqual(["probe"]);
  expect(scanSurfaces({ probe: new Uint8Array(Buffer.from(suffixMark, "utf8")) }, [suffixMark])).toEqual(["probe"]);
  expect(scanSurfaces({ probe: { type: "Buffer", data: [65] } }, [suffixMark])).toEqual([]);
});

test("a string literal naming a callee yields no call edge", async () => {
  const text = 'export function alpha() { return 1; }\nexport function entry() { return "alpha("; }\n';
  const repo = buildRepo("stringcall", { [MAIN]: text, [HIDDEN]: HIDDEN_TEXT });
  const files = { [MAIN]: text, [HIDDEN]: HIDDEN_TEXT };
  const admitted = admit(repo, files, new Map([[MAIN_REF, Buffer.byteLength(text)]]));
  const surfaces = await buildFeatureSurfaces(admitted);
  expect(surfaces.fragments[0]?.payload.nodes.map((n) => n.label)).toEqual(["alpha", "entry"]);
  expect(surfaces.fragments[0]?.payload.edges).toEqual([]);
});

const detachBuffer = (view: Uint8Array, ab: ArrayBuffer): void => {
  (globalThis as unknown as { structuredClone: (value: unknown, options: { transfer: ArrayBuffer[] }) => unknown }).structuredClone(view, { transfer: [ab] });
};

test("r3_snapshot-mutation: prefixAdmissionSnapshot returns defensive copies", async () => {
  const admitted = admit(repoOne, FILES_ONE, prefixMap());
  const before = await buildFeatureSurfaces(admitted);
  const digestBefore = featureDigest(admitted);
  const snapOne = prefixAdmissionSnapshot(admitted);
  const snapTwo = prefixAdmissionSnapshot(admitted);
  expect(snapOne).toBeDefined();
  expect(snapTwo).toBeDefined();
  expect(snapOne).not.toBe(snapTwo);
  expect(snapOne?.sources[0]?.bytes).not.toBe(snapTwo?.sources[0]?.bytes);
  snapOne?.sources[0]?.bytes.fill(88);
  expect(snapTwo?.sources[0]?.bytes.toString("utf8")).toBe(PREFIX);
  expect(await buildFeatureSurfaces(admitted)).toEqual(before);
  expect(featureDigest(admitted)).toBe(digestBefore);
  const alpha = before.evidenceHandles.find((h) => h.token === "alpha") as NonNullable<(typeof before.evidenceHandles)[number]>;
  expect(resolveFeatureEvidence(admitted, alpha).toString("utf8")).toBe("alpha");
  expect(isPrefixAdmission(admitted)).toBe(true);
  expect(isPrefixAdmission({ ...admitted })).toBe(false);
});

test("r3_dangling-private: a private caller emits no dangling call edge", async () => {
  const text = "export function alpha() { return 1; }\nfunction helper() { alpha(); }\n";
  const repo = buildRepo("dangleprivate", { [MAIN]: text, [HIDDEN]: HIDDEN_TEXT });
  const files = { [MAIN]: text, [HIDDEN]: HIDDEN_TEXT };
  const admitted = admit(repo, files, new Map([[MAIN_REF, Buffer.byteLength(text)]]));
  const surfaces = await buildFeatureSurfaces(admitted);
  expect(surfaces.fragments[0]?.payload.nodes.map((n) => n.label)).toEqual(["alpha"]);
  expect(surfaces.fragments[0]?.payload.edges).toEqual([]);
});

test("r3_dangling-nested: a nested private caller emits no dangling call edge", async () => {
  const text = "export function alpha() { return 1; }\nexport function entry() { function inner() { alpha(); } return inner(); }\n";
  const repo = buildRepo("danglenested", { [MAIN]: text, [HIDDEN]: HIDDEN_TEXT });
  const files = { [MAIN]: text, [HIDDEN]: HIDDEN_TEXT };
  const admitted = admit(repo, files, new Map([[MAIN_REF, Buffer.byteLength(text)]]));
  const surfaces = await buildFeatureSurfaces(admitted);
  expect(surfaces.fragments[0]?.payload.nodes.map((n) => n.label)).toEqual(["alpha", "entry"]);
  expect(surfaces.fragments[0]?.payload.edges).toEqual([]);
});

test("r3_admit-accessor-prefix-flip: the extractor never sees full bytes behind a flipping getter", async () => {
  const spy = vi.fn((a: AdmittedCommittedPlan): AdmittedCommittedPlan => a);
  const map = prefixMap();
  let reads = 0;
  const args: Record<string, unknown> = {
    planText: planTextFor(repoOne, FILES_ONE), repoDir: repoOne.dir, purpose: "evaluation", split: "train", notice: NOTICE, extractor: spy,
  };
  Object.defineProperty(args, "prefixes", { enumerable: true, get() { return reads++ < 2 ? map : undefined; } });
  const admitted = admitFeatureView(args as never);
  expect(spy).toHaveBeenCalledTimes(1);
  const seen = spy.mock.calls[0]?.[0] as AdmittedCommittedPlan;
  expect(seen.sources.map((s) => s.bytes.toString("utf8"))).toEqual([PREFIX]);
  const surfaces = await buildFeatureSurfaces(admitted);
  expect(scanSurfaces(surfaces, forbiddenFor(repoOne, FULL_ONE))).toEqual([]);
});

test("r3_handle-accessor-twice: resolve reads each handle field once", async () => {
  const admitted = admit(repoOne, FILES_ONE, prefixMap());
  const surfaces = await buildFeatureSurfaces(admitted);
  const alpha = surfaces.evidenceHandles.find((h) => h.token === "alpha") as NonNullable<(typeof surfaces.evidenceHandles)[number]>;
  const entry = surfaces.evidenceHandles.find((h) => h.token === "entry") as NonNullable<(typeof surfaces.evidenceHandles)[number]>;
  let startReads = 0, endReads = 0;
  const handle: Record<string, unknown> = {
    source_ref: MAIN_REF, source_sha256: alpha.source_sha256, slice_sha256: alpha.slice_sha256,
    evidence_id: entry.evidence_id, role: alpha.role, token: alpha.token,
  };
  Object.defineProperties(handle, {
    start: { enumerable: true, get() { return startReads++ === 0 ? alpha.start : entry.start; } },
    end: { enumerable: true, get() { return endReads++ === 0 ? alpha.end : entry.end; } },
  });
  expect(() => resolveFeatureEvidence(admitted, handle as never)).toThrow(/corpus-feature-evidence/);
});

test("r3_scan-hidden-props: scanner sees non-enumerable, symbol, array-extra and Date-extra values", () => {
  const nested: Record<string, unknown> = { clean: 1 };
  Object.defineProperty(nested, "leak", { value: suffixMark, enumerable: false });
  const symNested: Record<string, unknown> = { clean: 1 };
  (symNested as Record<symbol, unknown>)[Symbol("s")] = suffixMark;
  const arr: unknown[] = [1, 2];
  (arr as unknown as Record<string, unknown>)["leak"] = suffixMark;
  const buf = Buffer.from("AB", "utf8");
  Object.defineProperty(buf, "leak", { value: suffixMark, enumerable: false });
  const bufSym = Buffer.from("AB", "utf8");
  (bufSym as unknown as Record<symbol, unknown>)[Symbol("s")] = suffixMark;
  const date = new Date(NaN);
  (date as unknown as Record<string, unknown>)["leak"] = suffixMark;
  const got = [
    scanSurfaces({ probe: nested }, [suffixMark]),
    scanSurfaces({ probe: symNested }, [suffixMark]),
    scanSurfaces({ probe: arr }, [suffixMark]),
    scanSurfaces({ probe: buf }, [suffixMark]),
    scanSurfaces({ probe: bufSym }, [suffixMark]),
    scanSurfaces({ probe: date }, [suffixMark]),
  ];
  expect(got).toEqual([["probe"], ["probe"], ["probe"], ["probe"], ["probe"], ["probe"]]);
});

test("r3_scan-top-hidden: scanner sees hidden top-level surfaces", () => {
  const top: Record<string, unknown> = {};
  Object.defineProperty(top, "probe", { value: suffixMark, enumerable: false });
  const sym = Symbol("probeSym");
  const topSym: Record<string, unknown> = {};
  (topSym as Record<symbol, unknown>)[sym] = suffixMark;
  const topKey: Record<string, unknown> = {};
  (topKey as Record<symbol, unknown>)[Symbol(suffixMark)] = 1;
  const got = [scanSurfaces(top, [suffixMark]), scanSurfaces(topSym, [suffixMark]), scanSurfaces(topKey, [suffixMark])];
  expect(got).toEqual([["probe"], [String(sym)], ["key#0"]]);
});

test("r3_scan-throwing-accessors: unreadable surfaces and needles fail closed", () => {
  const nestedBad: Record<string, unknown> = {};
  Object.defineProperty(nestedBad, "leak", { enumerable: true, get() { throw new Error("boom"); } });
  const topBad: Record<string, unknown> = {};
  Object.defineProperty(topBad, "probe", { enumerable: true, get() { throw new Error("boom"); } });
  const badNeedles: string[] = ["needle"];
  Object.defineProperty(badNeedles, "0", { enumerable: true, get() { throw new Error("boom"); } });
  const got = [
    scanSurfaces({ probe: nestedBad }, [suffixMark]),
    scanSurfaces(topBad, [suffixMark]),
    scanSurfaces({ probe: "clean" }, badNeedles),
  ];
  expect(got).toEqual([["probe"], ["probe"], ["probe"]]);
});

test("r3_scan-detached-buffer: a detached typed array fails closed", () => {
  const ab = new ArrayBuffer(16);
  const view = new Uint8Array(ab);
  view.set(Buffer.from(suffixMark, "utf8"));
  detachBuffer(view, ab);
  expect(view.byteLength).toBe(0);
  expect(scanSurfaces({ probe: view }, [suffixMark])).toEqual(["probe"]);
});

test("r3_admit-detach-blob: admission copies blob bytes inside the guarded boundary", () => {
  const live = liveCommittedPlanGit();
  let stash: { ab: ArrayBuffer; view: Uint8Array } | undefined;
  const git = {
    ...live,
    readBlob: (repoDir: string, blob: string): Buffer => {
      const bytes = live.readBlob(repoDir, blob);
      if (blob !== repoOne.blobs[MAIN] || stash) return bytes;
      const ab = new ArrayBuffer(bytes.length);
      const view = new Uint8Array(ab);
      view.set(bytes);
      stash = { ab, view };
      return Buffer.from(ab);
    },
  };
  class DetachingPrefixes extends Map<string, number> {
    override get(key: string): number | undefined {
      if (key === MAIN_REF && stash) {
        const held = stash;
        stash = undefined;
        detachBuffer(held.view, held.ab);
      }
      return super.get(key);
    }
  }
  const spy = vi.fn((a: AdmittedCommittedPlan): AdmittedCommittedPlan => a);
  const admitted = admitFeatureView({
    planText: planTextFor(repoOne, FILES_ONE), repoDir: repoOne.dir, purpose: "evaluation", split: "train", notice: NOTICE,
    git, prefixes: new DetachingPrefixes([[MAIN_REF, PREFIX_LEN]]), extractor: spy,
  });
  const seen = spy.mock.calls[0]?.[0] as AdmittedCommittedPlan;
  expect(seen.sources[0]?.bytes.toString("utf8")).toBe(PREFIX);
  expect(admitted.sources[0]?.bytes.toString("utf8")).toBe(PREFIX);
  const deadGit = {
    ...live,
    readBlob: (repoDir: string, blob: string): Buffer => {
      const bytes = live.readBlob(repoDir, blob);
      const ab = new ArrayBuffer(bytes.length);
      const view = new Uint8Array(ab);
      view.set(bytes);
      const out = Buffer.from(ab);
      detachBuffer(view, ab);
      return out;
    },
  };
  let caught: unknown;
  try {
    admitFeatureView({
      planText: planTextFor(repoOne, FILES_ONE), repoDir: repoOne.dir, purpose: "evaluation", split: "train", notice: NOTICE,
      git: deadGit, prefixes: prefixMap(), extractor: (a: AdmittedCommittedPlan) => a,
    });
  } catch (error) { caught = error; }
  expect(caught).toBeInstanceOf(CommittedPlanError);
  expect((caught as CommittedPlanError).code).toBe("corpus-git-resolution");
});

test("r3_prefixes-nonmap: a non-Map prefix set fails closed", () => {
  let caught: unknown;
  try {
    admitCommittedPlan({
      planText: planTextFor(repoOne, FILES_ONE), repoDir: repoOne.dir, purpose: "evaluation", split: "train", notice: NOTICE,
      prefixes: { get: () => PREFIX_LEN } as never, extractor: (a: AdmittedCommittedPlan) => a,
    });
  } catch (error) { caught = error; }
  expect(caught).toBeInstanceOf(CommittedPlanError);
  expect((caught as CommittedPlanError).code).toBe("corpus-prefix-invalid");
});

test("r3_closed-nullish: nullish and hostile admissions fail with typed errors", async () => {
  await expect(buildFeatureSurfaces(null as never)).rejects.toThrow(/corpus-feature-unrestricted/);
  expect(codeOf(() => featureDigest(null as never))).toBe("corpus-feature-unrestricted");
  const admitted = admit(repoOne, FILES_ONE, prefixMap());
  const surfaces = await buildFeatureSurfaces(admitted);
  const handle = surfaces.evidenceHandles[0] as NonNullable<(typeof surfaces.evidenceHandles)[number]>;
  expect(codeOf(() => resolveFeatureEvidence(admitted, null as never))).toBe("corpus-feature-evidence");
  expect(codeOf(() => resolveFeatureEvidence(null as never, handle))).toBe("corpus-feature-unrestricted");
  expect(codeOf(() => admitFeatureView(null as never))).toBe("corpus-feature-prefix");
  const hostile = new Proxy({}, { get() { throw new Error("boom"); } });
  await expect(buildFeatureSurfaces(hostile as never)).rejects.toThrow(/corpus-feature-unrestricted/);
  expect(codeOf(() => featureDigest(hostile as never))).toBe("corpus-feature-unrestricted");
});

test("r3_bom-prefix: a BOM-prefixed prefix extracts with byte-exact offsets", async () => {
  expect(scanSurfaces({ probe: Buffer.from([0xff, 0xfe, 0x41]) }, [suffixMark])).toEqual(["probe"]);
  const bomBuffer = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(suffixMark, "utf8")]);
  expect(scanSurfaces({ probe: bomBuffer }, [suffixMark])).toEqual(["probe"]);
  const prefixText = "\ufeff" + PREFIX;
  const text = prefixText + suffixText(suffixAnswer, suffixMark);
  const repo = buildRepo("bom", { [MAIN]: text, [HIDDEN]: HIDDEN_TEXT });
  const files = { [MAIN]: text, [HIDDEN]: HIDDEN_TEXT };
  const admitted = admit(repo, files, new Map([[MAIN_REF, Buffer.byteLength(prefixText, "utf8")]]));
  const surfaces = await buildFeatureSurfaces(admitted);
  expect(surfaces.aliases).toEqual([
    { source_ref: MAIN_REF, name: "alpha", start: 19, end: 24 },
    { source_ref: MAIN_REF, name: "entry", start: 57, end: 62 },
  ]);
  expect(surfaces.fragments[0]?.payload.nodes.map((n) => n.source_location)).toEqual(["bytes:19-24", "bytes:57-62"]);
  const callAt = Buffer.byteLength(text.slice(0, text.indexOf("return alpha()")), "utf8") + "return ".length;
  expect(surfaces.fragments[0]?.payload.edges).toHaveLength(1);
  expect(surfaces.fragments[0]?.payload.edges[0]).toMatchObject({
    source: `${MAIN_REF}#entry`, target: `${MAIN_REF}#alpha`, source_location: `bytes:${callAt}-${callAt + 5}`,
  });
  for (const handle of surfaces.evidenceHandles) {
    expect(resolveFeatureEvidence(admitted, handle).toString("utf8")).toBe(handle.token);
  }
  expect(scanSurfaces(surfaces, forbiddenFor(repo, text))).toEqual([]);
});
