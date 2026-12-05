import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import Graph from "graphology";
import { afterAll, describe, expect, it } from "vitest";
import {
  AssertionRowError, projectAssertionRows,
  type AssertionContext, type EvidenceInput, type SupportInput,
} from "../../src/corpus/assertion-rows.js";
import { aggregateCitations, CITATIONS_SIDECAR_RELPATH, citationKey, writeCitationsSidecar } from "../../src/citations.js";
import { astPayload, DERIVATION, PRODUCER, snapshotFragment } from "../../src/corpus/fragment-input.js";
import { digestFor, factPreimage, slotKeyFor } from "../../src/corpus/identity.js";
import { extractFileOccurrences } from "../../src/corpus/occurrences.js";
import type { OntologyCitation } from "../../src/types.js";

type Row = Record<string, any>;
const REPO = fileURLToPath(new URL("../../", import.meta.url));
const FIXTURE = join(REPO, "tests/fixtures/corpus");
const L04 = JSON.parse(readFileSync(join(FIXTURE, "l04/fixtures/graph/expected.json"), "utf8"));
const A = L04.releases.A.rows as Record<string, Row[]>;
const PATH = JSON.parse(readFileSync(join(FIXTURE, "expected-path.json"), "utf8"));
const hash = (data: Buffer | string) => `sha256:${createHash("sha256").update(data).digest("hex")}`;
const byId = (key: string) => (a: Row, b: Row) => (a[key] < b[key] ? -1 : a[key] > b[key] ? 1 : 0);
const sorted = (rows: Row[], key: string) => [...rows].sort(byId(key));
const linkOrder = (a: Row, b: Row) => byId("assertion_id")(a, b) || a.ordinal - b.ordinal;
const scratch: string[] = [];
afterAll(() => { for (const dir of scratch) rmSync(dir, { recursive: true, force: true }); });

// L04 release A: inputs are read from the golden rows; every digest is recomputed from the bytes.
function goldenContext(): AssertionContext {
  return {
    scope_ref: "repo/demo", single_valued: L04.releases.A.manifest.body.ontology.single_valued,
    sources: A.sources.map((s) => ({
      source_ref: s.source_ref, raw_sha256: s.raw_sha256, source_version: s.source_version,
      bytes: Buffer.from(A.renditions.find((r) => r.source_ref === s.source_ref)!.bytes, "base64url"),
    })),
    fragments: A.fragments.map((f) => ({ fragment_id: f.fragment_id, producer: f.producer, derivation_version: f.derivation_version })),
  };
}
const goldenEvidence = (e: Row): EvidenceInput => ({
  source_ref: e.source_ref, role: e.role, ...(e.start === null ? {} : { start: Number(e.start), end: Number(e.end) }),
  locator: e.locator, citation: e.citation, grounding_score: e.grounding_score,
});
function goldenSupport(a: Row): SupportInput {
  const links = A.assertion_evidence.filter((l) => l.assertion_id === a.assertion_id).sort((x, y) => x.ordinal - y.ordinal);
  return {
    fragment_id: a.fragment_id, source_ref: a.source_ref, occurrence: a.occurrence, predicate: a.predicate, subject_id: a.subject_id,
    object: a.object_kind === "entity" ? { kind: "entity", id: a.object_entity_id }
      : { kind: "literal", bytes: a.literal_bytes, datatype: a.literal_datatype, unit: a.literal_unit, language: a.literal_language },
    edge_key: a.edge_key, origin_refs: a.origin_refs,
    evidence: links.map((l) => goldenEvidence(A.evidence.find((e) => e.evidence_id === l.evidence_id)!)),
    basis_label: a.basis_label, raw_score: a.raw_score, score_origin: a.score_origin, review_status: a.review_status,
  };
}
const goldenSupports = () => A.assertions.map(goldenSupport);
const golden = (id: string) => goldenSupport(A.assertions.find((a) => a.assertion_id === id)!);
function refused(action: () => unknown, code: string): void {
  let failure: unknown;
  try { action(); } catch (error) { failure = error; }
  expect(failure).toBeInstanceOf(AssertionRowError);
  expect(failure).toMatchObject({ code: `corpus-assertion-${code}` });
}

