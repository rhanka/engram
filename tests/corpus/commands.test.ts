// P17 headless CLI: the three corpus commands and their receipts (plan/11 P17; GC:194-202, GC:232-238).
// Runs the built CLI from a fresh checkout of the tiny fixture with ENGRAM_CORPUS_KIT set to a staged kit.
import { spawnSync, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bindArrowProfile } from "../../src/corpus/arrow.js";
import { Endianness, MessageHeader, MetadataVersion, Precision, Type } from "../../src/corpus/arrow-fb-enums.js";
import { coverageDigestOf, BUILD_DOMAIN, VERIFY_DOMAIN } from "../../src/corpus/receipts.js";
import { sealReceipt, parseSealedReceipt } from "../../src/corpus/receipt-rules.js";
import { stageKitAsset, stageKitTree } from "../../src/corpus/contract-assets.js";
import { configurationPins } from "../../src/corpus/fragment-input.js";
import { sealRelease } from "../../src/corpus/manifest.js";
import { pinnedTypescriptGrammar } from "../../src/corpus/occurrences.js";
import { writeCorpusShards } from "../../src/corpus/shards.js";
import { decodeCorpusTables } from "../../src/corpus/verify-row-tables.js";
import { canonicalBytes } from "../../src/ontology-guardian/canonical.js";
import { buildCommittedPlan, buildTinyRepo, type TinyBuilt } from "../fixtures/corpus/tiny-repo.js";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const CLI = join(REPO, "dist/cli.js");
// The contract owner's policy is an external file: the repository carries GraphLM's published v1 byte-exact beside a
// synthetic test fixture, so the ordinary CLI cases never have to spell the owner's id.
const POLICY = join(REPO, "tests/fixtures/corpus/boilerplate-policy-test.json");
const POLICY_ID = "test.boilerplate";
const CUTOFF = "2026-01-03T00:00:00Z";
const GRAMMAR_PATH = "grammars/tree-sitter-typescript.wasm";
const sha = (data: string | Buffer): string => `sha256:${createHash("sha256").update(data).digest("hex")}`;
// Independent receipt-digest recomputation: D(domain, body) over RFC 8785 bytes.
const receiptDigest = (domain: string, body: unknown): string =>
  `sha256:${createHash("sha256").update(Buffer.from(domain + String.fromCharCode(0) + canonicalBytes(body), "utf8")).digest("hex")}`;
const BUILD_KEYS = ["schema", "producer_build", "scope_ref", "purpose_ref", "input_schema", "policy_digest", "field_view_digest",
  "source_plan_digest", "split_digest", "input_sha256", "fragment_catalog_digest", "coverage_digest", "release_id",
  "template_pins", "mapping_pins", "table_counts", "disposition", "diagnostics"];
const VERIFY_KEYS = ["schema", "verifier_build", "scope_ref", "purpose_ref", "input_schema", "plan_digest", "input_sha256",
  "fragment_catalog_digest", "coverage_digest", "template_pins", "mapping_pins", "expected_release_id", "observed_release_id",
  "profile_digest", "logical_state_digest", "checks", "disposition", "diagnostics"];
const SPLIT_KEYS = ["command", "inputs", "policy", "result", "splits", "violations"];
const SPLIT_DIGEST_KEYS = ["connected_components", "supervision_units"];
const ROLES = ["sources", "renditions", "entities", "entity_mappings", "mentions", "assertions", "evidence",
  "assertion_evidence", "hyperedges", "hyperedge_members", "fragments", "coverage"];
// The tiny fixture: two sources, two queued calls, two assertions. Every count below is that release, not a range.
const FIXTURE_COUNTS: Record<string, string> = { sources: "2", renditions: "2", entities: "6", entity_mappings: "0", mentions: "0",
  assertions: "2", evidence: "2", assertion_evidence: "2", hyperedges: "0", hyperedge_members: "0", fragments: "2", coverage: "2" };
const U64 = /^(0|[1-9][0-9]*)$/;

interface RunResult { status: number | null; stdout: string; stderr: string; }
interface ReceiptDoc { body: Record<string, any>; receipt_digest: string; }
type Row = Record<string, any>;
type Tables = Record<string, Row[]>;

let root: string; let kit: string; let tiny: TinyBuilt; let planPath: string; let planDoc: ReturnType<typeof buildCommittedPlan>;
let out1: string; let release1: string; let manifest1: Row; let buildRun: RunResult; let buildDoc: ReceiptDoc;
let sealed1: ReceiptDoc;
const runs: RunResult[] = [];

function runCli(args: string[], cwd = root): RunResult {
  const r = spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: "utf8", maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, ENGRAM_CORPUS_KIT: kit, TMPDIR: join(root, "tmp") } });
  const out: RunResult = { status: r.status, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
  runs.push(out); return out;
}
/** Stdout holds exactly one JSON document: the whole trimmed stdout parses as one value. */
function oneReceipt(r: RunResult): ReceiptDoc {
  if (r.stdout.trim() === "") throw new Error(`no receipt on stdout: status ${String(r.status)}\nstderr: ${r.stderr.slice(0, 4000)}`);
  const doc = JSON.parse(r.stdout.trim()) as ReceiptDoc;
  expect(Object.keys(doc).sort()).toEqual(["body", "receipt_digest"]);
  return doc;
}
/** A refusal is a receipt too: closed body (one of the three closed key sets), digest bound to its domain,
 * every diagnostic named on stderr as well as in the body, and a nonzero exit. */
