// P17 headless CLI: the three corpus commands and their receipts (plan/11 P17; GC:194-202, GC:232-238).
// Runs the built CLI from a fresh checkout of the tiny fixture with ENGRAM_CORPUS_KIT set to a staged kit.
import { spawnSync, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bindArrowProfile } from "../../src/corpus/arrow.js";
import { stageKitTree } from "../../src/corpus/contract-assets.js";
import { configurationPins } from "../../src/corpus/fragment-input.js";
import { sealRelease } from "../../src/corpus/manifest.js";
import { pinnedTypescriptGrammar } from "../../src/corpus/occurrences.js";
import { writeCorpusShards } from "../../src/corpus/shards.js";
import { decodeCorpusTables } from "../../src/corpus/verify-row-tables.js";
import { canonicalBytes } from "../../src/ontology-guardian/canonical.js";
import { buildCommittedPlan, buildTinyRepo, sha256Hex, type TinyBuilt } from "../fixtures/corpus/tiny-repo.js";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const CLI = join(REPO, "dist/cli.js");
const CUTOFF = "2026-01-03T00:00:00Z";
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
const ROLES = ["sources", "renditions", "entities", "entity_mappings", "mentions", "assertions", "evidence",
  "assertion_evidence", "hyperedges", "hyperedge_members", "fragments", "coverage"];
const U64 = /^(0|[1-9][0-9]*)$/;

interface RunResult { status: number | null; stdout: string; stderr: string; }
interface ReceiptDoc { body: Record<string, unknown> & { checks?: Record<string, string>; table_counts?: Record<string, string> | null; diagnostics: string[]; disposition: string }; receipt_digest: string; }

let root: string; let kit: string; let tiny: TinyBuilt; let planPath: string; let planDoc: ReturnType<typeof buildCommittedPlan>;
let out1: string; let release1: string; let manifest1: Record<string, any>; let buildRun: RunResult; let buildDoc: ReceiptDoc;
const runs: RunResult[] = [];

