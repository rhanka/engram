import { it, expect } from "vitest";
import { lower } from "../../src/studio-authoring/index.js";
import { a, b, r, add, connect, set, fact, node, end, link, origin, context, fresh, refused, rule } from "./sample.js";

it("stages exactly one typed semantic intent plus reversible identity and field provenance", () => {
  expect(lower(add, fresh())).toEqual({ refs: [a], intents: [{ op: "create-entity", id: a, ...node }],
    deltas: [{ id: a, before: null, after: { ...fact, sourceKey: "draft" } }] });
  expect(lower(connect, fresh(r))).toEqual({ refs: [r, a, b], intents: [{ op: "create-relation", id: r, ...link,
    sourceRole: "source", targetRole: "target" }], deltas: [{ id: r, before: null, after: { ...origin,
      type: "Reports", ...end, fields: { note: "direct" }, provenance: { note: ["e1"] } } }] });
});
it("reads staged facts and preserves absent versus empty and existing provenance", () => {
  const c = context();
  c.origin = { ...origin, evidence: ["e2"] };
  const after = { ...fact, fields: { description: "new" }, provenance: { name: ["e1"], description: ["e2"] } };
  expect(lower(set, c)).toEqual({ refs: [a], intents: [], deltas: [{ id: a, before: fact, after }] });
  refused(lower({ ...set, op: "test" }, c), "test-failed", "description");
  c.staged.companion.facts[a] = after;
  expect(lower({ ...set, op: "test" }, c)).toEqual({ refs: [a], intents: [], deltas: [] });
  expect(lower({ ...set, field: "age", value: 0 }, c)).toMatchObject({ deltas: [{
    before: after, after: { fields: { age: 0 } } }] });
  expect(lower({ ...set, value: "" }, c)).toMatchObject({ deltas: [{ after: { fields: { description: "" } } }] });
});
it("dispatches native container fields and tests through the profile", () => {
  const c = context();
  c.staged.companion.facts[a] = { ...fact, type: "Team", fields: {} };
  c.staged.semantic[a] = { ...node, type: "container" };
  expect(lower(set, c)).toMatchObject({ intents: [{ op: "set-attribute", id: a, field: "description",
    value: { kind: "text", value: "new" } }] });
  expect(lower({ ...set, op: "test", field: "name", value: "Ada" }, c)).toEqual({ refs: [a], intents: [], deltas: [] });
  refused(lower({ ...set, value: false }, c), "invalid-native", "description");
});
it("does not widen native types, conflate geometry or guess unknown fields", () => {
  for (const type of ["Unknown", "node", "constructor", "Reports"])
    refused(lower({ ...add, type }, fresh()), "unknown-type", "type");
  refused(lower({ ...connect, type: "Person" }, fresh(r)), "unknown-type", "type", [r]);
  refused(lower(add, context()), "duplicate-id", "id");
  refused(lower(set, fresh()), "unresolved-ref", "id");
  refused(lower({ ...connect, sourceRole: "lead" }, fresh(r)), "role-mismatch", "roles", [r]);
  refused(lower({ ...connect, targetRole: "staff" }, fresh(r)), "role-mismatch", "roles", [r]);
  refused(lower({ ...connect, target: "entity:missing" }, fresh(r)), "unresolved-ref", "ends", [r]);
  refused(lower({ ...connect, source: "entity:missing" }, fresh(r)), "unresolved-ref", "ends", [r]);
  for (const field of ["x", "y", "fx", "fy"]) refused(lower({ ...set, field }, context()), "reserved-field", field);
  for (const field of ["foo", "constructor"])
    refused(lower({ ...set, field }, context()), "unknown-field", field);
  for (const attributes of [{}, { name: 1 }, { name: "" }, { name: "X".repeat(201) }, { name: "A", pinned: "yes" }] as Record<string, string | number>[])
    refused(lower({ ...add, attributes }, fresh()), "invalid-native", "pinned" in attributes ? "pinned" : "name");
  refused(lower({ ...set, value: 1 }, context()), "invalid-field", "description");
  const c = context();
  c.staged.companion.types.Person.fields.pinned = "string";
  refused(lower({ ...set, field: "pinned" }, c), "ambiguous-field", "pinned");
  refused(lower(set, { ...c, extensions: [] }), "extension-mismatch", "extensions", []);
});
it("requires both sides of the crosswalk and treats containment as explicit", () => {
  const c = context();
  delete c.staged.semantic[a];
  refused(lower(set, c), "unresolved-ref", "id");
  refused(lower(add, c), "duplicate-id", "id");
  const d = context();
  delete d.staged.companion.facts[a];
  refused(lower(set, d), "unresolved-ref", "id");
  refused(lower(add, d), "duplicate-id", "id");
  const e = fresh(r);
  e.staged.companion.types.Reports = { ...rule, native: "contains" };
  expect(lower(connect, e)).toMatchObject({ intents: [{ type: "contains", sourceRole: "parent", targetRole: "child" }] });
  const f = fresh();
  f.staged.companion.types.node = f.staged.companion.types.Person;
  refused(lower({ ...add, type: "node" }, f), "unknown-type", "type");
  refused(lower({ ...set, id: r, field: "note", value: true }, context()), "invalid-field", "note", [r]);
});
it("uses the actual projection type and never stages across a lossy binding", () => {
  const c = context();
  c.staged.semantic[a] = { ...node, type: "container" };
  refused(lower(set, c), "profile-mismatch", "type");
});
