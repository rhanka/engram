import { expect, it } from "vitest";
import { LinkedRefusal } from "../../src/retrieval/linked/refusal.js";
import { inspectEvidence, parseReviewInputs, realizationCoverage, type ReviewRows } from "../../src/togaf/evidence.js";
import { annotationFor, confidenceFor } from "../../src/togaf/annotations.js";
import { evidence, rows } from "../fixtures/togaf/reviews.json";
import { docC, pinC, goldenC } from "../fixtures/status-confidence/F-formula.json";

const group = evidence.relations[0]!, [first, second] = group.observations;
const inspect = (file: unknown = evidence, raw: ReviewRows = rows) => inspectEvidence(file, raw, 7);
const single = (obs: unknown[], legacy = false) => inspect({ ...evidence, relations: [{ ...group, observations: obs }] },
  { ...rows, links: [{ ...rows.links[0]!, legacy }] });
function invalid(run: () => unknown) {
  try { run(); } catch (err) {
    expect(err).toBeInstanceOf(LinkedRefusal);
    expect(err).toMatchObject({ code: "invalid_input", diagnostics: [
      { code: "togaf-evidence-invalid", severity: "error", path: "review", subjectRef: "snapshot" }] });
    return;
  }
  expect.fail("expected an evidence refusal");
}
it("unions observations by effective directed triple and preserves repeated reviews and disputes", () => {
  const repeated = { ...group, observations: [first, second, first] };
  const file = { ...evidence, relations: [repeated, ...evidence.relations.slice(1)] };
  const { links, nodes, graph_format } = inspect(file);
  const duplicate = inspect(file, { ...rows, links: [...rows.links, rows.links[0]!] });
  expect(duplicate.links[0]!.reviews.map(r => r.id)).toEqual(["r/%", "r2", "r/%"]);
  expect(graph_format).toBe("engram-graph/2");
  expect(nodes.map(n => n.id)).toEqual(["s1", "a1"]);
  expect(links.map(l => [l.source, l.target, l.relation, l.active])).toEqual([
    ["s1", "a1", "realizes", true], ["s1", "a1", "other", false], ["a1", "s1", "guides", true]]);
  expect(links[0]).toMatchObject({ proposed: true, disputed: true, confirmed: false, confidence: "EXTRACTED", confidence_score: 0.62,
    reviews: [{ id: "r/%", observations: [first, second, first] }, { id: "r2", observations: [{ status: "rejected" }] }] });
  expect(links[0]!.evidence_observations).toHaveLength(3);
  expect(links[0]!.reviews[0]!.observations[0]).toEqual({ source_file: "inventory", citationId: "item",
    evidence_refs: ["e1"], status: "validated", confidence: "EXTRACTED", confidence_score: 0 });
  expect(links[0]!.evidence_observations).toContainEqual(expect.objectContaining({ citations: [{ source_file: "inventory", citationId: "item" }] }));
  expect(links[1]).toMatchObject({ confidence: undefined, confidence_score: undefined });
  expect(links[2]).toMatchObject({ confidence: "AMBIGUOUS", confidence_score: 1, confirmed: true });
  expect(realizationCoverage(links, "a1", true)).toBe("unknown");
  expect(realizationCoverage(links, "s1", true)).toBe("uncovered");
});
it("preserves zero, proposals, incomplete legacy evidence and inactive history without inventing coverage", () => {
  expect(single([{ ...first, confidence_score: undefined }]).links[0]!.confidence_score).toBeUndefined();
  expect(single([first]).links[0]).toMatchObject({ confidence_score: 0, confirmed: true, disputed: false, proposed: false });
  expect(single([second]).links[0]).toMatchObject({ active: true, confirmed: false, proposed: true });
  for (const status of ["validated", "reference"]) {
    const { links } = single([{ ...first, status }, { ...second, status: "superseded" }]);
    expect(realizationCoverage(links, "a1", false)).toBe("partial");
    expect(realizationCoverage(links, "other", true)).toBe("uncovered");
    for (const key of ["source_file", "citationId", "evidence_refs"])
      expect(single([{ ...first, status, [key]: undefined }], true).links[0]).toMatchObject({ active: true, confirmed: false });
  }
  for (const status of ["rejected", "superseded"]) {
    const { links } = single([{ ...first, status }]);
    expect(links[0]).toMatchObject({ active: false, confirmed: false, disputed: false });
    expect(realizationCoverage(links, "a1", false)).toBe("unknown");
  }
});
it("keys unbound triples independently of source row order and retains unknowns", () => {
  const link = { src: "x", dst: "y", relation: "guides", legacy: true };
  const reversed = { ...link, src: "y", dst: "x" };
  for (const links of [[link, reversed], [reversed, link]]) {
    const result = inspect({ ...evidence, relations: [] }, { ...rows, links });
    expect(result.links.map(l => l.reviews[0]!.id).sort()).toEqual(['private:["x","y","guides"]', 'private:["y","x","guides"]']);
  }
});
it("invalid observation checks new fields individually and all supplied values on legacy rows", () => {
  for (const field of ["source_file", "citationId", "evidence_refs", "status", "confidence"])
    invalid(() => single([{ ...first, [field]: undefined }]));
  for (const patch of [{ citationId: "line" }, { source_file: "notes" }, { citationId: "other" }, { status: "active" }, { confidence: "high" },
    { source_file: "" }, { citationId: "" }, { status: null }, { confidence: null }, { extra: 1 },
    ...[[], ["e1","unknown"], null, "e1", [1]].map(evidence_refs => ({ evidence_refs })),
    ...[-1, 1.01, NaN, Infinity, -Infinity, null, "0"].map(confidence_score => ({ confidence_score }))])
    invalid(() => single([first, { ...first, ...patch }], true));
  for (const partial of [{ source_file: "unknown" }, { citationId: "unknown" }]) invalid(() => single([partial], true));
  invalid(() => single([{ ...first, evidence_refs: [] }], true));
  invalid(() => single([null], true));
  expect(single([{}], true).links[0]).toMatchObject({ active: false, confidence_score: undefined });
});
it("checks record shape before matching subjects and authorizations", () => {
  for (const patch of [{ source_file: 1 }, { citationId: 1 }, { evidence_refs: [1] }])
    invalid(() => parseReviewInputs({ ...evidence, nodes: [{ id: "s1", observations: [patch] }] }, rows));
  invalid(() => parseReviewInputs({ ...evidence, relations: [{ ...group, id: "" }] }, rows));
  for (const id of ["", undefined, 3]) invalid(() => parseReviewInputs(evidence, { nodes: [{ id }], links: [] }));
  invalid(() => parseReviewInputs(evidence, { nodes: [{ id: "a", legacy: "false" }], links: [] }));
  invalid(() => parseReviewInputs(evidence, { nodes: [], links: [{ ...rows.links[0]!, id: "" }] }));
});
it("rejects malformed lists, missing or ambiguous groups, invalid node evidence and invalid row IDs", () => {
  for (const bad of [null, { ...evidence, bad: 1 }, { ...evidence, evidenceIds: "e1" },
    { ...evidence, citations: [...evidence.citations, { ...evidence.citations[0], extra: 1 }] },
    { ...evidence, nodes: [{ ...evidence.nodes[0], extra: true }] }]) invalid(() => inspect(bad));
  for (const bad of [{ ...rows, other: true }, { ...rows, links: [...rows.links, { ...rows.links[2], extra: 1 }] },
    { ...rows, nodes: [{ id: "s1", extra: true }] }, { ...rows, links: [...rows.links, { ...rows.links[2], dst: "different" }] }])
    invalid(() => inspect(evidence, bad as ReviewRows));
  const node = evidence.nodes[0]!, citation = evidence.citations[0]!;
  for (const patch of [{ nodes: [] }, { nodes: {} }, { nodes: [node, node] }, { nodes: [{ ...node, id: "" }] },
    { relations: [...evidence.relations, { id: "foreign", observations: [{}] }] }, { evidenceIds: ["e1","e2",""] },
    { citations: [...evidence.citations, { ...citation, source_file: "" }] }, { extra: true },
    { citations: [...evidence.citations, { ...citation, citationId: "" }] }]) invalid(() => inspect({ ...evidence, ...patch }));
  for (const observations of [[], 1, [{}], [{ ...first, evidence_refs: ["bad"] }]])
    invalid(() => inspect({ ...evidence, nodes: [{ ...node, observations }] }));
  for (const patch of [{ id: "" }, { src: "" }, { dst: "" }, { _src: "" }, { _tgt: "" }, { relation: "" }, { legacy: 1 }])
    invalid(() => inspect(evidence, { ...rows, links: [...rows.links.slice(0, 2), { ...rows.links[2], ...patch } as never, rows.links[3]!] }));
  invalid(() => inspect(evidence, { ...rows, nodes: [...rows.nodes, { id: "", legacy: true }] }));
});
it("resolves encoded revisioned annotation origins and keeps occurrences separate", () => {
  const { links, nodes } = inspect(), origin = { revision: 7, subjectKey: "relation/r%2F%25" };
  expect(links[0]!.reviews[0]!.axes).toMatchObject({ reality: { origin, value: { value: "existing", basis: "observed" } },
    validation: { origin, value: { value: "checked" } }, fidelity: { origin, value: { value: "read" } } });
  expect(nodes[0]!.axes.validation).toMatchObject({ origin: "missing", value: { value: "unknown" } });
  invalid(() => annotationFor("relation", "", 7));
  invalid(() => inspectEvidence({ ...evidence, relations: [] }, { nodes: rows.nodes, links: [] }, 0));
  for (const patch of [{ subject_id: "r2" }, { revision: 6 }, { subject_type: "entity" }, { format: "other" },
    { axes: { fidelity: "invalid" } }, { subject_type: "occurrence", occurrence: { parent: "view/a", kind: "relation", id: "r/%" } }]) {
    const file = structuredClone(evidence);
    Object.assign(file.relations[0]!.annotation!, patch);
    invalid(() => inspect(file));
  }
});
it("only displays formula confidence with verified pin and components", () => {
  const formula = { ...docC, expression: "C", format: "engram.confidence-formula/v1" } as const;
  expect(confidenceFor(formula, goldenC.values, pinC)).toEqual({ score: 61.666666666666664, components: goldenC.components });
  expect(confidenceFor(formula, goldenC.values, { ...pinC, version: "0" })).toBeUndefined();
  expect(confidenceFor(formula, {}, pinC)).toBeUndefined();
});
