// C08 paired handoff (plan/11 C08; GC:146, GC:386, GC:393, GC:395).
// Real sealed A and B releases are built through the corpus pipeline (P08 fragments admitted to the
// catalogue, source/assertion/membership row projectors, Arrow shards, sealRelease, native
// verifyCorpusRows) over deterministic Git commits: B edits only src/route.ts, blue() -> green().
// The paired verifier derives release_id, source-plan digest, split and permitted use from the sealed
// manifests and binds the backend pin to the sealed ontology and rows. Scratch lives under worktree .tmp/.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Command } from "commander";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bindArrowProfile, type BoundArrowProfile } from "../../src/corpus/arrow.js";
import { projectAssertionRows, type SupportInput } from "../../src/corpus/assertion-rows.js";
import { stageKitTree } from "../../src/corpus/contract-assets.js";
import { BACKEND_TEMPLATE_DIGEST, validateBackendTemplate } from "../../src/corpus/edits.js";
import { configurationPins, FragmentCatalogue, snapshotFragment, verifyProducerPins, DERIVATION, PRODUCER, type FragmentPins, type VersionedFragment } from "../../src/corpus/fragment-input.js";
import { assertionPreimage, digestFor, slotKeyFor } from "../../src/corpus/identity.js";
import { sealRelease, type SealedRelease } from "../../src/corpus/manifest.js";
import { projectMembership } from "../../src/corpus/membership-rows.js";
import { pinnedTypescriptGrammar } from "../../src/corpus/occurrences.js";
import { PAIR_DOMAIN, PairedHandoffError, runPairedHandoff, verifyPairDelivery, verifyPairedHandoff, type PairSide } from "../../src/corpus/paired-handoff.js";
import { writeCorpusShards, type CorpusTables } from "../../src/corpus/shards.js";
import { sourceRowTables, sortedRows } from "../../src/corpus/source-rows.js";
import { decodeCorpusTables } from "../../src/corpus/verify-row-tables.js";
import { verifyCorpusRows } from "../../src/corpus/verify-rows.js";
import { canonicalBytes } from "../../src/ontology-guardian/canonical.js";
import { groundBackend } from "../fixtures/corpus/backend-fragment.js";
import { addControlFile, addMirrorFile, buildPairRepo, buildTinyRepo, sha256Hex, type TinyBuilt, type TinyPair } from "../fixtures/corpus/tiny-repo.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, "..", "..");
const FIXTURE = join(REPO, "tests/fixtures/corpus");
const TEMPLATE_TEXT = readFileSync(join(FIXTURE, "backend-template-v1.json"), "utf8");
const PIN = validateBackendTemplate(TEMPLATE_TEXT);
const PAIR = JSON.parse(readFileSync(join(FIXTURE, "expected-pair.json"), "utf8")) as Record<string, any>;
const PATH = JSON.parse(readFileSync(join(FIXTURE, "expected-path.json"), "utf8")) as Record<string, any>;
const ENTRY_REF = "tiny:src/entry.ts";
const ROUTE_REF = "tiny:src/route.ts";
const MIRROR_REF = "tiny:src/mirror/route.ts";
const ENTRY_BYTES = readFileSync(join(FIXTURE, "tiny/src/entry.ts"));
const CUTOFF = "2026-01-03T00:00:00Z";
const sha = (data: Buffer | string): `sha256:${string}` => `sha256:${sha256Hex(data)}`;
const BINDINGS = { dispatch: "route_dispatch", blue: "route_blue", green: "route_green" };
type Row = Record<string, any>;
let PINS: FragmentPins;
let profile: BoundArrowProfile;
let kitDir: string;
let savedKitEnv: string | undefined;

const scratch: string[] = [];
afterAll(() => { while (scratch.length > 0) rmSync(scratch.pop() as string, { recursive: true, force: true }); if (savedKitEnv === undefined) delete process.env.ENGRAM_CORPUS_KIT; else process.env.ENGRAM_CORPUS_KIT = savedKitEnv; });
function workdir(): string {
  mkdirSync(join(REPO, ".tmp"), { recursive: true });
  const dir = mkdtempSync(join(REPO, ".tmp", "c08-pair-"));
  scratch.push(dir);
  return dir;
}
beforeAll(async () => {
  savedKitEnv = process.env.ENGRAM_CORPUS_KIT;
  kitDir = mkdtempSync(join(workdir(), "kit-"));
  stageKitTree({ repoRoot: REPO, kitDir });
  process.env.ENGRAM_CORPUS_KIT = kitDir;
  const cliPath = join(REPO, "dist/cli.js");
  if (!existsSync(cliPath)) {
    const tmp = join(kitDir, "tmp"); mkdirSync(tmp, { recursive: true });
    execFileSync(process.execPath, [join(REPO, "scripts/build-bundles.mjs")], { cwd: REPO, encoding: "utf8", env: { ...process.env, TMPDIR: tmp }, timeout: 600_000, maxBuffer: 64 * 1024 * 1024 });
  }
  const grammar = pinnedTypescriptGrammar(REPO);
  const cliBytes = readFileSync(cliPath);
  const planPins = { extractor: sha(cliBytes), grammar: `sha256:${grammar.sha256}`, profile: configurationPins({}).profile };
  PINS = { ...verifyProducerPins(planPins, cliBytes, grammar.bytes, {}), model: null, prompt: null };
  profile = await bindArrowProfile(kitDir);
}, 600_000);

