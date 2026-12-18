import { expect, it } from "vitest";
import { diagnostic, fails, gap, run, sample } from "../fixtures/togaf/states.js";
import states from "../fixtures/togaf/states.json";

const side = diagnostic("togaf-gap-endpoints-invalid");
it.each(states.valid)("accepts one end per required side for %j", patch => {
  const d = sample();
  gap(d, patch);
  expect(run(d).report).toEqual({ ok: true, diagnostics: [] });
});
it.each(["before", "after"])("two blocks on the %s side with matching edges give just order 5", name => {
  const d = sample();
  gap(d, { [name + "AbbId"]: name === "before" ? "a0" : "a1" });
  fails(run(d), side);
});
it.each(["before", "after"])("counts %s fields even without edges and active edges even without fields", name => {
  const d = sample(), field = name + "AbbId";
  const target = name === "before" ? "a0" : "a1";
  d.nodes[7]![field] = target;
  fails(run(d), side);
  d.nodes[7]![field] = null;
  const e = { ...d.edges[11]!, id: "extra", relation: name + "Abb", target };
  d.edges.push(e);
  fails(run(d), side);
  e.status = "rejected";
  expect(run(d).report).toEqual({ ok: true, diagnostics: [] });
  Object.assign(e, { status: "candidate", target: name === "before" ? "s0" : "s1" });
  fails(run(d), side); // same target, distinct predicates
});
it("counts distinct effective targets within a predicate, ignoring duplicates and inactive history", () => {
  const d = sample(), e = { ...d.edges[12]!, id: "other", status: "candidate" as const };
  d.edges.push(e);
  expect(run(d).report).toEqual({ ok: true, diagnostics: [] });
  e._tgt = "s0";
  fails(run(d), side);
  Object.assign(e, { status: "superseded" });
  expect(run(d).report).toEqual({ ok: true, diagnostics: [] });
});
it("keeps shape ahead of shared bounds and FK mismatch ahead of invalid kind", () => {
  const d = sample();
  Object.assign(d.nodes[7]!, { kind: "unsupported", beforeAbbId: "a0" });
  fails(run(d), diagnostic("togaf-shape-invalid"));
  Object.assign(d.nodes[7]!, { kind: "add", beforeAbbId: null, beforeSbbId: "s1" });
  fails(run(d), diagnostic("togaf-ref-invalid"));
});
it("does not turn an invalid endpoint row or wrong native class into an empty change", () => {
  const d = sample();
  d.nodes[3]!.implementationRef = null;
  fails(run(d, {}, []), diagnostic("togaf-shape-invalid", 3));
  const bad = sample();
  gap(bad, { beforeSbbId: "a0" });
  fails(run(bad), diagnostic("togaf-ends-invalid", 12, "edges"));
});
it("keeps independent invalid gaps and earlier placement failures", () => {
  const d = sample();
  d.nodes[4]!.layer = "business";
  fails(run(d, {}, []), diagnostic("togaf-placement-invalid", 4), diagnostic("togaf-gap-invalid"));
});
it.each([{ baselineId: "absent" }, { targetId: "a0" }, { targetId: "B" }])
  ("rejects an invalid comparison selection %j", query => {
    fails(run(sample(), query), { path: "comparison", subjectRef: "comparison", severity: "error",
      code: query.targetId === "B" ? "togaf-gap-invalid" : "togaf-ref-invalid" });
  });
it("counts outgoing active pairs only, even for invalid incoming endpoint edges", () => {
  const d = sample();
  d.edges.push({ ...d.edges[0]!, id: "wrong", relation: "beforeSbb", target: "g1" });
  fails(run(d), diagnostic("togaf-ends-invalid", 14, "edges"));
});
it("retains an independent refusal when an incident link is invalid or a solution is isolated", () => {
  const d = sample();
  d.edges[7]!.source = "a0";
  fails(run(d, {}, []), diagnostic("togaf-placement-invalid", 7, "edges"), diagnostic("togaf-gap-invalid"));
  d.edges[7]!.source = "a1";
  d.edges[5]!.status = "rejected";
  fails(run(d, {}, []), diagnostic("togaf-gap-invalid"),
    { ...diagnostic("togaf-realization-missing", 3), severity: "warning" });
});
it("keeps malformed IDs and duplicates ahead of review shape errors", () => {
  const d = sample();
  d.nodes[7]!.id = "";
  fails(run(d), diagnostic("togaf-shape-invalid"));
  d.nodes[7]!.id = "w1";
  fails(run(d), diagnostic("togaf-identity-invalid", 8));
});
