import { expect, it } from "vitest";
import { diagnostic, fails, gap, run, sample } from "../fixtures/togaf/states.js";
import states from "../fixtures/togaf/states.json";

const invalid = diagnostic("togaf-gap-invalid");
function continuing() {
  const d = sample();
  d.nodes[6]!.lineageId = "L2";
  d.nodes[6]!.implementationRef = "module-17";
  d.edges.splice(7, 2);
  gap(d, { kind: "remove", afterSbbId: null });
  return d;
}
const change = { kind: "change", beforeSbbId: null, beforeAbbId: "a0", afterSbbId: null, afterAbbId: "a1" };
it.each(states.invalid)("refuses wrong states and invalid kind shapes %j", patch => {
  const d = sample();
  gap(d, patch);
  fails(run(d), invalid);
});
it("ignores labels, state-local IDs, membership, gap links and review-only changes", () => {
  const d = continuing();
  d.nodes[5]!.label = "Renamed";
  const rows = run(d).ledger!.rows;
  expect(rows.map(r => r.outcome)).toEqual(["retained", "retained", "add"]);
  expect(rows[0]).toMatchObject({ reasons: [], before: { id: "a0", coverage: "partial", realizations: [
    { confirmed: true, reviews: [{ id: "r6", observations: [{ status: "validated", confidence: "EXTRACTED",
      confidence_score: 0.97, evidence_refs: ["e2"] }] }] }] },
    after: { id: "a1", coverage: "unknown", realizations: [
      { proposed: true, confirmed: false, reviews: [{ id: "r7", observations: [{ status: "candidate",
        confidence: "INFERRED", confidence_score: 0.62, evidence_refs: ["e2"] }] }] }] } });
  expect(rows[1]?.after?.realizations[0]?.source).toBe("s1");
  gap(d, change);
  fails(run(d), invalid);
  gap(d, { kind: "change", beforeAbbId: null, beforeSbbId: "s0" });
  d.nodes[3]!.lineageId = "L1";
  fails(run(d), invalid);
});
it.each([{ contract: "New behavior" }, { level: "industry" }, { kind: "ApplicationService" },
  { kind: "BusinessService", layer: "business" }, { implementationRef: "module-19" }])
  ("counts material fields %j even with partial inventories", patch => {
    const d = continuing(), solution = "implementationRef" in patch;
    gap(d, solution ? { kind: "change", afterSbbId: "s1" } : change);
    Object.assign(d.nodes[solution ? 6 : 5]!, patch);
    const result = run(d, { baselineComplete: false });
    expect(result.ledger?.rows[solution ? 1 : 0]).toMatchObject({ outcome: "change", reasons: Object.keys(patch) });
  });
