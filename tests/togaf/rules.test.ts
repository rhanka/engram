import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { normalizeOntologyProfile, parseOntologyProfile } from "../../src/ontology-profile.js";
import { LinkedRefusal } from "../../src/retrieval/linked/refusal.js";
import { createTogafValidator, type Binding } from "../../src/togaf/rows.js";
import type { Extraction } from "../../src/types.js";
import cases from "../fixtures/togaf/invalid.json";

const read = (file: string) => readFileSync("profiles/togaf/0.1.0/" + file, "utf8");
const profile = normalizeOntologyProfile(parseOntologyProfile(read("profile.yaml")));
const semantics = JSON.parse(read("semantics.json"));
function sample() {
  const data = JSON.parse(readFileSync("tests/fixtures/togaf/blocks.json", "utf8")) as Extraction;
  data.nodes = [0, 1, 4, 5, 6].map(i => data.nodes[i]!);
  data.edges = [2, 3, 4, 6].map(i => data.edges[i]!);
  return data;
}
const link = (d: Extraction, source: string, relation: string, target: string, status = "candidate") =>
  d.edges.push({ ...d.edges[3]!, id: "e" + d.edges.length, source, relation, target, status });
const missing = "togaf-realization-missing", advisory = "togaf-guidance-cross-level";
const inversion = "togaf-level-inversion", cycle = "togaf-specialization-cycle";
type Issue = [string, number, string];
function check(d: Extraction, expected: Issue[], policy = semantics.policy, bindings: Binding[] = []) {
  const validate = createTogafValidator({ profile, semantics: { ...semantics, policy } });
  const { report, refusal } = validate(d, bindings);
  const diagnostics = expected.map(([path, i, code]) => ({
    path, code, severity: [missing, advisory].includes(code) ? "warning" : "error", subjectRef: path + "[" + i + "]",
  }));
  const ok = diagnostics.every(d => d.severity === "warning");
  expect(report).toStrictEqual({ ok, diagnostics });
  if (!ok) {
    expect(refusal).toBeInstanceOf(LinkedRefusal);
    expect(refusal).toMatchObject({ code: "invalid_input", diagnostics });
  } else expect(refusal).toBeUndefined();
}
it.each(cases as [keyof Pick<Extraction, "nodes" | "edges">, number, object, string][])
  ("checks %s[%i] %j → %s", (path, i, patch, code) => {
    const d = sample();
    Object.assign(d[path][i]!, patch);
    if (path === "nodes") check(d, [[path, i, code]]);
    else if (i === 0) check(d, [["nodes", 2, code]]);
    else check(d, [[path, i, code], ["nodes", 4, missing]]);
  });

