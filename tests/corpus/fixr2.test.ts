// P17 fix r2 unit regressions: split reconciliation counting (B1), sealed-receipt exit derivation (B2),
// split-receipt release binding and unevaluated checks (B3), coverage range endpoints, unknown source extents and
// permitted exclusions (B4/M2), and the contract owner's policy input (M1, RULINGS §6.1). CLI cases live in commands.test.ts.
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { finalizeResult, readBoilerplatePolicy } from "../../src/corpus/commands-shared.js";
import { coverageGaps, type CoverageRanges } from "../../src/corpus/coverage-required.js";
import { evaluateSplit } from "../../src/corpus/split-evaluation.js";
import { sealReceipt } from "../../src/corpus/receipt-rules.js";
import { VERIFY_DOMAIN, verifyBody, type ReceiptBody } from "../../src/corpus/receipts.js";
import type { CommittedPlanDoc } from "../../src/corpus/sources.js";

const ENTRY = "tiny:src/entry.ts", ROUTE = "tiny:src/route.ts", GHOST = "tiny:src/ghost.ts";
const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
// GraphLM's published policy v1, carried byte-exact: the real document the reader has to accept.
const PUBLISHED = join(REPO, "tests/fixtures/corpus/graphlm-boilerplate-policy-v1.json");
const H = (c: string): string => `sha256:${c.repeat(64)}`;
const planDoc = (over: { exclusions?: string[]; duplicateRoute?: boolean } = {}): CommittedPlanDoc => {
  const input = (ref: string) => ({ source_ref: ref, uri: `git:${"a".repeat(40)}:${ref.slice(5)}`, tree: "t", blob: "b", raw_sha256: H("a"), dedup_clusters: [] });
  const inputs = [input(ENTRY), input(ROUTE), ...(over.duplicateRoute ? [input(ROUTE)] : [])];
  return { schema: "engram_corpus_committed_plan_v1",
    plan: { scope_ref: "tiny", purpose_ref: "evaluation", permitted_use: "conformance", family_id: "tiny-family", split: "train",
      cutoff_ref: "2026-01-03T00:00:00Z", grouping: "single", exclusions: over.exclusions ?? [], inputs },
    source_versions: [], notice_sha256: H("b"), cutoff_utc: "2026-01-03T00:00:00Z",
    producer_pins: { extractor: H("c"), grammar: H("d"), profile: H("e") } } as unknown as CommittedPlanDoc;
};
const sourceRow = (ref: string, split = "train") => ({ source_ref: ref, split, family_id: "tiny-family", dedup_clusters: [] });
const tables = (sources: Record<string, unknown>[], assertions: string[]) =>
  ({ sources, assertions: assertions.map((source_ref) => ({ source_ref })) }) as Record<string, Record<string, unknown>[]>;
const diag = (r: ReturnType<typeof evaluateSplit>): string => r.diagnostics.join("\n");