it("compares active sets by counterpart lineage, excluding inactive additions", () => {
  const d = continuing();
  gap(d, change);
  d.edges.push({ ...d.edges[0]!, id: "new", source: "a1", relation: "guides", target: "s1", status: "rejected" });
  fails(run(d), invalid);
  d.nodes[6]!.lineageId = "other";
  expect(run(d).ledger?.rows[0]).toMatchObject({ outcome: "change", reasons: ["links"] });
  d.nodes[6]!.lineageId = "L2";
  d.edges.at(-1)!.status = "candidate";
  expect(run(d).ledger?.rows[0]?.outcome).toBe("change");
});
it("distinguishes incoming and outgoing specializations with the same counterpart lineage", () => {
  const d = continuing();
  d.nodes.push({ ...d.nodes[2]!, id: "peer", lineageId: "L3" });
  d.nodes[4]!.level = "common-systems";
  d.edges.push({ ...d.edges[0]!, id: "p", source: "peer" },
    { ...d.edges[0]!, id: "x", source: "peer", relation: "specializesAbb", target: "a0" },
    { ...d.edges[0]!, id: "y", source: "a1", relation: "specializesAbb", target: "aF" });
  expect(run(d).ledger?.rows[0]?.reasons).toEqual(["links"]);
});
it("matches context by ID and detects a loss even when the target set is empty", () => {
  const d = continuing();
  for (const id of ["x", "y"]) d.nodes.push({ ...d.nodes[0]!, node_type: "Capability", id });
  d.edges.push({ ...d.edges[0]!, id: "x0", relation: "supports", target: "x" },
    { ...d.edges[0]!, id: "y1", source: "a1", relation: "supports", target: "y" });
  expect(run(d).ledger?.rows[0]?.reasons).toEqual(["links"]);
  d.edges.at(-1)!.target = "x";
  expect(run(d).ledger?.rows[0]?.outcome).toBe("retained");
  d.edges.pop();
  expect(run(d).ledger?.rows[0]?.reasons).toEqual(["links"]);
});
function unmatched() {
  const d = continuing();
  d.nodes[6]!.lineageId = "L1"; // same lineage as an ABB
  return d;
}
it("suggests unmatched blocks only by class and lineage and keeps authored gaps separate", () => {
  const ledger = run(unmatched()).ledger!;
  expect(ledger.rows.map(r => r.outcome)).toEqual(["change", "remove", "add", "add"]);
  expect(ledger.suggestions).toEqual([{ kind: "change", beforeId: "a0", afterId: "a1" },
    { kind: "remove", beforeId: "s0", afterId: null }, { kind: "add", beforeId: null, afterId: "aF" },
    { kind: "add", beforeId: null, afterId: "s1" }]);
  expect(ledger.rows[2]?.after?.coverage).toBe("uncovered");
  expect(run(sample(), { baselineId: "T", targetId: "B" }).ledger?.authored).toEqual([]);
});
it.each([{ baselineComplete: false }, { targetComplete: false }, { identityResolved: false }])
  ("never suggests removals, additions or link changes with %j", query => {
    const ledger = run(unmatched(), query).ledger!;
    expect(ledger.suggestions).toEqual([]);
    expect(ledger.rows.map(r => r.outcome)).toEqual(Array(query.identityResolved === false ? 5 : 4).fill("unknown"));
    if (query.targetComplete === false) expect(ledger.rows[2]?.after?.coverage).toBe("unknown");
  });
it("counts only confirmed, evidenced realizations without a current rejection", () => {
  const d = sample(), edge = d.edges[6]!;
  edge.status = "reference";
  const after = () => run(d).ledger!.rows[0]!.after!;
  expect(after().coverage).toBe("partial");
  edge.legacy = true;
  delete edge.evidence_refs;
  expect(after().coverage).toBe("unknown");
  edge.evidence_refs = ["e2"];
  d.edges.push({ ...edge, id: "deny", status: "rejected" });
  expect(after()).toMatchObject({ coverage: "unknown", realizations: [{ disputed: true, confirmed: false }] });
});
it("never advertises complete coverage or removal for a partial extraction", () => {
  const d = unmatched();
  d.edges[5]!.status = "rejected";
  d.provenance = { partial: true, source_owner: "fixture", source_id: "states", observed_at: "now",
    source_hash: "hash", adapter_version: "1" };
  const ledger = run(d).ledger!;
  expect(ledger.suggestions).toEqual([]);
  expect(ledger.rows[0]).toMatchObject({ before: { coverage: "unknown" }, reasons: ["incomplete inventory"] });
  expect(ledger.rows[2]).toMatchObject({ after: { coverage: "unknown" }, reasons: ["incomplete inventory"] });
});
it("keeps incomplete, unresolved and replaced rows distinguishable", () => {
  expect(run(unmatched(), { identityResolved: false }).ledger?.rows[0]?.reasons).toEqual(["unresolved identity"]);
  expect(run(sample()).ledger?.rows[1]).toMatchObject({ outcome: "replace", reasons: ["authored replacement"] });
  expect(run(unmatched()).ledger?.rows[1]?.reasons).toEqual(["unmatched lineage"]);
});
it("does not use malformed incident links as proof of a change", () => {
  const d = continuing();
  gap(d, change);
  d.edges.push({ ...d.edges[0]!, id: "dangling", relation: "supports", target: "missing" });
  fails(run(d), diagnostic("togaf-ref-invalid", d.edges.length - 1, "edges"));
});
it("counts a confirmed triple once, keeping candidates and disputed triples out", () => {
  const d = sample();
  d.edges.push({ ...d.edges[5]!, id: "second" });
  const first = run(d).ledger!.rows[0]!;
  expect(first.before?.confirmedRealizations).toBe(1);
  expect(first.after?.confirmedRealizations).toBe(0);
  d.edges[5]!.status = "rejected";
  expect(run(d).ledger!.rows[0]?.before?.confirmedRealizations).toBe(0);
});