// The committed tiny fixture: occurrences come from the P07 host, the fragments from P08.
const TINY = PATH.sources.map((s: Row) => ({
  source_ref: s.source_ref, path: s.path, raw_sha256: `sha256:${s.raw_sha256}`, source_version: PATH.commit,
  bytes: readFileSync(join(FIXTURE, "tiny", s.path)),
}));
const PINS = { extractor: `sha256:${"1".repeat(64)}`, grammar: `sha256:${"2".repeat(64)}`, model: null, prompt: null,
  config: "sha256:44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a",
  profile: "sha256:72e55617a3c9eb673bac21422c25551672c38905ad2d934239d568c8c662fa4d" };
async function tinyInputs(): Promise<{ supports: SupportInput[]; context: AssertionContext }> {
  const root = mkdtempSync(join(process.env.TMPDIR ?? REPO, "p10-"));
  scratch.push(root);
  mkdirSync(join(root, "src"));
  const files = TINY.map((s: Row) => join(root, s.path));
  TINY.forEach((s: Row, i: number) => writeFileSync(files[i], s.bytes));
  const supports: SupportInput[] = [];
  const fragments = [];
  for (const [i, source] of TINY.entries()) {
    const result = await extractFileOccurrences({ repoRoot: REPO, filePath: files[i], rootDir: join(root, "src"), sourceRef: source.source_ref,
      plannedBytes: source.bytes, permittedFiles: files });
    const fragment = snapshotFragment({ fragment_id: hash(`fragment:${source.source_ref}`), origin: source.source_ref, mode: "ast",
      sourceBytes: source.bytes, ...astPayload(result.extraction, source.source_ref), pins: PINS,
      coveredRanges: result.occurrences.map((o) => ({ sourceRef: o.sourceRef, startUtf8: o.startUtf8, endUtf8: o.endUtf8 })) });
    fragments.push(fragment);
    for (const o of result.occurrences) supports.push({
      fragment_id: fragment.fragment_id, source_ref: o.sourceRef, occurrence: o.occurrence, predicate: "calls",
      subject_id: o.callerNid, object: { kind: "entity", id: o.targetNid },
      evidence: [{ source_ref: o.sourceRef, role: "callee", start: o.startUtf8, end: o.endUtf8 }],
      basis_label: "EXTRACTED", raw_score: null, score_origin: "unknown", review_status: "unreviewed",
    });
  }
  return { supports, context: { scope_ref: PATH.scope, single_valued: PATH.single_valued, sources: TINY, fragments } };
}

// Nine entity citations of dispatch: the inline projection keeps eight (K=8); the written sidecar keeps all nine.
function citationStore() {
  const G = new Graph();
  const all = Array.from({ length: 9 }, (_, i) => ({ source_file: "src/route.ts", section: `part ${i}`, quote: `dispatch quote ${i}` }));
  G.addNode("route_dispatch", { label: "dispatch", citations: all });
  const full = aggregateCitations(G);
  const dir = mkdtempSync(join(process.env.TMPDIR ?? REPO, "p10-citations-"));
  scratch.push(dir);
  writeCitationsSidecar(dir, full, G);
  const sidecar = JSON.parse(readFileSync(join(dir, CITATIONS_SIDECAR_RELPATH), "utf8"));
  const inline: Record<string, OntologyCitation[]> = { route_dispatch: G.getNodeAttribute("route_dispatch", "citations") };
  const tail = all.find((c) => !inline.route_dispatch!.some((i) => citationKey(i) === citationKey(c)))!;
  return { inline, sidecar, tail, head: inline.route_dispatch![0]! };
}
const ROUTE_RAW = `sha256:${PATH.sources[1].raw_sha256}`;
const citedId = (c: OntologyCitation, role: string) => digestFor("engram-corpus/evidence/v1",
  ["unanchored", "tiny:src/route.ts", ROUTE_RAW, ROUTE_RAW, null, { section: c.section }, role, c.quote]);