describe("B1 split reconciliation", () => {
  it("counts the plan component and its supervision units when every member reconciles", () => {
    const r = evaluateSplit(planDoc(), tables([sourceRow(ENTRY), sourceRow(ROUTE)], [ENTRY, ROUTE]));
    expect(r.ok).toBe(true); expect(r.violations).toEqual([]);
    expect(r.splits.train).toEqual({ connected_components: "1", supervision_units: "2" });
  });
  it("rejects duplicate membership in the release rows instead of collapsing it, and counts neither copy", () => {
    const r = evaluateSplit(planDoc(), tables([sourceRow(ENTRY), sourceRow(ROUTE), sourceRow(ROUTE)], [ENTRY, ROUTE, ROUTE]));
    expect(r.ok).toBe(false); expect(diag(r)).toMatch(/tiny:src\/route\.ts 2 times \(duplicate membership\)/);
    expect(r.violations).toEqual([]);
    expect(r.splits.train).toEqual({ connected_components: "0", supervision_units: "1" });
  });
  it("rejects duplicate membership in the plan itself", () => {
    const r = evaluateSplit(planDoc({ duplicateRoute: true }), tables([sourceRow(ENTRY), sourceRow(ROUTE)], [ENTRY, ROUTE]));
    expect(r.ok).toBe(false); expect(diag(r)).toMatch(/the plan admits tiny:src\/route\.ts 2 times \(duplicate membership\)/);
    expect(r.splits.train).toEqual({ connected_components: "0", supervision_units: "1" });
  });
  it("does not count supervision units of inadmissible sources", () => {
    const r = evaluateSplit(planDoc(), tables([sourceRow(ENTRY), sourceRow(ROUTE), sourceRow(GHOST)], [ENTRY, ROUTE, GHOST, GHOST]));
    expect(r.ok).toBe(false); expect(diag(r)).toMatch(/tiny:src\/ghost\.ts, which the plan does not admit/);
    expect(r.splits.train.supervision_units).toBe("2");
  });
  it("a uniform assignment mismatch is refused without an invented cross-split violation and counts nothing", () => {
    const r = evaluateSplit(planDoc(), tables([sourceRow(ENTRY, "test"), sourceRow(ROUTE, "test")], [ENTRY, ROUTE]));
    expect(r.ok).toBe(false); expect(r.violations).toEqual([]);
    expect(diag(r)).toMatch(/is test in the release and train in the plan/);
    expect(r.splits.train).toEqual({ connected_components: "0", supervision_units: "0" });
    expect(r.splits.test).toEqual({ connected_components: "0", supervision_units: "0" });
  });
  it("a component whose decoded rows span two splits is a real cross-split violation", () => {
    const r = evaluateSplit(planDoc(), tables([sourceRow(ENTRY), sourceRow(ROUTE, "test")], [ENTRY, ROUTE]));
    expect(r.ok).toBe(false);
    expect(r.violations).toHaveLength(1);
    expect(r.violations[0]!.member_ids).toEqual([ENTRY, ROUTE]);
    expect(r.violations[0]!.splits).toEqual(["test", "train"]);
    expect(r.splits.train).toEqual({ connected_components: "0", supervision_units: "1" });
  });
});

const included = (ref: string) => ({ source_ref: ref, status: "included", exclusion_reason: null });
const want = { required: [ENTRY], excluded: [ROUTE] };
const declared = (ranges: CoverageRanges["ranges"]): CoverageRanges => ({ ranges, extents: { [ENTRY]: 25, [ROUTE]: 30 } });

describe("M2/B4 coverage completeness", () => {
  it("accepts a required source declared included with a valid declared range", () => {
    expect(coverageGaps([included(ENTRY)], want, declared([{ source_ref: ENTRY, start: 0, end: 25 }]))).toEqual([]);
  });
  it("refuses a required source with no declared range, naming its required range endpoints", () => {
    const gaps = coverageGaps([included(ENTRY)], want, declared([]));
    expect(gaps.join("\n")).toContain(`${ENTRY} [0,25): no declared range covers the required source`);
  });
  it("refuses range endpoints outside the extent and empty ranges", () => {
    expect(coverageGaps([included(ENTRY)], want, declared([{ source_ref: ENTRY, start: 0, end: 26 }])).join("\n"))
      .toContain(`${ENTRY} [0,26): range endpoints outside the required extent [0,25)`);
    expect(coverageGaps([included(ENTRY)], want, declared([{ source_ref: ENTRY, start: 5, end: 5 }])).join("\n"))
      .toContain("range endpoints outside");
    expect(coverageGaps([included(ENTRY)], want, declared([{ source_ref: ENTRY, start: -1, end: 5 }])).join("\n"))
      .toContain("range endpoints outside");
  });
  it("refuses a declaration whose source establishes no byte extent, instead of judging it against an unknown bound", () => {
    // The required bound is [0, extent): without an extent a plausible-looking endpoint pair would pass unjudged.
    const range = [{ source_ref: ENTRY, start: 0, end: 25 }];
    expect(coverageGaps([included(ENTRY)], want, { ranges: range, extents: {} })).toHaveLength(1);
    expect(coverageGaps([included(ENTRY)], want, { ranges: range, extents: {} }).join("\n"))
      .toContain(`coverage: ${ENTRY} [0,?): the release establishes no byte extent`);
    expect(coverageGaps([included(ENTRY)], want, { ranges: range, extents: { [ENTRY]: Number.NaN } }).join("\n"))
      .toContain(`coverage: ${ENTRY} [0,?): the release establishes no byte extent`);
    // The same declaration is judgeable once the release establishes the extent.
    expect(coverageGaps([included(ENTRY)], want, declared(range))).toEqual([]);
  });
  it("a permitted metadata-only exclusion with no coverage row is not a gap; a declared row for it must be excluded with a reason", () => {
    const ok = declared([{ source_ref: ENTRY, start: 2, end: 9 }]);
    expect(coverageGaps([included(ENTRY)], want, ok)).toEqual([]);
    expect(coverageGaps([included(ENTRY), included(ROUTE)], want, ok).join("\n"))
      .toContain(`${ROUTE} is included in the release and excluded in the plan`);
    expect(coverageGaps([included(ENTRY), { source_ref: ROUTE, status: "excluded", exclusion_reason: "plan-exclusion" }], want, ok)).toEqual([]);
    expect(coverageGaps([included(ENTRY), { source_ref: ROUTE, status: "excluded", exclusion_reason: null }], want, ok).join("\n"))
      .toContain(`${ROUTE} is excluded without an exclusion reason`);
  });
});