function refusedReceipt(r: RunResult, expectNamed: RegExp): ReceiptDoc {
  expect(r.status, r.stderr).not.toBe(0);
  const doc = oneReceipt(r);
  const keySets = [BUILD_KEYS, VERIFY_KEYS, [...VERIFY_KEYS, ...SPLIT_KEYS]].map((k) => [...k].sort().join("\0"));
  expect(keySets).toContain(Object.keys(doc.body).sort().join("\0"));
  expect(doc.body.disposition).toBe("refused");
  expect(doc.body.diagnostics.length).toBeGreaterThan(0);
  for (const d of doc.body.diagnostics as string[]) { expect(typeof d).toBe("string"); expect(r.stderr).toContain(d); }
  expect((doc.body.diagnostics as string[]).join("\n")).toMatch(expectNamed);
  expect(doc.receipt_digest).toMatch(/^sha256:[0-9a-f]{64}$/);
  expect([receiptDigest(BUILD_DOMAIN, doc.body), receiptDigest(VERIFY_DOMAIN, doc.body)]).toContain(doc.receipt_digest);
  return doc;
}
function gitEnv(): Record<string, string | undefined> {
  const env: Record<string, string | undefined> = { ...process.env };
  for (const k of ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_COMMON_DIR"]) delete env[k];
  env.GIT_CONFIG_GLOBAL = "/dev/null"; env.GIT_CONFIG_SYSTEM = "/dev/null";
  env.GIT_AUTHOR_NAME = "engram-corpus-fixture"; env.GIT_AUTHOR_EMAIL = "engram-corpus-fixture@localhost";
  env.GIT_AUTHOR_DATE = "2026-01-02T00:00:00+00:00"; env.GIT_COMMITTER_NAME = env.GIT_AUTHOR_NAME;
  env.GIT_COMMITTER_EMAIL = env.GIT_AUTHOR_EMAIL; env.GIT_COMMITTER_DATE = env.GIT_AUTHOR_DATE;
  return env;
}
function makeBadPlan(): { plan: string; inputDir: string } {
  const repo = buildTinyRepo(mkdtempSync(join(root, "badrepo-")));
  writeFileSync(join(repo.dir, "src/bad.ts"), Buffer.from([0x65, 0x78, 0xfe, 0xff, 0x21]));
  const git = (...a: string[]) => execFileSync("git", a, { cwd: repo.dir, encoding: "utf8", env: gitEnv() }).trim();
  git("add", "src/bad.ts"); git("commit", "-q", "-m", "bad bytes");
  const commit = git("rev-parse", "HEAD"); const tree = git("rev-parse", "HEAD^{tree}");
  const paths = ["src/entry.ts", "src/route.ts", "src/bad.ts"];
  const blobOf = (p: string) => git("rev-parse", `HEAD:${p}`);
  const rawOf = (p: string) => sha(execFileSync("git", ["cat-file", "blob", blobOf(p)], { cwd: repo.dir, env: gitEnv() }));
  const notice = readFileSync(join(REPO, "tests/fixtures/corpus/tiny/NOTICE"));
  const pins = (planDoc["producer_pins"] as Record<string, string>);
  const doc = { schema: "engram_corpus_committed_plan_v1",
    plan: { scope_ref: "tiny", purpose_ref: "evaluation", permitted_use: "conformance", family_id: "tiny-family", split: "train",
      cutoff_ref: CUTOFF, grouping: "single", exclusions: [], inputs: paths.map((p) => ({ source_ref: `tiny:${p}`,
        uri: `git:${commit}:${p}`, tree, blob: blobOf(p), raw_sha256: rawOf(p) as string, dedup_clusters: [] })) },
    source_versions: paths.map((p) => ({ source_ref: `tiny:${p}`, source_version: commit, tree, blob: blobOf(p) })),
    notice_sha256: sha(notice), cutoff_utc: CUTOFF, producer_pins: pins };
  const path = join(root, `bad-plan-${repo.dir.slice(-6)}.json`); writeFileSync(path, JSON.stringify(doc));
  return { plan: path, inputDir: repo.dir };
}
/** A well-formed third source that extracts successfully but declares no covered range (no calls): the M2 RED shape. */
function makeQuietPlan(): { plan: string; inputDir: string } {
  const repo = buildTinyRepo(mkdtempSync(join(root, "quietrepo-")));
  writeFileSync(join(repo.dir, "src/quiet.ts"), "export const answer = 42;\n");
  const git = (...a: string[]) => execFileSync("git", a, { cwd: repo.dir, encoding: "utf8", env: gitEnv() }).trim();
  git("add", "src/quiet.ts"); git("commit", "-q", "-m", "quiet source");
  const commit = git("rev-parse", "HEAD"); const tree = git("rev-parse", "HEAD^{tree}");
  const paths = ["src/entry.ts", "src/route.ts", "src/quiet.ts"];
  const blobOf = (p: string) => git("rev-parse", `HEAD:${p}`);
  const rawOf = (p: string) => sha(execFileSync("git", ["cat-file", "blob", blobOf(p)], { cwd: repo.dir, env: gitEnv() }));
  const notice = readFileSync(join(REPO, "tests/fixtures/corpus/tiny/NOTICE"));
  const pins = (planDoc["producer_pins"] as Record<string, string>);
  const doc = { schema: "engram_corpus_committed_plan_v1",
    plan: { scope_ref: "tiny", purpose_ref: "evaluation", permitted_use: "conformance", family_id: "tiny-family", split: "train",
      cutoff_ref: CUTOFF, grouping: "single", exclusions: [], inputs: paths.map((p) => ({ source_ref: `tiny:${p}`,
        uri: `git:${commit}:${p}`, tree, blob: blobOf(p), raw_sha256: rawOf(p) as string, dedup_clusters: [] })) },
    source_versions: paths.map((p) => ({ source_ref: `tiny:${p}`, source_version: commit, tree, blob: blobOf(p) })),
    notice_sha256: sha(notice), cutoff_utc: CUTOFF, producer_pins: pins };
  const path = join(root, `quiet-plan-${repo.dir.slice(-6)}.json`); writeFileSync(path, JSON.stringify(doc));
  return { plan: path, inputDir: repo.dir };
}
/** Rewrite the sealed build receipt beside a manifest, so a resealed release keeps a matching expectation. */
function writeSealed(dir: string, body: Row): ReceiptDoc {
  const doc = { body, receipt_digest: receiptDigest(BUILD_DOMAIN, body) };
  writeFileSync(join(dir, "build-receipt.json"), `${JSON.stringify(doc)}\n`);
  return doc;
}
/** Copy release A, mutate its decoded rows, and reseal the envelope and the build receipt around them. */
async function reRelease(name: string, mutate: (tables: Tables) => void): Promise<string> {
  const dir = join(root, name); cpSync(release1, dir, { recursive: true });
  const profile = await bindArrowProfile(kit);
  const tables = decodeCorpusTables(profile, release1, manifest1["files"]) as Tables;
  mutate(tables);
  const rows = [...tables["sources"]!].sort((a, b) => (String(a["source_ref"]) < String(b["source_ref"]) ? -1 : 1));
  const inputs = rows.map((r) => Object.fromEntries(["source_ref", "uri", "tree", "blob", "raw_sha256", "dedup_clusters"].map((f) => [f, r[f]])));
  const versions = rows.map((r) => ({ source_ref: r["source_ref"], source_version: r["source_version"], tree: r["tree"], blob: r["blob"] }));
  const files = writeCorpusShards(profile, dir, tables);
  const sealed = sealRelease({ profile, tables, parent: null, producer: manifest1["producer"], release_label: manifest1["release_label"],
    cursor_by_authority: manifest1["body"]["cursor_by_authority"], ontology: manifest1["body"]["ontology"],
    source_plan: { ...manifest1["source_plan"], inputs }, source_versions: versions,
    producer_versions: manifest1["producer_versions"], split_manifest: { ...manifest1["split_manifest"], members: rows.map((r) => r["source_ref"]) },
    policies: manifest1["policies"], lifecycle: manifest1["lifecycle"], files });
  writeFileSync(join(dir, "manifest.json"), `${JSON.stringify(sealed, null, 2)}\n`);
  writeSealed(dir, { ...sealed1.body, release_id: sealed.release_id, source_plan_digest: sealed.body["source_plan"],
    split_digest: sealed.body["split_manifest"], coverage_digest: coverageDigestOf(tables["coverage"] ?? []),
    table_counts: Object.fromEntries(ROLES.map((r) => [r, String((tables[r] ?? []).length)])) });
  return dir;
}

beforeAll(async () => {
  root = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "p17-"));
  mkdirSync(join(root, "tmp"), { recursive: true });
  if (!existsSync(CLI)) execFileSync(process.execPath, [join(REPO, "scripts/build-bundles.mjs")],
    { cwd: REPO, encoding: "utf8", env: { ...process.env, TMPDIR: join(root, "tmp") }, timeout: 600_000, maxBuffer: 64 * 1024 * 1024 });
  kit = join(root, "kit"); mkdirSync(kit, { recursive: true });
  stageKitTree({ repoRoot: REPO, kitDir: kit });
  // PD-06 through the contract's own helper: the pinned typescript grammar enters the inventory only after its bytes match.
  const grammar = pinnedTypescriptGrammar(REPO);
  stageKitAsset(kit, GRAMMAR_PATH, grammar.bytes, { bytes: grammar.bytes.length, sha256: grammar.sha256 });
  tiny = buildTinyRepo(join(root, "tiny"));
  const notice = readFileSync(join(REPO, "tests/fixtures/corpus/tiny/NOTICE"));
  const pins = { extractor: sha(readFileSync(CLI)), grammar: `sha256:${grammar.sha256}`, profile: configurationPins({}).profile };
  planDoc = buildCommittedPlan(pins, tiny, sha(notice), CUTOFF);
  planPath = join(root, "source-plan.json"); writeFileSync(planPath, JSON.stringify(planDoc));
  out1 = join(root, "handoff1"); release1 = join(out1, "release");
  buildRun = runCli(["extract", tiny.dir, "--projection", "training", "--source-plan", planPath, "--out", out1, "--require-coverage"]);
  try { buildDoc = oneReceipt(buildRun); } catch { buildDoc = { body: { diagnostics: [], disposition: "" }, receipt_digest: "" }; }
  manifest1 = existsSync(join(release1, "manifest.json")) ? JSON.parse(readFileSync(join(release1, "manifest.json"), "utf8")) : {};
  sealed1 = existsSync(join(release1, "build-receipt.json"))
    ? (JSON.parse(readFileSync(join(release1, "build-receipt.json"), "utf8")) as ReceiptDoc) : { body: {}, receipt_digest: "" };
}, 600_000);

afterAll(() => { if (root) rmSync(root, { recursive: true, force: true }); });

