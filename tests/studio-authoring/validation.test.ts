import { expect, it } from "vitest";
import { validateOntology } from "../../src/studio-authoring/index.js";
import { a, b, r, context, edge, link, rule } from "./sample.js";

it("accepts the complete project scene with no retained view", () => {
  const c = context();
  expect(validateOntology(c.staged, c)).toEqual([]);
  c.staged.crowded = [b];
  expect(validateOntology(c.staged, c)).toEqual([{ severity: "warning", opIndex: 2, refs: [b], path: "label",
    code: "crowded-label", message: "Label is crowded", recovery: "Show the full text." }]);
});
it("validates the whole prospective state, including untouched records", () => {
  function check(change, code, path, refs = [a]) {
    const c = structuredClone(context().staged);
    const { facts, types } = c.companion;
    change(c, facts, types);
    expect(validateOntology(c, context())).toContainEqual({ severity: "error", code, path, refs, opIndex: 2,
      message: expect.stringMatching(/\S/), recovery: expect.stringMatching(/\S/) });
  }
  check(c => c.complete = false, "incomplete-snapshot", "complete", []);
  check(c => c.exportable = false, "unsafe-commit", "exportable", []);
  check(c => c.companion.version = 2, "unsupported-version", "version", []);
  check(c => delete c.semantic[a], "unmapped", "semantic");
  check((_, f) => delete f[a], "unmapped", "companion");
  check((_, f) => f[a].type = "missing", "unknown-type", "type");
  check(c => c.semantic[a] = { type: "container", attributes: {} }, "profile-mismatch", "type");
  check((_, f) => f[b].sourceKey = "one", "duplicate-key", "sourceKey", [b]);
  check((_, f) => f[a].sourceKey = "", "invalid-key", "sourceKey");
  check((_, f) => f[a].trust = "external", "policy", "status");
  check((_, f) => f[a].status = "expired", "policy", "status");
  check((_, f) => f[a].evidence = ["old"], "stale-evidence", "evidence");
  check((_, f) => f[a].provenance.description = ["old"], "stale-evidence", "description");
  check((_, f) => delete f[a].provenance.name, "missing-provenance", "name");
  check((_, f) => f[a].fields.description = false, "invalid-field", "description");
  check((_, f) => f[a].fields.odd = 2, "unknown-field", "odd");
  check((_, f, t) => t.Person.fields.name = "string", "ambiguous-field", "name", ["Person"]);
  check((_, f, t) => t.Person.fields.fx = "number", "reserved-field", "fx", ["Person"]);
  check((_, f, t) => t.node = t.Person, "reserved-type", "type", ["node"]);
  check((_, f, t) => t.Person.parent = "Missing", "unknown-parent", "parent", ["Person"]);
  check((_, f, t) => t.Person.parent = "Person", "cycle", "parent", ["Person"]);
  check((_, f, t) => t.Reports.source = "Missing", "unknown-type", "ends", ["Reports"]);
  check((_, f, t) => t.Reports.target = "Missing", "unknown-type", "ends", ["Reports"]);
  check((_, f) => f[r].source = "entity:x", "unresolved-ref", "ends", [r]);
  check((_, f) => f[r].target = "entity:x", "unresolved-ref", "ends", [r]);
  check((_, f) => f[a].type = "Team", "relation-matrix", "ends", [r]);
  check((_, f) => f[b].type = "Team", "relation-matrix", "ends", [r]);
  check((_, f) => f[r].sourceRole = "lead", "role-mismatch", "roles", [r]);
  check((_, f) => f[r].targetRole = "staff", "role-mismatch", "roles", [r]);
  check(c => c.semantic[r].target = a, "lossy-mapping", "ends", [r]);
  check(c => c.semantic[r].source = b, "lossy-mapping", "ends", [r]);
  check((_, f) => f[a].partition = "q", "partition", "ends", [r]);
  check((_, f) => f[b].partition = "q", "partition", "ends", [r]);
  check((_, f) => f[r].partition = "q", "partition", "ends", [r]);
  check((_, f) => f[r].target = a, "cycle", "ends", [r]);
  check((c, f) => {
    f["relation:s"] = { ...edge, sourceKey: "s" };
    c.semantic["relation:s"] = link;
  }, "cardinality", "source", ["relation:s"]);
  for (const key of ["bindings", "decisions"]) check(c => c.companion[key] = [{ id: "d", revision: "old" }],
    "stale-record", key, ["d"]);
});
it("detects longer directed cycles and permits a reverse edge under a cyclic rule", () => {
  const c = context();
  c.staged.companion.facts["relation:s"] = { ...edge, sourceKey: "s", source: b, target: a };
  c.staged.semantic["relation:s"] = { ...link, source: b, target: a };
  expect(validateOntology(c.staged, c).map(d => d.code)).toEqual(["cycle"]);
  c.staged.companion.types.Reports = { ...rule, acyclic: false };
  expect(validateOntology(c.staged, c)).toEqual([]);
});
