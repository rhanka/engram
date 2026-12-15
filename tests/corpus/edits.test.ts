// C01 edit projection (plan/11 C01; GC:95, GC:134, GC:140-146, GC:153, GC:386).
// The backend template pin is computed over the exact GC:143 preimage; the fixture
// producer grounds default_backend in the annotated direct return and submits its
// semantic fragment through P08. No git, no scratch files: bytes stay in memory.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { projectAssertionRows, type AssertionContext, type SupportInput } from "../../src/corpus/assertion-rows.js";
import {
  BACKEND_TEMPLATE_DIGEST, BACKEND_TEMPLATE_PREIMAGE, EditError, projectEdits,
  validateBackendPin, validateBackendTemplate, type SlotAssertionRow,
} from "../../src/corpus/edits.js";
import { FragmentCatalogue, snapshotFragment, DERIVATION, PRODUCER } from "../../src/corpus/fragment-input.js";
import { digestFor, slotKeyFor } from "../../src/corpus/identity.js";
import { canonicalBytes } from "../../src/ontology-guardian/canonical.js";
import { semanticProfileDigest } from "../../src/ontology-guardian/digests.js";
import { groundBackend } from "../fixtures/corpus/backend-fragment.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const FIXTURE = join(HERE, "../fixtures/corpus");
const TEMPLATE_TEXT = readFileSync(join(FIXTURE, "backend-template-v1.json"), "utf8");
const PATH = JSON.parse(readFileSync(join(FIXTURE, "expected-path.json"), "utf8")) as Record<string, any>;
const ENTRY_REF = "tiny:src/entry.ts";
const ROUTE_REF = "tiny:src/route.ts";
const ENTRY_BYTES = readFileSync(join(FIXTURE, "tiny/src/entry.ts"));
const ROUTE_A = readFileSync(join(FIXTURE, "tiny/src/route.ts"));
const ROUTE_B = Buffer.from(ROUTE_A.toString("utf8").replace("return blue();", "return green();"), "utf8");
const sha = (data: Buffer | string): string => `sha256:${createHash("sha256").update(data).digest("hex")}`;
const PINS = {
  extractor: `sha256:${"1".repeat(64)}`, grammar: `sha256:${"2".repeat(64)}`, model: null, prompt: null,
  config: "sha256:44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a",
  profile: "sha256:72e55617a3c9eb673bac21422c25551672c38905ad2d934239d568c8c662fa4d",
};
const BINDINGS = { dispatch: "route_dispatch", blue: "route_blue", green: "route_green" };
const PIN = validateBackendTemplate(TEMPLATE_TEXT);
type Row = Record<string, any>;

function refused(action: () => unknown, suffix: string): void {
  let failure: unknown;
  try { action(); } catch (error) { failure = error; }
  expect(failure).toBeInstanceOf(EditError);
  expect(failure).toMatchObject({ code: `corpus-edit-${suffix}` });
}
function ground(bytes: Buffer, overrides: Record<string, unknown> = {}) {
  return groundBackend({
    sourceBytes: bytes, sourceRef: ROUTE_REF, fragmentId: "tiny-backend", bindings: BINDINGS,
    template: TEMPLATE_TEXT, pins: PINS, ...overrides,
  });
}
const groundedA = ground(ROUTE_A);
function callsSupports(callee: "blue" | "green" = "blue", bytes: Buffer = ROUTE_A): SupportInput[] {
  const start = bytes.indexOf(`return ${callee}();`) + "return ".length;
  return (PATH.hops as Row[]).map((hop, i) => i === 0 ? {
    fragment_id: "tiny-entry-ast", source_ref: hop.source_ref, occurrence: hop.occurrence, predicate: "calls",
    subject_id: hop.subject_id, object: { kind: "entity", id: hop.object_entity_id },
    evidence: [{ source_ref: hop.source_ref, role: hop.role, start: Number(hop.utf8[0]), end: Number(hop.utf8[1]) }],
    basis_label: "EXTRACTED", raw_score: null, score_origin: "unknown", review_status: "unreviewed",
  } : {
    fragment_id: "tiny-route-ast", source_ref: hop.source_ref, occurrence: `calls@${start}-${start + callee.length}`,
    predicate: "calls", subject_id: hop.subject_id, object: { kind: "entity", id: `route_${callee}` },
    evidence: [{ source_ref: hop.source_ref, role: hop.role, start, end: start + callee.length }],
    basis_label: "EXTRACTED", raw_score: null, score_origin: "unknown", review_status: "unreviewed",
  });
}
type Extras = { sources?: AssertionContext["sources"]; fragments?: AssertionContext["fragments"] };
function contextFor(routeBytes: Buffer, backendFragmentId: string, extra: Extras = {}): AssertionContext {
  const source = (source_ref: string, bytes: Buffer) => ({
    source_ref, raw_sha256: sha(bytes), source_version: PATH.commit, bytes,
  });
  return {
    scope_ref: "tiny", single_valued: ["default_backend"],
    sources: [source(ENTRY_REF, ENTRY_BYTES), source(ROUTE_REF, routeBytes), ...(extra.sources ?? [])],
    fragments: [
      { fragment_id: "tiny-entry-ast", producer: PRODUCER, derivation_version: DERIVATION },
      { fragment_id: "tiny-route-ast", producer: PRODUCER, derivation_version: DERIVATION },
      { fragment_id: backendFragmentId, producer: PRODUCER, derivation_version: DERIVATION },
      ...(extra.fragments ?? []),
    ],
  };
}
function slotRow(label: string, subject: string, object: string): SlotAssertionRow {
  return {
    assertion_id: digestFor("engram-corpus/assertion/v1", [label]),
    fact_key: digestFor("engram-corpus/fact/v1", ["tiny", subject, "default_backend", ["entity", object], []]),
    slot_key: slotKeyFor("default_backend", ["default_backend"], "tiny", subject, []),
    scope_ref: "tiny", subject_id: subject, predicate: "default_backend", object_entity_id: object,
  };
}
function pairedTables() {
  if (groundedA.status !== "grounded") throw new Error("fixture grounding failed");
  const groundedB = ground(ROUTE_B);
  if (groundedB.status !== "grounded") throw new Error("fixture B grounding failed");
  const a = projectAssertionRows([...callsSupports(), groundedA.support], contextFor(ROUTE_A, groundedA.fragment.fragment_id));
  const b = projectAssertionRows([...callsSupports("green", ROUTE_B), groundedB.support], contextFor(ROUTE_B, groundedB.fragment.fragment_id));
  const backend = (rows: Row[]) => rows.find((r) => r.predicate === "default_backend")!;
  return { a, b, backendA: backend(a.assertions), backendB: backend(b.assertions) };
}

