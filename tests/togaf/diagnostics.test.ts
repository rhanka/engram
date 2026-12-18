import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { normalizeOntologyProfile, parseOntologyProfile } from "../../src/ontology-profile.js";
import { LinkedRefusal } from "../../src/retrieval/linked/refusal.js";
import { createTogafValidator } from "../../src/togaf/rows.js";
import { diagnose, type Diagnostic } from "../../src/togaf/diagnostics.js";
import type { Extraction } from "../../src/types.js";

const read = (file: string) => readFileSync("profiles/togaf/0.1.0/" + file, "utf8");
const profile = normalizeOntologyProfile(parseOntologyProfile(read("profile.yaml")));
const validate = createTogafValidator({ profile, semantics: JSON.parse(read("semantics.json")) });
const sample = () => JSON.parse(readFileSync("tests/fixtures/togaf/blocks.json", "utf8")) as Extraction;
const ok = { ok: true, diagnostics: [] };
const warning = (i: number) => ({
  severity: "warning", code: "togaf-realization-missing", path: "nodes", subjectRef: "nodes[" + i + "]",
} as const);
const error = (path: string, i: number, code: Diagnostic["code"]): Diagnostic =>
  ({ severity: "error", code, path, subjectRef: path + "[" + i + "]" });
function fails(result: ReturnType<typeof diagnose>, ...diagnostics: Diagnostic[]) {
  expect(result.refusal).toBeInstanceOf(LinkedRefusal);
  expect(result.refusal).toMatchObject({ code: "invalid_input", diagnostics });
  expect(result.report).toStrictEqual({ ok: false, diagnostics });
}

const shape = (path: string) => ({ severity: "error", code: "togaf-shape-invalid", path, subjectRef: path } as const);
it.each([
  [null, [shape("data")]],
  [{ nodes: null }, [shape("edges"), shape("nodes")]],
  [{ edges: undefined }, [shape("edges"), shape("nodes")]],
  [{ nodes: null, edges: [] }, [shape("nodes")]],
  [{ nodes: [], edges: undefined }, [shape("edges")]],
] as const)("refuses malformed extraction containers %j", (data, diagnostics) => {
  const result = validate(data as never);
  fails(result, ...diagnostics);
  expect(result.native.valid).toBe(false);
});
it("refuses a non-array bindings container", () => {
  fails(validate(sample(), null as never), shape("bindings"));
});
it("identifies a null binding by position", () => {
  fails(validate(sample(), [null as never]), error("bindings", 0, "togaf-shape-invalid"));
});

