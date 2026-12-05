import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { extractJs, extractSwift } from "../../src/extract.js";
import { extractFileOccurrences } from "../../src/corpus/occurrences.js";
import type { AdmittedCommittedPlan } from "../../src/corpus/sources.js";
import type { Extraction } from "../../src/types.js";
import { validateExtraction } from "../../src/validate.js";
import {
  astPayload, configurationPins, DERIVATION, FragmentCatalogue, FragmentInputError,
  iterateFragments, payloadDigest, semanticPayload, PRODUCER, snapshotFragment, verifyProducerPins,
  type FragmentCoveredRange, type SnapshotInput, type VersionedFragment,
} from "../../src/corpus/fragment-input.js";

const REPO = fileURLToPath(new URL("../../", import.meta.url));
const FIXTURE = join(REPO, "tests/fixtures/corpus");
const EXPECTED_PATH = JSON.parse(readFileSync(join(FIXTURE, "expected-path.json"), "utf8"));
const ENTRY = "tiny:src/entry.ts";
const ROUTE = "tiny:src/route.ts";
const ENTRY_BYTES = readFileSync(join(FIXTURE, "tiny/src/entry.ts"));
const ROUTE_BYTES = readFileSync(join(FIXTURE, "tiny/src/route.ts"));
const STABLE_BYTES = "export function entry(): string {\n  return 1;\n}\n";
const EMPTY_CONFIG = "sha256:44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a";
const EMPTY_PROFILE = "sha256:72e55617a3c9eb673bac21422c25551672c38905ad2d934239d568c8c662fa4d";
const CHANGED_CONFIG = "sha256:43258cff783fe7036d8a43033f830adfc60ec037382473548ac742b888292777";
const CHANGED_PROFILE = "sha256:9d71956e506a95d1db60d0b1dcff20807350b639e64db83002ef0560321132a3";
const PINS = {
  extractor: `sha256:${"1".repeat(64)}`, grammar: `sha256:${"2".repeat(64)}`,
  model: null, prompt: null, config: EMPTY_CONFIG, profile: EMPTY_PROFILE,
};