function refused(action: () => unknown, suffix: string): void {
  let failure: unknown;
  try { action(); } catch (error) { failure = error; }
  expect(failure).toBeInstanceOf(PairedHandoffError);
  expect(failure).toMatchObject({ code: `corpus-paired-${suffix}` });
}
function gitEnv(): Record<string, string | undefined> {
  const env: Record<string, string | undefined> = { ...process.env };
  for (const k of ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_COMMON_DIR"]) delete env[k];
  env.GIT_CONFIG_GLOBAL = "/dev/null"; env.GIT_CONFIG_SYSTEM = "/dev/null";
  return env;
}
const gitOut = (repo: string, ...args: string[]): string =>
  execFileSync("git", args, { cwd: repo, encoding: "utf8", env: gitEnv() }).trim();
const calleeRange = (bytes: Buffer, callee: string): { start: number; end: number } => {
  const start = bytes.indexOf(`return ${callee}();`) + "return ".length;
  return { start, end: start + callee.length };
};
const lineOf = (bytes: Buffer, at: number): number => bytes.subarray(0, at).toString("utf8").split("\n").length;
const edgeOf = (source: string, target: string, ref: string, bytes: Buffer, at: number) =>
  ({ source, target, relation: "calls", confidence: "EXTRACTED" as const, source_file: ref, source_location: `L${lineOf(bytes, at)}`, weight: 1 });

function astFragment(id: string, ref: string, bytes: Buffer, nodes: [string, string][], edges: ReturnType<typeof edgeOf>[], start: number, end: number): VersionedFragment {
  return snapshotFragment({ fragment_id: id, origin: ref, mode: "ast", sourceBytes: bytes,
    extraction: { nodes: nodes.map(([nodeId, label]) => ({ id: nodeId, label, source_file: ref, file_type: "code" })), edges },
    diagnostics: [], coveredRanges: [{ sourceRef: ref, startUtf8: start, endUtf8: end }], pins: PINS });
}
const callSupport = (fragmentId: string, ref: string, occurrence: string, subject: string, objectId: string, start: number, end: number): SupportInput => ({
  fragment_id: fragmentId, source_ref: ref, occurrence, predicate: "calls", subject_id: subject,
  object: { kind: "entity", id: objectId },
  evidence: [{ source_ref: ref, role: "callee", start, end }],
  basis_label: "EXTRACTED", raw_score: null, score_origin: "unknown", review_status: "unreviewed",
});
function normalize(tables: CorpusTables): CorpusTables {
  return Object.fromEntries(profile.tables.map(({ name, fields }) => {
    const json = fields.filter((f) => f.logicalType === "rfc8785").map((f) => f.name);
    return [name, (tables[name] ?? []).map((row) => { const n = { ...row }; for (const k of json) if (typeof row[k] === "string") n[k] = JSON.parse(row[k] as string); return n; })];
  }));
}

interface MakeOpts {
  name: string; built: TinyBuilt; split: "train" | "validation"; routeBytes: Buffer;
  callee?: "blue" | "green"; mirrorBytes?: Buffer; backend?: boolean; routeCalls?: boolean;
  singleValued?: string[]; entrySpanShift?: number; backendQualifiers?: Record<string, string[]>; permittedUse?: string; parent?: string;
}
type SealArgs = Omit<Parameters<typeof sealRelease>[0], "profile" | "tables" | "files">;
interface BuiltRelease { manifest: SealedRelease; tables: CorpusTables; dir: string; sealArgs: SealArgs }
/** One sealed corpus release through the pipeline: P08 admission, row projectors, shards, seal, native verification. */
function makeRelease(opts: MakeOpts): BuiltRelease {
  const built = opts.built, callee = opts.callee ?? "blue", calleeId = `route_${callee}`;
  const specs = [
    { ref: ENTRY_REF, path: "src/entry.ts", bytes: ENTRY_BYTES },
    { ref: ROUTE_REF, path: "src/route.ts", bytes: opts.routeBytes },
    ...(opts.mirrorBytes ? [{ ref: MIRROR_REF, path: "src/mirror/route.ts", bytes: opts.mirrorBytes }] : []),
  ];
  const inputs = specs.map((s) => ({ source_ref: s.ref, uri: `git:${built.commit}:${s.path}`, tree: built.tree, blob: built.blobs[s.path] as string, raw_sha256: sha(s.bytes), dedup_clusters: [] as string[] }));
  const views = specs.map((s) => ({ source_ref: s.ref, path: s.path, tree: built.tree, blob: built.blobs[s.path] as string, bytes: s.bytes, start: 0, end: s.bytes.length }));
  const entryStart = Number(PATH.hops[0].utf8[0]) + (opts.entrySpanShift ?? 0), entryEnd = Number(PATH.hops[0].utf8[1]) + (opts.entrySpanShift ?? 0);
  const routeRange = calleeRange(opts.routeBytes, callee);
  const fragId = (ref: string, label: string): string => sha(`fragment:${ref}:${label}`);
  const entryFrag = fragId(ENTRY_REF, "ast"), routeFrag = fragId(ROUTE_REF, "ast");
  const fragments: VersionedFragment[] = [
    astFragment(entryFrag, ENTRY_REF, ENTRY_BYTES, [["entry_entry", "entry"], ["route_dispatch", "dispatch"]], [edgeOf("entry_entry", "route_dispatch", ENTRY_REF, ENTRY_BYTES, entryStart)], entryStart, entryEnd),
    astFragment(routeFrag, ROUTE_REF, opts.routeBytes, [["route_dispatch", "dispatch"], [calleeId, callee]], [edgeOf("route_dispatch", calleeId, ROUTE_REF, opts.routeBytes, routeRange.start)], routeRange.start, routeRange.end),
  ];
  const grounded = groundBackend({ sourceBytes: opts.routeBytes, sourceRef: ROUTE_REF, fragmentId: fragId(ROUTE_REF, "backend"), bindings: BINDINGS, template: TEMPLATE_TEXT, pins: PINS });
  if (grounded.status !== "grounded") throw new Error(`grounding failed: ${grounded.reason}`);
  if (opts.backend !== false) fragments.push(grounded.fragment);
  let mirrorGrounded: ReturnType<typeof groundBackend> | undefined;
  if (opts.mirrorBytes) {
    mirrorGrounded = groundBackend({ sourceBytes: opts.mirrorBytes, sourceRef: MIRROR_REF, fragmentId: fragId(MIRROR_REF, "backend"), bindings: BINDINGS, template: TEMPLATE_TEXT, pins: PINS });
    if (mirrorGrounded.status !== "grounded") throw new Error(`mirror grounding failed: ${mirrorGrounded.reason}`);
    fragments.push(mirrorGrounded.fragment);
  }
  const catalogue = new FragmentCatalogue({ inputs, sources: views, producerPins: { extractor: PINS.extractor, grammar: PINS.grammar, profile: PINS.profile } });
  for (const fragment of fragments) expect(catalogue.admitFragment(fragment, fragment.origin).status).toBe("stored");
  const supports: SupportInput[] = [callSupport(entryFrag, ENTRY_REF, PATH.hops[0].occurrence, "entry_entry", "route_dispatch", entryStart, entryEnd)];
  if (opts.routeCalls !== false) supports.push(callSupport(routeFrag, ROUTE_REF, `calls@${routeRange.start}-${routeRange.end}`, "route_dispatch", calleeId, routeRange.start, routeRange.end));
  if (opts.backend !== false) supports.push(opts.backendQualifiers ? { ...grounded.support, qualifiers: opts.backendQualifiers } : grounded.support);
  if (mirrorGrounded?.status === "grounded") supports.push(mirrorGrounded.support);
  const asserted = projectAssertionRows(supports, { scope_ref: "tiny", single_valued: opts.singleValued ?? ["default_backend"],
    sources: specs.map((s) => ({ source_ref: s.ref, raw_sha256: sha(s.bytes), source_version: built.commit, bytes: s.bytes })),
    fragments: fragments.map((f) => ({ fragment_id: f.fragment_id, producer: f.producer, derivation_version: f.derivation_version })) });
  if (asserted.gaps.length) throw new Error(`assertion gaps: ${JSON.stringify(asserted.gaps)}`);
  const entityMap = new Map<string, string>();
  for (const f of fragments) for (const n of f.payload.nodes) if (!entityMap.has(n.id)) entityMap.set(n.id, n.label);
  const permitted_use = opts.permittedUse ?? "conformance";
  const src = sourceRowTables({ inputs, sources: views, familyId: "tiny-family", planSplit: opts.split, cutoffUtc: CUTOFF, permitted_use, exclusions: [] },
    fragments, { entities: [...entityMap].map(([entity_id, display_name]) => ({ scope_ref: "tiny", entity_id, display_name })) }).all();
  const membership = projectMembership({ familyId: "tiny-family", release: "independent", inputs, exclusions: [] },
    fragments, { assertions: asserted.assertions, mentions: src.mentions, entity_mappings: src.entity_mappings }).tables;
  const tables = normalize({ sources: src.sources, renditions: src.renditions, entities: src.entities, mentions: src.mentions,
    entity_mappings: src.entity_mappings, assertions: asserted.assertions, evidence: asserted.evidence,
    assertion_evidence: asserted.assertion_evidence.map((r) => ({ ...r })), hyperedges: membership.hyperedges,
    hyperedge_members: membership.hyperedge_members, fragments: membership.fragments, coverage: membership.coverage });
  const sorted = sortedRows(inputs, (i) => i.source_ref);
  const sealArgs: SealArgs = { parent: opts.parent ?? null, producer: "@sentropic/engram", release_label: `${opts.split}/tiny-family`,
    cursor_by_authority: [{ authority: "engram.producer", cursor: "1" }], ontology: { single_valued: opts.singleValued ?? ["default_backend"] },
    source_plan: { scope_ref: "tiny", purpose_ref: "evaluation", permitted_use, family_id: "tiny-family", split: opts.split, cutoff_ref: CUTOFF, grouping: "single", exclusions: [], inputs: sorted },
    source_versions: sorted.map((i) => ({ source_ref: i.source_ref, source_version: built.commit, tree: i.tree, blob: i.blob })),
    producer_versions: { producer: "@sentropic/engram", derivation: DERIVATION, writer: "engram-corpus-writer-v1", arrow: "21.2.0" },
    split_manifest: { grouping: "single", family_id: "tiny-family", split: opts.split, cutoff_ref: CUTOFF, members: sorted.map((i) => i.source_ref) },
    policies: { permitted_use, purpose_ref: "evaluation", byte_view: "committed-source" }, lifecycle: { withdrawn_assertion_ids: [] } };
  const dir = join(workdir(), opts.name);
  const manifest = sealRelease({ profile, tables, ...sealArgs, files: writeCorpusShards(profile, dir, tables) });
  writeFileSync(join(dir, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  expect(verifyCorpusRows(profile, dir, manifest)).toBe(manifest.body["logical_state_digest"]);
  return { manifest, tables: decodeCorpusTables(profile, dir, manifest.files), dir, sealArgs };
}
/** Reseal a decoded release around mutated tables: the envelope stays valid, the pair semantics must still refuse. */
function resealRelease(name: string, base: BuiltRelease, mutate: (tables: Record<string, Row[]>) => void): BuiltRelease {
  const tables = structuredClone(base.tables) as Record<string, Row[]>;
  mutate(tables);
  const dir = join(workdir(), name);
  const manifest = sealRelease({ profile, tables: tables as CorpusTables, ...base.sealArgs, files: writeCorpusShards(profile, dir, tables as CorpusTables) });
  writeFileSync(join(dir, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  return { manifest, tables: tables as CorpusTables, dir, sealArgs: base.sealArgs };
}
const sideOf = (built: BuiltRelease): PairSide => ({ manifest: built.manifest, tables: built.tables as PairSide["tables"] });
const ENTRY = { subject_id: "entry_entry", object_entity_id: "route_dispatch" };
const verify = (a: PairSide, b: PairSide, withdraw?: { side: "a" | "b"; assertion_id: string }) =>
  verifyPairedHandoff({ pin: PIN, profile, entry: ENTRY, a, b, ...(withdraw ? { withdraw } : {}) });
const backendOf = (tables: CorpusTables) => (tables["assertions"] ?? []).filter((r) => r["predicate"] === "default_backend") as Row[];
const makeB = (a: BuiltRelease, opts: Omit<MakeOpts, "split">, split: MakeOpts["split"] = "train") =>
  makeRelease({ ...opts, split, parent: a.manifest.release_id });
function pairReleases(pair: TinyPair) {
  const a = makeRelease({ name: "a", built: pair.a, split: "train", callee: "blue", routeBytes: pair.routeABytes });
  return { a, b: makeB(a, { name: "b", built: pair.b, callee: "green", routeBytes: pair.routeBBytes }) };
}

// Use the frozen Git identities and fixture bytes so these regressions run without Git writes.
function frozenPair(): TinyPair {
  const built = ({ commit, tree, entry_blob, route_blob }: Row): TinyBuilt =>
    ({ dir: FIXTURE, commit, tree, blobs: { "src/entry.ts": entry_blob, "src/route.ts": route_blob } });
  const routeABytes = readFileSync(join(FIXTURE, "tiny/src/route.ts"));
  const routeBBytes = Buffer.from(routeABytes.toString("utf8").replace("return blue();", "return green();"));
  return { a: built(PAIR.a), b: built(PAIR.b), routeABytes, routeBBytes };
}

it("r3_refuses_compatible_foreign_template", () => {
  const { a, b } = pairReleases(frozenPair());
  const foreign = resealRelease("b-foreign-template", b, (tables) => {
    const backend = backendOf(tables)[0]!;
    const fragment = tables["fragments"]!.find((row) => row["fragment_id"] === backend["fragment_id"])!;
    fragment["extension_payload"]["backend_binding"]["templateDigestSha256"] = sha("compatible foreign template");
  });
  expect(foreign.tables["assertions"]).toEqual(b.tables["assertions"]);
  expect(verifyCorpusRows(profile, foreign.dir, foreign.manifest)).toBe(foreign.manifest.body["logical_state_digest"]);
  refused(() => verify(sideOf(a), sideOf(foreign)), "mixed-pin");
});

it("r3_refuses_unpermitted_use", () => {
  const pair = frozenPair();
  const { a } = pairReleases(pair);
  const restricted = makeB(a, { name: "b-restricted", built: pair.b, callee: "green", routeBytes: pair.routeBBytes, permittedUse: "internal-only" });
  refused(() => verify(sideOf(a), sideOf(restricted)), "permitted-use");
  const permitted_use = "conformance";
  const manifest = sealRelease({ ...restricted.sealArgs, profile, tables: restricted.tables, files: restricted.manifest.files,
    source_plan: { ...restricted.sealArgs.source_plan, permitted_use }, policies: { ...restricted.sealArgs.policies, permitted_use } });
  refused(() => verify(sideOf(a), { ...sideOf(restricted), manifest }), "permitted-use");
});

it("r3_refuses_already_withdrawn_survivor", () => {
  const { a, b } = pairReleases(frozenPair());
  const target = backendOf(b.tables)[0]!;
  const occurrence = `${target["occurrence"]}#second-support`;
  const survivorId = digestFor("engram-corpus/assertion/v1", assertionPreimage(
    target["fact_key"], target["source_ref"], target["evidence_version"], PRODUCER, DERIVATION, occurrence));
  const lifecycle = { withdrawn_assertion_ids: [survivorId] };
  const clean = sealRelease({ ...b.sealArgs, profile, tables: b.tables, files: b.manifest.files, lifecycle });
  expect(verifyCorpusRows(profile, b.dir, clean)).toBe(clean.body["logical_state_digest"]);
  const withdraw = { side: "b", assertion_id: target["assertion_id"] } as const;
  refused(() => verify(sideOf(a), { ...sideOf(b), manifest: clean }, withdraw), "withdrawal-survivor");

  const stale = resealRelease("b-with-stale-survivor", b, (tables) => {
    tables["assertions"]!.push({ ...target, assertion_id: survivorId, occurrence });
    tables["assertion_evidence"]!.push({ assertion_id: survivorId, evidence_id: target["evidence_version"], ordinal: 0 });
    tables["coverage"]!.find((row) => row["fragment_id"] === target["fragment_id"])!["assertion_count"] += 1;
  });
  expect(verifyCorpusRows(profile, stale.dir, stale.manifest)).toBe(stale.manifest.body["logical_state_digest"]);
  expect(verify(sideOf(a), sideOf(stale), withdraw).withdrawn?.surviving_assertion_ids).toEqual([survivorId]);
  // Rebind the lifecycle of the stale release. The native sealer rejects this overlap.
  const body = { ...stale.manifest.body, lifecycle: sha(canonicalBytes(lifecycle)) };
  const manifest = { ...stale.manifest, lifecycle, body, release_id: digestFor("engram-corpus/release/v1", body) };
  refused(() => verify(sideOf(a), { ...sideOf(stale), manifest }, withdraw), "withdrawal-lifecycle");
});

describe("C08 real A/B pair", () => {
  it("groundBackend is exported from src/corpus", async () => {
    const corpus = await import("../../src/corpus/index.js");
    expect(corpus).toHaveProperty("groundBackend", groundBackend);
  });

  it("B edits only src/route.ts from blue() to green(): entry blob, ranges and entry identity unchanged", () => {
    const pair = buildPairRepo(workdir());
    expect(pair.a.commit).toBe(PAIR.a.commit);
    expect(pair.a.tree).toBe(PAIR.a.tree);
    expect(pair.b.commit).not.toBe(pair.a.commit);
    expect(pair.b.tree).not.toBe(pair.a.tree);
    expect(pair.b.commit).toBe(PAIR.b.commit);
    expect(pair.b.tree).toBe(PAIR.b.tree);
    expect(gitOut(pair.a.dir, "diff", "--name-only", pair.a.commit, pair.b.commit)).toBe("src/route.ts");
    expect(pair.b.blobs["src/entry.ts"]).toBe(pair.a.blobs["src/entry.ts"]);
    expect(pair.b.blobs["src/entry.ts"]).toBe(PAIR.b.entry_blob);
    expect(pair.b.blobs["src/route.ts"]).toBe(PAIR.b.route_blob);
    expect(sha256Hex(pair.routeABytes)).toBe(PATH.sources[1].raw_sha256);
    expect(`sha256:${sha256Hex(pair.routeBBytes)}`).toBe(PAIR.b.route_raw_sha256);
    expect(pair.routeBBytes.toString("utf8")).toContain("return green();");
    expect(pair.routeBBytes.toString("utf8")).not.toContain("return blue();");
    // Real sealed releases: manifest delivered, 24 shards, native verification already run by makeRelease.
    const { a: relA, b: relB } = pairReleases(pair);
    for (const rel of [relA, relB]) {
      expect(rel.manifest.files).toHaveLength(24);
      expect(existsSync(join(rel.dir, "manifest.json"))).toBe(true);
      for (const f of rel.manifest.files) expect(existsSync(join(rel.dir, f.path))).toBe(true);
    }
    expect(relA.manifest.release_id).not.toBe(relB.manifest.release_id);
    // The unrelated third-file control is rebuilt as its own sealed release at the controlled commit:
    // memberships and identities are compared on that release's decoded tables, not on B's bytes.
    const controlledBuilt = addControlFile(pair.b);
    expect(controlledBuilt.commit).not.toBe(pair.b.commit);
    expect(controlledBuilt.blobs).toEqual(pair.b.blobs);
    const controlled = makeRelease({ name: "controlled", built: controlledBuilt, split: "validation", callee: "green", routeBytes: pair.routeBBytes });
    for (const role of ["evidence", "assertion_evidence", "fragments", "coverage"])
      expect(controlled.tables[role], role).toEqual(relB.tables[role]);
    // Assertion identities and memberships are unchanged; only the source_revision lineage field follows the controlled commit.
    const stripVersion = (rows: readonly Row[]) => rows.map(({ source_version, ...rest }) => rest);
    expect(stripVersion(controlled.tables["assertions"] ?? [])).toEqual(stripVersion(relB.tables["assertions"] ?? []));
    expect((controlled.tables["assertions"] ?? []).every((r) => r["source_version"] === controlledBuilt.commit)).toBe(true);
    expect(controlled.manifest.release_id).not.toBe(relB.manifest.release_id);
    expect(backendOf(controlled.tables)).toMatchObject([{ assertion_id: PAIR.b.backend.assertion_id, evidence_version: PAIR.b.backend.evidence_id }]);
    const lineage = (t: CorpusTables) => (t["sources"] ?? []).map((r) => ({ ref: r["source_ref"], version: r["source_version"], tree: r["tree"], blob: r["blob"] }));
    expect(lineage(controlled.tables).map((r) => r.blob)).toEqual(lineage(relB.tables).map((r) => r.blob));
    expect(lineage(controlled.tables).every((r) => r.version === controlledBuilt.commit && r.tree === controlledBuilt.tree)).toBe(true);
    expect(lineage(relB.tables).every((r) => r.version === pair.b.commit)).toBe(true);
  });

  it("the entry --calls--> dispatch assertion and evidence IDs stay identical while the default_backend slot persists with a new fact, assertion, evidence ID and callee slice", () => {
    const pair = frozenPair();
    const { a: relA, b: relB } = pairReleases(pair);
    const handoff = verify(sideOf(relA), sideOf(relB));
    expect(handoff.entry).toEqual({
      assertion_id: PAIR.entry_hop.assertion_id, evidence_id: PAIR.entry_hop.evidence_id,
      fact_key: PAIR.entry_hop.fact_key, evidence_slice_sha256: PAIR.entry_hop.evidence_slice_sha256,
    });
    expect(handoff.a).toMatchObject({
      release_id: relA.manifest.release_id, source_plan_digest: relA.manifest.body["source_plan"], object_entity_id: "route_blue",
      fact_key: PAIR.a.backend.fact_key, slot_key: PAIR.a.backend.slot_key,
      assertion_ids: [PAIR.a.backend.assertion_id], evidence_ids: [PAIR.a.backend.evidence_id],
      slice_sha256s: [PAIR.a.backend.evidence_slice_sha256],
      calls_assertion_id: PAIR.a.second_hop_calls.assertion_id,
    });
    expect(handoff.b).toMatchObject({
      release_id: relB.manifest.release_id, source_plan_digest: relB.manifest.body["source_plan"], object_entity_id: "route_green",
      fact_key: PAIR.b.backend.fact_key, slot_key: PAIR.b.backend.slot_key,
      assertion_ids: [PAIR.b.backend.assertion_id], evidence_ids: [PAIR.b.backend.evidence_id],
      slice_sha256s: [PAIR.b.backend.evidence_slice_sha256],
      calls_assertion_id: PAIR.b.second_hop_calls.assertion_id,
    });
    // Frozen golden release identities of the two sealed manifests.
    expect(relA.manifest.release_id).toBe(PAIR.a.release_id);
    expect(relA.manifest.body["source_plan"]).toBe(PAIR.a.source_plan_digest);
    expect(relB.manifest.body.parent).toBe(relA.manifest.release_id);
    expect(relB.manifest.release_id).toBe(PAIR.b.release_id);
    expect(relB.manifest.body["source_plan"]).toBe(PAIR.b.source_plan_digest);
    expect(handoff.b.slot_key).toBe(handoff.a.slot_key);
    expect(handoff.b.fact_key).not.toBe(handoff.a.fact_key);
    expect(handoff.b.assertion_ids).not.toEqual(handoff.a.assertion_ids);
    expect(handoff.b.evidence_ids).not.toEqual(handoff.a.evidence_ids);
    expect(handoff.b.slice_sha256s).not.toEqual(handoff.a.slice_sha256s);
    expect(PAIR.b.backend.evidence_slice_sha256).toBe(sha("green"));
    expect(PAIR.a.backend.evidence_slice_sha256).toBe(sha("blue"));
    // The handoff digest binds the closed summary body.
    const { digest, ...body } = handoff;
    expect(digest).toBe(digestFor(PAIR_DOMAIN, body));
    expect(createHash("sha256").update("x").digest("hex")).toHaveLength(64);
  });

  it("both paths check: A resolves entry -> dispatch -> blue and B resolves entry -> dispatch -> green end to end", () => {
    const pair = frozenPair();
    const { a: relA, b: relB } = pairReleases(pair);
    const handoff = verify(sideOf(relA), sideOf(relB));
    expect(handoff.paths.a).toEqual({
      hops: [PAIR.entry_hop.assertion_id, PAIR.a.second_hop_calls.assertion_id], leaf_object: "route_blue",
    });
    expect(handoff.paths.b).toEqual({
      hops: [PAIR.entry_hop.assertion_id, PAIR.b.second_hop_calls.assertion_id], leaf_object: "route_green",
    });
    for (const [which, rel] of [["a", relA], ["b", relB]] as const) {
      const tables = rel.tables;
      const byHop = new Map((tables["assertions"] ?? []).map((r) => [r["assertion_id"] as string, r]));
      for (const id of handoff.paths[which].hops) expect(byHop.get(id)).toBeDefined();
      const backend = backendOf(tables)[0]!;
      expect(backend["subject_id"]).toBe("route_dispatch");
      expect(backend["object_entity_id"]).toBe(handoff.paths[which].leaf_object);
      expect((tables["evidence"] ?? []).find((e) => e["evidence_id"] === backend["evidence_version"]))
        .toMatchObject({ slice_sha256: PAIR[which].backend.evidence_slice_sha256 });
    }
  });
});

describe("C08 paired refusals", () => {
  it("withdrawal with a surviving support: two committed, admitted A supports of one slot fact survive each other's withdrawal", () => {
    const pair = buildPairRepo(workdir());
    const a2 = buildTinyRepo(workdir());
    expect(a2.commit).toBe(pair.a.commit);
    const mirrorBytes = Buffer.from(`// mirrored copy of src/route.ts\n${pair.routeABytes.toString("utf8")}`, "utf8");
    const mirrored = addMirrorFile(a2, mirrorBytes);
    expect(mirrored.commit).not.toBe(a2.commit);
    const relAM = makeRelease({ name: "a-mirror", built: mirrored, split: "train", callee: "blue", routeBytes: pair.routeABytes, mirrorBytes });
    const backs = backendOf(relAM.tables);
    expect(backs).toHaveLength(2);
    expect(new Set(backs.map((r) => r["fact_key"])).size).toBe(1);
    expect(new Set(backs.map((r) => r["slot_key"])).size).toBe(1);
    expect(new Set(backs.map((r) => r["assertion_id"])).size).toBe(2);
    expect(new Set(backs.map((r) => r["fragment_id"]))).toEqual(new Set([sha(`fragment:${ROUTE_REF}:backend`), sha(`fragment:${MIRROR_REF}:backend`)]));
    expect(new Set(backs.map((r) => r["source_ref"]))).toEqual(new Set([ROUTE_REF, MIRROR_REF]));
    expect((relAM.tables["sources"] ?? []).map((r) => r["source_ref"])).toContain(MIRROR_REF);
    expect(verify(sideOf(relAM), sideOf(makeB(relAM, { name: "b-for-mirror", built: pair.b, callee: "green", routeBytes: pair.routeBBytes })),
      { side: "a", assertion_id: backs[0]!.assertion_id as string }).withdrawn)
      .toEqual({ side: "a", assertion_id: backs[0]!.assertion_id, surviving_assertion_ids: [backs[1]!.assertion_id] });
    // Withdrawing the sole B support empties the slot, so the pair is refused.
    const relA = makeRelease({ name: "a-plain", built: pair.a, split: "train", callee: "blue", routeBytes: pair.routeABytes });
    const relB = makeB(relA, { name: "b-sole", built: pair.b, callee: "green", routeBytes: pair.routeBBytes });
    const backB = backendOf(relB.tables)[0]!;
    refused(() => verify(sideOf(relA), sideOf(relB), { side: "b", assertion_id: backB.assertion_id as string }), "withdrawal-survivor");
    // A withdrawal must name a backend assertion of that side.
    refused(() => verify(sideOf(relA), sideOf(relB), { side: "a", assertion_id: PAIR.entry_hop.assertion_id as string }), "withdrawal-target");
  });

  it("zero mixed pins: the pin is derived from the sealed ontology and rows, a manifest over foreign tables refuses, and a forged pin argument refuses", () => {
    const pair = frozenPair();
    const { a: relA, b: relB } = pairReleases(pair);
    expect(verify(sideOf(relA), sideOf(relB)).mixed_pins).toBe(0);
    const noOntology = makeB(relA, { name: "b-no-ontology", built: pair.b, callee: "green", routeBytes: pair.routeBBytes, singleValued: [] });
    refused(() => verify(sideOf(relA), sideOf(noOntology)), "mixed-pin");
    refused(() => verify(sideOf(relA), { manifest: relB.manifest, tables: relA.tables as PairSide["tables"] }), "bad-release");
    refused(() => verifyPairedHandoff({ pin: { ...PIN, templateDigestSha256: sha("foreign template") }, profile, entry: ENTRY, a: sideOf(relA), b: sideOf(relB) }), "bad-pin");
  });

  it("refuses an entry hop that moved, a slot that did not persist, and a backend fact that was reused", () => {
    const pair = frozenPair();
    const { a: relA } = pairReleases(pair);
    const moved = makeB(relA, { name: "b-moved", built: pair.b, callee: "green", routeBytes: pair.routeBBytes, entrySpanShift: 1 });
    refused(() => verify(sideOf(relA), sideOf(moved)), "entry-moved");
    const otherSlot = makeB(relA, { name: "b-slot", built: pair.b, callee: "green", routeBytes: pair.routeBBytes, backendQualifiers: { pair: ["moved"] } });
    refused(() => verify(sideOf(relA), sideOf(otherSlot)), "slot-moved");
    const reused = makeB(relA, { name: "b-reused", built: pair.a, callee: "blue", routeBytes: pair.routeABytes });
    refused(() => verify(sideOf(relA), sideOf(reused)), "backend-fact");
  });

  it("backend-assertion: replacing B's backend assertion ID with A's is refused even when B is resealed around it", () => {
    const pair = frozenPair();
    const { a: relA, b: relB } = pairReleases(pair);
    const stolen = resealRelease("b-stolen", relB, (t) => {
      const old = backendOf(t as CorpusTables)[0]!.assertion_id as string;
      for (const row of t["assertions"]!) if (row["predicate"] === "default_backend") row["assertion_id"] = PAIR.a.backend.assertion_id;
      for (const link of t["assertion_evidence"]!) if (link["assertion_id"] === old) link["assertion_id"] = PAIR.a.backend.assertion_id;
    });
    refused(() => verify(sideOf(relA), sideOf(stolen)), "backend-assertion");
  });

  it("withdrawal-survivor: an unrelated backend support cannot satisfy withdrawal of the dispatch backend", () => {
    const pair = frozenPair();
    const { a: relA, b: relB } = pairReleases(pair);
    const relBUnrelated = resealRelease("b-unrelated", relB, (t) => {
      const back = backendOf(t as CorpusTables)[0]!;
      const id = digestFor("engram-corpus/assertion/v1", ["unrelated-backend"]);
      t["assertions"]!.push({ ...back, assertion_id: id, subject_id: "route_other",
        slot_key: slotKeyFor("default_backend", ["default_backend"], "tiny", "route_other", []),
        fact_key: digestFor("engram-corpus/fact/v1", ["tiny", "route_other", "default_backend", ["entity", "route_green"], []]) });
      t["assertion_evidence"]!.push({ assertion_id: id, evidence_id: back["evidence_version"], ordinal: 0 });
      t["entities"]!.push({ scope_ref: "tiny", entity_id: "route_other", display_name: "other" });
    });
    const backB = backendOf(relB.tables)[0]!.assertion_id as string;
    refused(() => verify(sideOf(relA), sideOf(relBUnrelated), { side: "b", assertion_id: backB }), "withdrawal-survivor");
  });

  it("refuses a missing backend, a missing second-hop calls path, and a family present in two splits and an incorrect parent", () => {
    const pair = frozenPair();
    const { a: relA } = pairReleases(pair);
    const noBackend = makeB(relA, { name: "b-no-backend", built: pair.b, callee: "green", routeBytes: pair.routeBBytes, backend: false });
    refused(() => verify(sideOf(relA), sideOf(noBackend)), "backend-missing");
    const noCalls = makeB(relA, { name: "b-no-calls", built: pair.b, callee: "green", routeBytes: pair.routeBBytes, routeCalls: false });
    refused(() => verify(sideOf(relA), sideOf(noCalls)), "path-missing");
    const crossSplit = makeB(relA, { name: "b-dev", built: pair.b, callee: "green", routeBytes: pair.routeBBytes }, "validation");
    refused(() => verify(sideOf(relA), sideOf(crossSplit)), "index-split");
    const unlinked = makeRelease({ name: "b-unlinked", built: pair.b, split: "train", callee: "green", routeBytes: pair.routeBBytes });
    refused(() => verify(sideOf(relA), sideOf(unlinked)), "parent");
    refused(() => verify(sideOf(relA), sideOf(relA)), "bad-side");
  });

  it("bad-withdrawal: an invalid withdrawal side, or a side without an assertion, is refused instead of defaulting to A", async () => {
    const pair = frozenPair();
    const { a: relA, b: relB } = pairReleases(pair);
    const backA = backendOf(relA.tables)[0]!.assertion_id as string;
    refused(() => verify(sideOf(relA), sideOf(relB), { side: "x" as never, assertion_id: backA }), "bad-withdrawal");
    refused(() => verify(sideOf(relA), sideOf(relB), { side: "a", assertion_id: "" }), "bad-withdrawal");
    const dir = workdir();
    const aPath = join(dir, "a.json"), bPath = join(dir, "b.json"), pinPath = join(dir, "pin.json");
    writeFileSync(aPath, JSON.stringify(sideOf(relA))); writeFileSync(bPath, JSON.stringify(sideOf(relB)));
    writeFileSync(pinPath, JSON.stringify(PIN));
    const sideOnly = await runPairedHandoff({ aPath, bPath, pinPath, withdrawSide: "b" });
    expect(sideOnly.exitCode).toBe(1);
    expect(JSON.stringify(sideOnly.body)).toContain("corpus-paired-bad-withdrawal");
    const badSide = await runPairedHandoff({ aPath, bPath, pinPath, withdrawSide: "x", withdrawAssertion: backA });
    expect(badSide.exitCode).toBe(1);
    expect(JSON.stringify(badSide.body)).toContain("corpus-paired-bad-withdrawal");
  });
});

describe("C08 train/dev index and CLI", () => {
  it("refuses a delivery without one train and one dev lineage", () => {
    const { a, b } = pairReleases(frozenPair());
    const input = { pin: PIN, profile, entry: ENTRY, a: sideOf(a), b: sideOf(b) };
    for (const inputs of [[input], [input, input]]) refused(() => verifyPairDelivery(inputs), "delivery-splits");
  });

  it("accepts a same-split lineage and binds both (group, release_id, source_plan_digest) entries, derived from the sealed manifests and bound in the handoff", () => {
    const pair = frozenPair();
    const { a: relA, b: relB } = pairReleases(pair);
    const handoff = verify(sideOf(relA), sideOf(relB));
    const groupOf = (split: string) => ({ family_id: "tiny-family", split, cutoff_ref: CUTOFF, permitted_use: "conformance", exclusions: [] });
    expect(handoff.index).toEqual({
      train: [relA, relB].map((rel) => ({ group: groupOf("train"), release_id: rel.manifest.release_id, source_plan_digest: rel.manifest.body["source_plan"] })),
      dev: [],
    });
    // Both sealed manifests belong to the same conformance family and split.
    expect(relA.manifest.source_plan).toMatchObject({ split: "train", permitted_use: "conformance", family_id: "tiny-family" });
    expect(relA.manifest.policies).toMatchObject({ permitted_use: "conformance", byte_view: "committed-source" });
    expect(relB.manifest.source_plan).toMatchObject({ split: "train", permitted_use: "conformance", family_id: "tiny-family" });
    expect(relB.manifest.policies).toMatchObject({ permitted_use: "conformance", byte_view: "committed-source" });
    expect(handoff.template_pin).toBe(BACKEND_TEMPLATE_DIGEST);
    expect(handoff.schema).toBe("engram_corpus_paired_handoff_v1");
  });

  it("the CLI paired-handoff command emits one JSON handoff on stdout and refuses a mixed pin", async () => {
    const pair = frozenPair();
    const { a: relA, b: relB } = pairReleases(pair);
    const dir = workdir();
    const writeSide = (name: string, side: PairSide) => {
      const path = join(dir, name);
      writeFileSync(path, JSON.stringify(side));
      return path;
    };
    const pinPath = join(dir, "pin.json");
    writeFileSync(pinPath, JSON.stringify(PIN));
    const aPath = writeSide("a.json", sideOf(relA));
    const bPath = writeSide("b.json", sideOf(relB));
    const runCli = async (...args: string[]) => {
      let out = "";
      const write = process.stdout.write.bind(process.stdout);
      process.stdout.write = ((chunk: string | Uint8Array) => { out += String(chunk); return true; }) as typeof process.stdout.write;
      try {
        // The commands entry reaches src/graph.ts -> engram-memory/dist: this case needs a built dist.
        const { registerCorpusCommands } = await import("../../src/corpus/commands.js");
        const program = new Command();
        program.exitOverride();
        registerCorpusCommands(program);
        await program.parseAsync(["node", "engram", "projection", "paired-handoff", ...args]);
      } finally { process.stdout.write = write; }
      return out;
    };
    const savedExit = process.exitCode;
    try {
      const okText = await runCli(aPath, bPath, "--pin", pinPath);
      const ok = JSON.parse(okText.trim()) as Record<string, any>;
      expect(ok.body).toMatchObject({ schema: "engram_corpus_paired_handoff_v1", mixed_pins: 0 });
      expect(ok.body).not.toHaveProperty("disposition");
      expect(ok.body.entry.assertion_id).toBe(PAIR.entry_hop.assertion_id);
      expect(ok.receipt_digest).toBe(ok.body.digest);
      expect(process.exitCode ?? 0).toBe(0);
      const noOntology = makeB(relA, { name: "b-cli-no-ontology", built: pair.b, callee: "green", routeBytes: pair.routeBBytes, singleValued: [] });
      const badPath = writeSide("b-foreign.json", sideOf(noOntology));
      const badText = await runCli(aPath, badPath, "--pin", pinPath);
      const bad = JSON.parse(badText.trim()) as Record<string, any>;
      expect(bad.body.disposition).toBe("refused");
      expect(bad.body.diagnostics.join("\n")).toContain("corpus-paired-mixed-pin");
      expect(process.exitCode).toBe(1);
      // The exported runner agrees with the CLI surface on the same bytes.
      expect(await runPairedHandoff({ aPath, bPath, pinPath }).then((r) => r.exitCode)).toBe(0);
    } finally { process.exitCode = savedExit; }
  });
});
