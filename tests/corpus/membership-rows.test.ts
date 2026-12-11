import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { canonicalBytes } from "../../src/ontology-guardian/canonical.js";
import { COVERAGE_STATUS, EXCLUSION_REASONS, REVIEW_BASIS, checkCoverageRows, projectMembership,
  type HyperedgeInput, type MembershipInputs, type MembershipPlan } from "../../src/corpus/membership-rows.js";
import { FRAGMENTS, MANIFEST, MAPPINGS, MENTIONS, typedSourceBytes } from "../fixtures/corpus/typed-fragments.js";

// P11 (GC:165-166, GC:176-178, GC:350) and RULINGS-P11 §1-4: hyperedges, members, fragments and coverage.
const ALL = [...FRAGMENTS.ast, ...FRAGMENTS.semantic];
type Fragment = (typeof ALL)[number];
const hex = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");
const DIGEST = (value: string | Buffer) => `sha256:${hex(value)}`;
const derived = (kind: string, ids: string[]) => `${kind}:derived-${hex(canonicalBytes(ids))}`;
const ASC = "typed-engram-a", GRAPHLM = "typed-graphlm", SEMANTIC = "typed-semantic-graphlm";
const ENGRAM = "engram:typed/engram/a.ts", GRAPHLM_SRC = "graphlm:typed/graphlm/g.ts";
const bytesOf = (ref: string) => typedSourceBytes(ref.slice(0, ref.indexOf(":")), ref.slice(ref.indexOf(":") + 1));
const keys = (row: object) => Object.keys(row);
const planOf = (extras: Partial<MembershipPlan> = {}): MembershipPlan => ({ familyId: "typed-family", ...extras,
  inputs: ALL.map((f) => ({ source_ref: f.origin, raw_sha256: DIGEST(bytesOf(f.origin)) })) });
const patched = (fragment: Fragment, patch: Record<string, any>): Fragment => ({ ...fragment, ...patch,
  ...(patch.pins === undefined ? {} : { pins: { ...fragment.pins, ...patch.pins } }) }) as unknown as Fragment;
const fragmentsWith = (id: string, patch: Record<string, any>) => ALL.map((f) => (f.fragment_id === id ? patched(f, patch) : f));
const firstWith = (patch: Record<string, any>) => () => project({}, planOf(), ALL.map((f, index) => (index === 0 ? patched(f, patch) : f)));
const project = (inputs: MembershipInputs = {}, plan = planOf(), fragments: readonly Fragment[] = ALL) => projectMembership(plan, fragments, inputs);
const codeOf = (run: () => unknown) => { try { run(); return undefined; } catch (error) { return (error as { code?: string }).code; } };
const PROFILE = JSON.parse(readFileSync(join(import.meta.dirname, "..", "fixtures/corpus/l04/schemas/engram-corpus-arrow-v1.json"), "utf8")) as
  { tables: { name: string; primaryKey: string[]; fields: { name: string; nullable: boolean }[] }[] };
const tableOf = (name: string) => PROFILE.tables.find((table) => table.name === name)!;
const fieldNames = (name: string) => tableOf(name).fields.map((field) => field.name);
const TABLES = ["hyperedges", "hyperedge_members", "fragments", "coverage"] as const;
type TableName = (typeof TABLES)[number];
type Tables = ReturnType<typeof projectMembership>["tables"];
const cells = (tables: Tables, name: TableName) =>
  tables[name].map((row) => canonicalBytes(tableOf(name).primaryKey.map((key) => row[key] ?? null)));
const coverageOf = (tables: Tables, ref: string) => tables.coverage.find((row) => row["source_ref"] === ref)!;
const roleOf = (tables: Tables, edge: string, member: string) =>
  tables.hyperedge_members.find((row) => row["hyperedge_id"] === edge && row["member_id"] === member)!["role"];