function splitBody(patch: Partial<ReceiptBody>): ReceiptBody {
  return verifyBody("builder@test", {
    command: "projection verify-split", inputs: { source_plan: H("a"), release_manifest: H("b") },
    policy: { policyId: "test.boilerplate", version: 1, sha256: H("c") }, result: "pass",
    splits: { train: { connected_components: "1", supervision_units: "2" }, validation: { connected_components: "0", supervision_units: "0" }, test: { connected_components: "0", supervision_units: "0" } },
    violations: [], disposition: "partial", diagnostics: [],
    checks: { integrity: "unevaluated", joins: "unevaluated", authority: "unevaluated", coverage: "unevaluated", split: "pass", rights: "pass" },
    expected_release_id: H("d"), observed_release_id: H("d"), ...patch } as Partial<ReceiptBody>);
}
const sealSplit = (patch: Partial<ReceiptBody>) => () => sealReceipt(splitBody(patch), VERIFY_DOMAIN, true);

describe("B3 split receipt binding", () => {
  it("seals a passing receipt bound to the sealed expectation, and refuses null or unequal release ids", () => {
    expect(sealSplit({})).not.toThrow();
    expect(sealSplit({ expected_release_id: null })).toThrow(/observed_release_id/);
    expect(sealSplit({ observed_release_id: null })).toThrow(/observed_release_id/);
    expect(sealSplit({ observed_release_id: H("e") })).toThrow(/observed_release_id/);
  });
  it("keeps the four unrelated checks unevaluated on a failing receipt too", () => {
    const fail = { result: "fail", disposition: "refused", diagnostics: ["split: refused"], checks: { integrity: "unevaluated", joins: "unevaluated", authority: "unevaluated", coverage: "unevaluated", split: "fail", rights: "pass" } } as Partial<ReceiptBody>;
    expect(sealSplit(fail)).not.toThrow();
    expect(sealSplit({ ...fail, checks: { ...(fail.checks as object), integrity: "pass" } as never })).toThrow(/checks/);
    expect(sealSplit({ ...fail, checks: { ...(fail.checks as object), coverage: "fail" } as never })).toThrow(/checks/);
  });
});

