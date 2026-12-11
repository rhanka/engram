import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { canonicalBytes } from "../../src/ontology-guardian/canonical.js";
import { COVERAGE_STATUS, EXCLUSION_REASONS, RELEASE_CLASSES, REVIEW_BASIS, checkCoverageRows, projectMembership, reviewBasisFor,
  type HyperedgeInput, type MembershipInputs, type MembershipPlan, type ReleaseClass } from "../../src/corpus/membership-rows.js";
import { FRAGMENTS, MANIFEST, MAPPINGS, MENTIONS, typedSourceBytes } from "../fixtures/corpus/typed-fragments.js";

// P11 (GC:165-166, GC:176-178, GC:350) and RULINGS-P11 §1-4: hyperedges, members, fragments and coverage.
const ALL = [...FRAGMENTS.ast, ...FRAGMENTS.semantic];
type Fragment = (typeof ALL)[number];
const hex = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");
const DIGEST = (value: string | Buffer) => `sha256:${hex(value)}`;
const derived = (kind: string, ids: string[]) => `${kind}:derived-${hex(canonicalBytes(ids))}`;
const ASC = "typed-engram-a", GRAPHLM = "typed-graphlm", SEMANTIC = "typed-semantic-graphlm";
const ENGRAM = "engram:typed/engram/a.ts", GRAPHLM_SRC = "graphlm:typed/graphlm/g.ts";
const GHOST = "engram:typed/engram/ghost.ts";
const bytesOf = (ref: string) => typedSourceBytes(ref.slice(0, ref.indexOf(":")), ref.slice(ref.indexOf(":") + 1));
const keys = (row: object) => Object.keys(row);
const planOf = (extras: Partial<MembershipPlan> = {}): MembershipPlan => ({ familyId: "typed-family", release: "fixture", ...extras,
  inputs: ALL.map((f) => ({ source_ref: f.origin, raw_sha256: DIGEST(bytesOf(f.origin)) })) });