const SECOND_SOURCE = { sourceRef: "engram:typed/engram/b.ts", startUtf8: 0, endUtf8: 1 };
const EDGE = MANIFEST.hyperedges[0]!, SEMANTIC_EDGE = MANIFEST.hyperedges[1]!;
const asEdge = (base: HyperedgeInput, patch: Record<string, unknown>): HyperedgeInput => ({ ...base, ...patch }) as HyperedgeInput;
const edge = (patch: Record<string, unknown>) => () => project({ hyperedges: [asEdge(EDGE, patch)] });
const edgesOf = (edges: HyperedgeInput[]) => project({ hyperedges: edges }).tables.hyperedges[0]!["producer_hyperedge_id"];
const fragmentCase = (patch: Record<string, any>) => () => project({}, planOf(), fragmentsWith(ASC, patch));
const coverRow = (status: string, reason: string | null) => () => checkCoverageRows([{ source_ref: ENGRAM, status, exclusion_reason: reason }]);
/** One otherwise-valid declaration per refusal code: the code, its case, and the projection it refuses. */
const REFUSALS: [string, string, () => unknown][] = [
  ["corpus-membership-invalid", "a scope with surrounding whitespace", edge({ scope_ref: " engram" })],
  ["corpus-membership-kind", "a kind that is not a lower-case token", edge({ kind: "AST" })],
  ["corpus-membership-duplicate", "one hyperedge_id declared twice", () => project({ hyperedges: [EDGE, asEdge(EDGE, {})] })],
  ["corpus-membership-missing-fragment", "a hyperedge naming an unadmitted fragment", edge({ fragment_id: "typed-ghost" })],
  ["corpus-membership-scope", "a hyperedge scoped away from its fragment", edge({ scope_ref: "graphlm" })],
  ["corpus-membership-ordinal", "an ordinal outside UInt32", edge({ members: [{ member_id: "dispatch", ordinal: -1 }] })],
  ["corpus-membership-fragment-source", "a fragment covering two sources", firstWith({ covered_ranges: [...ALL[0]!.covered_ranges, SECOND_SOURCE] })],
  ["corpus-membership-source", "a source ref that names no scope", firstWith({ covered_ranges: [{ sourceRef: "noscope", startUtf8: 0, endUtf8: 1 }] })],
  ["corpus-membership-input-mismatch", "a fragment digested over a subrange", firstWith({ input_digest: DIGEST("subrange") })],
  ["corpus-membership-pin", "a config pin that is not a digest", fragmentCase({ pins: { config: "config" } })],
  ["corpus-membership-extension", "an extension claiming the reserved mode", fragmentCase({ payload: { extensions: { mode: "semantic" } } })],
  ["corpus-membership-review-basis", "a basis outside the closed enumeration", () => project({ review: { [ASC]: "llm-reviewed" } })],
  ["corpus-membership-exclusion-reason", "a reason outside the closed enumeration", () => project({ exclusionReasons: { [ENGRAM]: "secret" } })],
  ["corpus-membership-coverage", "a row that pairs a reason with included", coverRow("included", "license")],
  ["corpus-membership-coverage", "a row that excludes with no reason", coverRow("excluded", null)],
];