describe("C01 backend template pin", () => {
  it("validates engram/engram.corpus-backend@1.0.0 at its digest over the exact GC:143 preimage", () => {
    expect(BACKEND_TEMPLATE_DIGEST).toBe("sha256:53c669317012318f5a2dcb590dafdd1984620273786a60f472a978e4f100ab2d");
    expect(sha(BACKEND_TEMPLATE_PREIMAGE)).toBe(BACKEND_TEMPLATE_DIGEST);
    const doc = JSON.parse(TEMPLATE_TEXT) as Record<string, unknown>;
    expect(canonicalBytes(doc)).toBe(BACKEND_TEMPLATE_PREIMAGE);
    expect(semanticProfileDigest(doc)).toBe(BACKEND_TEMPLATE_DIGEST);
    expect(PIN).toEqual({
      lineage: "engram", templateId: "engram.corpus-backend", templateVersion: "1.0.0",
      templateDigestSha256: BACKEND_TEMPLATE_DIGEST, singleValued: ["default_backend"],
    });
    expect(validateBackendTemplate(doc)).toEqual(PIN);
    expect(validateBackendPin(PIN)).toEqual(PIN);
  });

  it("refuses a mutated template, a wrong pin and duplicate keys instead of editing the expected digest", () => {
    const doc = JSON.parse(TEMPLATE_TEXT) as Record<string, any>;
    const mutations: Record<string, unknown>[] = [
      { ...doc, version: "1.0.1" },
      { ...doc, lineage: "archi" },
      structuredClone(doc),
      { ...doc, extra: true },
    ];
    mutations[2]!.relation_types.default_backend.cardinality.out.max = 2;
    for (const mutated of mutations) expect(() => validateBackendTemplate(mutated)).toThrowError(EditError);
    refused(() => validateBackendTemplate({ ...doc, version: "2.0.0" }), "bad-template");
    refused(() => validateBackendTemplate({ ...doc, node_types: { Function: { definition: "drifted" } } }), "template-digest");
    refused(() => validateBackendTemplate(TEMPLATE_TEXT.replace('"version":"1.0.0"', '"version":"1.0.0","version":"1.0.0"')), "bad-template");
    refused(() => validateBackendPin({ ...PIN, templateDigestSha256: sha("other template") }), "bad-pin");
    refused(() => validateBackendPin({ ...PIN, singleValued: [] }), "bad-pin");
    refused(() => validateBackendPin(null), "bad-pin");
  });
});