const hash = (data: string | Buffer) => `sha256:${createHash("sha256").update(data).digest("hex")}`;
function fixtureJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(fixtureJson).join(",")}]`;
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  const entries = Object.entries(value).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${fixtureJson(item)}`).join(",")}}`;
}
function rehash(fragment: VersionedFragment, changes: Record<string, unknown>): VersionedFragment {
  const f = { ...fragment, ...changes };
  const fields = [f.fragment_id, f.origin, f.mode, f.producer, f.derivation_version, f.pins,
    f.input_digest, f.payload, f.diagnostics, f.covered_ranges];
  return { ...f, fragment_digest: hash(`engram-corpus/fragment/v1\0${fixtureJson(fields)}`) };
}
const range = (sourceRef = "tiny", startUtf8 = 0, endUtf8 = 2): FragmentCoveredRange => ({ sourceRef, startUtf8, endUtf8 });
const node = (label = "original") => ({ id: "n", label, source_file: "tiny", file_type: "code" as const });
const hyperedge = { id: "he1", label: "joint call", nodes: ["n", "peer", "route"], relation: "calls-evidence",
  confidence: "EXTRACTED" as const, source_file: "tiny", confidence_score: 0.75 };
const mapping = { id: "m1", source_id: "n", target_id: "route", mapping_type: "link", confidence: 0.75 };
const base = (overrides: Partial<SnapshotInput> = {}): SnapshotInput => ({
  fragment_id: "a", origin: "original bytes", mode: "ast", sourceBytes: "xy",
  extraction: { nodes: [node()], edges: [] }, diagnostics: [], coveredRanges: [range()], pins: PINS, ...overrides,
});
const stable = (): SnapshotInput => base({
  fragment_id: "tiny-stable-1", origin: ENTRY, sourceBytes: STABLE_BYTES,
  extraction: {
    nodes: [{ id: "entry_entry", label: "entry", file_type: "code", source_file: ENTRY, source_location: "L2" }],
    edges: [{ source: "entry_entry", target: "entry_entry", relation: "calls", confidence: "EXTRACTED",
      source_file: ENTRY, source_location: "L2", weight: 1 }],
  },
  diagnostics: [{ filePath: ENTRY, error: "synthetic-note" }], coveredRanges: [range(ENTRY, 0, 10)],
});
function native(source_id: string, collections = false): Extraction {
  return {
    nodes: [node()], edges: [], hyperedges: collections ? [hyperedge] : [],
    mentions: [], ...(collections ? { mappings: [mapping] } : {}),
    provenance: { source_owner: "fixture", source_id, observed_at: "2026-12-02T00:00:00Z",
      source_hash: EMPTY_CONFIG, adapter_version: "v1", partial: false },
    input_tokens: 1, output_tokens: 2,
  };
}
function semantic(sourceId = "source-a", collections = false): VersionedFragment {
  const extraction = native(sourceId, collections);
  expect(validateExtraction(extraction)).toEqual([]);
  return snapshotFragment(base({ mode: "semantic", extraction: semanticPayload(extraction) }));
}

const scratchDirs: string[] = [];
afterEach(() => {
  while (scratchDirs.length) rmSync(scratchDirs.pop()!, { recursive: true, force: true });
});
function fixtureFiles() {
  const root = mkdtempSync(join(tmpdir(), "p08-"));
  scratchDirs.push(root);
  mkdirSync(join(root, "src"));
  const entry = join(root, "src/entry.ts");
  const route = join(root, "src/route.ts");
  writeFileSync(entry, ENTRY_BYTES);
  writeFileSync(route, ROUTE_BYTES);
  return { root, entry, route };
}
const code = (suffix: string) => expect.objectContaining({ code: `corpus-fragment-${suffix}` });
function fails(action: () => unknown, suffix: string): void {
  let failure: unknown;
  try { action(); } catch (error) { failure = error; }
  expect(failure).toBeInstanceOf(FragmentInputError);
  expect(failure).toEqual(code(suffix));
}

describe("P08 snapshots and producer pins", () => {
  it("a bounded AST fragment is snapshotted before CLI shaping with its input and fragment digests, its producer and derivation version, its grammar, configuration and profile pins, its typed payload, its diagnostics and its covered ranges", async () => {
    const { root, entry } = fixtureFiles();
    const ast = await extractJs(entry, root);
    const ranges = [range(ENTRY, 80, 88)];
    const result = snapshotFragment(base({
      origin: ENTRY, sourceBytes: ENTRY_BYTES, extraction: ast, coveredRanges: ranges,
    }));
    expect(result).toMatchObject({
      producer: "@sentropic/engram", derivation_version: "engram-corpus-derivation/v1", pins: PINS,
      input_digest: "sha256:dc867758d226ad4299ba7b9d2e95b66e3587fbeb0851a02977df3dc3e7bdb01e",
      payload: { nodes: ast.nodes, edges: ast.edges }, diagnostics: [], covered_ranges: ranges,
    });
    expect(result.payload.nodes.length).toBeGreaterThan(0);
    expect(result.fragment_digest).toBe(rehash(result, {}).fragment_digest);
  });

  it("accepted bytes are frozen before narrowing and deduplication: mutating the extraction result after the snapshot does not change the fragment", () => {
    const input = base({ sourceBytes: Buffer.from("xy") });
    const fragment = snapshotFragment(input);
    input.extraction.nodes.length = 0;
    input.coveredRanges[0]!.endUtf8 = 0;
    (input.sourceBytes as Buffer).fill(0);
    expect(fragment.payload.nodes).toEqual([node()]);
    expect(fragment.covered_ranges).toEqual([range()]);
    expect(fragment.input_digest).toBe(hash("xy"));
    expect(fragment.fragment_digest).toBe(rehash(fragment, {}).fragment_digest);
    expect(Object.isFrozen(fragment.payload.nodes[0])).toBe(true);
  });

  it("R1.4 pins the exact CLI bytes, grammar bytes and configured profile", () => {
    const cli = Buffer.from("//x\r\n");
    const lf = Buffer.from("//x\n");
    const grammar = Buffer.from([0x00, 0x61, 0x73, 0x6d, 0xff]);
    const plan = { extractor: "sha256:acd3714d85eadba406705dd8295ec80c93b2b41ca07882da26ef5a99b1f6f6ba",
      grammar: hash(grammar), profile: EMPTY_PROFILE };
    const lfPin = "sha256:734570fd704070e8777aaaba682781928d6e14e651a33fa1cdc07e069d1444d3";
    const pins = snapshotFragment(base({ pins: { ...PINS, ...verifyProducerPins(plan, cli, grammar, {}) } })).pins;
    expect(pins.extractor).toBe(plan.extractor);
    expect(pins.grammar).toBe(plan.grammar);
    expect(verifyProducerPins({ ...plan, extractor: lfPin }, lf, grammar, {}).extractor).toBe(lfPin);
    const changedGrammar = Buffer.from(grammar);
    changedGrammar[4] = 0xfe;
    fails(() => verifyProducerPins(plan, lf, grammar, {}), "bad-pin");
    fails(() => verifyProducerPins(plan, cli, changedGrammar, {}), "bad-pin");
    fails(() => verifyProducerPins(plan, cli, grammar, { a: 1, b: 2 }), "bad-pin");
  });

  it("the ordinary headless extract output is unchanged when the corpus route is off", () => {
    const { root } = fixtureFiles();
    execFileSync(process.execPath, [join(REPO, "dist/cli.js"), "extract", "--no-cluster", root], { cwd: root });
    const output: Extraction = JSON.parse(readFileSync(join(root, ".engram/.graphify_extract.json"), "utf8"));
    expect(output.nodes.map((n) => n.id).sort()).toEqual([
      "entry", "entry_entry", "route", "route_blue", "route_dispatch", "route_green",
    ]);
    expect(output.edges.map((e) => [e.source, e.target, e.relation]).sort()).toEqual([
      ["entry", "entry_entry", "contains"], ["entry", "route", "imports_from"], ["entry", "route_dispatch", "imports"],
      ["route", "route_blue", "contains"], ["route", "route_dispatch", "contains"],
      ["route", "route_green", "contains"], ["route_dispatch", "route_blue", "calls"],
    ]);
  });

  it("R1.8 maps native AST errors and Swift extension records into the snapshot", async () => {
    const { root, entry } = fixtureFiles();
    const { nodes, edges } = await extractJs(entry, root);
    // The installed grammar inventory does not require Swift WASM.
    const cleanAst = { nodes, edges };
    const swift = [{ nid: "extensions_widget", label: "Widget" }];
    const snapshot = (extraction: Awaited<ReturnType<typeof extractSwift>>) => snapshotFragment(base({
      sourceBytes: ENTRY_BYTES, ...astPayload(extraction, "Extensions.swift"),
    }));
    const clean = snapshot(cleanAst);
    const withExtensions = snapshot({ ...cleanAst, swift_extensions: swift });
    const withError = snapshot({ ...cleanAst, error: "Grammar not found for swift" });
    expect(withError.diagnostics).toEqual([{ filePath: "Extensions.swift", error: "Grammar not found for swift" }]);
    expect(withExtensions.payload.extensions?.swift_extensions).toEqual(swift);
    expect(withError.fragment_digest).not.toBe(clean.fragment_digest);
    expect(withExtensions.fragment_digest).not.toBe(clean.fragment_digest);
  });

  it("binds the empty and reordered effective configurations and refuses a mismatched snapshot", () => {
    expect(configurationPins({})).toEqual({ config: EMPTY_CONFIG, profile: EMPTY_PROFILE });
    expect(snapshotFragment(base()).pins).toMatchObject({ config: EMPTY_CONFIG, profile: EMPTY_PROFILE, model: null, prompt: null });
    for (const options of [{ a: 1, b: 2 }, { b: 2, a: 1 }]) {
      expect(configurationPins(options)).toEqual({ config: CHANGED_CONFIG, profile: CHANGED_PROFILE });
    }
    fails(() => snapshotFragment(base({ pins: { ...PINS, config: CHANGED_CONFIG } })), "bad-pin");
  });
});

// Catalogue and writer regressions.
type Evidence = [ref: string, bytes: Buffer | string, committedHash?: string];
function sources(evidence: Evidence[] = [["tiny", "xy"]], producerPins = PINS): Pick<AdmittedCommittedPlan, "sources" | "inputs" | "producerPins"> {
  const rows = evidence.map(([source_ref, value, committedHash]) => {
    const bytes = typeof value === "string" ? Buffer.from(value) : value;
    const ids = { source_ref, tree: "tree", blob: "blob" };
    return {
      source: { ...ids, bytes, path: source_ref, start: 0, end: bytes.length },
      input: { ...ids, uri: `git:ref:${source_ref}`, raw_sha256: committedHash ?? hash(bytes), dedup_clusters: [] },
    };
  });
  return { sources: rows.map((r) => r.source), inputs: rows.map((r) => r.input).reverse(),
    producerPins: { extractor: producerPins.extractor, grammar: producerPins.grammar, profile: producerPins.profile } };
}
const catalogue = (evidence?: Evidence[], pins?: typeof PINS) => new FragmentCatalogue(sources(evidence, pins));
function refuses(index: FragmentCatalogue, candidate: unknown, suffix: string, ref = "tiny"): void {
  const before = { entries: index.entries(), digest: index.digest() };
  fails(() => index.record(candidate, ref), suffix);
  expect(index.entries()).toEqual(before.entries);
  expect(index.digest()).toBe(before.digest);
}
function refusesFreshAndKnown(candidate: unknown, suffix: string): void {
  const index = catalogue();
  refuses(index, candidate, suffix);
  expect(index.record(snapshotFragment(base()), "tiny")).toBe("stored");
  refuses(index, candidate, suffix);
}

describe("P08 fragment admission", () => {
  it("a supplied validated semantic fragment is admitted beside the AST fragment and keeps its typed extensions, hyperedges included, in the originating fragment", () => {
    const index = catalogue();
    const ast = snapshotFragment(base({ fragment_id: "ast" }));
    const candidate = semantic("source-a", true);
    expect(index.record(ast, "tiny")).toBe("stored");
    expect(index.record(candidate, "tiny")).toBe("stored");
    expect(index.list()).toEqual([candidate, ast]);
    expect(index.list()[0]?.payload.hyperedges).toEqual([hyperedge]);
    expect(index.list()[0]?.payload.extensions).toMatchObject({ mentions: [], mappings: [mapping] });
  });

  it("replaying a fragment with the same digest is idempotent: it is recorded once", () => {
    const index = catalogue();
    const stored = index.admitFragment(snapshotFragment(base()), "tiny");
    const replay = index.admitFragment(snapshotFragment(base()), "tiny");
    expect(stored.status).toBe("stored");
    expect(replay.status).toBe("replayed");
    expect(replay.fragment).toBe(stored.fragment);
    expect(index.list()).toEqual([stored.fragment]);
  });

  it("an origin that collides with different immutable content rejects the release", () => {
    const index = catalogue([["tiny", "xy"], ["other", "ab"]]);
    const first = snapshotFragment(base());
    const second = snapshotFragment(base({ fragment_id: "b", sourceBytes: "ab", coveredRanges: [range("other")] }));
    expect(catalogue([["other", "ab"]]).record(second, "other")).toBe("stored");
    expect(index.record(first, "tiny")).toBe("stored");
    refuses(index, second, "origin-collision", "other");
    expect(index.record(rehash(first, { fragment_id: "b" }), "tiny")).toBe("stored");
  });

  it("the catalogue records the payload digest and the covered ranges per fragment_id, and its digest moves when one fragment changes", () => {
    const input = stable();
    const candidate = snapshotFragment(input);
    const index = catalogue([[ENTRY, STABLE_BYTES]]);
    expect(index.record(candidate, ENTRY)).toBe("stored");
    expect(index.entries()).toEqual([{
      fragment_id: input.fragment_id, origin: ENTRY, covered_ranges: input.coveredRanges,
      fragment_digest: candidate.fragment_digest, payload_digest: payloadDigest(candidate.payload),
    }]);
    const changed = catalogue([[ENTRY, STABLE_BYTES]]);
    expect(changed.record(snapshotFragment({ ...input, coveredRanges: [range(ENTRY, 0, 5)] }), ENTRY)).toBe("stored");
    expect(changed.entries()).toHaveLength(1);
    expect(changed.digest()).not.toBe(index.digest());
  });

  it("the producer and derivation strings equal those of expected-path.json, and every fragment carries the one producer", () => {
    const index = catalogue();
    expect(PRODUCER).toBe(EXPECTED_PATH.producer);
    expect(DERIVATION).toBe(EXPECTED_PATH.derivation);
    for (const fragment_id of ["a", "b"]) index.record(snapshotFragment(base({ fragment_id })), "tiny");
    expect(index.list()).toHaveLength(2);
    for (const fragment of index.list()) {
      expect(fragment.producer).toBe("@sentropic/engram");
      expect(fragment.derivation_version).toBe("engram-corpus-derivation/v1");
    }
  });

  it("R1.1 changes a fresh one-item catalogue when an approved pin, source bytes or range changes", () => {
    const commit = (input: SnapshotInput, pins = PINS) => {
      const index = catalogue([[ENTRY, input.sourceBytes]], pins);
      const fragment = snapshotFragment(input);
      expect(index.record(fragment, ENTRY)).toBe("stored");
      expect(index.entries()[0]?.fragment_digest).toBe(rehash(fragment, {}).fragment_digest);
      return index.digest();
    };
    const input = stable();
    const pins = { ...PINS, grammar: `sha256:${"5".repeat(64)}` };
    const baseline = commit(input);
    expect(commit({ ...input, pins }, pins)).not.toBe(baseline);
    expect(commit({ ...input, sourceBytes: STABLE_BYTES.replace("1", "2") })).not.toBe(baseline);
    expect(commit({ ...input, coveredRanges: [range(ENTRY, 0, 5)] })).not.toBe(baseline);
  });

  it("R1.2 refuses lossy scalars, duplicate JSON keys and invalid source encoding", () => {
    const valid = snapshotFragment(base());
    for (const value of [NaN, Infinity, -Infinity, 1n, "\ud800", undefined]) {
      const payload = { ...valid.payload, extensions: { value } };
      fails(() => snapshotFragment(base({ extraction: payload })), "bad-payload");
      refusesFreshAndKnown({ ...valid, payload }, "bad-payload");
    }
    const bytes = Buffer.from([0xff, 0xfe]);
    for (const sourceBytes of ["export \ud800 snippet", bytes]) {
      fails(() => snapshotFragment(base({ sourceBytes })), "bad-bytes");
    }
    refuses(catalogue([["tiny", bytes]]), rehash(valid, { input_digest: hash(bytes) }), "bad-bytes");
    const text = JSON.stringify(valid);
    refusesFreshAndKnown(text.replace('"fragment_id":"a"', '"fragment_id":"discarded","fragment_id":"a"'), "bad-payload");
    const index = catalogue();
    expect(index.record(text, "tiny")).toBe("stored");
    expect(index.record(text, "tiny")).toBe("replayed");
  });

  it("R1.3 rejects a stale claim for a changed native node and an unsupported producer", () => {
    const valid = snapshotFragment(base());
    const changed = { ...valid, payload: { ...valid.payload, nodes: [node("changed")] } };
    expect(rehash(changed, {}).fragment_digest).not.toBe(valid.fragment_digest);
    refusesFreshAndKnown(changed, "bad-digest");
    refusesFreshAndKnown(rehash(valid, { producer: "other" }), "bad-producer");
  });

  it("R1.5 stores disjoint chunks of one byte set, then refuses a different byte set for that origin", () => {
    const index = catalogue([["tiny", "xy"], ["other", "é"]]);
    const left = snapshotFragment(base({ coveredRanges: [range("tiny", 0, 1)] }));
    const right = snapshotFragment(base({ fragment_id: "b", coveredRanges: [range("tiny", 1, 2)] }));
    expect(index.record(left, "tiny")).toBe("stored");
    expect(index.record(right, "tiny")).toBe("stored");
    const other = snapshotFragment(base({ fragment_id: "c", sourceBytes: "é", coveredRanges: [range("other")] }));
    expect(catalogue([["other", "é"]]).record(other, "other")).toBe("stored");
    refuses(index, other, "origin-collision", "other");
    expect(index.list()).toEqual([left, right]);
  });

  it("R1.6 pins the diagnostic, fragment, payload and catalogue digests and replays an equal value", () => {
    const index = catalogue([[ENTRY, STABLE_BYTES]]);
    const fragment = snapshotFragment(stable());
    expect(fragment.diagnostics).toEqual([{ filePath: ENTRY, error: "synthetic-note" }]);
    expect(fragment.fragment_digest).toBe("sha256:1140583cacf72b9072f7f5619ca7716ea8e1c19e347f853a9629a9629522d569");
    expect(index.record(fragment, ENTRY)).toBe("stored");
    expect(index.entries()[0]?.payload_digest).toBe("sha256:775b9d3e38169130bb9c5dcde18b29d504e86a0bd99326e90ecae4cc837f2eb2");
    expect(index.digest()).toBe("sha256:f8d164e055fb5c3de3f9f0a93a4e7b4d5ae110064725d38136bcb4c4cbc2793c");
    const twin = snapshotFragment(stable());
    expect(twin).not.toBe(fragment);
    expect(index.record(twin, ENTRY)).toBe("replayed");
    expect(index.entries()).toHaveLength(1);
  });

  it("R2.1 owns both the submitted tree and the committed source evidence", () => {
    const bytes = Buffer.from("xy");
    const plan = sources([["tiny", bytes]]);
    const index = new FragmentCatalogue(plan);
    const original = snapshotFragment(base());
    const caller: VersionedFragment = JSON.parse(JSON.stringify(original));
    expect(index.record(caller, "tiny")).toBe("stored");
    const entry = index.entries()[0]!;
    const commitment = index.digest();
    (caller.payload.nodes[0] as ReturnType<typeof node>).label = "edited";
    caller.covered_ranges[0]!.endUtf8 = 0;
    bytes.fill(0);
    plan.sources[0]!.source_ref = "other";
    plan.inputs[0]!.raw_sha256 = hash(bytes);
    plan.producerPins.grammar = hash("changed");
    expect(Reflect.set(entry.covered_ranges[0]!, "endUtf8", 0)).toBe(false);
    expect(Object.isFrozen(index.list()[0]?.payload.nodes[0])).toBe(true);
    expect(index.list()).toEqual([original]);
    expect(index.entries()[0]).toEqual({ ...entry, fragment_digest: original.fragment_digest,
      payload_digest: payloadDigest(original.payload), covered_ranges: original.covered_ranges });
    expect(index.digest()).toBe(commitment);
    expect(index.record(original, "tiny")).toBe("replayed");
  });

  it.each([
    ["pending input digest", { input_digest: "pending" }, "bad-digest"],
    ["empty ID", { fragment_id: "" }, "bad-id"],
    ["empty origin", { origin: "" }, "bad-origin"],
    ["wrong mode", { mode: "other" }, "bad-mode"],
    ["nodes object", { payload: { nodes: {}, edges: [] } }, "bad-payload"],
    ["edges object", { payload: { nodes: [], edges: {} } }, "bad-payload"],
    ["hyperedges object", { payload: { nodes: [], edges: [], hyperedges: {} } }, "bad-payload"],
    ["extensions array", { payload: { nodes: [], edges: [], extensions: [] } }, "bad-payload"],
    ["diagnostic fields", { diagnostics: [{ filePath: "tiny", error: "x", other: 1 }] }, "bad-payload"],
    ["coverage object", { covered_ranges: {} }, "bad-range"],
    ["reversed range", { covered_ranges: [range("tiny", 2, 1)] }, "bad-range"],
    ["fractional offset", { covered_ranges: [range("tiny", 0.5, 1)] }, "bad-range"],
    ["negative offset", { covered_ranges: [range("tiny", -1, 1)] }, "bad-range"],
    ["empty reference", { covered_ranges: [range("")] }, "bad-range"],
    ["unsupported derivation", { derivation_version: "other" }, "bad-derivation"],
    ["coercible grammar pin", { pins: { ...PINS, grammar: [PINS.grammar] } }, "bad-pin"],
    ["missing prompt pin", { pins: { extractor: PINS.extractor, grammar: PINS.grammar,
      config: PINS.config, profile: PINS.profile, model: null } }, "bad-pin"],
    ["extra pin", { pins: { ...PINS, extra: PINS.grammar } }, "bad-pin"],
    ["null extractor", { pins: { ...PINS, extractor: null } }, "bad-pin"],
    ["wrong committed grammar", { pins: { ...PINS, grammar: hash("other grammar") } }, "bad-pin"],
    ["wrong committed extractor", { pins: { ...PINS, extractor: hash("other extractor") } }, "bad-pin"],
    ["wrong committed profile", { pins: { ...PINS, config: CHANGED_CONFIG, profile: CHANGED_PROFILE } }, "bad-pin"],
    ["uppercase pin", { pins: { ...PINS, model: `sha256:${EMPTY_CONFIG.slice(7).toUpperCase()}` } }, "bad-pin"],
    ["extra fragment field", { extra: "must refuse" }, "bad-payload"],
  ] as const)("R2.2 refuses independently rehashed %s", (_field, changes, suffix) => {
    refusesFreshAndKnown(rehash(snapshotFragment(base()), changes), suffix);
  });

  it("R2.2 snapshot refuses a coercible grammar pin", () => {
    const grammar = [PINS.grammar] as unknown as string;
    fails(() => snapshotFragment(base({ pins: { ...PINS, grammar } })), "bad-pin");
  });

  it("R2.2 snapshot refuses a null extractor pin and an empty reference", () => {
    const extractor = null as unknown as string;
    fails(() => snapshotFragment(base({ pins: { ...PINS, extractor } })), "bad-pin");
    fails(() => snapshotFragment(base({ coveredRanges: [range("")] })), "bad-range");
  });

  it("R2.2 checks digest claim types before looking up the source", () => {
    const candidate = snapshotFragment(base());
    const { fragment_digest: _digest, ...missingClaim } = candidate;
    const index = catalogue();
    for (const malformed of [missingClaim, { ...candidate, input_digest: "pending" },
      { ...candidate, fragment_digest: [candidate.fragment_digest] }]) {
      refuses(index, malformed, "bad-digest", "unplanned");
    }
    expect(index.record(candidate, "tiny")).toBe("stored");
    refuses(index, { ...candidate, fragment_digest: null }, "bad-digest", "unplanned");
  });

  it("R2.2 requires a primitive fragment digest and copies every field without invoking getters", () => {
    const candidate = snapshotFragment(base());
    for (const fragment_digest of [undefined, null, [candidate.fragment_digest], candidate.fragment_digest + "\n"]) {
      refusesFreshAndKnown({ ...candidate, fragment_digest }, "bad-digest");
    }
    const hiddenClaim = { ...candidate };
    Object.defineProperty(hiddenClaim, "fragment_digest", { enumerable: false });
    refusesFreshAndKnown(hiddenClaim, "bad-digest");
    for (const field of ["input_digest", "fragment_digest", "payload"] as const) {
      const forged = { ...candidate };
      let reads = 0;
      Object.defineProperty(forged, field, { get: () => { reads++; return candidate[field]; } });
      refusesFreshAndKnown(forged, field === "payload" ? "bad-payload" : "bad-digest");
      expect(reads).toBe(0);
    }
    let reads = 0;
    const forged = { ...candidate, covered_ranges: [{ ...range(), get other() { reads++; return "x"; } }] };
    refusesFreshAndKnown(forged, "bad-range");
    expect(reads).toBe(0);
  });

  it("R2.3 checks safe integer bounds and reports the exact identity and diagnostic codes", () => {
    const original = snapshotFragment(base());
    for (const value of [2 ** 53, -(2 ** 53)]) {
      const payload = { ...original.payload, extensions: { value } };
      fails(() => snapshotFragment(base({ extraction: payload })), "bad-payload");
      refusesFreshAndKnown(rehash(original, { payload }), "bad-payload");
      fails(() => configurationPins({ value }), "bad-pin");
    }
    const values = [Number.MAX_SAFE_INTEGER, Number.MIN_SAFE_INTEGER, 0.125, "e\u0301", "\u00e9"];
    const safe = snapshotFragment(base({ extraction: { ...original.payload, extensions: { values } } }));
    expect(safe.payload.extensions?.values).toEqual(values);
    expect(catalogue().record(safe, "tiny")).toBe("stored");
    fails(() => snapshotFragment(base({ fragment_id: "\ud800" })), "bad-id");
    fails(() => snapshotFragment(base({ origin: "\ud800" })), "bad-origin");
    fails(() => snapshotFragment(base({ diagnostics: [{ filePath: "tiny", error: "\ud800" }] })), "bad-payload");
    refusesFreshAndKnown({ ...original, fragment_id: "\ud800" }, "bad-id");
    refusesFreshAndKnown({ ...original, origin: "\ud800" }, "bad-origin");
    refusesFreshAndKnown({ ...original, diagnostics: [{ filePath: "tiny", error: "\ud800" }] }, "bad-payload");
    refusesFreshAndKnown({ ...original, covered_ranges: [range("\ud800")] }, "bad-range");
  });

  it("R2.4 binds the ruled empty and reordered options at snapshot and after admission rehashing", () => {
    expect(configurationPins({})).toEqual({ config: EMPTY_CONFIG, profile: EMPTY_PROFILE });
    for (const options of [{ a: 1, b: 2 }, { b: 2, a: 1 }]) {
      expect(configurationPins(options)).toEqual({ config: CHANGED_CONFIG, profile: CHANGED_PROFILE });
    }
    const pins = { ...PINS, config: CHANGED_CONFIG, profile: EMPTY_PROFILE };
    fails(() => snapshotFragment(base({ pins })), "bad-pin");
    refusesFreshAndKnown(rehash(snapshotFragment(base()), { pins }), "bad-pin");
  });

  it("R2.5 commits native provenance source_id and replays only its original value", () => {
    const first = semantic("source-a");
    const second = semantic("source-b");
    expect(first.payload.extensions?.provenance).toEqual(native("source-a").provenance);
    expect(second.payload.extensions?.provenance).toEqual(native("source-b").provenance);
    expect(first.input_digest).toBe(second.input_digest);
    expect(payloadDigest(first.payload)).not.toBe(payloadDigest(second.payload));
    expect(first.fragment_digest).not.toBe(second.fragment_digest);
    const withExtra = { ...native("source-a").provenance!, unexpected: "omit" };
    expect(semanticPayload({ ...native("source-a"), provenance: withExtra }).extensions?.provenance).toEqual(native("source-a").provenance);
    const index = catalogue();
    expect(index.record(first, "tiny")).toBe("stored");
    expect(index.record(semantic("source-a"), "tiny")).toBe("replayed");
    refuses(index, second, "origin-collision");
    expect(index.entries()).toHaveLength(1);
  });

  it("R3.1 projects and replays the live P07 dispatch range and its two JSON forms", async () => {
    const { root, entry, route } = fixtureFiles();
    const result = await extractFileOccurrences({
      repoRoot: REPO, filePath: entry, rootDir: root, sourceRef: ENTRY, plannedBytes: ENTRY_BYTES, permittedFiles: [entry, route],
    });
    const dispatch = result.occurrences.find((o) => o.callee === "dispatch")!;
    const projected = range(ENTRY, 80, 88);
    expect(dispatch).toMatchObject(projected);
    const forms = [dispatch, JSON.parse(JSON.stringify(dispatch)), JSON.parse(JSON.stringify(projected))] as FragmentCoveredRange[];
    const fragments = forms.map((item) => snapshotFragment(base({
      origin: ENTRY, sourceBytes: ENTRY_BYTES, extraction: result.extraction, coveredRanges: [item],
    })));
    expect(fragments.map((f) => f.covered_ranges)).toEqual([[projected], [projected], [projected]]);
    expect(new Set(fragments.map((f) => f.fragment_digest)).size).toBe(1);
    const commitments: string[] = [];
    for (const first of forms) {
      const index = catalogue([[ENTRY, ENTRY_BYTES]]);
      const fragment = fragments[0]!;
      const withRange = (item: FragmentCoveredRange) => ({ ...fragment, covered_ranges: [item] });
      expect(index.record(withRange(first), ENTRY)).toBe("stored");
      for (const other of forms) expect(index.record(withRange(other), ENTRY)).toBe("replayed");
      commitments.push(index.digest());
      const output: VersionedFragment[] = [];
      for await (const item of iterateFragments(index, forms.map((form) => [ENTRY, withRange(form)] as const))) output.push(item);
      expect(output).toEqual([fragment]);
    }
    expect(new Set(commitments).size).toBe(1);
  });

  it("R3.2 writer admits before yielding, sorts by ID, and exposes frozen verified fragments", async () => {
    const a = semantic();
    const b = rehash(a, { fragment_id: "b" });
    const caller: VersionedFragment = JSON.parse(JSON.stringify(a));
    const index = catalogue();
    const writer = iterateFragments(index, [["tiny", b], ["tiny", caller], ["tiny", semantic()]])[Symbol.asyncIterator]();
    const first = await writer.next();
    (caller.payload.nodes[0] as ReturnType<typeof node>).label = "mutated";
    caller.fragment_digest = hash("mutated");
    expect(first.value).toEqual(a);
    expect(Object.isFrozen(first.value.payload.nodes[0])).toBe(true);
    expect(await writer.next()).toMatchObject({ value: b, done: false });
    expect(await writer.next()).toMatchObject({ done: true });
    expect(index.list()).toEqual([a, b]);
    for (const [candidate, suffix] of [
      [{ ...a, fragment_digest: hash("forged") }, "bad-digest"], [semantic("other"), "origin-collision"],
    ] as const) {
      const blockedIndex = catalogue();
      expect(blockedIndex.record(a, "tiny")).toBe("stored");
      const entries = blockedIndex.entries();
      const digest = blockedIndex.digest();
      const blocked = iterateFragments(blockedIndex, [["tiny", a], ["tiny", candidate]])[Symbol.asyncIterator]();
      await expect(blocked.next()).rejects.toMatchObject(code(suffix));
      expect(blockedIndex.entries()).toEqual(entries);
      expect(blockedIndex.digest()).toBe(digest);
    }
  });

  it("R3.3 requires the joined source's whole hash and byte extent, including on replay", () => {
    const input = snapshotFragment(base());
    fails(() => snapshotFragment(base({ coveredRanges: [range("tiny", 0, 3)] })), "bad-range");
    const overlong = rehash(input, { covered_ranges: [range("tiny", 0, 3)] });
    const index = catalogue();
    refuses(index, overlong, "bad-range");
    refuses(index, overlong, "bad-range");
    expect(index.record(input, "tiny")).toBe("stored");
    refuses(index, overlong, "bad-range");
    refuses(index, rehash(overlong, { fragment_id: "b" }), "bad-range");
    refuses(index, input, "bad-bytes", "unplanned");
    refuses(index, rehash(input, { covered_ranges: [range("other")] }), "bad-range");
    refuses(index, rehash(input, { input_digest: hash("yz") }), "bad-digest");
    refuses(catalogue([["tiny", "xy", hash("wrong committed hash")]]), input, "bad-digest");
    const noCoverage = rehash(input, { covered_ranges: [] });
    refuses(catalogue([]), noCoverage, "bad-bytes");
    const unjoined = sources();
    unjoined.inputs.length = 0;
    refuses(new FragmentCatalogue(unjoined), noCoverage, "bad-bytes");
    const unicode = sources([["tiny", "é"]]);
    unicode.sources[0]!.end = 1;
    expect(new FragmentCatalogue(unicode).record(snapshotFragment(base({ sourceBytes: "é" })), "tiny")).toBe("stored");
  });

  it.each([
    ["null node", { nodes: [null] }], ["bad file type", { nodes: [{ ...node(), file_type: "wrong" }] }],
    ["non-string label", { nodes: [{ ...node(), label: 1 }] }],
    ["invalid edges", { edges: [{ source: "n", target: "n", relation: 1, source_file: "tiny", confidence: "EXTRACTED" }] }],
    ["dangling edge", { edges: [{ source: "n", target: "other", relation: "calls", source_file: "tiny", confidence: "EXTRACTED" }] }],
    ["extra provenance field", { extensions: { provenance: { ...native("a").provenance, other: "ignored" } } }],
    ["missing provenance field", { extensions: { provenance: { source_id: "a" } } }],
    ["bad provenance partial", { extensions: { provenance: { ...native("a").provenance, partial: "true" } } }],
    ["bad provenance digest type", { extensions: { provenance: { ...native("a").provenance, input_digest: 1 } } }],
    ["bad provenance ttl", { extensions: { provenance: { ...native("a").provenance, ttl: 1 } } }],
    ["extra root field", { input_tokens: 100 }],
    ["bad hyperedge", { hyperedges: [{ ...hyperedge, nodes: [2] }] }],
    ["bad canonical entity", { extensions: { canonical_entities: [{ id: "x", label: false }] } }],
    ["bad mention", { extensions: { mentions: [null] } }],
    ["bad occurrence", { extensions: { occurrences: [{ id: 1 }] } }],
    ["bad evidence", { extensions: { evidence: [{ id: 1 }] } }],
    ["bad mapping", { extensions: { mappings: [{ ...mapping, target_id: false }] } }],
    ["bad mapping type", { extensions: { mappings: [{ ...mapping, mapping_type: 17 }] } }],
    ["bad mapping score", { extensions: { mappings: [{ ...mapping, confidence: "high" }] } }],
    ["bad mapping evidence references", { extensions: { mappings: [{ ...mapping, evidence_refs: [17] }] } }],
    ["bad mapping assertion", { extensions: { mappings: [{ ...mapping, assertion_basis: {} }] } }],
    ["non-list mappings", { extensions: { mappings: mapping } }],
  ] as const)("R3.4 revalidates semantic JSON with %s", (_field, changes) => {
    const valid = semantic();
    const forged = rehash(valid, { payload: { ...valid.payload, ...changes } });
    const index = catalogue();
    refuses(index, forged, "bad-payload");
    expect(index.record(valid, "tiny")).toBe("stored");
    refuses(index, forged, "bad-payload");
  });

  it("admits a bounded AST edge whose target is in another file", () => {
    const input = base();
    const edge = { source: "n", target: "another-file_node", relation: "imports",
      source_file: "tiny", confidence: "EXTRACTED" as const };
    const bounded = snapshotFragment({ ...input, extraction: { ...input.extraction, edges: [edge] } });
    expect(catalogue().record(bounded, "tiny")).toBe("stored");
  });

  it("R3.5 preserves each native hyperedge and mapping in the owned writer item", async () => {
    const input = semantic("source-a", true);
    const writer = iterateFragments(catalogue(), [["tiny", input]])[Symbol.asyncIterator]();
    const { value } = await writer.next();
    expect(value.payload.hyperedges).toEqual([hyperedge]);
    expect(value.payload.extensions.mappings).toEqual([mapping]);
    expect(Object.isFrozen(value.payload.hyperedges[0])).toBe(true);
    expect(Object.isFrozen(value.payload.extensions.mappings[0])).toBe(true);
  });
});

const citation = {
  source_file: "tiny", source_url: "https://example.org/source", rawRef: "raw", docSha: "sha", sourceUrl: "https://example.org/source",
  page: "i", section: "setup", paragraph_id: "p1", figure_id: "f1", bbox: [0, 0, 0.5, 1], region: [0, 0, 0.5, 1],
  modality: "pdf", excerpt: "call", quoteSpan: [0, 4], source_location: "p. i", quote: "call", confidence: "EXTRACTED",
} satisfies NonNullable<NonNullable<Extraction["evidence"]>[number]["citations"]>[number];
const evidenceHandles = { evidence_refs: ["ev"], confidence_handle: "score", provenance_handle: "prov", confidence: 0.75 };
const nativeCollections = {
  canonical_entities: [{ id: "entity", label: "Entity", type: "code", aliases: ["E"], status: "reviewed", review_status: "reviewed",
    registry_refs: ["registry"], ...evidenceHandles, metadata: { retained: true } }],
  mentions: [{ id: "mention", label: "Mention", canonical_id: "entity", node_id: "n", ...evidenceHandles }],
  occurrences: [{ id: "occ", type: "call", summary: "calls", linked_entity_ids: ["entity"], source_refs: ["tiny"], ...evidenceHandles }],
  evidence: [{ id: "ev", source_file: "tiny", source_url: citation.source_url, quote: "call", section: "setup", paragraph_id: "p1",
    figure_id: "f1", page: 1, bbox: [0, 0, 0.5, 1], citations: [citation], confidence: 0.75, provenance_handle: "prov" }],
  mappings: [{ ...mapping, review_status: "reviewed", derivation_method: "fixture", assertion_basis: ["quote"], ...evidenceHandles }],
} satisfies Required<Pick<Extraction, "canonical_entities" | "mentions" | "occurrences" | "evidence" | "mappings">>;
const fullProvenance = { ...native("source-a").provenance!, input_digest: hash("xy"), ttl: "P1D" };

describe("P08 typed admission", () => {
  it("R4.7 the writer preserves the full populated catalogue", async () => {
    const pins = { ...PINS, model: hash("model"), prompt: hash("prompt") };
    const coveredRanges = [range("tiny", 1, 2), range("tiny", 0, 1)];
    const extraction = { ...native("source-a"), ...nativeCollections, provenance: fullProvenance };
    const a = snapshotFragment(base({ mode: "semantic", pins, extraction: semanticPayload(extraction), coveredRanges }));
    const b = rehash(a, { fragment_id: "b" });
    const index = catalogue();
    expect(index.record(b, "tiny")).toBe("stored");
    for (const inputs of [[["tiny", a]] as const, []]) {
      const written: VersionedFragment[] = [];
      for await (const item of iterateFragments(index, inputs)) written.push(item);
      expect(written.map((item) => item.fragment_id)).toEqual(["a", "b"]);
      for (const item of written) {
        expect(item.payload.extensions).toEqual({ ...nativeCollections, provenance: fullProvenance });
        expect(item.pins).toEqual(pins);
        expect(item.covered_ranges).toEqual(coveredRanges);
      }
    }
  });
});
