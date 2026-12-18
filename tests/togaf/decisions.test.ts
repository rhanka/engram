import { expect, it } from "vitest";
import { LinkedRefusal } from "../../src/retrieval/linked/refusal.js";
import { comparator, diagnostic, fails, gap, run, sample, snapshot } from "../fixtures/togaf/states.js";
import { decisions } from "../fixtures/togaf/reviews.json";
import states from "../fixtures/togaf/states.json";
const approval = decisions[0]!, deny = { ...approval, verdict: "deny" };
const invalid = diagnostic("togaf-gap-invalid");
it("refuses a null comparison snapshot", () => {
  fails(comparator()(null as never, states.query),
    { severity: "error", code: "togaf-shape-invalid", path: "data", subjectRef: "data" });
});
it("refuses a null comparison query", () => {
  fails(comparator()(snapshot(sample()), null as never),
    { severity: "error", code: "togaf-shape-invalid", path: "comparison", subjectRef: "comparison" });
});
it("accepts the example, repeated approval and superseded denial without suggesting replaced ends", () => {
  for (const records of [[approval], [approval, approval], [approval, { ...deny, status: "superseded" }]]) {
    const result = run(sample(), {}, records);
    expect(result.report).toEqual({ ok: true, diagnostics: [] });
    expect(result.ledger?.authored).toEqual([{ id: "g1", kind: "replace", beforeId: "s0", afterId: "s1",
      rationale: "Support key lookup during index refresh.", workPackageIds: ["w1"] }]);
    expect(result.ledger?.suggestions).toEqual([
      { kind: "change", beforeId: "a0", afterId: "a1" }, { kind: "add", beforeId: null, afterId: "aF" },
    ]);
  }
});
it("refuses an unapproved replacement, reversed keys and conflicting review", () => {
  for (const records of [[], [deny], [{ ...approval, status: "superseded" }], [{ ...approval, kind: "change" }],
    [{ ...approval, beforeId: "s1", afterId: "s0" }], [{ ...approval, baselineId: "T", targetId: "B" }],
    [approval, deny], [approval, { ...approval, kind: "add" }]])
    fails(run(sample(), {}, records), invalid);
});
it("checks conflicts on an addition at the exact null key before kind filtering", () => {
  const d = sample(), add = { ...approval, kind: "add", beforeId: null };
  gap(d, { kind: "add", beforeSbbId: null });
  for (const other of [{ verdict: "deny" }, { kind: "replace" }])
    fails(run(d, {}, [add, { ...add, ...other }]), invalid);
  for (const records of [[{ ...add, verdict: "deny" }], [approval, deny], [add, { ...deny, beforeId: "null" }]])
    expect(run(d, {}, records).report.ok).toBe(true);
});
it("requires both replacement ends even under exact approval", () => {
  for (const field of ["before", "after"]) {
    const d = sample();
    gap(d, { [field + "SbbId"]: null });
    fails(run(d, {}, [{ ...approval, [field + "Id"]: null }]), invalid);
  }
});
it("requires different lineages within the same class even under exact approval", () => {
  const d = sample();
  d.nodes[6]!.lineageId = "L2";
  fails(run(d), invalid);
  gap(d, { afterSbbId: null, afterAbbId: "a1" });
  fails(run(d, {}, [{ ...approval, afterId: "a1" }]), invalid);
});
it("uses the frozen evidence for active work, realization coverage and validation", () => {
  const d = sample();
  d.edges[13]!.status = "superseded";
  const input = snapshot(d);
  d.edges[13]!.status = "validated";
  d.edges[6]!.status = "rejected";
  d.edges[11]!.status = "rejected";
  const result = comparator()(input, states.query);
  expect(result.report).toEqual({ ok: true, diagnostics: [] });
  expect(result.ledger?.authored[0]?.workPackageIds).toEqual([]);
  expect(result.ledger?.rows[0]?.after?.coverage).toBe("unknown");
});
it("applies the bundle policy once, keeping advisory guidance and refusing strict inversion", () => {
  const d = sample(), policy = { guidancePolicy: "same-level-only" };
  d.nodes[5]!.level = "industry";
  const strict = comparator(policy);
  policy.guidancePolicy = "prefer-same-level";
  fails(strict(snapshot(d), states.query), diagnostic("togaf-level-inversion", 7, "edges"));
  expect(run(d).report).toEqual({ ok: true, diagnostics: [
    { severity: "warning", code: "togaf-guidance-cross-level", path: "edges", subjectRef: "edges[7]" }] });
});
it("binds the review before comparing and preserves its refusal on pin mismatch", () => {
  const input = snapshot(sample());
  input.header.evidenceDigest = "invalid";
  fails(comparator()(input, states.query), { path: "review", subjectRef: "snapshot", severity: "error",
    code: "togaf-evidence-invalid" });
});
it("isolates work by gap and comparison direction", () => {
  const d = sample();
  d.nodes.push({ ...d.nodes[7]!, id: "other", kind: "remove", baselineId: "T", targetId: "B",
    beforeSbbId: "s1", afterSbbId: null });
  for (const [relation, target] of [["baseline", "T"], ["target", "B"], ["beforeSbb", "s1"]] as const)
    d.edges.push({ ...d.edges[0]!, id: relation, source: "other", relation, target });
  expect(run(d).ledger?.authored.map(g => g.id)).toEqual(["g1"]);
  expect(run(d, { baselineId: "T", targetId: "B" }).ledger?.authored).toMatchObject([{ id: "other", workPackageIds: [] }]);
});
it("preserves an upstream permission refusal when opening the snapshot", () => {
  const input = snapshot(sample());
  Object.defineProperty(input, "header", { get() { throw new LinkedRefusal("permission_loss"); } });
  try { comparator()(input, states.query); } catch (error) {
    expect(error).toBeInstanceOf(LinkedRefusal);
    expect(error).toMatchObject({ code: "permission_loss" });
    return;
  }
  expect.fail("expected permission refusal");
});
it("scopes authored decisions to both selected plateaus", () => {
  const d = sample();
  d.nodes.push({ ...d.nodes[0]!, id: "U" });
  for (const query of [{ baselineId: "U" }, { targetId: "U" }]) expect(run(d, query).ledger?.authored).toEqual([]);
});
it("requires a valid incoming link to decide a link-only change", () => {
  const d = sample();
  gap(d, { kind: "change", beforeSbbId: null, afterSbbId: null, beforeAbbId: "a0", afterAbbId: "a1" });
  d.edges.push({ ...d.edges[5]!, source: "missing", id: "bad" });
  fails(run(d), diagnostic("togaf-ref-invalid", d.edges.length - 1, "edges"));
});
it("uses a pinned reference as active for a gap endpoint", () => {
  const d = sample(); d.edges[11]!.status = "reference";
  expect(run(d).report).toEqual({ ok: true, diagnostics: [] });
});
it("uses effective ends for a private relation ID", () => {
  const d = sample(), id = 'private:["s0","a0","realizes"]';
  Object.assign(d.edges[5]!, { id, source: "a0", target: "s0", _src: "s0", _tgt: "a0" });
  const input = snapshot(d); delete d.edges[5]!.id;
  const result = comparator()(input, states.query);
  expect(result.report).toEqual({ ok: true, diagnostics: [] });
  expect(result.ledger?.rows[0]?.before?.realizations).toMatchObject([{ source: "s0", target: "a0", reviews: [{ id }] }]);
});