it("rejects an absent contract and a repeated scoped ID across classes", () => {
  const d = sample();
  delete d.nodes[2]!.contract;
  d.nodes.push({ ...d.nodes[0]!, id: "s1", node_type: "Capability" });
  check(d, [["edges", 2, "togaf-ref-invalid"], ["edges", 3, "togaf-ref-invalid"],
    ["nodes", 2, "togaf-shape-invalid"], ["nodes", 5, "togaf-identity-invalid"]]);
});
it("scopes bindings by source, subject and plateau across classes and occurrences", () => {
  const d = sample(), binding = { binding: "b", subjectKey: "x", blockId: "a1" };
  const other = { ...binding, blockId: "s1" };
  check(d, [], {}, [binding, binding, { ...other, binding: "c" }, { ...other, subjectKey: "y" }]);
  check(d, [["nodes", 4, "togaf-identity-invalid"]], {}, [binding, other, binding]);
  d.nodes.push({ ...d.nodes[3]!, id: "a0", plateauId: "B" });
  link(d, "a0", "abbAt", "B");
  check(d, [], {}, [binding, { ...other, blockId: "a0" }]);
});
it("rejects duplicate SBB lineages, keeps block bindings separate from other subjects", () => {
  const d = sample(), bind = (blockId: string) => ({ binding: "b", subjectKey: "x", blockId });
  d.nodes.push({ ...d.nodes[4]!, id: "s2" });
  link(d, "s2", "sbbAt", "T");
  check(d, [["nodes", 5, "togaf-identity-invalid"]], {}, ["absent", "B", "T", "s2", "a1"].map(bind));
  Object.assign(d.nodes[5]!, { lineageId: "L5", level: "industry" });
  link(d, "s1", "specializesSbb", "s2");
  check(d, [["edges", 5, inversion], ["nodes", 5, missing]]);
});
it("ignores inactive membership history and rejects a missing required endpoint", () => {
  const d = sample();
  link(d, "aF", "abbAt", "B", "superseded");
  check(d, []);
  d.edges.shift();
  check(d, [["nodes", 2, "togaf-ref-invalid"]]);
});
it("allows peers, multiple parents, skipped ranks and repeated active targets", () => {
  const d = sample();
  d.nodes.push({ ...d.nodes[3]!, id: "peer", lineageId: "L4" });
  d.nodes[3]!.level = d.nodes[5]!.level = "organization-specific";
  link(d, "peer", "abbAt", "T");
  link(d, "peer", "abbAt", "T");
  link(d, "a1", "specializesAbb", "peer");
  link(d, "a1", "specializesAbb", "aF");
  link(d, "peer", "specializesAbb", "aF");
  check(d, []);
  link(d, "peer", "specializesAbb", "a1");
  check(d, [["edges", 6, cycle], ["edges", 9, cycle]]);
});
it("checks self-links in both graphs and ignores inactive returns", () => {
  const d = sample();
  link(d, "s1", "specializesSbb", "s1", "rejected");
  link(d, "a1", "specializesAbb", "a1", "superseded");
  check(d, []);
  link(d, "s1", "specializesSbb", "s1");
  link(d, "a1", "specializesAbb", "a1");
  check(d, [["edges", 6, cycle], ["edges", 7, cycle]]);
});
it("checks admissible classes and kinds before ranks and builds cycles only from surviving links", () => {
  const d = sample();
  link(d, "aF", "specializesAbb", "a1");
  link(d, "a1", "specializesAbb", "aF");
  check(d, [["edges", 4, inversion]]);
  d.nodes[2]!.kind = "ApplicationService";
  check(d, [["edges", 4, "togaf-ends-invalid"], ["edges", 5, "togaf-ends-invalid"]]);
  d.edges[4]!.relation = "specializesSbb";
  d.edges[5]!.relation = "guides";
  check(d, [["edges", 4, "togaf-ends-invalid"], ["edges", 5, "togaf-ends-invalid"]]);
});
it.each([
  [{}, advisory],
  [{ guidancePolicy: "prefer-same-level" }, advisory],
  [{ guidancePolicy: "same-level-only" }, inversion],
] as const)
  ("checks both guidance directions with %j, while realization can cross domains and levels", (policy, crossLevel) => {
    const d = sample();
    link(d, "a1", "guides", "s1");
    check(d, [], policy);
    Object.assign(d.nodes[4]!, { kind: "DataEntity", layer: "data", level: "industry" });
    check(d, [["edges", 4, inversion]], policy);
    d.nodes[4]!.level = "foundation";
    check(d, [["edges", 4, crossLevel]], policy);
  });
it.each(["rejected", "superseded"])("skips both rank diagnostics for %s guidance", status => {
  const d = sample();
  d.nodes[3]!.level = "industry";
  link(d, "a1", "guides", "s1", status);
  link(d, "aF", "guides", "s1", status);
  check(d, []);
  check(d, [], { guidancePolicy: "same-level-only" });
  d.edges[4]!.target = "aF";
  check(d, [["edges", 4, "togaf-ends-invalid"]]);
});
it("rejects cross-state links, even when the SBB has the same lineage in both states", () => {
  const d = sample();
  d.nodes.push({ ...d.nodes[4]!, id: "s0", plateauId: "B" });
  link(d, "s0", "sbbAt", "B");
  link(d, "s0", "realizes", "a1");
  link(d, "s0", "specializesSbb", "s1");
  check(d, [["edges", 5, "togaf-placement-invalid"], ["edges", 6, "togaf-placement-invalid"], ["nodes", 5, missing]]);
});
it("rejects a second distinct membership, an unknown FK and a reversed role", () => {
  const d = sample();
  link(d, "aF", "abbAt", "B");
  check(d, [["nodes", 2, "togaf-ref-invalid"]]);
  d.nodes[2]!.plateauId = "unknown";
  d.edges[4]!.source = "s1";
  check(d, [["edges", 4, "togaf-ends-invalid"], ["nodes", 2, "togaf-ref-invalid"]]);
});