describe("P17 headless CLI", () => {
  it("engram extract <tiny> --projection training --source-plan <plan> --out <handoff> --require-coverage exits 0, writes one build receipt with disposition built and complete table counts, and writes release/manifest.json with its 24 shards", () => {
    expect(buildRun.status, buildRun.stderr).toBe(0);
    const { body } = buildDoc;
    expect(body.disposition).toBe("built");
    expect(body.schema).toBe("engram_corpus_build_receipt_v1");
    expect(body.scope_ref).toBe("tiny"); expect(body.purpose_ref).toBe("evaluation");
    expect(body.input_schema).toBe("engram_corpus_committed_plan_v1");
    expect(body.input_sha256).toBe(sha(readFileSync(planPath)));
    expect(body.release_id).toBe(manifest1["release_id"]);
    expect(body.table_counts).not.toBeNull();
    expect(Object.keys(body.table_counts!).sort()).toEqual([...ROLES].sort());
    // Every count of the fixture, not a sample: a dropped or duplicated row cannot pass inside a range.
    expect(body.table_counts).toEqual(FIXTURE_COUNTS);
    for (const v of Object.values(body.table_counts!) as string[]) expect(v).toMatch(U64);
    expect(manifest1["files"]).toHaveLength(24);
    for (const f of manifest1["files"] as { path: string; rows: string }[]) {
      expect(existsSync(join(release1, f.path))).toBe(true);
      expect(`${f.rows}`).toMatch(U64);
    }
  });

  it("each receipt is a closed body with receipt_digest = D(domain, body); counts and lengths are decimal strings; template_pins and mapping_pins are empty arrays; on refusal the unobserved values are null", () => {
    expect(Object.keys(buildDoc.body).sort()).toEqual([...BUILD_KEYS].sort());
    expect(buildDoc.receipt_digest).toBe(receiptDigest("engram-corpus/build-receipt/v1", buildDoc.body));
    expect(buildDoc.body.template_pins).toEqual([]); expect(buildDoc.body.mapping_pins).toEqual([]);
    for (const k of ["field_view_digest", "source_plan_digest", "split_digest",
      "fragment_catalog_digest", "coverage_digest", "release_id"]) expect(buildDoc.body[k]).toMatch(/^sha256:[0-9a-f]{64}$/);
    // The versioned boilerplate policy is the contract owner's separate input to verify-split (RULINGS §6.1):
    // the build observes no policy, so its field stays null rather than carrying an Engram-invented identity.
    expect(buildDoc.body.policy_digest).toBeNull();
    // The sealed sibling is the same document, and it parses through the closed-body rules.
    const parsed = parseSealedReceipt(readFileSync(join(release1, "build-receipt.json"), "utf8"), BUILD_DOMAIN);
    expect(parsed.body).toEqual(buildDoc.body);
    // A refusal observes nothing it did not see: no invented release id, no counts, no placeholder digest.
    const refused = refusedReceipt(runCli(["extract", tiny.dir, "--projection", "training", "--out", join(root, "handoff-noplan")]), /source-plan/);
    expect(Object.keys(refused.body).sort()).toEqual([...BUILD_KEYS].sort());
    expect(refused.body.release_id).toBeNull(); expect(refused.body.table_counts).toBeNull();
    for (const k of ["source_plan_digest", "split_digest", "fragment_catalog_digest", "coverage_digest", "policy_digest"]) expect(refused.body[k]).toBeNull();
    expect(refused.body.template_pins).toEqual([]); expect(refused.body.mapping_pins).toEqual([]);
  });

  it("engram projection verify <manifest> --source-plan <plan> exits 0 with disposition verified, and observed_release_id equals the expected_release_id it loaded from the sealed build receipt before reading the manifest", () => {
    const r = runCli(["projection", "verify", join(release1, "manifest.json"), "--source-plan", planPath]);
    expect(r.status, r.stderr).toBe(0);
    const doc = oneReceipt(r); const { body } = doc;
    expect(Object.keys(body).sort()).toEqual([...VERIFY_KEYS].sort());
    expect(doc.receipt_digest).toBe(receiptDigest("engram-corpus/verify-receipt/v1", body));
    expect(body.disposition).toBe("verified"); expect(body.schema).toBe("engram_corpus_verify_receipt_v1");
    expect(body.expected_release_id).toBe(buildDoc.body.release_id);
    expect(body.observed_release_id).toBe(body.expected_release_id);
    expect(body.checks).toEqual({ integrity: "pass", joins: "pass", authority: "pass", coverage: "pass", split: "pass", rights: "pass" });
    expect(body.template_pins).toEqual([]); expect(body.mapping_pins).toEqual([]);
    expect(body.logical_state_digest).toBe(manifest1["body"]["logical_state_digest"]);
    expect(body.coverage_digest).toBe(buildDoc.body.coverage_digest);
    const sealed = JSON.parse(readFileSync(join(release1, "build-receipt.json"), "utf8")) as ReceiptDoc;
    expect(sealed.body.release_id).toBe(body.expected_release_id);
  });

  it("verify loads sealed expectation before manifest access", () => {
    const dir = join(root, "nomanifest"); cpSync(release1, dir, { recursive: true });
    rmSync(join(dir, "manifest.json"));
    const r = runCli(["projection", "verify", join(dir, "manifest.json"), "--source-plan", planPath]);
    expect(r.status).not.toBe(0);
    const { body } = oneReceipt(r);
    expect(body.disposition).toBe("refused");
    expect(body.expected_release_id).toBe(buildDoc.body.release_id);
    expect(body.observed_release_id).toBeNull(); expect(body.logical_state_digest).toBeNull();
    expect(body.checks).toEqual({ integrity: "unevaluated", joins: "unevaluated", authority: "unevaluated", coverage: "unevaluated", split: "unevaluated", rights: "unevaluated" });
    expect(r.stderr).toContain("manifest.json");
  });

  it("engram projection verify-split <plan> <manifest> exits 0 and writes one receipt", () => {
    const r = runCli(["projection", "verify-split", planPath, join(release1, "manifest.json"), "--policy", POLICY]);
    expect(r.status, r.stderr).toBe(0);
    const doc = oneReceipt(r); const { body } = doc;
    expect(doc.receipt_digest).toBe(receiptDigest("engram-corpus/verify-receipt/v1", body));
    // The complete body: the v1 verify shape plus exactly the six contract-owner fields, nothing else.
    expect(Object.keys(body).sort()).toEqual([...VERIFY_KEYS, ...SPLIT_KEYS].sort());
    expect(body.command).toBe("projection verify-split");
    expect(body.result, JSON.stringify(body.diagnostics)).toBe("pass"); expect(body.disposition).toBe("partial");
    expect(body.inputs).toEqual({ source_plan: sha(readFileSync(planPath)), release_manifest: sha(readFileSync(join(release1, "manifest.json"))) });
    // The policy is the contract owner's file: its identity verbatim and the sha256 of its exact bytes (RULINGS §6.1).
    expect(body.policy).toEqual({ policyId: POLICY_ID, version: 1, sha256: sha(readFileSync(POLICY)) });
    // Every split, every count: the plan is one family in one split, so one component carries both supervision units.
    expect(Object.keys(body.splits).sort()).toEqual(["test", "train", "validation"]);
    expect(body.splits.train).toEqual({ connected_components: "1", supervision_units: "2" });
    expect(body.splits.validation).toEqual({ connected_components: "0", supervision_units: "0" });
    expect(body.splits.test).toEqual({ connected_components: "0", supervision_units: "0" });
    expect(body.violations).toEqual([]);
    // Astra ruling: exactly the split and rights checks are passing, everything else unevaluated; partial cannot authorize open.
    expect(body.checks).toEqual({ integrity: "unevaluated", joins: "unevaluated", authority: "unevaluated", coverage: "unevaluated", split: "pass", rights: "pass" });
    // Nothing is invented: the fields this command cannot observe stay null, never a placeholder.
    expect(body.fragment_catalog_digest).toBe(buildDoc.body.fragment_catalog_digest);
    expect(body.expected_release_id).toBe(buildDoc.body.release_id);
  });

  it("the verified path is entry —calls→ dispatch —calls→ blue: both assertion IDs, both primary evidence IDs and both slice digests equal expected-path.json", async () => {
    const expected = JSON.parse(readFileSync(join(REPO, "tests/fixtures/corpus/expected-path.json"), "utf8"));
    const profile = await bindArrowProfile(kit);
    const tables = decodeCorpusTables(profile, release1, manifest1["files"]);
    const assertions = tables["assertions"]!;
    expect(assertions).toHaveLength(2);
    for (const hop of expected.hops as Record<string, any>[]) {
      const a = assertions.find((x) => x["assertion_id"] === hop.assertion_id);
      expect(a, `assertion ${hop.assertion_id}`).toBeDefined();
      expect(a!["subject_id"]).toBe(hop.subject_id); expect(a!["object_entity_id"]).toBe(hop.object_entity_id);
      expect(a!["predicate"]).toBe("calls"); expect(a!["fact_key"]).toBe(hop.fact_key);
      expect(a!["slot_key"]).toBeNull(); expect(a!["evidence_version"]).toBe(hop.evidence_id);
      // Primary membership is the join row, not the denormalized evidence_version column.
      const links = tables["assertion_evidence"]!.filter((x) => x["assertion_id"] === hop.assertion_id).sort((x, y) => (x["ordinal"] < y["ordinal"] ? -1 : 1));
      expect(links.map((x) => x["evidence_id"])).toEqual([hop.evidence_id]);
      expect(links[0]!["ordinal"]).toBe(0);
      const ev = tables["evidence"]!.find((x) => x["evidence_id"] === hop.evidence_id);
      expect(ev).toBeDefined();
      expect(ev!["source_ref"]).toBe(hop.source_ref); expect(ev!["role"]).toBe("callee");
      expect(String(ev!["slice_sha256"]).replace(/^sha256:/, "")).toBe(hop.slice_sha256);
      expect(`${ev!["start"]}`).toBe(hop.utf8[0]); expect(`${ev!["end"]}`).toBe(hop.utf8[1]);
    }
  });

  it("an uncommitted edit of the checkout leaves the accepted bytes and the release ID unchanged", () => {
    const committed = readFileSync(join(REPO, "tests/fixtures/corpus/tiny/src/route.ts"));
    const editedText = "export function hacked(): string { return \"x\"; }\n";
    writeFileSync(join(tiny.dir, "src/route.ts"), editedText);
    expect(sha(readFileSync(join(tiny.dir, "src/route.ts")))).not.toBe(sha(committed));
    const v = runCli(["projection", "verify", join(release1, "manifest.json"), "--source-plan", planPath]);
    expect(v.status).toBe(0);
    expect(oneReceipt(v).body.observed_release_id).toBe(buildDoc.body.release_id);
    const out2 = join(root, "handoff-edit"); const release2 = join(out2, "release");
    const b = runCli(["extract", tiny.dir, "--projection", "training", "--source-plan", planPath, "--out", out2, "--require-coverage"]);
    expect(b.status).toBe(0);
    expect(oneReceipt(b).body.release_id).toBe(buildDoc.body.release_id);
    expect(JSON.parse(readFileSync(join(release2, "manifest.json"), "utf8"))["release_id"]).toBe(buildDoc.body.release_id);
    // The accepted bytes are the committed blob, byte for byte: the rebuilt release's admitted digest is the committed one, not the edited file's.
    const rebuilt = JSON.parse(readFileSync(join(release2, "manifest.json"), "utf8")) as Row;
    const accepted = (rebuilt["source_plan"]["inputs"] as Row[]).find((i) => i["source_ref"] === "tiny:src/route.ts")!;
    expect(accepted["raw_sha256"]).toBe(sha(committed));
    expect(accepted["raw_sha256"]).not.toBe(sha(editedText));
  });

  it("standard output holds exactly one JSON document and the diagnostics go to standard error; a refusal names the offending input, field or shard", () => {
    const dir = join(root, "missing-shard"); cpSync(release1, dir, { recursive: true });
    const victim = (manifest1["files"] as { path: string }[])[0]!.path;
    rmSync(join(dir, victim));
    const r = runCli(["projection", "verify", join(dir, "manifest.json"), "--source-plan", planPath]);
    expect(r.status).not.toBe(0);
    const { body } = oneReceipt(r);
    expect(body.disposition).toBe("refused"); expect(body.checks!.integrity).toBe("fail");
    expect(body.observed_release_id).toBe(body.expected_release_id);
    expect(body.logical_state_digest).toBeNull();
    expect((body.diagnostics as string[]).join("\n")).toContain(victim);
    expect(r.stderr).toContain(victim);
    // Every command, every malformed input: still exactly one receipt, before the nonzero exit.
    const missing = join(root, "no-such-release");
    for (const args of [
      ["projection", "verify", join(missing, "manifest.json"), "--source-plan", planPath],
      ["projection", "verify", join(release1, "manifest.json"), "--source-plan", join(missing, "plan.json")],
      ["projection", "verify-split", planPath, join(missing, "manifest.json"), "--policy", POLICY],
      ["extract", tiny.dir, "--projection", "training", "--out", join(root, "handoff-noplan2")],
    ]) refusedReceipt(runCli(args), /manifest\.json|plan\.json|source-plan|build-receipt\.json/);
  });

  it("rebuilding by re-extracting the committed sources gives the same 24 file hashes and the same release ID (a true frozen-fragment replay is P18)", () => {
    const out3 = join(root, "handoff3");
    const b = runCli(["extract", tiny.dir, "--projection", "training", "--source-plan", planPath, "--out", out3, "--require-coverage"]);
    expect(b.status).toBe(0);
    const doc = oneReceipt(b);
    expect(doc.body.release_id).toBe(buildDoc.body.release_id);
    const m3 = JSON.parse(readFileSync(join(out3, "release/manifest.json"), "utf8"));
    expect((m3["files"] as { sha256: string }[]).map((f) => f.sha256))
      .toEqual((manifest1["files"] as { sha256: string }[]).map((f) => f.sha256));
    // Every receipt field but one is reproducible from the frozen fragments. The exception is fragment_catalog_digest:
    // it digests the extraction payload, whose nodes carry the absolute work-dir path, so two builds from two temp
    // roots cannot agree on it. The release itself is unaffected, and the extractor-side fix belongs to P18's replay.
    const stable = (body: Row): Row => ({ ...body, fragment_catalog_digest: null });
    expect(stable(doc.body as Row)).toEqual(stable(buildDoc.body as Row));
    expect(`${doc.body.fragment_catalog_digest}`).toMatch(/^sha256:[0-9a-f]{64}$/);
    // The one unstable field is path-bound (its payload carries the temp work path), so two roots disagree on it.
    expect(doc.body.fragment_catalog_digest).not.toBe(buildDoc.body.fragment_catalog_digest);
  });

  it("a strict build with an uncovered required range exits nonzero with disposition refused, a null release ID and a diagnostic that names the range", () => {
    const bad = makeBadPlan();
    const out = join(root, "handoff-bad-strict");
    const r = runCli(["extract", bad.inputDir, "--projection", "training", "--source-plan", bad.plan, "--out", out, "--require-coverage"]);
    expect(r.status).not.toBe(0);
    const { body } = oneReceipt(r);
    expect(Object.keys(body).sort()).toEqual([...BUILD_KEYS].sort());
    expect(body.disposition).toBe("refused"); expect(body.release_id).toBeNull(); expect(body.table_counts).toBeNull();
    const text = [...(body.diagnostics as string[]), r.stderr].join("\n");
    expect(text).toContain("tiny:src/bad.ts"); expect(text).toContain("[0,");
    // The refusal is the coverage contract's too: a required source without a coverage row is named, not only the exception.
    expect(text).toContain("coverage:");
    expect(existsSync(join(out, "release/manifest.json"))).toBe(false);
  });

  it("a non-strict build with an uncovered required range is partial, exits 0 and enumerates the gap", () => {
    const bad = makeBadPlan(); const out = join(root, "handoff-bad-partial");
    const r = runCli(["extract", bad.inputDir, "--projection", "training", "--source-plan", bad.plan, "--out", out]);
    expect(r.status, r.stderr).toBe(0);
    const { body } = oneReceipt(r);
    expect(body.disposition).toBe("partial");
    expect(body.release_id).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect((body.diagnostics as string[]).join("\n")).toContain("tiny:src/bad.ts");
    expect((body.diagnostics as string[]).join("\n")).toContain("coverage:");
    expect(existsSync(join(out, "release/manifest.json"))).toBe(true);
  });

  it("a strict build whose well-formed source declares no covered range is refused with a coverage diagnostic naming the range; the non-strict build is partial", () => {
    const quiet = makeQuietPlan();
    const strictOut = join(root, "handoff-quiet-strict");
    const strict = runCli(["extract", quiet.inputDir, "--projection", "training", "--source-plan", quiet.plan, "--out", strictOut, "--require-coverage"]);
    const refused = refusedReceipt(strict, /coverage: tiny:src\/quiet\.ts \[0,/);
    expect(refused.body.release_id).toBeNull(); expect(refused.body.table_counts).toBeNull();
    expect(existsSync(join(strictOut, "release/manifest.json"))).toBe(false);
    const partialOut = join(root, "handoff-quiet-partial");
    const partial = runCli(["extract", quiet.inputDir, "--projection", "training", "--source-plan", quiet.plan, "--out", partialOut]);
    expect(partial.status, partial.stderr).toBe(0);
    const body = oneReceipt(partial).body;
    expect(body.disposition).toBe("partial");
    expect((body.diagnostics as string[]).join("\n")).toContain("tiny:src/quiet.ts");
    expect((body.diagnostics as string[]).join("\n")).toContain("[0,");
    expect(existsSync(join(partialOut, "release/manifest.json"))).toBe(true);
  });

  it("a strict build with an authorised metadata-only exclusion is built (not partial), and verify and verify-split accept that release", () => {
    // Entry is the excluded member: no retained source binds into it, so the permitted tree stays complete.
    const doc = JSON.parse(readFileSync(planPath, "utf8")) as Row;
    doc["plan"]["exclusions"] = ["tiny:src/entry.ts"];
    const planX = join(root, "source-plan-authorised-exclusion.json"); writeFileSync(planX, JSON.stringify(doc));
    const out = join(root, "handoff-authorised-exclusion");
    const b = runCli(["extract", tiny.dir, "--projection", "training", "--source-plan", planX, "--out", out, "--require-coverage"]);
    expect(b.status, b.stderr).toBe(0);
    const body = oneReceipt(b).body;
    expect(body.disposition).toBe("built"); expect(body.diagnostics).toEqual([]);
    expect(body.table_counts.sources).toBe("1"); expect(body.table_counts.coverage).toBe("1");
    const manifest = join(out, "release/manifest.json");
    expect(JSON.parse(readFileSync(manifest, "utf8"))["source_plan"]["exclusions"]).toEqual(["tiny:src/entry.ts"]);
    const v = runCli(["projection", "verify", manifest, "--source-plan", planX]);
    expect(v.status, v.stderr).toBe(0); expect(oneReceipt(v).body.disposition).toBe("verified");
    const s = runCli(["projection", "verify-split", planX, manifest, "--policy", POLICY]);
    expect(s.status, s.stderr).toBe(0);
    const splitBody = oneReceipt(s).body;
    expect(splitBody.result).toBe("pass");
    expect(splitBody.splits.train).toEqual({ connected_components: "1", supervision_units: "1" });
  });

  it("verify-split carries the contract owner's policy {policyId, version, sha256}, digests the exact file bytes, and refuses a missing --policy or another schema", () => {
    const r = runCli(["projection", "verify-split", planPath, join(release1, "manifest.json"), "--policy", POLICY]);
    expect(r.status, r.stderr).toBe(0);
    const body = oneReceipt(r).body;
    expect(body.policy).toEqual({ policyId: POLICY_ID, version: 1, sha256: sha(readFileSync(POLICY)) });
    // The same policy value written another way is another file, hence another digest: no parse and reserialise.
    const reformatted = join(root, "policy-test-reformatted.json");
    writeFileSync(reformatted, `{"version":1,"policyId":"${POLICY_ID}","schema":"graphlm_boilerplate_policy_v1"}`);
    const other = oneReceipt(runCli(["projection", "verify-split", planPath, join(release1, "manifest.json"), "--policy", reformatted])).body.policy as Row;
    expect(other.policyId).toBe(POLICY_ID); expect(other.version).toBe(1);
    expect(other.sha256).toBe(sha(readFileSync(reformatted)));
    expect(other.sha256).not.toBe(body.policy.sha256);
    // No --policy at all: the policy is the contract owner's input, Engram holds no default, so the command refuses.
    const absent = refusedReceipt(runCli(["projection", "verify-split", planPath, join(release1, "manifest.json")]), /policy: --policy <file> is required/);
    expect(absent.body.policy).toBeNull(); expect(absent.body.result).toBe("fail"); expect(absent.body.disposition).toBe("refused");
    // Another schema is refused rather than reinterpreted: Engram's own document is not the owner's policy.
    const foreign = join(root, "policy-engram-schema.json");
    writeFileSync(foreign, JSON.stringify({ schema: "engram_corpus_boilerplate_policy_v1", policyId: POLICY_ID, version: 1 }));
    const wrong = refusedReceipt(runCli(["projection", "verify-split", planPath, join(release1, "manifest.json"), "--policy", foreign]),
      /policy: expected a graphlm_boilerplate_policy_v1 document/);
    expect(wrong.body.policy).toBeNull();
  });

  it("verify-split accepts GraphLM's published policy v1: the receipt carries its identity and the sha256 of the published bytes, and reads nothing else out of it", () => {
    // The published document carries fields Engram does not own (rules, textMatching, pathFormat…). It is content, not a
    // shape to enforce: the reader takes the identity and digests the exact bytes, so the whole of it is covered (RULINGS §6.1).
    const published = join(REPO, "tests/fixtures/corpus/graphlm-boilerplate-policy-v1.json");
    const r = runCli(["projection", "verify-split", planPath, join(release1, "manifest.json"), "--policy", published]);
    expect(r.status, r.stderr).toBe(0);
    const doc = oneReceipt(r); const { body } = doc;
    // The published identity and the digest of the published bytes, to the last hex digit.
    expect(body.policy).toEqual({ policyId: "graphlm.boilerplate", version: 1,
      sha256: "sha256:73fa992a55972256955b6ec16d1b166d8793026dd267e9f6a76d934b1a372d10" });
    expect(body.policy.sha256).toBe(sha(readFileSync(published)));
    // The copyright of the digest is on the file, not on a reparse: the receipt still seals over the same domain.
    expect(doc.receipt_digest).toBe(receiptDigest("engram-corpus/verify-receipt/v1", body));
    expect(body.disposition).toBe("partial"); expect(body.result).toBe("pass");
  });

  it("ordinary verify refuses an isolated sealed-expectation mismatch, naming the expected and observed release ids", () => {
    const dir = join(root, "expectation-mismatch"); cpSync(release1, dir, { recursive: true });
    const other = `sha256:${"3".repeat(64)}`;
    writeSealed(dir, { ...sealed1.body, release_id: other });
    const r = runCli(["projection", "verify", join(dir, "manifest.json"), "--source-plan", planPath]);
    const { body } = refusedReceipt(r, /release_id: observed .* does not match expected/);
    expect(body.expected_release_id).toBe(other);
    expect(body.observed_release_id).toBe(buildDoc.body.release_id);
    expect(body.checks!.integrity).toBe("pass"); expect(body.checks!.rights).toBe("pass");
  });

  it("ordinary verify reports an isolated authority failure: integrity passes, authority fails, joins stay unevaluated", () => {
    const dir = join(root, "authority-fail"); cpSync(release1, dir, { recursive: true });
    const manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8")) as Row;
    manifest["policies"]["permitted_use"] = "internal-only";
    writeFileSync(join(dir, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
    const r = runCli(["projection", "verify", join(dir, "manifest.json"), "--source-plan", planPath]);
    const { body } = refusedReceipt(r, /corpus-release/);
    expect(body.checks!.integrity).toBe("pass"); expect(body.checks!.authority).toBe("fail");
    expect(body.checks!.joins).toBe("unevaluated"); expect(body.checks!.coverage).toBe("unevaluated");
  });

  it("a resealed release whose required source declares no evidence range is refused by verify on coverage endpoints, although its coverage row still claims included", async () => {
    const dir = await reRelease("range-deleted", (tables) => {
      const gone = new Set(tables["assertions"]!.filter((a) => a["source_ref"] === "tiny:src/route.ts").map((a) => a["assertion_id"]));
      tables["assertions"] = tables["assertions"]!.filter((a) => !gone.has(a["assertion_id"]));
      tables["assertion_evidence"] = tables["assertion_evidence"]!.filter((l) => !gone.has(l["assertion_id"]));
      tables["evidence"] = tables["evidence"]!.filter((e) => e["source_ref"] !== "tiny:src/route.ts");
      tables["coverage"]!.find((r) => r["source_ref"] === "tiny:src/route.ts")!["assertion_count"] = 0;
    });
    const r = runCli(["projection", "verify", join(dir, "manifest.json"), "--source-plan", planPath]);
    const { body } = refusedReceipt(r, /coverage: tiny:src\/route\.ts \[0,.*\): no declared range/);
    expect(body.checks!.coverage).toBe("fail");
    expect(body.checks!.integrity).toBe("pass"); expect(body.checks!.authority).toBe("pass"); expect(body.checks!.joins).toBe("pass");
  });

  it("verify-split refuses invalid split, rights or release binding", async () => {
    // (1) split: the plan declares another split than the release rows carry.
    const doc = JSON.parse(readFileSync(planPath, "utf8")) as Row;
    doc["plan"]["split"] = "test";
    const plan2 = join(root, "source-plan-test.json"); writeFileSync(plan2, JSON.stringify(doc));
    const splitFail = refusedReceipt(runCli(["projection", "verify-split", plan2, join(release1, "manifest.json"), "--policy", POLICY]), /split/);
    expect(splitFail.body.result).toBe("fail");
    expect(splitFail.body.checks!.split).toBe("fail"); expect(splitFail.body.checks!.rights).toBe("pass");
    // (2) rights: the release policies contradict the plan, everything else being intact.
    const rightsDir = join(root, "rights-fail"); cpSync(release1, rightsDir, { recursive: true });
    const rightsManifest = JSON.parse(readFileSync(join(rightsDir, "manifest.json"), "utf8")) as Row;
    rightsManifest["policies"]["permitted_use"] = "internal-only";
    writeFileSync(join(rightsDir, "manifest.json"), JSON.stringify(rightsManifest, null, 2));
    const rightsFail = refusedReceipt(runCli(["projection", "verify-split", planPath, join(rightsDir, "manifest.json"), "--policy", POLICY]), /rights/);
    expect(rightsFail.body.result).toBe("fail");
    expect(rightsFail.body.checks!.split).toBe("pass"); expect(rightsFail.body.checks!.rights).toBe("fail");
    expect(rightsFail.body.violations).toEqual([]);
    // (3) binding: the sealed expectation names another release than the manifest does.
    const bindDir = join(root, "binding-fail"); cpSync(release1, bindDir, { recursive: true });
    const moved = { ...sealed1.body, release_id: `sha256:${"0".repeat(64)}` };
    writeSealed(bindDir, moved);
    const bindFail = refusedReceipt(runCli(["projection", "verify-split", planPath, join(bindDir, "manifest.json"), "--policy", POLICY]), /release_id/);
    expect(bindFail.body.result).toBe("fail");
    expect(bindFail.body.checks!.split).toBe("pass"); expect(bindFail.body.checks!.rights).toBe("pass");
    expect(bindFail.body.expected_release_id).toBe(`sha256:${"0".repeat(64)}`);
    expect(bindFail.body.observed_release_id).toBe(buildDoc.body.release_id);
  });

  it("verify-split fail identifies cross-split component memberships", async () => {
    const dir = await reRelease("cross-split", (tables) => {
      tables["sources"]!.find((s) => s["source_ref"] === "tiny:src/route.ts")!["split"] = "test";
    });
    const r = runCli(["projection", "verify-split", planPath, join(dir, "manifest.json"), "--policy", POLICY]);
    expect(r.status).not.toBe(0);
    const { body } = oneReceipt(r);
    expect(body.result).toBe("fail");
    expect(body.violations).toHaveLength(1);
    expect(body.violations[0].member_ids).toEqual(["tiny:src/entry.ts", "tiny:src/route.ts"]);
    expect(body.violations[0].splits).toEqual(["test", "train"]);
    expect(body.violations[0].id).toBe(receiptDigestFor("engram-corpus/split-component/v1", ["tiny:src/entry.ts", "tiny:src/route.ts"]));
    // Only the reconciled member's supervision unit is counted; the crossing component itself is counted nowhere.
    expect(body.splits.train).toEqual({ connected_components: "0", supervision_units: "1" });
    expect(body.splits.test).toEqual({ connected_components: "0", supervision_units: "0" });
  });

  it("verify-split succeeds with partial and exactly two passing checks", () => {
    const r = runCli(["projection", "verify-split", planPath, join(release1, "manifest.json"), "--policy", POLICY]);
    expect(r.status, r.stderr).toBe(0);
    const { body } = oneReceipt(r);
    expect(body.disposition).toBe("partial");
    expect(Object.values(body.checks!).filter((v) => v === "pass")).toHaveLength(2);
    expect(Object.values(body.checks!).filter((v) => v === "unevaluated")).toHaveLength(4);
  });

  it("a release whose rows uniformly name another split than the plan is refused for the assignment mismatch, with no invented cross-split violation and no member counted", async () => {
    // Every row agrees with every other row, so no component crosses a split inside the release: the refusal is
    // the assignment mismatch against the plan, and unreconciled members contribute no counts anywhere (B1).
    const dir = await reRelease("uniform-split", (tables) => {
      for (const row of tables["sources"]!) row["split"] = "test";
    });
    const r = runCli(["projection", "verify-split", planPath, join(dir, "manifest.json"), "--policy", POLICY]);
    const { body } = refusedReceipt(r, /tiny:src\/entry\.ts is test in the release and train in the plan/);
    expect(body.result).toBe("fail"); expect(body.checks!.split).toBe("fail");
    expect(body.violations).toEqual([]);
    expect(body.splits.train).toEqual({ connected_components: "0", supervision_units: "0" });
    expect(body.splits.test).toEqual({ connected_components: "0", supervision_units: "0" });
    expect(body.splits.validation).toEqual({ connected_components: "0", supervision_units: "0" });
  });

  it("a release that omits a member the plan admits is refused and names the member", async () => {
    const dir = await reRelease("missing-member", (tables) => {
      tables["sources"] = tables["sources"]!.filter((s) => s["source_ref"] !== "tiny:src/route.ts");
    });
    const r = runCli(["projection", "verify-split", planPath, join(dir, "manifest.json"), "--policy", POLICY]);
    const { body } = refusedReceipt(r, /tiny:src\/route\.ts/);
    expect(body.result).toBe("fail"); expect(body.checks!.split).toBe("fail");
    expect(body.violations).toEqual([]);
    expect((body.diagnostics as string[]).join("\n")).toContain("does not carry the plan member");
  });

  it("a release that carries a source the plan excludes is refused and names the exclusion", () => {
    const doc = JSON.parse(readFileSync(planPath, "utf8")) as Row;
    doc["plan"]["exclusions"] = ["tiny:src/route.ts"];
    const plan3 = join(root, "source-plan-excluded.json"); writeFileSync(plan3, JSON.stringify(doc));
    const r = runCli(["projection", "verify-split", plan3, join(release1, "manifest.json"), "--policy", POLICY]);
    const { body } = refusedReceipt(r, /tiny:src\/route\.ts/);
    expect((body.diagnostics as string[]).join("\n")).toContain("the plan excludes");
    expect(body.result).toBe("fail");
  });

  it("a plan the reader cannot admit leaves every split count null instead of a fabricated zero, while the policy it was given is still observed", () => {
    const broken = join(root, "plan-unreadable.json"); writeFileSync(broken, JSON.stringify({ schema: "engram_corpus_committed_plan_v1" }));
    const r = runCli(["projection", "verify-split", broken, join(release1, "manifest.json"), "--policy", POLICY]);
    const { body } = refusedReceipt(r, /plan|schema/);
    expect(body.result).toBe("fail");
    // The policy is an input of its own: observed whether or not the plan can be read, and never invented.
    expect(body.policy).toEqual({ policyId: POLICY_ID, version: 1, sha256: sha(readFileSync(POLICY)) });
    expect(body.inputs.source_plan).toBe(sha(readFileSync(broken)));
    for (const s of ["train", "validation", "test"]) expect(body.splits[s]).toEqual({ connected_components: null, supervision_units: null });
    // An unreadable plan leaves the rights comparison unevaluable, so it cannot pass either.
    expect(body.checks!.split).toBe("fail"); expect(body.checks!.rights).toBe("fail");
    // Without --policy nothing policy-shaped is observed either: no default identity, no counts, one refusal.
    const bare = refusedReceipt(runCli(["projection", "verify-split", broken, join(release1, "manifest.json")]), /policy: --policy <file> is required/);
    expect(bare.body.policy).toBeNull();
    for (const s of ["train", "validation", "test"]) expect(bare.body.splits[s]).toEqual({ connected_components: null, supervision_units: null });
  });

  it("a successful extraction whose coverage table marks a required source excluded is refused by verify, naming the source", async () => {
    // Completeness is re-derived from the plan: the sealed digest matches, because the release was resealed around the change.
    const dir = await reRelease("coverage-excluded", (tables) => {
      const row = tables["coverage"]!.find((r) => r["source_ref"] === "tiny:src/route.ts")!;
      row["status"] = "excluded"; row["exclusion_reason"] = "withdrawn";
    });
    const r = runCli(["projection", "verify", join(dir, "manifest.json"), "--source-plan", planPath]);
    const { body } = refusedReceipt(r, /coverage: tiny:src\/route\.ts is excluded in the release and included in the plan/);
    expect(body.checks!.coverage).toBe("fail");
    expect(body.checks!.integrity).toBe("pass"); expect(body.checks!.joins).toBe("pass"); expect(body.checks!.authority).toBe("pass");
    // The release was resealed around the gap, so no expectation blocks it: only the completeness evaluation refuses it.
    const sealedReceipt = JSON.parse(readFileSync(join(dir, "build-receipt.json"), "utf8")) as ReceiptDoc;
    expect(body.expected_release_id).toBe(sealedReceipt.body.release_id);
    expect(sealedReceipt.body.coverage_digest).not.toBe(buildDoc.body.coverage_digest);
    expect(body.coverage_digest).toBeNull(); // refused before it observed any digest of its own
  });

  it("a malformed observed digest is refused with one valid receipt naming the field, never by throwing outside it", () => {
    const dir = join(root, "bad-release-id"); cpSync(release1, dir, { recursive: true });
    const manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8")) as Row;
    manifest["release_id"] = 42;
    writeFileSync(join(dir, "manifest.json"), JSON.stringify(manifest, null, 2));
    const verify = refusedReceipt(runCli(["projection", "verify", join(dir, "manifest.json"), "--source-plan", planPath]), /release_id: observed 42/);
    expect(verify.body.observed_release_id).toBeNull();
    expect(verify.body.expected_release_id).toBe(buildDoc.body.release_id);
    expect(verify.receipt_digest).toBe(receiptDigest("engram-corpus/verify-receipt/v1", verify.body));
    const split = refusedReceipt(runCli(["projection", "verify-split", planPath, join(dir, "manifest.json"), "--policy", POLICY]), /release_id: observed 42/);
    expect(split.body.observed_release_id).toBeNull();
    expect(split.body.policy).toEqual({ policyId: POLICY_ID, version: 1, sha256: sha(readFileSync(POLICY)) });
    expect(split.receipt_digest).toBe(receiptDigest("engram-corpus/verify-receipt/v1", split.body));
  });

  it("the receipt rules refuse a body that contradicts itself: absent owner fields, closed values, pass with a violation, verified with a failed check, built with null counts, nonempty pins, duplicate keys", () => {
    const good = oneReceipt(runCli(["projection", "verify-split", planPath, join(release1, "manifest.json"), "--policy", POLICY])).body as Row;
    const split = (patch: (body: Row) => void): Row => { const copy = JSON.parse(JSON.stringify(good)) as Row; patch(copy); return copy; };
    const seals = (body: Row): unknown => () => sealReceipt(body as never, VERIFY_DOMAIN, true);
    for (const field of SPLIT_KEYS) {
      const without = split((body) => { delete body[field]; });
      expect(seals(without), `absent ${field}`).toThrow(new RegExp(field));
    }
    expect(seals(split((b) => { b["result"] = "maybe"; }))).toThrow(/result/);
    expect(seals(split((b) => { b["disposition"] = "verified"; }))).toThrow(/disposition/);
    // A passing result cannot be refused: the disposition of a pass is partial, and a refusal carries its diagnostics.
    expect(seals(split((b) => { b["disposition"] = "refused"; }))).toThrow(/disposition/);
    expect(seals(split((b) => { b["checks"]["integrity"] = "pass"; }))).toThrow(/checks/);
    expect(seals(split((b) => { b["violations"] = [{ id: receiptDigestFor("engram-corpus/split-component/v1", ["a", "b"]), member_ids: ["a", "b"], splits: ["test", "train"] }]; }))).toThrow(/violations/);
    expect(seals(split((b) => { b["splits"]["train"]["connected_components"] = 3; }))).toThrow(/connected_components/);
    expect(seals(split((b) => { b["policy"] = null; }))).toThrow(/policy/);
    expect(seals(split((b) => { b["inputs"]["source_plan"] = null; }))).toThrow(/inputs/);
    const failed = split((b) => { b["result"] = "fail"; b["disposition"] = "refused"; b["diagnostics"] = ["split: refused"]; });
    expect(seals(failed)).not.toThrow();
    const badId = split((b) => { b["result"] = "fail"; b["diagnostics"] = ["split: x"];
      b["violations"] = [{ id: `sha256:${"1".repeat(64)}`, member_ids: ["a", "b"], splits: ["test", "train"] }]; });
    expect(seals(badId)).toThrow(/violations.id/);
    const oneSplit = split((b) => { b["result"] = "fail"; b["diagnostics"] = ["split: x"];
      b["violations"] = [{ id: receiptDigestFor("engram-corpus/split-component/v1", ["a", "b"]), member_ids: ["a", "b"], splits: ["train"] }]; });
    expect(seals(oneSplit)).toThrow(/violations.splits/);
    // A verify body: verified with a failed check, with an unobserved expectation, or with a pin, is refused.
    const verified = oneReceipt(runCli(["projection", "verify", join(release1, "manifest.json"), "--source-plan", planPath])).body as Row;
    expect(verified["disposition"]).toBe("verified");
    expect(() => sealReceipt({ ...verified, checks: { ...verified["checks"], joins: "fail" } } as never, VERIFY_DOMAIN)).toThrow(/checks/);
    expect(() => sealReceipt({ ...verified, observed_release_id: null } as never, VERIFY_DOMAIN)).toThrow(/observed_release_id/);
    expect(() => sealReceipt({ ...verified, template_pins: [buildDoc.body.coverage_digest] } as never, VERIFY_DOMAIN)).toThrow(/template_pins/);
    // A build body: built with null counts, built with a diagnostic, refused with a release.
    expect(() => sealReceipt({ ...buildDoc.body, table_counts: null } as never, BUILD_DOMAIN)).toThrow(/table_counts/);
    expect(() => sealReceipt({ ...buildDoc.body, diagnostics: ["gap"] } as never, BUILD_DOMAIN)).toThrow(/diagnostics/);
    expect(() => sealReceipt({ ...buildDoc.body, disposition: "refused" } as never, BUILD_DOMAIN)).toThrow(/disposition/);
    expect(() => sealReceipt({ ...buildDoc.body, mapping_pins: [buildDoc.body.coverage_digest] } as never, BUILD_DOMAIN)).toThrow(/mapping_pins/);
    // Duplicate keys and a stale digest are not valid JSON documents for a receipt.
    const sealedText = readFileSync(join(release1, "build-receipt.json"), "utf8").trim();
    expect(() => parseSealedReceipt(sealedText.replace("{", `{"body":{},"body":{},`), BUILD_DOMAIN)).toThrow(/receipt/);
    expect(() => parseSealedReceipt(sealedText.replace(buildDoc.receipt_digest, `sha256:${"2".repeat(64)}`), BUILD_DOMAIN)).toThrow(/receipt_digest/);
  });

  it("a kit grammar whose bytes differ from the pinned entry is refused before the inventory records it, and the command refuses too", () => {
    const grammar = pinnedTypescriptGrammar(REPO);
    const otherKit = join(root, "kit-tamper"); mkdirSync(otherKit, { recursive: true });
    stageKitTree({ repoRoot: REPO, kitDir: otherKit });
    expect(() => stageKitAsset(otherKit, GRAMMAR_PATH, grammar.bytes, { bytes: grammar.bytes.length + 1, sha256: grammar.sha256 }))
      .toThrow(/corpus-asset-mismatch/);
    expect(existsSync(join(otherKit, GRAMMAR_PATH))).toBe(false);
    const inventory = JSON.parse(readFileSync(join(otherKit, "inventory.json"), "utf8")) as { path: string }[];
    expect(inventory.some((i) => i.path === GRAMMAR_PATH)).toBe(false);
    // A kit that carries a mismatching grammar is a refusal, not a silent fallback to the repository's grammar.
    const tampered = join(root, "grammar-tamper"); mkdirSync(tampered, { recursive: true });
    cpSync(kit, tampered, { recursive: true });
    const saved = readFileSync(join(tampered, GRAMMAR_PATH));
    try {
      writeFileSync(join(tampered, GRAMMAR_PATH), Buffer.concat([saved, Buffer.from([0])]));
      const r = spawnSync(process.execPath, [CLI, "extract", tiny.dir, "--projection", "training", "--source-plan", planPath,
        "--out", join(root, "handoff-tamper"), "--require-coverage"],
      { cwd: root, encoding: "utf8", env: { ...process.env, ENGRAM_CORPUS_KIT: tampered, TMPDIR: join(root, "tmp") } });
      const run: RunResult = { status: r.status, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
      refusedReceipt(run, /grammars\/tree-sitter-typescript\.wasm/);
      expect(existsSync(join(root, "handoff-tamper/release/manifest.json"))).toBe(false);
    } finally { writeFileSync(join(tampered, GRAMMAR_PATH), saved); }
    // Same-length tamper: one flipped byte, identical length, so only the digest comparison can refuse it.
    const flipped = Buffer.from(saved); flipped[100] = (flipped[100] as number) ^ 0xff;
    expect(flipped.length).toBe(saved.length);
    expect(() => stageKitAsset(otherKit, GRAMMAR_PATH, flipped, { bytes: grammar.bytes.length, sha256: grammar.sha256 }))
      .toThrow(/corpus-asset-mismatch/);
    expect(existsSync(join(otherKit, GRAMMAR_PATH))).toBe(false);
    const tamperedSame = join(root, "grammar-tamper-same-length"); mkdirSync(tamperedSame, { recursive: true });
    cpSync(kit, tamperedSame, { recursive: true });
    writeFileSync(join(tamperedSame, GRAMMAR_PATH), flipped);
    const sameRun = spawnSync(process.execPath, [CLI, "extract", tiny.dir, "--projection", "training", "--source-plan", planPath,
      "--out", join(root, "handoff-tamper-same-length"), "--require-coverage"],
    { cwd: root, encoding: "utf8", env: { ...process.env, ENGRAM_CORPUS_KIT: tamperedSame, TMPDIR: join(root, "tmp") } });
    refusedReceipt({ status: sameRun.status, stdout: sameRun.stdout ?? "", stderr: sameRun.stderr ?? "" }, /grammars\/tree-sitter-typescript\.wasm/);
    expect(existsSync(join(root, "handoff-tamper-same-length/release/manifest.json"))).toBe(false);
  });

  it("engram extract refuses an --out target that already exists: one refused receipt, a nonzero exit, and not one byte of the published handoff moved", () => {
    const handoff = join(root, "handoff-published");
    const args = ["extract", tiny.dir, "--projection", "training", "--source-plan", planPath, "--out", handoff, "--require-coverage"];
    expect(runCli(args).status).toBe(0);
    const release = join(handoff, "release");
    // Every published byte by relative path: the refusal must leave the release, its manifest and its receipt untouched.
    const tree = (): string[] => readdirSync(release, { recursive: true, withFileTypes: true }).filter((e) => e.isFile())
      .map((e) => `${join(e.parentPath, e.name).slice(release.length + 1)} ${sha(readFileSync(join(e.parentPath, e.name)))}`).sort();
    const published = tree();
    expect(published).toHaveLength(26); // 24 shards, the sealed manifest and the sealed build receipt
    expect(published.map((p) => p.split(" ")[0])).toContain("manifest.json");
    const entries = readdirSync(handoff).sort(); const siblings = readdirSync(root).sort();
    // The P14 staging renames into a free path, so a second publication into the same --out is refused, never performed.
    const second = runCli(args);
    const refused = refusedReceipt(second, /--out: .* already exists; a handoff is published once/);
    expect(second.stderr).toMatch(/--out: .* already exists/);
    expect(refused.receipt_digest).toBe(receiptDigest(BUILD_DOMAIN, refused.body));
    expect(Object.keys(refused.body).sort()).toEqual([...BUILD_KEYS].sort());
    expect(refused.body["release_id"]).toBeNull(); expect(refused.body["table_counts"]).toBeNull();
    expect(tree()).toEqual(published);
    expect(readdirSync(handoff).sort()).toEqual(entries); // no .release.staging-* left beside the published release
    expect(readdirSync(root).sort()).toEqual(siblings); // and no work tree left in the parent
  }, 180_000);

  it("engram extract <dir> --no-cluster gives the output of the receiving base, pinned field for field", () => {
    const ordinary = buildTinyRepo(join(root, "ordinary"));
    const r = runCli(["extract", "--no-cluster", ordinary.dir], ordinary.dir);
    expect(r.status, r.stderr).toBe(0);
    const output = JSON.parse(readFileSync(join(ordinary.dir, ".engram/.graphify_extract.json"), "utf8"));
    expect(Object.keys(output).sort()).toEqual(["edges", "hyperedges", "input_tokens", "nodes", "output_tokens"]);
    expect(output.nodes).toEqual([
      { id: "entry", label: "entry.ts", file_type: "code", source_file: "src/entry.ts", source_location: "L1" },
      { id: "entry_entry", label: "entry()", file_type: "code", source_file: "src/entry.ts", source_location: "L3" },
      { id: "route", label: "route.ts", file_type: "code", source_file: "src/route.ts", source_location: "L1" },
      { id: "route_blue", label: "blue()", file_type: "code", source_file: "src/route.ts", source_location: "L1" },
      { id: "route_green", label: "green()", file_type: "code", source_file: "src/route.ts", source_location: "L5" },
      { id: "route_dispatch", label: "dispatch()", file_type: "code", source_file: "src/route.ts", source_location: "L10" },
    ]);
    const edge = (source: string, target: string, relation: string, source_file: string, source_location: string) =>
      ({ source, target, relation, confidence: "EXTRACTED", source_file, source_location, weight: 1, _src: source, _tgt: target });
    expect(output.edges).toEqual([
      edge("entry", "route", "imports_from", "src/entry.ts", "L1"),
      edge("entry", "route_dispatch", "imports", "src/entry.ts", "L1"),
      edge("entry", "entry_entry", "contains", "src/entry.ts", "L3"),
      edge("route", "route_blue", "contains", "src/route.ts", "L1"),
      edge("route", "route_green", "contains", "src/route.ts", "L5"),
      edge("route", "route_dispatch", "contains", "src/route.ts", "L10"),
      edge("route_dispatch", "route_blue", "calls", "src/route.ts", "L11"),
    ]);
    expect(output.hyperedges).toEqual([]);
    expect(output.input_tokens).toBe(0); expect(output.output_tokens).toBe(0);
  });

  it("dist/cli.js holds no static import of apache-arrow, and the literal import(\"apache-arrow\") survives in it", () => {
    const js = readFileSync(CLI, "utf8");
    // Any static form counts, including a subpath and a side-effect import: both are linked before the CLI runs.
    expect(js).not.toMatch(/^[ \t]*import\s*(?:[^;]*?\bfrom\s*)?["']apache-arrow(?:\/[^"']*)?["']/m);
    expect(js).not.toMatch(/^[ \t]*export\s*(?:[^;]*?\bfrom\s*)?["']apache-arrow(?:\/[^"']*)?["']/m);
    expect(js).not.toMatch(/\brequire\(\s*["']apache-arrow(?:\/[^"']*)?["']\s*\)/);
    expect(js).toContain('import("apache-arrow")');
    // No subpath specifier survives either: a bare name is only resolvable through the optional peer itself.
    const specifiers = [...js.matchAll(/["'](apache-arrow[^"']*)["']/g)].map((m) => m[1] as string);
    expect(specifiers.length).toBeGreaterThan(0);
    expect(specifiers.filter((s) => s !== "apache-arrow")).toEqual([]);
  });

  it("the locally held FlatBuffers enums equal the installed apache-arrow ones, so the laziness cannot hide a drift", async () => {
    const [endianness, metadata, precision, type, header] = await Promise.all([
      import("apache-arrow/fb/endianness"), import("apache-arrow/fb/metadata-version"), import("apache-arrow/fb/precision"),
      import("apache-arrow/fb/type"), import("apache-arrow/fb/message-header"),
    ]);
    for (const [name, value] of Object.entries(Endianness)) expect((endianness.Endianness as Row)[name]).toBe(value);
    for (const [name, value] of Object.entries(MetadataVersion)) expect((metadata.MetadataVersion as Row)[name]).toBe(value);
    for (const [name, value] of Object.entries(Precision)) expect((precision.Precision as Row)[name]).toBe(value);
    for (const [name, value] of Object.entries(Type)) expect((type.Type as Row)[name]).toBe(value);
    for (const [name, value] of Object.entries(MessageHeader)) expect((header.MessageHeader as Row)[name]).toBe(value);
  });
});

/** D(domain, value) over RFC 8785 bytes, as identity.digestFor builds it. */
function receiptDigestFor(domain: string, value: unknown): string {
  return `sha256:${createHash("sha256").update(Buffer.from(`${domain}${String.fromCharCode(0)}${canonicalBytes(value)}`, "utf8")).digest("hex")}`;
}