describe("B2 exit code from the final sealed receipt", () => {
  const verifiedBody = (): ReceiptBody => verifyBody("builder@test", {
    disposition: "verified", diagnostics: [],
    checks: { integrity: "pass", joins: "pass", authority: "pass", coverage: "pass", split: "pass", rights: "pass" },
    expected_release_id: H("d"), observed_release_id: H("d") });
  const refusedFallback = (detail: string): ReceiptBody => verifyBody("builder@test", { disposition: "refused", diagnostics: [detail] });
  it("a sealing failure on the success path substitutes a refused receipt with exit code 1, never 0", () => {
    const r = finalizeResult(() => { throw new Error("seal boom"); },
      (detail) => sealReceipt(refusedFallback(detail), VERIFY_DOMAIN), (b) => b.disposition === "verified");
    expect(r.exitCode).toBe(1);
    expect(r.receipt.body.disposition).toBe("refused");
    expect(r.receipt.body.diagnostics.join("\n")).toContain("could not be sealed");
  });
  it("a successfully sealed verified receipt exits 0", () => {
    const r = finalizeResult(() => sealReceipt(verifiedBody(), VERIFY_DOMAIN),
      (detail) => sealReceipt(refusedFallback(detail), VERIFY_DOMAIN), (b) => b.disposition === "verified");
    expect(r.exitCode).toBe(0); expect(r.receipt.body.disposition).toBe("verified");
  });
});