describe("P10 assertion, evidence and assertion_evidence rows", () => {
  it("every support is projected as its own assertion row, with its primary evidence at ordinal zero and the other evidence IDs in order", () => {
    const tables = projectAssertionRows(goldenSupports(), goldenContext());
    expect(sorted(tables.assertions, "assertion_id")).toEqual(sorted(A.assertions, "assertion_id"));
    // Evidence joined by assertion_evidence only: the mention-only row belongs to the mentions projector (P09).
    const joined = A.evidence.filter((e) => A.assertion_evidence.some((l) => l.evidence_id === e.evidence_id));
    expect(sorted(tables.evidence, "evidence_id")).toEqual(sorted(joined, "evidence_id"));
    expect([...tables.assertion_evidence].sort(linkOrder)).toEqual([...A.assertion_evidence].sort(linkOrder));
    expect(tables.gaps).toEqual([]);
    for (const row of tables.assertions) {
      const links = tables.assertion_evidence.filter((l) => l.assertion_id === row.assertion_id);
      expect(links.map((l) => l.ordinal)).toEqual(links.map((_, i) => i));
      expect(links[0]!.evidence_id).toBe(row.evidence_version);
    }
    // Two supports of one fact stay two assertions; a shared evidence ID gives one evidence row.
    expect(tables.assertions.filter((a) => a.fact_key === L04.releases.A.rows.assertions[1].fact_key)).toHaveLength(2);
    expect(tables.assertion_evidence).toHaveLength(5);
    expect(tables.evidence).toHaveLength(4);
    // The primary evidence binds the identity: swapping the order moves the assertion ID and keeps the IDs in the new order.
    const two = golden("sha256:e620127f69ac65bae4a559515a0eae54df6e83696c2dd3a2c20a591171b8e0f9");
    const swapped = projectAssertionRows([{ ...two, evidence: [...two.evidence].reverse() }], goldenContext());
    expect(swapped.assertions[0]!.assertion_id).not.toBe("sha256:e620127f69ac65bae4a559515a0eae54df6e83696c2dd3a2c20a591171b8e0f9");
    expect(swapped.assertions[0]!.evidence_version).toBe("sha256:dac04c4079b22164952cb973e561e0ba20d54e8916c0671be244ad3d2c3c2e75");
    expect(swapped.assertion_evidence.map((l) => [l.evidence_id, l.ordinal])).toEqual([
      ["sha256:dac04c4079b22164952cb973e561e0ba20d54e8916c0671be244ad3d2c3c2e75", 0],
      ["sha256:bde5c8b1a348820a4b4dccabd71a6c6ea689e5ee00317136cb82e165fbbca285", 1]]);
    // Input order does not change the row set; an identical replay is recorded once; a disagreeing duplicate is refused.
    const reversed = projectAssertionRows([...goldenSupports()].reverse(), goldenContext());
    expect(sorted(reversed.assertions, "assertion_id")).toEqual(sorted(tables.assertions, "assertion_id"));
    const replay = projectAssertionRows([...goldenSupports(), ...goldenSupports()], goldenContext());
    expect(replay.assertions).toHaveLength(4);
    expect(replay.assertion_evidence).toHaveLength(5);
    const first = goldenSupports()[0]!;
    refused(() => projectAssertionRows([first, { ...first, review_status: "reviewed" }], goldenContext()), "duplicate-key");
    refused(() => projectAssertionRows([{ ...first, evidence: [] }], goldenContext()), "bad-support");
    // Qualifiers sort by name and retain their ordered values (GC:135), in the row and in the fact and slot keys.
    const qualified = projectAssertionRows([{ ...first, qualifiers: { b: [2, 1], a: ["x"] } }], goldenContext()).assertions[0]!;
    const pairs = [["a", ["x"]], ["b", [2, 1]]];
    const lit = first.object as Extract<SupportInput["object"], { kind: "literal" }>;
    const typedObject = ["literal", ["base64url", lit.bytes], lit.datatype, lit.unit, lit.language];
    expect(qualified.qualifiers).toEqual(pairs);
    expect(qualified.fact_key).toBe(digestFor("engram-corpus/fact/v1", factPreimage("repo/demo", first.subject_id!, first.predicate, typedObject, pairs)));
    expect(qualified.slot_key).toBe(slotKeyFor(first.predicate, goldenContext().single_valued, "repo/demo", first.subject_id!, pairs));
    expect(qualified.slot_key).not.toBeNull();
  });

  it("each observation keeps basis_label, a nullable raw_score, score_origin, calibration=none and its review status; a numeric zero is kept", () => {
    const tables = projectAssertionRows(goldenSupports(), goldenContext());
    const zero = tables.assertions.find((a) => a.assertion_id === "sha256:3ee19ccb689db225000c2a45ab079c9a4b9651622e045f5190446efb45caae5a")!;
    expect(Object.is(zero.raw_score, 0)).toBe(true);
    expect(zero).toMatchObject({ basis_label: "EXTRACTED", score_origin: "producer", calibration: "none", review_status: "synthetic-fixture" });
    expect(tables.assertions.map((a) => [a.raw_score, a.score_origin]).sort()).toEqual([[0, "producer"], [0.25, "aggregate"], [0.8, "producer"], [null, "unknown"]].sort());
    const base = goldenSupports()[0]!;
    const variant = (changes: Partial<SupportInput>) => projectAssertionRows([{ ...base, ...changes }], goldenContext()).assertions[0]!;
    expect(variant({ basis_label: null, raw_score: 1, score_origin: "default", review_status: "accepted" }))
      .toMatchObject({ basis_label: null, raw_score: 1, score_origin: "default", calibration: "none", review_status: "accepted" });
    // The score basis never enters the assertion identity.
    expect(variant({ raw_score: null, score_origin: "unknown" }).assertion_id).toBe(tables.assertions.find((a) => a.occurrence === base.occurrence)!.assertion_id);
    const grounded = projectAssertionRows([{ ...base, evidence: [{ ...base.evidence[0]!, grounding_score: 0 }] }], goldenContext());
    expect(Object.is(grounded.evidence[0]!.grounding_score, 0)).toBe(true);
    for (const bad of [{ raw_score: Number.NaN }, { raw_score: Infinity }, { score_origin: "calibrated" as never }, { review_status: "" }, { basis_label: 3 as never }])
      refused(() => projectAssertionRows([{ ...base, ...bad }], goldenContext()), "bad-support");
    refused(() => projectAssertionRows([{ ...base, evidence: [{ ...base.evidence[0]!, grounding_score: Number.NaN }] }], goldenContext()), "bad-evidence");
  });

  it("source, rendition and slice digests agree across the joined rows, and a missing required foreign key is an error", () => {
    const context = goldenContext();
    const tables = projectAssertionRows(goldenSupports(), context);
    for (const e of tables.evidence) {
      const source = A.sources.find((s) => s.source_ref === e.source_ref)!;
      const rendition = A.renditions.find((r) => r.rendition_id === e.rendition_id)!;
      expect(rendition.source_ref).toBe(e.source_ref);
      expect(e.source_sha256).toBe(source.raw_sha256);
      expect(e.text_sha256).toBe(rendition.text_sha256);
      if (e.start !== null) expect(e.slice_sha256).toBe(hash(Buffer.from(rendition.bytes, "base64url").subarray(Number(e.start), Number(e.end))));
    }
    for (const a of tables.assertions) expect(a.source_version).toBe(A.sources.find((s) => s.source_ref === a.source_ref)!.source_version);
    const base = goldenSupports()[0]!;
    const span = base.evidence[0]!;
    refused(() => projectAssertionRows([{ ...base, evidence: [{ ...span, slice_sha256: hash("other") }] }], context), "digest-mismatch");
    expect(projectAssertionRows([{ ...base, evidence: [{ ...span, slice_sha256: A.evidence[0]!.slice_sha256 }] }], context).gaps).toEqual([]);
    const tampered = { ...context, sources: context.sources.map((s) => ({ ...s, bytes: Buffer.concat([s.bytes, Buffer.from(" ")]) })) };
    refused(() => projectAssertionRows([base], tampered), "digest-mismatch");
    refused(() => projectAssertionRows([{ ...base, source_ref: "repo/demo/src/absent.ts" }], context), "missing-fk");
    refused(() => projectAssertionRows([{ ...base, fragment_id: hash("absent fragment") }], context), "missing-fk");
    refused(() => projectAssertionRows([{ ...base, evidence: [{ ...span, source_ref: "repo/demo/src/absent.ts" }] }], context), "missing-fk");
    refused(() => projectAssertionRows([{ ...base, evidence: [{ ...span, conversion: { tool: "absent" } }] }], context), "missing-fk");
    // A converted rendition joins by its own text digest and keeps the original media digest.
    const text = Buffer.from("converted 🔑é text");
    const conversion = { tool: "fixture-converter", version: "1" };
    const converted = { ...context, sources: context.sources.map((s) => ({ ...s, renditions: [{ conversion, bytes: text }] })) };
    const row = projectAssertionRows([{ ...base, evidence: [{ source_ref: span.source_ref, role: "quote", conversion, start: 10, end: 16 }] }], converted).evidence[0]!;
    const source = A.sources.find((s) => s.source_ref === span.source_ref)!;
    expect(row).toMatchObject({ source_sha256: source.raw_sha256, text_sha256: hash(text), slice_sha256: hash("🔑é"), start: "10", end: "16" });
    expect(row.rendition_id).toBe(digestFor("engram-corpus/rendition/v1", [span.source_ref, hash(text), conversion]));
  });

  it("on the tiny fixture both calls rows equal expected-path.json: subject, object, null slot key, assertion ID and primary evidence ID", async () => {
    const { supports, context } = await tinyInputs();
    const tables = projectAssertionRows(supports, context);
    expect(tables.assertions).toHaveLength(2);
    for (const hop of PATH.hops) {
      const row = tables.assertions.find((a) => a.occurrence === hop.occurrence)!;
      expect(row).toMatchObject({ scope_ref: PATH.scope, subject_id: hop.subject_id, predicate: hop.predicate, object_kind: "entity",
        object_entity_id: hop.object_entity_id, slot_key: hop.slot_key, fact_key: hop.fact_key, assertion_id: hop.assertion_id,
        evidence_version: hop.evidence_id, source_ref: hop.source_ref, validity_kind: "source_revision", source_version: PATH.commit });
      expect(tables.assertion_evidence.filter((l) => l.assertion_id === hop.assertion_id)).toEqual([{ assertion_id: hop.assertion_id, evidence_id: hop.evidence_id, ordinal: 0 }]);
      expect(tables.evidence.find((e) => e.evidence_id === hop.evidence_id)).toMatchObject({ role: hop.role, start: hop.utf8[0], end: hop.utf8[1], slice_sha256: `sha256:${hop.slice_sha256}` });
    }
    expect(new Set(tables.assertions.map((a) => context.fragments.find((f) => f.fragment_id === a.fragment_id)!.producer))).toEqual(new Set([PRODUCER]));
    expect(context.fragments.every((f) => f.derivation_version === DERIVATION)).toBe(true);
  });

  it("a memory record_id, a Live relationId, a typed occurrence ID and a v2 edge_key are kept as typed origin refs and never enter the assertion identity", () => {
    const id = "sha256:3ee19ccb689db225000c2a45ab079c9a4b9651622e045f5190446efb45caae5a";
    const base = golden(id);
    const refs = [{ kind: "memory-record", id: "rec-01" }, { kind: "live-relation", id: "rel-7" },
      { kind: "typed-occurrence", id: "occ-3" }, { kind: "edge-key", id: '["dispatch","Blue","default_backend"]' }];
    const row = projectAssertionRows([{ ...base, origin_refs: refs, edge_key: '["x","y","z"]' }], goldenContext()).assertions[0]!;
    expect(row.assertion_id).toBe(id);
    expect(row.origin_refs).toEqual(refs);
    expect(row.edge_key).toBe('["x","y","z"]');
    const bare = projectAssertionRows([{ ...base, origin_refs: undefined, edge_key: undefined }], goldenContext()).assertions[0]!;
    expect(bare).toMatchObject({ assertion_id: id, origin_refs: [], edge_key: null });
    refused(() => projectAssertionRows([{ ...base, origin_refs: [{ id: "rec-01" } as never] }], goldenContext()), "bad-origin-ref");
    // A display name is no identity: the same label under another scoped ID is another fact.
    const renamed = projectAssertionRows([{ ...base, object: { kind: "entity", id: "route_Blue" } }], goldenContext()).assertions[0]!;
    expect(renamed.fact_key).not.toBe(row.fact_key);
  });

  it("an independent support beyond the inline citation bound survives through the matching full sidecar", async () => {
    const { supports, context } = await tinyInputs();
    const { inline, sidecar, tail } = citationStore();
    expect(inline.route_dispatch).toHaveLength(8);
    expect(sidecar.nodes.route_dispatch.count).toBe(9);
    const call = supports.find((s) => s.occurrence === PATH.hops[1].occurrence)!;
    const independent: SupportInput = { ...call, occurrence: "cited-dispatch-blue", basis_label: "INFERRED",
      evidence: [{ cite: { entity_id: "route_dispatch", key: citationKey(tail) }, role: "quote", grounding_score: 0 }] };
    const tables = projectAssertionRows([...supports, independent], { ...context, inline_citations: inline, sidecar });
    expect(tables.gaps).toEqual([]);
    expect(tables.assertions.map((a) => a.assertion_id)).toEqual(expect.arrayContaining(PATH.hops.map((h: Row) => h.assertion_id)));
    const row = tables.assertions.find((a) => a.occurrence === "cited-dispatch-blue")!;
    expect(row).toMatchObject({ fact_key: PATH.hops[1].fact_key, subject_id: "route_dispatch", object_entity_id: "route_blue", evidence_version: citedId(tail, "quote") });
    expect(tables.assertion_evidence.filter((l) => l.assertion_id === row.assertion_id)).toEqual([{ assertion_id: row.assertion_id, evidence_id: citedId(tail, "quote"), ordinal: 0 }]);
    expect(tables.evidence.find((e) => e.evidence_id === row.evidence_version)).toEqual({
      evidence_id: citedId(tail, "quote"), source_ref: "tiny:src/route.ts", rendition_id: digestFor("engram-corpus/rendition/v1", ["tiny:src/route.ts", ROUTE_RAW, null]),
      source_sha256: ROUTE_RAW, text_sha256: ROUTE_RAW, role: "quote", start: null, end: null, slice_sha256: null,
      locator: { section: tail.section }, citation: tail.quote, grounding_score: 0 });
    // Without the full sidecar the tail is missing: that support leaves gold as a source-gap and the others stay.
    const bounded = projectAssertionRows([...supports, independent], { ...context, inline_citations: inline });
    expect(bounded.assertions.map((a) => a.assertion_id).sort()).toEqual(PATH.hops.map((h: Row) => h.assertion_id).sort());
    expect(bounded.gaps).toEqual([{ status: "source-gap", reason: "missing-citation-tail", source_ref: call.source_ref, occurrence: "cited-dispatch-blue" }]);
    expect(bounded.evidence.some((e) => e.start === null)).toBe(false);
  });

  it("a sidecar whose citation signature does not match is refused", async () => {
    const { supports, context } = await tinyInputs();
    const { inline, sidecar } = citationStore();
    const withStore = (store: unknown, citations = inline) => ({ ...context, inline_citations: citations, sidecar: store });
    expect(projectAssertionRows(supports, withStore(sidecar)).assertions).toHaveLength(2);
    refused(() => projectAssertionRows(supports, withStore({ ...sidecar, graph_signature: "0".repeat(64) })), "sidecar-mismatch");
    refused(() => projectAssertionRows(supports, withStore(sidecar, { route_dispatch: inline.route_dispatch!.slice(1) })), "sidecar-mismatch");
    refused(() => projectAssertionRows(supports, withStore(sidecar, {})), "sidecar-mismatch");
    refused(() => projectAssertionRows(supports, withStore({ ...sidecar, schema: "engram_ontology_citations_v0" })), "sidecar-mismatch");
    refused(() => projectAssertionRows(supports, withStore({ ...sidecar, nodes: null })), "sidecar-mismatch");
    refused(() => projectAssertionRows(supports, withStore(null)), "sidecar-mismatch");
    // Under a matching signature, a node whose citations member is not a list is refused in the same family, not a raw TypeError.
    const cited: SupportInput = { ...supports[1]!, occurrence: "cited-dispatch",
      evidence: [{ cite: { entity_id: "route_dispatch", key: citationKey(inline.route_dispatch![0]!) }, role: "quote" }] };
    expect(projectAssertionRows([cited], withStore(sidecar)).assertions).toHaveLength(1);
    for (const citations of ["not a list", 9, { 0: inline.route_dispatch![0] }])
      refused(() => projectAssertionRows([cited], withStore({ ...sidecar, nodes: { ...sidecar.nodes, route_dispatch: { ...sidecar.nodes.route_dispatch, citations } } })), "sidecar-mismatch");
  });

  it("an entity-only citation stays at entity or mention scope unless assertion support is attested", async () => {
    const { supports, context } = await tinyInputs();
    const { inline, sidecar, head } = citationStore();
    const cited = { ...context, inline_citations: inline, sidecar };
    // The endpoint's nine citations are not borrowed by the calls that touch it.
    expect(projectAssertionRows(supports, cited)).toEqual(projectAssertionRows(supports, context));
    const call = supports.find((s) => s.occurrence === PATH.hops[1].occurrence)!;
    refused(() => projectAssertionRows([{ ...call, evidence: [] }], cited), "bad-support");
    // Attested: the support names the citation, which joins after the primary span; the identity keeps the primary.
    const attested = projectAssertionRows([{ ...call, evidence: [...call.evidence, { cite: { entity_id: "route_dispatch", key: citationKey(head) }, role: "quote" }] }], cited);
    expect(attested.assertions[0]!.assertion_id).toBe(PATH.hops[1].assertion_id);
    expect(attested.assertion_evidence).toEqual([
      { assertion_id: PATH.hops[1].assertion_id, evidence_id: PATH.hops[1].evidence_id, ordinal: 0 },
      { assertion_id: PATH.hops[1].assertion_id, evidence_id: citedId(head, "quote"), ordinal: 1 }]);
    // A citation is attested only under its own entity, and only from a planned source path.
    const borrowed = projectAssertionRows([{ ...call, evidence: [{ cite: { entity_id: "entry_entry", key: citationKey(head) }, role: "quote" }] }], cited);
    expect(borrowed.assertions).toEqual([]);
    expect(borrowed.gaps).toMatchObject([{ status: "source-gap", reason: "missing-citation-tail" }]);
    const elsewhere = { ...head, source_file: "src/absent.ts" };
    const stray = { ...context, inline_citations: { route_dispatch: [elsewhere] } };
    refused(() => projectAssertionRows([{ ...call, evidence: [{ cite: { entity_id: "route_dispatch", key: citationKey(elsewhere) }, role: "quote" }] }], stray), "missing-fk");
    refused(() => projectAssertionRows([{ ...call, evidence: [{ cite: { entity_id: "", key: citationKey(head) }, role: "quote" }] }], cited), "bad-evidence");
  });

  it("a legacy undirected edge whose orientation cannot be established is excluded from gold and recorded as source-gap; preserved _src and _tgt are accepted only when both match the unordered endpoints", async () => {
    const { supports, context } = await tinyInputs();
    const call = supports.find((s) => s.occurrence === PATH.hops[0].occurrence)!;
    const { subject_id: _subject, object: _object, ...undirected } = call;
    const legacy = (endpoints: Record<string, string>): SupportInput => ({ ...undirected, legacy: { source: "route_dispatch", target: "entry_entry", ...endpoints } });
    // Stored in the other order, with both preserved endpoints matching: the effective direction is entry -> dispatch.
    const kept = projectAssertionRows([legacy({ _src: "entry_entry", _tgt: "route_dispatch" })], context);
    expect(kept.gaps).toEqual([]);
    expect(kept.assertions[0]).toMatchObject({ subject_id: "entry_entry", object_entity_id: "route_dispatch", direction: "forward", assertion_id: PATH.hops[0].assertion_id });
    const forward = projectAssertionRows([{ ...undirected, legacy: { source: "entry_entry", target: "route_dispatch", _src: "entry_entry", _tgt: "route_dispatch" } }], context);
    expect(forward.assertions[0]!.assertion_id).toBe(PATH.hops[0].assertion_id);
    const gap = [{ status: "source-gap", reason: "unresolved-orientation", source_ref: call.source_ref, occurrence: call.occurrence }];
    for (const endpoints of [{}, { _src: "entry_entry" }, { _tgt: "route_dispatch" }, { _src: "entry_entry", _tgt: "route_blue" },
      { _src: "route_blue", _tgt: "entry_entry" }, { _src: "entry_entry", _tgt: "entry_entry" }]) {
      const excluded = projectAssertionRows([legacy(endpoints), supports[1]!], context);
      expect(excluded.gaps).toEqual(gap);
      expect(excluded.assertions.map((a) => a.assertion_id)).toEqual([PATH.hops[1].assertion_id]);
      expect(excluded.evidence.map((e) => e.evidence_id)).toEqual([PATH.hops[1].evidence_id]);
    }
    // A directed support cannot also carry a legacy pair.
    refused(() => projectAssertionRows([{ ...call, legacy: { source: "entry_entry", target: "route_dispatch", _src: "entry_entry", _tgt: "route_dispatch" } }], context), "bad-support");
  });
});