/** `planOf` declares the fixture's own bindings last, so a plan whose `inputs` must differ is built here. */
const planWith = (inputs: MembershipPlan["inputs"]): MembershipPlan => ({ ...planOf(), inputs });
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
  ["corpus-membership-release", "an unknown release classification", () => project({}, planOf({ release: "preview" as never }))],
  ["corpus-membership-duplicate", "one hyperedge_id declared twice", () => project({ hyperedges: [EDGE, asEdge(EDGE, {})] })],
  ["corpus-membership-missing-fragment", "a hyperedge naming an unadmitted fragment", edge({ fragment_id: "typed-ghost" })],
  ["corpus-membership-scope", "a hyperedge scoped away from its fragment", edge({ scope_ref: "graphlm" })],
  ["corpus-membership-ordinal", "an ordinal outside UInt32", edge({ members: [{ member_id: "dispatch", ordinal: -1 }] })],
  ["corpus-membership-fragment-source", "a fragment covering two sources", firstWith({ covered_ranges: [...ALL[0]!.covered_ranges, SECOND_SOURCE] })],
  ["corpus-membership-source", "a source ref that names no scope", firstWith({ covered_ranges: [{ sourceRef: "noscope", startUtf8: 0, endUtf8: 1 }] })],
  ["corpus-membership-input-mismatch", "a fragment digested over a subrange", firstWith({ input_digest: DIGEST("subrange") })],
  ["corpus-membership-pin", "a config pin that is not a digest", fragmentCase({ pins: { config: "config" } })],
  ["corpus-membership-pin", "a grammar pin that is not a digest", fragmentCase({ pins: { grammar: "grammar" } })],
  ["corpus-membership-extension", "an extension claiming the reserved mode", fragmentCase({ payload: { extensions: { mode: "semantic" } } })],
  ["corpus-membership-extension", "an extensions value that is an array", fragmentCase({ payload: { extensions: [] } })],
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

  it("a conflicting membership stays unrepresentable for the rest of the projection: a third declaration cannot " +
    "recreate the withheld row", () => {
    const thrice = edge({ members: [{ member_id: "dispatch", role: "caller", ordinal: 0 }, { member_id: "blue" },
      { member_id: "dispatch", role: "callee", ordinal: 1 }, { member_id: "dispatch", role: "caller", ordinal: 0 }] });
    const { tables, complete, unrepresentable } = thrice();
    expect([complete, unrepresentable]).toEqual([false, [{ hyperedge_id: "ast-call", member_id: "dispatch", roles: ["caller", "callee"], ordinals: [0, 1] }]]);
    expect(tables.hyperedge_members.map((row) => row["member_id"])).toEqual(["blue"]);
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

  it("a fragment is admitted only for a source and a digest the plan measured, so an unknown source carrying a " +
    "valid-looking digest is refused, and a repeated fragment_id is corruption", () => {
    const plan = planOf(), ghostDigest = DIGEST(GHOST);
    expect([plan.inputs.some((input) => input.source_ref === GHOST), /^sha256:[0-9a-f]{64}$/.test(ghostDigest)]).toEqual([false, true]);
    const unknown = fragmentsWith(ASC, { covered_ranges: [{ sourceRef: GHOST, startUtf8: 0, endUtf8: 4 }], input_digest: ghostDigest });
    expect(codeOf(() => project({}, plan, unknown))).toBe("corpus-membership-input-mismatch");
    const twin = ALL.map((fragment, index) => (index === 1 ? { ...fragment, fragment_id: ASC } : fragment));
    expect(codeOf(() => project({}, planOf(), twin))).toBe("corpus-membership-duplicate");
  });

  it("a plan that binds one source to two digests is refused in either declaration order, for either digest the " +
    "fragment carries, and for a source no fragment names", () => {
    const A = DIGEST("plan-a"), B = DIGEST("plan-b"), rest = planOf().inputs.filter((input) => input.source_ref !== ENGRAM);
    const bound = (digests: readonly string[]) => planWith([...rest, ...digests.map((raw_sha256) => ({ source_ref: ENGRAM, raw_sha256 }))]);
    const refused = (plan: MembershipPlan, digest: string) => codeOf(() => project({}, plan, fragmentsWith(ASC, { input_digest: digest })));
    const conflict = "corpus-membership-input-mismatch";
    expect([bound([A, B]), bound([B, A])].map((plan) => [refused(plan, A), refused(plan, B), refused(plan, DIGEST("neither"))]))
      .toEqual([[conflict, conflict, conflict], [conflict, conflict, conflict]]);
    expect(refused(bound([A, A]), A)).toBeUndefined();
    const ghost = planWith([...planOf().inputs, { source_ref: GHOST, raw_sha256: A }, { source_ref: GHOST, raw_sha256: B }]);
    expect(codeOf(() => project({}, ghost))).toBe(conflict);
  });

  it("an exclusion the plan lists but no fragment covers is reported and withholds complete status, and no coverage " +
    "row is fabricated for it", () => {
    const missing = "engram:typed/engram/missing.ts";
    const withheld = projectMembership(planOf({ exclusions: [missing] }), ALL);
    expect([withheld.complete, withheld.uncoveredExclusions]).toEqual([false, [missing]]);
    expect([withheld.tables.coverage.length, withheld.tables.coverage.some((row) => row["source_ref"] === missing)]).toEqual([ALL.length, false]);
    const covered = projectMembership(planOf({ exclusions: [ENGRAM] }), ALL);
    expect([covered.complete, covered.uncoveredExclusions]).toEqual([true, []]);
    expect(coverageOf(covered.tables, ENGRAM)).toMatchObject({ status: "excluded", exclusion_reason: "plan-exclusion" });
    expect(projectMembership(planOf({ exclusions: [missing, missing] }), ALL).uncoveredExclusions).toEqual([missing]);
    expect(codeOf(() => projectMembership(planOf({ exclusions: [` ${ENGRAM}`] }), ALL))).toBe("corpus-membership-invalid");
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

  it("synthetic-fixture is a fixture-only basis: the release classification decides, and no other basis is restricted", () => {
    const basisOf = (release: string, value = "synthetic-fixture") => project({ review: { [ASC]: value } },
      planOf({ release: release as ReleaseClass })).tables.fragments.find((row) => row["fragment_id"] === ASC)!["review_basis"];
    expect([RELEASE_CLASSES, basisOf("fixture")]).toEqual([["fixture", "independent"], "synthetic-fixture"]);
    expect([codeOf(() => basisOf("independent")), basisOf("independent", "human-reviewed")]).toEqual(["corpus-membership-review-basis", "human-reviewed"]);
    expect([codeOf(() => basisOf("preview")), codeOf(() => project({}, planOf({ release: undefined as never })))])
      .toEqual(["corpus-membership-release", "corpus-membership-invalid"]);
  });

  it("the exported review-basis validator accepts synthetic-fixture for the fixture release only, whatever else the " +
    "release carries, and restricts no other basis", () => {
    const validator = (release: unknown, declared: unknown = "synthetic-fixture") =>
      codeOf(() => reviewBasisFor(declared, { grammar: false, prompt: false }, release as ReleaseClass));
    expect(reviewBasisFor("synthetic-fixture", { grammar: false, prompt: false }, "fixture")).toBe("synthetic-fixture");
    expect([validator("fixture"), validator("independent"), validator(undefined), validator("preview"), validator("")])
      .toEqual([undefined, "corpus-membership-review-basis", "corpus-membership-review-basis", "corpus-membership-review-basis",
        "corpus-membership-review-basis"]);
    expect([validator(undefined, "human-reviewed"), validator("independent", "human-reviewed")]).toEqual([undefined, undefined]);
    expect(reviewBasisFor(undefined, { grammar: false, prompt: false }, "independent")).toBe("unreviewed");
  });

  it("coverage is included or excluded only, the plan's exclusions are excluded, and exclusion_reason is NULL if and " +
    "only if the status is included", () => {
    expect(EXCLUSION_REASONS).toEqual(["plan-exclusion", "withdrawn", "parse-failure", "duplicate", "license", "out-of-scope"]);
    const listed = projectMembership(planOf({ exclusions: [ENGRAM] }), ALL).tables;
    expect(coverageOf(listed, ENGRAM)).toMatchObject({ status: "excluded", exclusion_reason: "plan-exclusion" });
    expect(listed.coverage.filter((row) => row["status"] === "excluded")).toHaveLength(1);
    for (const reason of EXCLUSION_REASONS) {
      const declared = project({ exclusionReasons: { [ENGRAM]: reason } }, planOf({ exclusions: [ENGRAM] }));
      expect(coverageOf(declared.tables, ENGRAM)).toMatchObject({ status: "excluded", exclusion_reason: reason });
    }
    for (const reason of EXCLUSION_REASONS.filter((value) => value !== "plan-exclusion")) {
      const unlisted = project({ exclusionReasons: { [GRAPHLM_SRC]: reason } });
      expect(coverageOf(unlisted.tables, GRAPHLM_SRC)).toMatchObject({ status: "excluded", exclusion_reason: reason });
    }
    for (const row of project().tables.coverage) { expect([row["status"], row["exclusion_reason"]]).toEqual(["included", null]); }
    expect(coverageOf(projectMembership(planOf({ familyId: "typed-other" }), ALL).tables, ENGRAM)).toMatchObject({ split_component: "typed-other" });
    expect([codeOf(coverRow("unknown", "license")), codeOf(coverRow("excluded", "secret")), codeOf(coverRow("included", null))])
      .toEqual(["corpus-membership-coverage", "corpus-membership-coverage", undefined]);
  });

  it("plan-exclusion is the provenance of a source the plan lists, and of no other source", () => {
    expect(codeOf(() => project({ exclusionReasons: { [ENGRAM]: "plan-exclusion" } }))).toBe("corpus-membership-exclusion-reason");
    expect(codeOf(() => projectMembership(planOf({ exclusions: [ENGRAM] }), ALL,
      { exclusionReasons: { [GRAPHLM_SRC]: "plan-exclusion" } }))).toBe("corpus-membership-exclusion-reason");
    expect(coverageOf(projectMembership(planOf({ exclusions: [ENGRAM] }), ALL).tables, ENGRAM))
      .toMatchObject({ status: "excluded", exclusion_reason: "plan-exclusion" });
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
    expect(codeOf(() => edgesOf([asEdge(native, { producer_hyperedge_id: "ast:" })]))).toBe("corpus-membership-producer-id");
    expect(codeOf(() => edgesOf([asEdge(native, { hyperedge_id: "ast:call" })]))).toBe("corpus-membership-producer-id");
    expect(codeOf(() => project({ hyperedges: [native, asEdge(native, { hyperedge_id: "ast-call-2" })] }))).toBe("corpus-membership-producer-id-duplicate");
  });

  it("kind carries no token grammar: the producer prefix must equal the kind column, and nothing more", () => {
    const upper = project({ hyperedges: [asEdge(EDGE, { kind: "AST" })] }).tables.hyperedges[0]!;
    expect([upper["kind"], upper["producer_hyperedge_id"]]).toEqual(["AST", derived("AST", ["dispatch", "blue"])]);
    expect(codeOf(() => project({ hyperedges: [asEdge(EDGE, { kind: "AST", producer_hyperedge_id: "ast:call" })] }))).toBe("corpus-membership-producer-id");
  });

  it("every table is sorted by the UTF-8 bytes of its canonical primary-key array, whatever the declared order", () => {
    const inputs = { hyperedges: MANIFEST.hyperedges, mentions: [...MENTIONS], entity_mappings: [...MAPPINGS] };
    const backward = projectMembership(planWith([...planOf().inputs].reverse()), [...ALL].reverse(),
      { hyperedges: [...MANIFEST.hyperedges].reverse(), mentions: [...MENTIONS], entity_mappings: [...MAPPINGS] }).tables;
    expect(backward).toEqual(project(inputs).tables);
    for (const name of TABLES) {
      const canonical = cells(project(inputs).tables, name);
      expect(canonical).toEqual([...canonical].sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b))));
    }
  });

  it("a C1 control character is refused, though the C0-and-DEL class accepted it", () => {
    expect(codeOf(fragmentCase({ producer: "prod\u0085ucer" }))).toBe("corpus-membership-invalid");
    expect(codeOf(fragmentCase({ producer: "prod\u009fucer" }))).toBe("corpus-membership-invalid");
  });

  it("a decomposed string is refused, and its NFC form is carried exactly", () => {
    expect(codeOf(fragmentCase({ producer: "Cafe\u0301" }))).toBe("corpus-membership-invalid");
    const row = project({}, planOf(), fragmentsWith(ASC, { producer: "Caf\u00e9" })).tables.fragments.find((f) => f["fragment_id"] === ASC)!;
    expect([row["producer"], row["producer"] === "Caf\u00e9".normalize("NFC")]).toEqual(["Caf\u00e9", true]);
  });

  it("a lone surrogate is refused, since no UTF-8 encoding reproduces it", () => {
    expect(codeOf(fragmentCase({ producer: "prod\uD800ucer" }))).toBe("corpus-membership-invalid");
    expect(codeOf(fragmentCase({ producer: "prod\uDC00ucer" }))).toBe("corpus-membership-invalid");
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
      "corpus-membership-missing-fragment", "corpus-membership-ordinal", "corpus-membership-pin", "corpus-membership-release",
      "corpus-membership-review-basis", "corpus-membership-scope", "corpus-membership-source"]);
    expect(tableOf("coverage").fields.find((field) => field.name === "exclusion_reason")!.nullable).toBe(true);
  });
});