describe("P11 membership and coverage", () => {
  it("both hyperedges and all four members of the typed fixture are projected with producer ID, scope, membership " +
    "semantics, role, ordinal and evidence; a missing ordinal stays null", () => {
    const { tables, complete, unrepresentable } = project({ hyperedges: MANIFEST.hyperedges });
    expect([complete, unrepresentable]).toEqual([true, []]);
    const edges = tables.hyperedges.map((row) => [row["hyperedge_id"], row["scope_ref"], row["kind"], row["membership_semantics"], row["fragment_id"]]);
    expect(edges).toEqual([["ast-call", "engram", "ast", "ordered-with-roles", ASC], ["semantic-binding", "graphlm", "semantic", "unordered", SEMANTIC]]);
    expect(tables.hyperedge_members.map((row) => [row["hyperedge_id"], row["member_id"], row["role"], row["ordinal"], row["evidence_id"]])).toEqual([
      ["ast-call", "blue", "callee", 1, null], ["ast-call", "dispatch", "caller", 0, null],
      ["semantic-binding", "dispatch", null, null, null], ["semantic-binding", "graphlm-dispatch", null, null, null]]);
    expect(tables.hyperedges.map((row) => row["producer_hyperedge_id"]))
      .toEqual([derived("ast", ["dispatch", "blue"]), derived("semantic", ["dispatch", "graphlm-dispatch"])]);
    for (const name of ["hyperedges", "hyperedge_members"] as const) { for (const row of tables[name]) { expect(keys(row)).toEqual(fieldNames(name)); } }
    const partial = edge({ members: [{ member_id: "dispatch", evidence_id: DIGEST("callee") }] })().tables.hyperedge_members[0];
    expect(partial).toMatchObject({ member_id: "dispatch", role: null, ordinal: null, evidence_id: DIGEST("callee") });
  });

  it("an AST role and a semantic role are both carried, each from its originating fragment", () => {
    const semantic = asEdge(SEMANTIC_EDGE, { members: [{ member_id: "dispatch", role: "binding-endpoint" }, { member_id: "graphlm-dispatch" }] });
    const { tables } = project({ hyperedges: [EDGE, semantic] });
    expect([roleOf(tables, "ast-call", "dispatch"), roleOf(tables, "ast-call", "blue")]).toEqual(["caller", "callee"]);
    expect([roleOf(tables, "semantic-binding", "dispatch"), roleOf(tables, "semantic-binding", "graphlm-dispatch")]).toEqual(["binding-endpoint", null]);
    const scopeOf = (id: unknown) => ALL.find((f) => f.fragment_id === id)!.origin.split(":")[0];
    expect(tables.hyperedges.map((row) => [row["fragment_id"], row["scope_ref"], scopeOf(row["fragment_id"])]))
      .toEqual([[ASC, "engram", "engram"], [SEMANTIC, "graphlm", "graphlm"]]);
  });

  it("two irreducible roles for one (hyperedge_id, member_id) are reported as an unrepresentable membership, and " +
    "complete status is withheld", () => {
    const clash = edge({ members: [{ member_id: "dispatch", role: "caller", ordinal: 0 }, { member_id: "blue" },
      { member_id: "dispatch", role: "callee", ordinal: 1 }] });
    const { tables, complete, unrepresentable } = clash();
    expect([complete, unrepresentable]).toEqual([false, [{ hyperedge_id: "ast-call", member_id: "dispatch", roles: ["caller", "callee"], ordinals: [0, 1] }]]);
    expect([tables.hyperedge_members.map((row) => row["member_id"]), tables.hyperedges.length]).toEqual([["blue"], 1]);
    const member = EDGE.members[0]!, replay = project({ hyperedges: [asEdge(EDGE, { members: [member, member] })] });
    expect([replay.complete, replay.tables.hyperedge_members.map((row) => row["member_id"])]).toEqual([true, [member.member_id]]);
  });

  it("each fragment has one fragments row whose input_sha256 is the raw SHA-256 of its entire joined source, and " +
    "exactly one coverage row with matching assertion and unresolved counts", () => {
    const assertions = [{ fragment_id: ASC }, { fragment_id: ASC }, { fragment_id: GRAPHLM }];
    const { tables } = project({ assertions, mentions: [...MENTIONS], entity_mappings: [...MAPPINGS] });
    expect(tables.fragments.map((row) => row["fragment_id"])).toEqual([...ALL.map((f) => f.fragment_id)].sort());
    for (const row of tables.fragments) {
      const id = String(row["fragment_id"]), ref = String(row["source_ref"]), joins = tables.coverage.filter((cover) => cover["fragment_id"] === id);
      expect(keys(row)).toEqual(fieldNames("fragments"));
      expect([row["input_sha256"], row["producer"], row["derivation_version"]]).toEqual([DIGEST(bytesOf(ref)), MANIFEST.producer, MANIFEST.derivation]);
      expect([row["input_sha256"], joins.length]).toEqual([ALL.find((f) => f.fragment_id === id)!.input_digest, 1]);
      expect(joins[0]).toMatchObject({ source_ref: ref, split_component: "typed-family" });
      expect(joins[0]!["assertion_count"]).toBe(assertions.filter((a) => a.fragment_id === id).length);
    }
    expect(coverageOf(tables, ENGRAM)).toMatchObject({ assertion_count: 2, unresolved_count: 0, status: "included", exclusion_reason: null });
    expect(coverageOf(tables, GRAPHLM_SRC)).toMatchObject({ assertion_count: 1, unresolved_count: 2, status: "included" });
    for (const row of tables.coverage) { expect(keys(row)).toEqual(fieldNames("coverage")); }
  });

  it("allowed extension data is stored as canonical JSON in extension_payload, keyed by fragment, with the extraction " +
    "mode in extension_payload.mode", () => {
    for (const row of project().tables.fragments) {
      const parsed = JSON.parse(String(row["extension_payload"])) as Record<string, unknown>;
      const mode = ALL.find((f) => f.fragment_id === row["fragment_id"])!.mode;
      expect([keys(parsed), parsed["mode"], row["extension_payload"]]).toEqual([["mode"], mode, canonicalBytes(parsed)]);
    }
    const extended = fragmentsWith(ASC, { payload: { extensions: { swift_extensions: { fast: true }, provenance: { partial: false } } } });
    const row = project({}, planOf(), extended).tables.fragments.find((f) => f["fragment_id"] === ASC)!;
    expect(row["extension_payload"]).toBe(canonicalBytes({ mode: "ast", provenance: { partial: false }, swift_extensions: { fast: true } }));
  });

  it("a declared unresolved entity is valid data; a broken fragment reference is corruption", () => {
    const shipped = project({ mentions: [{ fragment_id: GRAPHLM, status: "unresolved" }], entity_mappings: [{ fragment_id: GRAPHLM, kind: "unlinked" }] });
    expect(coverageOf(shipped.tables, GRAPHLM_SRC)).toMatchObject({ status: "included", exclusion_reason: null, unresolved_count: 2, assertion_count: 0 });
    expect(COVERAGE_STATUS).toEqual(["included", "excluded"]);
    const ghosts = [{ assertions: [{ fragment_id: "typed-ghost" }] }, { mentions: [{ fragment_id: "typed-ghost", status: "unresolved" }] },
      { entity_mappings: [{ fragment_id: "typed-ghost", kind: "unlinked" }] }];
    for (const broken of ghosts) { expect(codeOf(() => project(broken))).toBe("corpus-membership-missing-fragment"); }
  });

  it("review_basis is closed and never NULL: an absent review is unreviewed, and deterministic and llm-dual-judged " +
    "check their companion digests", () => {
    expect(REVIEW_BASIS).toEqual(["deterministic", "llm-dual-judged", "human-reviewed", "unreviewed", "synthetic-fixture"]);
    expect(project().tables.fragments.every((row) => row["review_basis"] === "unreviewed")).toBe(true);
    const basis = (value: string, fragments: readonly Fragment[] = ALL) =>
      project({ review: { [ASC]: value } }, planOf(), fragments).tables.fragments.find((f) => f["fragment_id"] === ASC)!["review_basis"];
    expect([basis("deterministic"), basis("human-reviewed"), basis("synthetic-fixture")]).toEqual(["deterministic", "human-reviewed", "synthetic-fixture"]);
    const prompted = fragmentsWith(ASC, { pins: { prompt: DIGEST("prompt") } }), ungrammared = fragmentsWith(ASC, { pins: { grammar: null } });
    expect([basis("llm-dual-judged", prompted), codeOf(() => basis("llm-dual-judged"))]).toEqual(["llm-dual-judged", "corpus-membership-review-basis"]);
    expect([codeOf(() => basis("deterministic", prompted)), codeOf(() => basis("deterministic", ungrammared)), codeOf(() => basis("Deterministic"))])
      .toEqual(["corpus-membership-review-basis", "corpus-membership-review-basis", "corpus-membership-review-basis"]);
  });

  it("coverage is included or excluded only, the plan's exclusions are excluded, and exclusion_reason is NULL if and " +
    "only if the status is included", () => {
    expect(EXCLUSION_REASONS).toEqual(["plan-exclusion", "withdrawn", "parse-failure", "duplicate", "license", "out-of-scope"]);
    const listed = projectMembership(planOf({ exclusions: [ENGRAM] }), ALL).tables;
    expect(coverageOf(listed, ENGRAM)).toMatchObject({ status: "excluded", exclusion_reason: "plan-exclusion" });
    expect(listed.coverage.filter((row) => row["status"] === "excluded")).toHaveLength(1);
    for (const reason of EXCLUSION_REASONS) {
      const declared = project({ exclusionReasons: { [ENGRAM]: reason } });
      expect(coverageOf(declared.tables, ENGRAM)).toMatchObject({ status: "excluded", exclusion_reason: reason });
    }
    for (const row of project().tables.coverage) { expect([row["status"], row["exclusion_reason"]]).toEqual(["included", null]); }
  });

  it("producer_hyperedge_id leads with the kind, is unique within a fragment, may repeat across fragments and is " +
    "derived from the declared member order when the producer has no native id", () => {
    const native = asEdge(EDGE, { producer_hyperedge_id: "ast:call" });
    const elsewhere = asEdge(native, { hyperedge_id: "ast-call-elsewhere", fragment_id: GRAPHLM, scope_ref: "graphlm" });
    expect(project({ hyperedges: [native] }).tables.hyperedges[0]).toMatchObject({ producer_hyperedge_id: "ast:call", kind: "ast" });
    expect(project({ hyperedges: [native, elsewhere] }).tables.hyperedges.map((row) => row["producer_hyperedge_id"])).toEqual(["ast:call", "ast:call"]);
    const reversed = asEdge(EDGE, { members: [...EDGE.members].reverse() });
    expect([edgesOf([EDGE]), edgesOf([EDGE]) === edgesOf([reversed])]).toEqual([derived("ast", ["dispatch", "blue"]), false]);
    expect(codeOf(() => edgesOf([asEdge(native, { producer_hyperedge_id: "semantic:call" })]))).toBe("corpus-membership-producer-id");
    expect(codeOf(() => edgesOf([asEdge(native, { hyperedge_id: "ast:call" })]))).toBe("corpus-membership-producer-id");
    expect(codeOf(() => project({ hyperedges: [native, asEdge(native, { hyperedge_id: "ast-call-2" })] }))).toBe("corpus-membership-producer-id-duplicate");
  });

  it("every table is sorted by the UTF-8 bytes of its canonical primary-key array, whatever the declared order", () => {
    const inputs = { hyperedges: MANIFEST.hyperedges, mentions: [...MENTIONS], entity_mappings: [...MAPPINGS] };
    const backward = projectMembership(planOf({ inputs: [...planOf().inputs].reverse() }), [...ALL].reverse(),
      { hyperedges: [...MANIFEST.hyperedges].reverse(), mentions: [...MENTIONS], entity_mappings: [...MAPPINGS] }).tables;
    expect(backward).toEqual(project(inputs).tables);
    for (const name of TABLES) {
      const canonical = cells(project(inputs).tables, name);
      expect(canonical).toEqual([...canonical].sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b))));
    }
  });

  it("every refusal code of the projector is pinned by one otherwise-valid declaration, and the physical profile " +
    "declares coverage.exclusion_reason nullable", () => {
    const codes = new Set<string>();
    for (const [code, why, run] of REFUSALS) {
      expect(code, why).toBe(codeOf(run));
      codes.add(code);
    }
    expect([...codes].sort()).toEqual(["corpus-membership-coverage", "corpus-membership-duplicate", "corpus-membership-exclusion-reason",
      "corpus-membership-extension", "corpus-membership-fragment-source", "corpus-membership-input-mismatch", "corpus-membership-invalid",
      "corpus-membership-kind", "corpus-membership-missing-fragment", "corpus-membership-ordinal", "corpus-membership-pin",
      "corpus-membership-review-basis", "corpus-membership-scope", "corpus-membership-source"]);
    expect(tableOf("coverage").fields.find((field) => field.name === "exclusion_reason")!.nullable).toBe(true);
  });
});