function runCli(args: string[], cwd = root): RunResult {
  const r = spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: "utf8", maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, ENGRAM_CORPUS_KIT: kit, TMPDIR: join(root, "tmp") } });
  const out: RunResult = { status: r.status, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
  runs.push(out); return out;
}
/** Stdout holds exactly one JSON document: the whole trimmed stdout parses as one value. */
function oneReceipt(r: RunResult): ReceiptDoc {
  const doc = JSON.parse(r.stdout.trim()) as ReceiptDoc;
  expect(Object.keys(doc).sort()).toEqual(["body", "receipt_digest"]);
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
function makeBadPlan(): string {
  const repo = buildTinyRepo(join(root, "badrepo"));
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
  const path = join(root, "bad-plan.json"); writeFileSync(path, JSON.stringify(doc));
  return path;
}

beforeAll(async () => {
  root = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "p17-"));
  mkdirSync(join(root, "tmp"), { recursive: true });
  if (!existsSync(CLI)) execFileSync(process.execPath, [join(REPO, "scripts/build-bundles.mjs")],
    { cwd: REPO, encoding: "utf8", env: { ...process.env, TMPDIR: join(root, "tmp") }, timeout: 600_000, maxBuffer: 64 * 1024 * 1024 });
  kit = join(root, "kit"); mkdirSync(kit, { recursive: true });
  stageKitTree({ repoRoot: REPO, kitDir: kit });
  // Stage the pinned typescript grammar under grammars/ with an inventory entry (PD-06).
  const grammar = pinnedTypescriptGrammar(REPO);
  const gPath = join(kit, "grammars/tree-sitter-typescript.wasm");
  mkdirSync(dirname(gPath), { recursive: true }); writeFileSync(gPath, grammar.bytes);
  const invPath = join(kit, "inventory.json");
  const inv = JSON.parse(readFileSync(invPath, "utf8")) as { path: string; bytes: number; sha256: string }[];
  inv.push({ path: "grammars/tree-sitter-typescript.wasm", bytes: grammar.bytes.length, sha256: grammar.sha256 });
  writeFileSync(invPath, `${JSON.stringify(inv, null, 2)}\n`);
  tiny = buildTinyRepo(join(root, "tiny"));
  const notice = readFileSync(join(REPO, "tests/fixtures/corpus/tiny/NOTICE"));
  const pins = { extractor: sha(readFileSync(CLI)), grammar: `sha256:${grammar.sha256}`, profile: configurationPins({}).profile };
  planDoc = buildCommittedPlan(pins, tiny, sha(notice), CUTOFF);
  planPath = join(root, "source-plan.json"); writeFileSync(planPath, JSON.stringify(planDoc));
  out1 = join(root, "handoff1"); release1 = join(out1, "release");
  buildRun = runCli(["extract", tiny.dir, "--projection", "training", "--source-plan", planPath, "--out", out1, "--require-coverage"]);
  try { buildDoc = oneReceipt(buildRun); } catch { buildDoc = { body: { diagnostics: [], disposition: "" }, receipt_digest: "" }; }
  manifest1 = existsSync(join(release1, "manifest.json")) ? JSON.parse(readFileSync(join(release1, "manifest.json"), "utf8")) : {};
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
    for (const v of Object.values(body.table_counts!)) expect(v).toMatch(U64);
    expect(body.table_counts!.sources).toBe("2"); expect(body.table_counts!.assertions).toBe("2");
    expect(body.table_counts!.evidence).toBe("2"); expect(body.table_counts!.fragments).toBe("2");
    expect(body.table_counts!.coverage).toBe("2"); expect(body.table_counts!.mentions).toBe("0");
    expect(manifest1["files"]).toHaveLength(24);
    for (const f of manifest1["files"] as { path: string }[]) expect(existsSync(join(release1, f.path))).toBe(true);
  });

  it("each receipt is a closed body with receipt_digest = D(domain, body); counts and lengths are decimal strings; template_pins and mapping_pins are empty arrays; on refusal the unobserved values are null", () => {
    expect(Object.keys(buildDoc.body).sort()).toEqual([...BUILD_KEYS].sort());
    expect(buildDoc.receipt_digest).toBe(receiptDigest("engram-corpus/build-receipt/v1", buildDoc.body));
    expect(buildDoc.body.template_pins).toEqual([]); expect(buildDoc.body.mapping_pins).toEqual([]);
    for (const k of ["policy_digest", "field_view_digest", "source_plan_digest", "split_digest",
      "fragment_catalog_digest", "coverage_digest", "release_id"]) expect(buildDoc.body[k]).toMatch(/^sha256:[0-9a-f]{64}$/);
  });

  it("engram projection verify <manifest> --source-plan <plan> exits 0 with disposition verified, and observed_release_id equals the expected_release_id it loaded from the sealed build receipt before reading the manifest", () => {
    const r = runCli(["projection", "verify", join(release1, "manifest.json"), "--source-plan", planPath]);
    expect(r.status).toBe(0);
    const doc = oneReceipt(r); const { body } = doc;
    expect(Object.keys(body).sort()).toEqual([...VERIFY_KEYS].sort());
    expect(doc.receipt_digest).toBe(receiptDigest("engram-corpus/verify-receipt/v1", body));
    expect(body.disposition).toBe("verified"); expect(body.schema).toBe("engram_corpus_verify_receipt_v1");
    expect(body.expected_release_id).toBe(buildDoc.body.release_id);
    expect(body.observed_release_id).toBe(body.expected_release_id);
    expect(body.checks).toEqual({ integrity: "pass", joins: "pass", authority: "pass", coverage: "pass", split: "pass", rights: "pass" });
    expect(body.template_pins).toEqual([]); expect(body.mapping_pins).toEqual([]);
    expect(body.logical_state_digest).toBe(manifest1["body"]["logical_state_digest"]);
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
    expect(r.stderr).toContain("manifest.json");
  });

  it("engram projection verify-split <plan> <manifest> exits 0 and writes one receipt", () => {
    const r = runCli(["projection", "verify-split", planPath, join(release1, "manifest.json")]);
    expect(r.status).toBe(0);
    const doc = oneReceipt(r); const { body } = doc;
    expect(doc.receipt_digest).toBe(receiptDigest("engram-corpus/verify-receipt/v1", body));
    // Contract owner (RULINGS §6) fields, followed where the rulings disagree.
    expect(body.command).toBe("projection verify-split");
    expect(body.result).toBe("pass"); expect(body.disposition).toBe("partial");
    expect(body.inputs).toEqual({ source_plan: sha(readFileSync(planPath)), release_manifest: sha(readFileSync(join(release1, "manifest.json"))) });
    expect(body.policy.id).toMatch(/^engram-corpus-boilerplate\//);
    expect(body.policy.digest).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(body.splits.train).toEqual({ connected_components: "1", supervision_units: "2" });
    expect(body.splits.validation.connected_components).toBe("0"); expect(body.splits.test.connected_components).toBe("0");
    expect(body.violations).toEqual([]);
    // Astra ruling: exactly the split and rights checks are passing, everything else unevaluated; partial cannot authorize open.
    expect(body.checks).toEqual({ integrity: "unevaluated", joins: "unevaluated", authority: "unevaluated", coverage: "unevaluated", split: "pass", rights: "pass" });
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
      const ev = tables["evidence"]!.find((x) => x["evidence_id"] === hop.evidence_id);
      expect(ev).toBeDefined();
      expect(String(ev!["slice_sha256"]).replace(/^sha256:/, "")).toBe(hop.slice_sha256);
      expect(`${ev!["start"]}`).toBe(hop.utf8[0]); expect(`${ev!["end"]}`).toBe(hop.utf8[1]);
    }
  });

  it("an uncommitted edit of the checkout leaves the accepted bytes and the release ID unchanged", () => {
    writeFileSync(join(tiny.dir, "src/route.ts"), "export function hacked(): string { return \"x\"; }\n");
    const v = runCli(["projection", "verify", join(release1, "manifest.json"), "--source-plan", planPath]);
    expect(v.status).toBe(0);
    expect(oneReceipt(v).body.observed_release_id).toBe(buildDoc.body.release_id);
    const out2 = join(root, "handoff-edit"); const release2 = join(out2, "release");
    const b = runCli(["extract", tiny.dir, "--projection", "training", "--source-plan", planPath, "--out", out2, "--require-coverage"]);
    expect(b.status).toBe(0);
    expect(oneReceipt(b).body.release_id).toBe(buildDoc.body.release_id);
    expect(JSON.parse(readFileSync(join(release2, "manifest.json"), "utf8"))["release_id"]).toBe(buildDoc.body.release_id);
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
  });

  it("rebuilding from the frozen fragments gives the same 24 file hashes and the same release ID", () => {
    const out3 = join(root, "handoff3");
    const b = runCli(["extract", tiny.dir, "--projection", "training", "--source-plan", planPath, "--out", out3, "--require-coverage"]);
    expect(b.status).toBe(0);
    const doc = oneReceipt(b);
    expect(doc.body.release_id).toBe(buildDoc.body.release_id);
    const m3 = JSON.parse(readFileSync(join(out3, "release/manifest.json"), "utf8"));
    expect((m3["files"] as { sha256: string }[]).map((f) => f.sha256))
      .toEqual((manifest1["files"] as { sha256: string }[]).map((f) => f.sha256));
  });

  it("a strict build with an uncovered required range exits nonzero with disposition refused, a null release ID and a diagnostic that names the range", () => {
    const badPlan = makeBadPlan();
    const out = join(root, "handoff-bad-strict");
    const r = runCli(["extract", join(root, "badrepo"), "--projection", "training", "--source-plan", badPlan, "--out", out, "--require-coverage"]);
    expect(r.status).not.toBe(0);
    const { body } = oneReceipt(r);
    expect(Object.keys(body).sort()).toEqual([...BUILD_KEYS].sort());
    expect(body.disposition).toBe("refused"); expect(body.release_id).toBeNull(); expect(body.table_counts).toBeNull();
    const text = [...(body.diagnostics as string[]), r.stderr].join("\n");
    expect(text).toContain("tiny:src/bad.ts"); expect(text).toContain("[0,");
    expect(existsSync(join(out, "release/manifest.json"))).toBe(false);
  });

  it("a non-strict build with an uncovered required range is partial, exits 0 and enumerates the gap", () => {
    const badPlan = join(root, "bad-plan.json"); const out = join(root, "handoff-bad-partial");
    const r = runCli(["extract", join(root, "badrepo"), "--projection", "training", "--source-plan", badPlan, "--out", out]);
    expect(r.status).toBe(0);
    const { body } = oneReceipt(r);
    expect(body.disposition).toBe("partial");
    expect(body.release_id).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect((body.diagnostics as string[]).join("\n")).toContain("tiny:src/bad.ts");
    expect(existsSync(join(out, "release/manifest.json"))).toBe(true);
  });

  it("verify-split refuses invalid split, rights or release binding", () => {
    const doc = JSON.parse(readFileSync(planPath, "utf8")) as Record<string, any>;
    doc["plan"]["split"] = "test";
    const plan2 = join(root, "source-plan-test.json"); writeFileSync(plan2, JSON.stringify(doc));
    const r = runCli(["projection", "verify-split", plan2, join(release1, "manifest.json")]);
    expect(r.status).not.toBe(0);
    const { body } = oneReceipt(r);
    expect(body.result).toBe("fail"); expect(body.disposition).toBe("refused");
    expect(body.violations).toEqual([]);
    expect([...(body.diagnostics as string[]), r.stderr].join("\n")).toContain("split");
  });

  it("verify-split fail identifies cross-split component memberships", async () => {
    const dir = join(root, "cross-split"); cpSync(release1, dir, { recursive: true });
    const profile = await bindArrowProfile(kit);
    const tables = decodeCorpusTables(profile, release1, manifest1["files"]);
    const route = tables["sources"]!.find((s) => s["source_ref"] === "tiny:src/route.ts")!;
    route["split"] = "test";
    const files = writeCorpusShards(profile, dir, tables);
    const sealed = sealRelease({ profile, tables, parent: null, producer: manifest1["producer"], release_label: manifest1["release_label"],
      cursor_by_authority: manifest1["body"]["cursor_by_authority"], ontology: manifest1["body"]["ontology"],
      source_plan: manifest1["source_plan"], source_versions: manifest1["source_versions"],
      producer_versions: manifest1["producer_versions"], split_manifest: manifest1["split_manifest"],
      policies: manifest1["policies"], lifecycle: manifest1["lifecycle"], files });
    writeFileSync(join(dir, "manifest.json"), `${JSON.stringify(sealed, null, 2)}\n`);
    const r = runCli(["projection", "verify-split", planPath, join(dir, "manifest.json")]);
    expect(r.status).not.toBe(0);
    const { body } = oneReceipt(r);
    expect(body.result).toBe("fail");
    expect(body.violations).toHaveLength(1);
    expect(body.violations[0].member_ids).toEqual(["tiny:src/entry.ts", "tiny:src/route.ts"]);
    expect(body.violations[0].splits).toEqual(["test", "train"]);
    expect(body.violations[0].id).toMatch(/^sha256:[0-9a-f]{64}$/);
  });

  it("verify-split succeeds with partial and exactly two passing checks", () => {
    const r = runCli(["projection", "verify-split", planPath, join(release1, "manifest.json")]);
    expect(r.status).toBe(0);
    const { body } = oneReceipt(r);
    expect(body.disposition).toBe("partial");
    expect(Object.values(body.checks!).filter((v) => v === "pass")).toHaveLength(2);
    expect(Object.values(body.checks!).filter((v) => v === "unevaluated")).toHaveLength(4);
  });

  it("engram extract <dir> --no-cluster gives the output of the receiving base", () => {
    const ordinary = buildTinyRepo(join(root, "ordinary"));
    const r = runCli(["extract", "--no-cluster", ordinary.dir], ordinary.dir);
    expect(r.status).toBe(0);
    const output = JSON.parse(readFileSync(join(ordinary.dir, ".engram/.graphify_extract.json"), "utf8"));
    expect((output.nodes as { id: string }[]).map((n) => n.id).sort())
      .toEqual(["entry", "entry_entry", "route", "route_blue", "route_dispatch", "route_green"]);
    expect((output.edges as { source: string; target: string; relation: string }[]).map((e) => [e.source, e.target, e.relation]).sort())
      .toEqual([["entry", "entry_entry", "contains"], ["entry", "route", "imports_from"], ["entry", "route_dispatch", "imports"], ["route", "route_blue", "contains"],
        ["route", "route_dispatch", "contains"], ["route", "route_green", "contains"], ["route_dispatch", "route_blue", "calls"]].sort());
  });

  it("dist/cli.js holds no static import of apache-arrow, and the literal import(\"apache-arrow\") survives in it", () => {
    const js = readFileSync(CLI, "utf8");
    expect(js).not.toMatch(/^\s*import\b[^;\n]*\bfrom\s*["']apache-arrow["']/m);
    expect(js).not.toMatch(/\brequire\(["']apache-arrow["']\)/);
    expect(js).toContain('import("apache-arrow")');
  });
});