it("warns only on the isolated baseline, and a candidate clears only its own plateau", () => {
  const d = sample();
  expect(validate(d).native).toMatchObject({ valid: true, issues: [] });
  expect(validate(d).report).toStrictEqual(ok);
  d.edges[5]!.status = "rejected";
  expect(validate(d)).toMatchObject({ report: { ok: true, diagnostics: [warning(3)] }, refusal: undefined });
  d.edges[6]!.status = "superseded";
  expect(validate(d).report).toStrictEqual({ ok: true, diagnostics: [warning(3), warning(6)] });
  d.edges.push({ ...d.edges[5]!, id: "candidate", status: "candidate" });
  expect(validate(d).report).toStrictEqual({ ok: true, diagnostics: [warning(6)] });
  d.edges[6]!.status = "reference";
  expect(validate(d).report).toStrictEqual(ok);
});
it("uses effective legacy ends, keeps native details private and leaves unknown status inactive", () => {
  const d = sample();
  Object.assign(d.edges[5]!, { legacy: true, source: "a0", target: "s0", _src: "s0", _tgt: "a0" });
  expect(validate(d).report).toStrictEqual(ok);
  delete d.edges[5]!.status;
  expect(validate(d).report).toStrictEqual({ ok: true, diagnostics: [warning(3)] });
});
it("validates raw observations before union and reports the first active representative of a cycle", () => {
  const d = sample();
  d.edges.push({ ...d.edges[8]!, target: "a1" }, { ...d.edges[8]!, target: "a1" });
  d.edges.push({ ...d.edges[5]!, status: "rejected", target: "absent" });
  const result = validate(d);
  expect(result.native.issues[0]?.code).toBe("base_schema");
  fails(result, error("edges", 16, "togaf-ref-invalid"), error("edges", 14, "togaf-specialization-cycle"));
});
it("rejects ambiguous endpoints before class checks and retains independent failures", () => {
  const d = sample();
  d.nodes.push({ ...d.nodes[0]!, id: "a0" });
  d.edges[7]!.source = "a0";
  fails(validate(d), ...[0, 5, 7].map(i => error("edges", i, "togaf-ref-invalid")),
    error("nodes", 9, "togaf-identity-invalid"), warning(3));
});
it("checks nullable references, missing nullable fields, active sets and explicit nulls", () => {
  const d = sample();
  d.edges.push({ ...d.edges[11]!, relation: "beforeAbb", target: "a0" });
  fails(validate(d), error("nodes", 7, "togaf-ref-invalid"));
  d.edges.at(-1)!.status = "superseded";
  expect(validate(d).report).toStrictEqual(ok);
  delete d.nodes[7]!.beforeAbbId;
  fails(validate(d), error("nodes", 7, "togaf-shape-invalid"));
});
it("prioritizes reference over placement, and placement over inversion", () => {
  const d = sample();
  d.nodes[4]!.layer = "data";
  d.edges[2]!.target = "B";
  d.edges[7]!.source = "a0";
  d.nodes[2]!.level = "foundation";
  fails(validate(d), error("edges", 7, "togaf-placement-invalid"), error("nodes", 4, "togaf-ref-invalid"));
});
it("discards dependent cycles through a misplaced block", () => {
  const d = sample();
  d.nodes[4]!.layer = "business";
  d.edges[8]!.source = "aF";
  fails(validate(d), error("nodes", 4, "togaf-placement-invalid"));
});
it("handles malformed raw rows before dereferencing them or indexing their lineages", () => {
  const d = sample();
  d.nodes.push(null as never);
  d.edges.push(null as never);
  Object.assign(d.nodes[4]!, { contract: null, lineageId: "L1" });
  fails(validate(d), error("edges", 14, "togaf-shape-invalid"), error("nodes", 4, "togaf-shape-invalid"),
    error("nodes", 9, "togaf-shape-invalid"));
});
it("checks populated FK resolution even with an identical active target", () => {
  const d = sample();
  d.nodes[7]!.beforeSbbId = d.edges[11]!.target = "gone";
  fails(validate(d), error("edges", 11, "togaf-ref-invalid"), error("nodes", 7, "togaf-ref-invalid"));
});
it("skips a dependent warning and inversion when their inputs fail earlier checks", () => {
  const d = sample();
  d.nodes[5]!.contract = null;
  d.nodes[6]!.level = "organization-specific";
  d.edges[8]!.target = "a1";
  fails(validate(d), error("nodes", 5, "togaf-shape-invalid"));
  d.edges[6]!.status = "rejected";
  d.edges[8]!.source = "s1";
  fails(validate(d), error("nodes", 5, "togaf-shape-invalid"), warning(6));
});
it("merges per subject in §4 order, sorting by path, order, then safe reference", () => {
  const shape = error("nodes", 8, "togaf-shape-invalid"), edge = error("edges", 3, "togaf-ends-invalid");
  const side = error("nodes", 7, "togaf-gap-endpoints-invalid");
  const a = error("nodes", 1, "togaf-shape-invalid");
  fails(diagnose([warning(8), error("nodes", 7, "togaf-ref-invalid"), shape, a, edge, side, warning(1)]), edge, a, shape, side);
  const pack = error("pack", 0, "togaf-pack-invalid");
  fails(diagnose([shape, pack, edge]), pack);
});
it("warns on each guiding link in the shipped pack, independently of coverage and other errors", () => {
  const d = sample();
  d.nodes[5]!.level = "organization-specific";
  const guide = { severity: "warning", code: "togaf-guidance-cross-level", path: "edges", subjectRef: "edges[7]" } as const;
  expect(validate(d)).toMatchObject({ report: { ok: true, diagnostics: [guide] }, refusal: undefined });
  d.edges[6]!.status = "rejected";
  d.edges.push({ ...d.edges[7]!, id: "another" });
  const second = { ...guide, subjectRef: "edges[14]" };
  expect(validate(d).report).toStrictEqual({ ok: true, diagnostics: [second, guide, warning(6)] });
  d.edges[14]!.source = "aF";
  fails(validate(d), error("edges", 14, "togaf-level-inversion"), guide, warning(6));
  d.edges[7]!.source = "a0";
  d.nodes[2]!.level = "industry";
  fails(validate(d), error("edges", 7, "togaf-placement-invalid"), error("edges", 14, "togaf-level-inversion"), warning(6));
});