describe("C01 fixture producer grounding", () => {
  it("grounds default_backend in the annotated direct return with the callee token as primary evidence", () => {
    expect(groundedA.status).toBe("grounded");
    if (groundedA.status !== "grounded") return;
    const at = ROUTE_A.indexOf("return blue();") + "return ".length;
    expect(groundedA).toMatchObject({
      subject: "dispatch", callee: "blue", subjectId: "route_dispatch", calleeId: "route_blue",
      startUtf8: at, endUtf8: at + 4, sliceSha256: `sha256:${PATH.hops[1].slice_sha256}`,
      occurrence: `default_backend@${at}-${at + 4}`,
    });
    expect(ROUTE_A.subarray(groundedA.startUtf8, groundedA.endUtf8).toString("utf8")).toBe("blue");
    expect(groundedA.support).toMatchObject({
      fragment_id: "tiny-backend", source_ref: ROUTE_REF, occurrence: groundedA.occurrence,
      predicate: "default_backend", subject_id: "route_dispatch",
      object: { kind: "entity", id: "route_blue" },
      evidence: [{ source_ref: ROUTE_REF, role: "callee", start: at, end: at + 4 }],
    });
    expect(groundedA.fragment).toMatchObject({
      mode: "semantic", origin: ROUTE_REF, producer: PRODUCER, derivation_version: DERIVATION,
      input_digest: `sha256:${PATH.sources[1].raw_sha256}`,
      covered_ranges: [{ sourceRef: ROUTE_REF, startUtf8: at, endUtf8: at + 4 }],
    });
    expect(groundedA.fragment.payload.edges).toEqual([expect.objectContaining({
      source: "route_dispatch", target: "route_blue", relation: "default_backend", source_file: ROUTE_REF,
    })]);
  });

  it("submits its semantic fragment through P08 beside an AST fragment of the same source", () => {
    if (groundedA.status !== "grounded") throw new Error("fixture grounding failed");
    const admitted = (source_ref: string, bytes: Buffer) => ({
      source: { source_ref, bytes, path: source_ref, tree: "tree", blob: "blob", start: 0, end: bytes.length },
      input: { source_ref, uri: `git:ref:${source_ref}`, tree: "tree", blob: "blob", raw_sha256: sha(bytes), dedup_clusters: [] },
    });
    const rows = [admitted(ENTRY_REF, ENTRY_BYTES), admitted(ROUTE_REF, ROUTE_A)];
    const index = new FragmentCatalogue({
      sources: rows.map((r) => r.source),
      inputs: rows.map((r) => r.input),
      producerPins: { extractor: PINS.extractor, grammar: PINS.grammar, profile: PINS.profile },
    });
    expect(index.admitFragment(groundedA.fragment, ROUTE_REF).status).toBe("stored");
    const replay = ground(ROUTE_A);
    if (replay.status !== "grounded") throw new Error("fixture replay grounding failed");
    expect(index.admitFragment(replay.fragment, ROUTE_REF).status).toBe("replayed");
    const ast = snapshotFragment({
      fragment_id: "tiny-route-ast", origin: ROUTE_REF, mode: "ast", sourceBytes: ROUTE_A,
      extraction: { nodes: [{ id: "route_dispatch", label: "dispatch", source_file: ROUTE_REF, file_type: "code" }], edges: [] },
      diagnostics: [], coveredRanges: [{ sourceRef: ROUTE_REF, startUtf8: 0, endUtf8: 10 }], pins: PINS,
    });
    expect(index.record(ast, ROUTE_REF)).toBe("stored");
    expect(index.list().map((f) => f.fragment_id).sort()).toEqual(["tiny-backend", "tiny-route-ast"]);
    expect(index.list().find((f) => f.mode === "semantic")?.payload.extensions).toMatchObject({
      backend_binding: { predicate: "default_backend", subject: "dispatch", callee: "blue", templateDigestSha256: BACKEND_TEMPLATE_DIGEST },
    });
  });

  it("withholds the replacement for a missing annotation, a missing pin or a non-unique binding", () => {
    const text = ROUTE_A.toString("utf8");
    const cases: [Buffer, Record<string, unknown>, string][] = [
      [Buffer.from(text.replace("/** @defaultBackend */\n", ""), "utf8"), {}, "missing-annotation"],
      [Buffer.from(text.replace("return blue();", "return blue();\n  return green();"), "utf8"), {}, "ambiguous-return"],
      [Buffer.from(text.replace("return blue();", 'return "blue";'), "utf8"), {}, "ambiguous-return"],
      [ROUTE_A, { template: null }, "missing-pin"],
      [ROUTE_A, { pin: { ...PIN, templateDigestSha256: sha("wrong pin") } }, "missing-pin"],
      [Buffer.from(text.replace("return blue();", "return unknown();"), "utf8"), {}, "unresolved-binding"],
      [Buffer.from(`${text}\nexport function blue(): string {\n  return "blue-again";\n}\n`, "utf8"), {}, "ambiguous-binding"],
      [ROUTE_A, { bindings: { dispatch: "route_dispatch" } }, "unresolved-binding"],
    ];
    for (const [bytes, overrides, reason] of cases) {
      const result = ground(bytes, overrides);
      expect(result).toMatchObject({ status: "withheld", reason });
      expect(result).not.toHaveProperty("fragment");
    }
    expect(ground(ROUTE_A, { template: undefined, pin: undefined })).toMatchObject({ status: "withheld", reason: "missing-pin" });
  });

  it("attaches the @defaultBackend annotation to the declaration it documents, never across a comment boundary", () => {
    const cases: [string, string][] = [
      ["/** @defaultBackend */ const x = 1; /** unrelated */ function dispatch() { return blue(); }", "an annotation that documents another declaration"],
      ['const marker = "/** @defaultBackend */";\nexport function dispatch(): string {\n  return blue();\n}', "an annotation that is only string content"],
      ["// @defaultBackend\nexport function dispatch(): string {\n  return blue();\n}", "an annotation that is only a line comment"],
      ["/** @defaultBackend-not */\nexport function dispatch(): string {\n  return blue();\n}", "a tag whose name merely starts with @defaultBackend"],
      ["/** {@link @defaultBackend} */\nexport function dispatch(): string {\n  return blue();\n}", "an annotation that is only link text"],
    ];
    for (const [bytes, detail] of cases) {
      const result = ground(Buffer.from(bytes, "utf8"));
      expect(result, detail).toMatchObject({ status: "withheld", reason: "missing-annotation" });
      expect(result).not.toHaveProperty("fragment");
    }
    expect(ground(ROUTE_A)).toMatchObject({ status: "grounded", subject: "dispatch", callee: "blue" });
  });

  it("inspects the dispatcher's own direct return and resolves the callee binding through lexical scope", () => {
    const withheldFor = (bytes: Buffer, reason: string): void => {
      expect(ground(bytes)).toMatchObject({ status: "withheld", reason });
    };
    // M2 counter-example: only a nested function returns the callee; the dispatcher itself never does.
    withheldFor(Buffer.from([
      "/** @defaultBackend */",
      "export function dispatch(): string {",
      "  function nested(): string { return blue(); }",
      "  nested();",
      "}",
    ].join("\n"), "utf8"), "ambiguous-return");
    const text = ROUTE_A.toString("utf8");
    // The callee token resolves to a parameter or to a local declaration, not to the module binding.
    withheldFor(Buffer.from(text.replace("export function dispatch(): string {", "export function dispatch(blue: () => string): string {"), "utf8"), "unresolved-binding");
    withheldFor(Buffer.from(text.replace("return blue();", 'function blue(): string { return "shadow"; }\n  return blue();'), "utf8"), "unresolved-binding");
    // A declaration nested inside another function does not shadow the module binding.
    const nestedElsewhere = ground(Buffer.from(`${text}\nexport function helper(): string {\n  function blue(): string { return "local"; }\n  return blue();\n}\n`, "utf8"));
    expect(nestedElsewhere).toMatchObject({ status: "grounded", subject: "dispatch", callee: "blue", calleeId: "route_blue" });
    if (nestedElsewhere.status !== "grounded") return;
    expect(ROUTE_A.subarray(nestedElsewhere.startUtf8, nestedElsewhere.endUtf8).toString("utf8")).toBe("blue");
  });

  it("resolves destructured and hoisted bindings with the checker and refuses two distinct backends (M2 r2)", () => {
    const withheldFor = (bytes: Buffer, reason: string): void => {
      expect(ground(bytes)).toMatchObject({ status: "withheld", reason });
    };
    const moduleBlue = "export function blue(): string {\n  return \"blue\";\n}\n";
    // Reviewer case: a destructured parameter shadows the module binding.
    withheldFor(Buffer.from(`${moduleBlue}/** @defaultBackend */\nexport function dispatch({ blue }: { blue: () => string }): string {\n  return blue();\n}\n`, "utf8"), "unresolved-binding");
    // Reviewer case: a hoisted var in a block shadows the module binding.
    withheldFor(Buffer.from(`${moduleBlue}/** @defaultBackend */\nexport function dispatch(): string {\n  if (true) { var blue = (): string => "local"; }\n  return blue();\n}\n`, "utf8"), "unresolved-binding");
    // A block-scoped binding shadows the module binding for a return inside the block.
    withheldFor(Buffer.from(`${moduleBlue}/** @defaultBackend */\nexport function dispatch(): string {\n  {\n    const blue = (): string => "local";\n    return blue();\n  }\n}\n`, "utf8"), "unresolved-binding");
    // Reviewer case: two distinct backends are ambiguous, never one unambiguous backend.
    const text = ROUTE_A.toString("utf8");
    withheldFor(Buffer.from(text.replace("return blue();", "if (true) return green();\n  return blue();"), "utf8"), "ambiguous-return");
    // Control: the same backend on two owned returns is one distinct backend.
    expect(ground(Buffer.from(text.replace("return blue();", "if (true) { return blue(); }\n  return blue();"), "utf8")))
      .toMatchObject({ status: "grounded", subject: "dispatch", callee: "blue" });
  });
});