describe("M1 contract-owner policy input", () => {
  const dirs: string[] = [];
  afterEach(() => { while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true }); });
  const scratch = (): string => { const d = mkdtempSync(join(tmpdir(), "p17-fixr2b-policy-")); dirs.push(d); return d; };
  const shaOf = (bytes: Buffer): string => `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
  const DOC = '{"schema":"graphlm_boilerplate_policy_v1","policyId":"test.boilerplate","version":1}';
  it("reads the identity from the document and digests the exact bytes, so a reformatted but equivalent file differs", () => {
    const dir = scratch();
    const good = join(dir, "policy.json"); writeFileSync(good, `${DOC}\n`);
    expect(readBoilerplatePolicy(good)).toEqual({ policyId: "test.boilerplate", version: 1, sha256: shaOf(readFileSync(good)) });
    // Same JSON value, different bytes: reindented and reordered. The policy digest must follow the file, not a reparse.
    const other = join(dir, "reformatted.json");
    writeFileSync(other, `{\n  "version": 1,\n  "policyId": "test.boilerplate",\n  "schema": "graphlm_boilerplate_policy_v1"\n}\n`);
    const read = readBoilerplatePolicy(other);
    expect(read.policyId).toBe("test.boilerplate"); expect(read.version).toBe(1);
    expect(read.sha256).toBe(shaOf(readFileSync(other)));
    expect(read.sha256).not.toBe(readBoilerplatePolicy(good).sha256);
  });
  it("accepts version 0: the version rule is a non-negative safe integer, the bound the contract owner states", () => {
    // Engram does not narrow the owner's contract: a zero version is a version, so only a negative, fractional or
    // non-numeric one is refused (RULINGS §6.1).
    const dir = scratch();
    const zero = join(dir, "zero.json"); writeFileSync(zero, DOC.replace('"version":1', '"version":0'));
    expect(readBoilerplatePolicy(zero)).toEqual({ policyId: "test.boilerplate", version: 0, sha256: shaOf(readFileSync(zero)) });
  });
  it("refuses a document whose identity is missing, foreign or malformed", () => {
    const dir = scratch();
    const at = (name: string, text: string): string => { const p = join(dir, name); writeFileSync(p, text); return p; };
    expect(() => readBoilerplatePolicy(at("engram.json", DOC.replace("graphlm_boilerplate_policy_v1", "engram_corpus_boilerplate_policy_v1")))).toThrow(/policy:/);
    expect(() => readBoilerplatePolicy(at("no-schema.json", '{"policyId":"test.boilerplate","version":1}'))).toThrow(/policy:/);
    expect(() => readBoilerplatePolicy(at("no-id.json", '{"schema":"graphlm_boilerplate_policy_v1","version":1}'))).toThrow(/policy:/);
    expect(() => readBoilerplatePolicy(at("blank-id.json", DOC.replace('"test.boilerplate"', '"   "')))).toThrow(/policy:/);
    expect(() => readBoilerplatePolicy(at("padded-id.json", DOC.replace('"test.boilerplate"', '" test.boilerplate"')))).toThrow(/policy:/);
    expect(() => readBoilerplatePolicy(at("non-string-id.json", DOC.replace('"test.boilerplate"', "7")))).toThrow(/policy:/);
    expect(() => readBoilerplatePolicy(at("string-version.json", DOC.replace('"version":1', '"version":"1"')))).toThrow(/policy:/);
    expect(() => readBoilerplatePolicy(at("fractional.json", DOC.replace('"version":1', '"version":1.5')))).toThrow(/policy:/);
    expect(() => readBoilerplatePolicy(at("negative.json", DOC.replace('"version":1', '"version":-1')))).toThrow(/policy:/);
    expect(() => readBoilerplatePolicy(at("no-version.json", '{"schema":"graphlm_boilerplate_policy_v1","policyId":"test.boilerplate"}'))).toThrow(/policy:/);
    expect(() => readBoilerplatePolicy(at("array.json", "[1]"))).toThrow(/policy:/);
    expect(() => readBoilerplatePolicy(join(dir, "absent.json"))).toThrow(/policy:/);
  });
  it("accepts GraphLM's published v1 policy: its declared identity and the digest of the published bytes, content unread", () => {
    // The contract owner's own document carries fields Engram does not own (rules, textMatching, pathFormat…): they are
    // content, covered by the digest of the exact bytes, never keys the reader may require or interpret (RULINGS §6.1).
    expect(readBoilerplatePolicy(PUBLISHED)).toEqual({ policyId: "graphlm.boilerplate", version: 1,
      sha256: "sha256:73fa992a55972256955b6ec16d1b166d8793026dd267e9f6a76d934b1a372d10" });
    expect(readBoilerplatePolicy(PUBLISHED).sha256).toBe(shaOf(readFileSync(PUBLISHED)));
  });
  it("proves the fixture is GraphLM's published v1 policy byte-exact: its sha256 is the published document's", () => {
    // Provenance, not parsing: the committed bytes are the owner's document (GraphLM abb5023), so the digest the
    // receipt ends up carrying is the owner's and not the residue of a local edit.
    expect(shaOf(readFileSync(PUBLISHED))).toBe("sha256:73fa992a55972256955b6ec16d1b166d8793026dd267e9f6a76d934b1a372d10");
  });
  it("takes any other top-level field as uninterpreted content, so the identity alone is what Engram holds", () => {
    const dir = scratch();
    const p = join(dir, "owner-extra.json");
    writeFileSync(p, DOC.replace("}", ',"grouping":"single","rules":[{"kind":"generated_preamble_line"}]}'));
    expect(readBoilerplatePolicy(p)).toEqual({ policyId: "test.boilerplate", version: 1, sha256: shaOf(readFileSync(p)) });
  });
});

describe("§6.1 policy field of the split receipt", () => {
  it("seals exactly {policyId, version, sha256} and refuses a missing or malformed policy on a passing receipt", () => {
    expect(sealSplit({})).not.toThrow();
    expect(sealSplit({ policy: null })).toThrow(/policy/);
    expect(sealSplit({ policy: { policyId: "test.boilerplate", version: "1", sha256: H("c") } as never })).toThrow(/policy.version/);
    expect(sealSplit({ policy: { policyId: "test.boilerplate", version: -1, sha256: H("c") } })).toThrow(/policy.version/);
    expect(sealSplit({ policy: { policyId: "", version: 1, sha256: H("c") } })).toThrow(/policy.policyId/);
    expect(sealSplit({ policy: { policyId: "test.boilerplate", version: 1, sha256: "c".repeat(64) } })).toThrow(/policy.sha256/);
    expect(sealSplit({ policy: { policyId: "test.boilerplate", version: 1, sha256: H("c"), id: "x" } as never })).toThrow(/policy/);
  });
});