describe("C01 edit projection", () => {
  it("the paired release keeps one default_backend slot, persists its key across blue to green, and leaves calls additive with null slots", () => {
    const { a, b, backendA, backendB } = pairedTables();
    expect(a.gaps).toEqual([]);
    expect(b.gaps).toEqual([]);
    const slot = slotKeyFor("default_backend", ["default_backend"], "tiny", "route_dispatch", []);
    expect(slot).not.toBeNull();
    expect(backendA.slot_key).toBe(slot);
    expect(backendB.slot_key).toBe(slot);
    expect(backendA).toMatchObject({
      fact_key: digestFor("engram-corpus/fact/v1", ["tiny", "route_dispatch", "default_backend", ["entity", "route_blue"], []]),
      object_entity_id: "route_blue",
    });
    expect(backendB).toMatchObject({
      fact_key: digestFor("engram-corpus/fact/v1", ["tiny", "route_dispatch", "default_backend", ["entity", "route_green"], []]),
      object_entity_id: "route_green",
    });
    expect(backendB.fact_key).not.toBe(backendA.fact_key);
    expect(backendB.assertion_id).not.toBe(backendA.assertion_id);
    expect(backendB.evidence_version).not.toBe(backendA.evidence_version);
    const entryA = a.assertions.find((r) => r.occurrence === PATH.hops[0].occurrence)!;
    const entryB = b.assertions.find((r) => r.occurrence === PATH.hops[0].occurrence)!;
    expect(entryA.assertion_id).toBe(PATH.hops[0].assertion_id);
    expect(entryB.assertion_id).toBe(entryA.assertion_id);
    expect(entryB.evidence_version).toBe(entryA.evidence_version);
    for (const row of [...a.assertions, ...b.assertions].filter((r) => r.predicate === "calls")) expect(row.slot_key).toBeNull();
    expect(a.evidence.find((e) => e.evidence_id === backendA.evidence_version)).toMatchObject({ slice_sha256: sha("blue") });
    expect(b.evidence.find((e) => e.evidence_id === backendB.evidence_version)).toMatchObject({ slice_sha256: sha("green") });
  });

  it("replaces the slot only with a matching expected predecessor and an express withdrawal; calls stay additive", () => {
    const { a, b, backendA, backendB } = pairedTables();
    const rows = [...a.assertions, ...b.assertions] as SlotAssertionRow[];
    refused(() => projectEdits(rows, PIN), "slot-conflict");
    const projected = projectEdits(rows, PIN, {
      replacements: [{ assertion_id: backendB.assertion_id, expected_predecessor_assertion_id: backendA.assertion_id,
        withdraw_assertion_ids: [backendA.assertion_id] }],
    });
    expect(projected.applied_replacement_assertion_ids).toEqual([backendB.assertion_id]);
    expect(projected.withdrawn_assertion_ids).toEqual([backendA.assertion_id]);
    expect(projected.eligible.map((r) => r.assertion_id).sort()).toEqual([
      PATH.hops[0].assertion_id, PATH.hops[1].assertion_id,
      b.assertions.find((r) => r.predicate === "calls" && r.object_entity_id === "route_green")!.assertion_id,
      backendB.assertion_id,
    ].sort());
    expect(projected.eligible.filter((r) => r.predicate === "calls")).toHaveLength(3);
  });

  it("refuses a replacement without its predecessor, with the wrong predecessor, or without withdrawing it", () => {
    const { a, b, backendA, backendB } = pairedTables();
    const rows = [...a.assertions, ...b.assertions] as SlotAssertionRow[];
    const entryId = PATH.hops[0].assertion_id as string;
    refused(() => projectEdits(rows, PIN, { replacements: [
      { assertion_id: backendB.assertion_id, expected_predecessor_assertion_id: null, withdraw_assertion_ids: [backendA.assertion_id] }] }), "predecessor-missing");
    refused(() => projectEdits(rows, PIN, { replacements: [
      { assertion_id: backendB.assertion_id, expected_predecessor_assertion_id: sha("absent"), withdraw_assertion_ids: [backendA.assertion_id] }] }), "predecessor-missing");
    refused(() => projectEdits(rows, PIN, { replacements: [
      { assertion_id: backendB.assertion_id, expected_predecessor_assertion_id: entryId, withdraw_assertion_ids: [entryId] }] }), "predecessor-mismatch");
    refused(() => projectEdits(rows, PIN, { replacements: [
      { assertion_id: backendB.assertion_id, expected_predecessor_assertion_id: backendA.assertion_id }] }), "predecessor-not-withdrawn");
    refused(() => projectEdits(rows, PIN, { withdraw_assertion_ids: [sha("absent")] }), "unknown-withdrawal");
    refused(() => projectEdits(rows, PIN, { replacements: [
      { assertion_id: sha("absent"), expected_predecessor_assertion_id: backendA.assertion_id, withdraw_assertion_ids: [backendA.assertion_id] }] }), "unknown-row");
  });

  it("two independently grounded supports of one slot fact survive each other's withdrawal", () => {
    if (groundedA.status !== "grounded") throw new Error("fixture grounding failed");
    const MIRROR_REF = "tiny:src/mirror/route.ts";
    const MIRROR_BYTES = Buffer.from(`// mirrored copy of src/route.ts\n${ROUTE_A.toString("utf8")}`, "utf8");
    const mirror = ground(MIRROR_BYTES, { sourceRef: MIRROR_REF, fragmentId: "tiny-backend-mirror" });
    if (mirror.status !== "grounded") throw new Error("mirror grounding failed");
    // Distinct provenance: its own grounding run, source, fragment and evidence span — not an invented occurrence.
    expect(mirror.fragment.fragment_digest).not.toBe(groundedA.fragment.fragment_digest);
    expect(mirror.startUtf8).not.toBe(groundedA.startUtf8);
    const tables = projectAssertionRows([...callsSupports(), groundedA.support, mirror.support],
      contextFor(ROUTE_A, groundedA.fragment.fragment_id, {
        sources: [{ source_ref: MIRROR_REF, raw_sha256: sha(MIRROR_BYTES), source_version: PATH.commit, bytes: MIRROR_BYTES }],
        fragments: [{ fragment_id: mirror.fragment.fragment_id, producer: PRODUCER, derivation_version: DERIVATION }],
      }));
    const backs = tables.assertions.filter((r) => r.predicate === "default_backend") as SlotAssertionRow[];
    expect(backs).toHaveLength(2);
    expect(new Set(backs.map((r) => r.fact_key)).size).toBe(1);
    expect(new Set(backs.map((r) => r.slot_key)).size).toBe(1);
    expect(new Set(backs.map((r) => r.assertion_id)).size).toBe(2);
    expect(new Set(backs.map((r) => r.fragment_id))).toEqual(new Set(["tiny-backend", "tiny-backend-mirror"]));
    expect(new Set(backs.map((r) => r.source_ref))).toEqual(new Set([ROUTE_REF, MIRROR_REF]));
    expect(new Set(backs.map((r) => r.evidence_version)).size).toBe(2);
    const evidenceOf = (row: Row) => tables.evidence.find((e) => e.evidence_id === row.evidence_version)!;
    expect(evidenceOf(backs[0]!)).toMatchObject({ source_ref: ROUTE_REF, slice_sha256: sha("blue") });
    expect(evidenceOf(backs[1]!)).toMatchObject({ source_ref: MIRROR_REF, source_sha256: sha(MIRROR_BYTES), slice_sha256: sha("blue") });
    const rows = tables.assertions as SlotAssertionRow[];
    const [first, second] = backs as SlotAssertionRow[];
    for (const [withdrawn, kept] of [[first, second], [second, first]] as const) {
      const projected = projectEdits(rows, PIN, { withdraw_assertion_ids: [withdrawn!.assertion_id] });
      expect(projected.eligible.map((r) => r.assertion_id)).toContain(kept!.assertion_id);
      expect(projected.eligible.filter((r) => r.predicate === "default_backend")).toEqual([kept]);
    }
    const emptied = projectEdits(rows, PIN, { withdraw_assertion_ids: backs.map((r) => r.assertion_id) });
    expect(emptied.eligible.filter((r) => r.predicate === "default_backend")).toEqual([]);
    expect(emptied.eligible.filter((r) => r.predicate === "calls")).toHaveLength(2);
  });

  it("two dispatcher slots are independent: replacing one leaves the other dispatcher untouched", () => {
    const dispatchA = slotRow("dispatch-blue", "route_dispatch", "route_blue");
    const dispatchB = slotRow("dispatch-green", "route_dispatch", "route_green");
    const otherA = slotRow("other-blue", "route_other", "route_blue");
    const call = {
      assertion_id: digestFor("engram-corpus/assertion/v1", ["entry-calls"]), fact_key: digestFor("engram-corpus/fact/v1", ["tiny", "entry_entry", "calls", ["entity", "route_dispatch"], []]),
      slot_key: null, scope_ref: "tiny", subject_id: "entry_entry", predicate: "calls", object_entity_id: "route_dispatch",
    } satisfies SlotAssertionRow;
    const projected = projectEdits([dispatchA, dispatchB, otherA, call], PIN, {
      replacements: [{ assertion_id: dispatchB.assertion_id, expected_predecessor_assertion_id: dispatchA.assertion_id,
        withdraw_assertion_ids: [dispatchA.assertion_id] }],
    });
    expect(projected.eligible.map((r) => r.assertion_id).sort()).toEqual(
      [dispatchB.assertion_id, otherA.assertion_id, call.assertion_id].sort());
  });

  it("refuses a slot row that does not carry the canonical slot of its own scope, subject and predicate", () => {
    const dispatchA = slotRow("dispatch-blue", "route_dispatch", "route_blue");
    const dispatchB = slotRow("dispatch-green", "route_dispatch", "route_green");
    const otherA = slotRow("other-blue", "route_other", "route_blue");
    const crossDispatcher = { ...otherA, slot_key: dispatchA.slot_key };
    expect(crossDispatcher.slot_key).toBe(dispatchA.slot_key);
    expect(crossDispatcher.subject_id).not.toBe(dispatchA.subject_id);
    refused(() => projectEdits([crossDispatcher], PIN), "slot-identity");
    refused(() => projectEdits([{ ...dispatchA, scope_ref: "wide" }], PIN), "slot-identity");
    refused(() => projectEdits([{ ...dispatchA, subject_id: "route_other", object_entity_id: "route_blue" }], PIN), "slot-identity");
    // M3 counter-example: another dispatcher's row reuses the predecessor's slot key and authorizes withdrawers.
    refused(() => projectEdits([dispatchA, dispatchB, crossDispatcher], PIN, { replacements: [{
      assertion_id: dispatchB.assertion_id, expected_predecessor_assertion_id: crossDispatcher.assertion_id,
      withdraw_assertion_ids: [crossDispatcher.assertion_id, dispatchA.assertion_id] }] }), "slot-identity");
    expect(projectEdits([dispatchA, dispatchB, otherA], PIN, { replacements: [{
      assertion_id: dispatchB.assertion_id, expected_predecessor_assertion_id: dispatchA.assertion_id,
      withdraw_assertion_ids: [dispatchA.assertion_id] }] }).eligible.map((r) => r.assertion_id).sort())
      .toEqual([dispatchB.assertion_id, otherA.assertion_id].sort());
  });

  it("refuses a malformed edit directive as a structured EditError before it edits anything", () => {
    const { a, b, backendA, backendB } = pairedTables();
    const rows = [...a.assertions, ...b.assertions] as SlotAssertionRow[];
    const replacement = { assertion_id: backendB.assertion_id, expected_predecessor_assertion_id: backendA.assertion_id,
      withdraw_assertion_ids: [backendA.assertion_id] };
    refused(() => projectEdits(rows, PIN, null as never), "bad-directive");
    refused(() => projectEdits(rows, PIN, { replacements: [null] } as never), "bad-directive");
    refused(() => projectEdits(rows, PIN, { replacements: [{}] } as never), "bad-directive");
    refused(() => projectEdits(rows, PIN, { replacements: [{ ...replacement, assertion_id: 7 }] } as never), "bad-directive");
    refused(() => projectEdits(rows, PIN, { replacements: [{ ...replacement, withdraw_assertion_ids: "x" }] } as never), "bad-directive");
    refused(() => projectEdits(rows, PIN, { replacements: [replacement], withdraw_assertion_ids: "x" } as never), "bad-directive");
    refused(() => projectEdits(rows, PIN, { replacements: [replacement], withdraw_assertion_ids: [null] } as never), "bad-directive");
    refused(() => projectEdits(rows, PIN, { replacements: Array(1) } as never), "bad-directive");
    refused(() => projectEdits(rows, PIN, { replacements: [replacement], withdraw_assertion_ids: Array(1) } as never), "bad-directive");
    expect(projectEdits(rows, PIN, { replacements: [replacement] }).applied_replacement_assertion_ids).toEqual([backendB.assertion_id]);
  });

  it("fails closed on a forged pin and on a slot carried by an additive predicate", () => {
    const { backendA } = pairedTables();
    const rows = [backendA] as SlotAssertionRow[];
    refused(() => projectEdits(rows, { ...PIN, templateDigestSha256: sha("forged pin") } as never), "bad-pin");
    refused(() => projectEdits([{ ...backendA, predicate: "calls" }] as SlotAssertionRow[], PIN), "slot-predicate");
    refused(() => projectEdits([{ ...backendA, slot_key: null }] as SlotAssertionRow[], PIN), "slot-predicate");
    expect(projectEdits(rows, PIN).eligible).toEqual(rows);
  });
});

// R3: the fixture producer's file name, the density of a directive list, and the hostile-input
// family — hidden or symbol members, accessors read twice, detached bytes, BOM, returned state.
describe("C01 r3 regressions (hostile inputs that must not pass validation)", () => {
  it("r3_source_ref_path grounds a provenance ref that TypeScript would normalize as a file name", () => {
    for (const ref of ["./route.ts", "a/b/../route.ts", "src/route.ts"]) {
      const result = ground(ROUTE_A, { sourceRef: ref });
      expect(result, ref).toMatchObject({ status: "grounded", subject: "dispatch", callee: "blue" });
      if (result.status !== "grounded") continue;
      expect(result.support.source_ref, ref).toBe(ref);
      expect(result.fragment.origin, ref).toBe(ref);
      expect(result.fragment.covered_ranges[0]?.sourceRef, ref).toBe(ref);
      expect(ROUTE_A.subarray(result.startUtf8, result.endUtf8).toString("utf8"), ref).toBe("blue");
    }
  });

  it("r3_density_extra_member refuses a length matched by an extra member instead of an index", () => {
    const { a, b, backendA, backendB } = pairedTables();
    const rows = [...a.assertions, ...b.assertions] as SlotAssertionRow[];
    const holey = (): unknown[] => Object.assign(Array(1), { extra: true });
    const replacement = { assertion_id: backendB.assertion_id, expected_predecessor_assertion_id: backendA.assertion_id,
      withdraw_assertion_ids: [backendA.assertion_id] };
    refused(() => projectEdits(rows, PIN, { replacements: holey() } as never), "bad-directive");
    refused(() => projectEdits(rows, PIN, { withdraw_assertion_ids: holey() } as never), "bad-directive");
    refused(() => projectEdits(rows, PIN, { replacements: [replacement], withdraw_assertion_ids: holey() } as never), "bad-directive");
    expect(projectEdits(rows, PIN, { replacements: [replacement] }).applied_replacement_assertion_ids).toEqual([backendB.assertion_id]);
  });

  it("r3_hidden_members refuses non-enumerable and symbol own members at every validation boundary", () => {
    const hidden = <T extends object>(value: T, key: PropertyKey): T =>
      Object.defineProperty(value, key, { value: true, enumerable: false, configurable: true });
    const extra = Symbol("extra");
    refused(() => validateBackendPin(hidden({ ...PIN }, "extra")), "bad-pin");
    refused(() => validateBackendPin(hidden({ ...PIN }, extra)), "bad-pin");
    const doc = JSON.parse(TEMPLATE_TEXT) as Record<string, unknown>;
    refused(() => validateBackendTemplate(hidden(structuredClone(doc), "extra")), "bad-template");
    refused(() => validateBackendTemplate(hidden(structuredClone(doc), extra)), "bad-template");
    const { a, b, backendA, backendB } = pairedTables();
    const rows = [...a.assertions, ...b.assertions] as SlotAssertionRow[];
    const replacement = { assertion_id: backendB.assertion_id, expected_predecessor_assertion_id: backendA.assertion_id,
      withdraw_assertion_ids: [backendA.assertion_id] };
    refused(() => projectEdits(rows, PIN, hidden({ replacements: [replacement] }, "extra")), "bad-directive");
    refused(() => projectEdits(rows, PIN, { replacements: [hidden({ ...replacement }, extra)] }), "bad-directive");
    refused(() => projectEdits([hidden({ ...backendA }, "extra")], PIN), "bad-row");
    refused(() => projectEdits([hidden({ ...backendA }, extra)], PIN), "bad-row");
    expect(projectEdits(rows, PIN, { replacements: [replacement] }).applied_replacement_assertion_ids).toEqual([backendB.assertion_id]);
  });

  it("r3_accessor_row reads each row member once and returns the members it validated", () => {
    const source = slotRow("dispatch-blue", "route_dispatch", "route_blue");
    let reads = 0;
    const hostile = {
      get assertion_id() { return source.assertion_id; }, get fact_key() { return source.fact_key; },
      get slot_key() { return source.slot_key; }, get scope_ref() { return "tiny"; },
      get predicate() { return "default_backend"; },
      get subject_id() { reads += 1; return reads === 1 ? "route_dispatch" : "route_other"; },
    };
    const projected = projectEdits([hostile as SlotAssertionRow], PIN);
    const [row] = projected.eligible as Row[];
    expect(row).not.toBe(hostile);
    expect(row?.["subject_id"]).toBe("route_dispatch");
    expect(row?.["subject_id"]).toBe("route_dispatch");
    expect(row?.["slot_key"]).toBe(slotKeyFor("default_backend", ["default_backend"], "tiny", row?.["subject_id"] as string, []));
  });

  it("r3_accessor_directive applies exactly the withdrawal list it validated", () => {
    const { a, b, backendA } = pairedTables();
    const rows = [...a.assertions, ...b.assertions] as SlotAssertionRow[];
    let reads = 0;
    const directive = { get withdraw_assertion_ids() { reads += 1; return reads === 1 ? [backendA.assertion_id] : []; } };
    const projected = projectEdits(rows, PIN, directive as never);
    expect(projected.withdrawn_assertion_ids).toEqual([backendA.assertion_id]);
    expect(projected.eligible.map((r) => r.assertion_id)).not.toContain(backendA.assertion_id);
  });

  it("r3_source_ref_snapshot reads the producer input once, so provenance cannot split", () => {
    let reads = 0;
    const input = {
      sourceBytes: ROUTE_A, fragmentId: "tiny-backend", bindings: BINDINGS, template: TEMPLATE_TEXT, pins: PINS,
      get sourceRef() { reads += 1; return reads % 2 === 1 ? ROUTE_REF : "tiny:src/other.ts"; },
    };
    const result = groundBackend(input);
    expect(result.status).toBe("grounded");
    if (result.status !== "grounded") return;
    expect(result.support.source_ref).toBe(result.fragment.origin);
    expect(result.fragment.covered_ranges[0]?.sourceRef).toBe(result.fragment.origin);
    expect(result.support.evidence[0]?.source_ref).toBe(result.fragment.origin);
    expect(result.fragment.origin).toBe(ROUTE_REF);
  });

  it("r3_detached_bytes withholds a source view whose backing buffer was detached", () => {
    const owned = Buffer.alloc(ROUTE_A.length);
    ROUTE_A.copy(owned);
    structuredClone(owned.buffer, { transfer: [owned.buffer] });
    expect(owned.byteLength).toBe(0);
    expect(ground(owned)).toMatchObject({ status: "withheld", reason: "invalid-source" });
    const shared = new SharedArrayBuffer(ROUTE_A.length);
    new Uint8Array(shared).set(ROUTE_A);
    expect(ground(Buffer.from(shared))).toMatchObject({ status: "grounded", subject: "dispatch", callee: "blue" });
  });

  it("r3_bom keeps the BOM so UTF-16 offsets still map onto the permitted bytes", () => {
    const withBom = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), ROUTE_A]);
    const result = ground(withBom);
    expect(result).toMatchObject({ status: "grounded", subject: "dispatch", callee: "blue" });
    if (result.status !== "grounded") return;
    const at = ROUTE_A.indexOf("return blue();") + "return ".length;
    expect(result.startUtf8).toBe(at + 3);
    expect(result.endUtf8).toBe(at + 7);
    expect(withBom.subarray(result.startUtf8, result.endUtf8).toString("utf8")).toBe("blue");
    expect(result.sliceSha256).toBe(sha("blue"));
    expect(result.fragment.input_digest).toBe(sha(withBom));
  });

  it("r3_returned_copies hands back rows that share no state with the caller's rows", () => {
    const row = { ...slotRow("dispatch-blue", "route_dispatch", "route_blue"), origin_refs: [{ kind: "fragment", id: "tiny-backend" }] };
    const rows = [row] as SlotAssertionRow[];
    const projected = projectEdits(rows, PIN);
    const [copy] = projected.eligible as (typeof row)[];
    expect(copy).not.toBe(row);
    expect(copy?.origin_refs).not.toBe(row.origin_refs);
    expect(copy?.origin_refs[0]).not.toBe(row.origin_refs[0]);
    copy!.subject_id = "tampered";
    copy!.origin_refs[0]!.id = "tampered";
    expect(row.subject_id).toBe("route_dispatch");
    expect(row.origin_refs).toEqual([{ kind: "fragment", id: "tiny-backend" }]);
    row.origin_refs.push({ kind: "fragment", id: "later" });
    expect(copy?.origin_refs).toEqual([{ kind: "fragment", id: "tampered" }]);
    expect(projectEdits(rows, PIN).eligible[0]).not.toBe(projected.eligible[0]);
  });

  it("r3_closed_results refuses malformed containers as EditError instead of throwing", () => {
    const { backendA } = pairedTables();
    refused(() => projectEdits(null as never, PIN), "bad-row");
    refused(() => projectEdits({ length: 0 } as never, PIN), "bad-row");
    const cyclic = { ...backendA } as Row;
    cyclic["self"] = cyclic;
    refused(() => projectEdits([cyclic] as SlotAssertionRow[], PIN), "bad-row");
    const sparse: SlotAssertionRow[] = [backendA];
    sparse.length = 2;
    refused(() => projectEdits(sparse, PIN), "bad-row");
    expect(projectEdits([backendA] as SlotAssertionRow[], PIN).eligible).toEqual([backendA]);
    expect(groundBackend(null as never)).toMatchObject({ status: "withheld" });
  });
});


