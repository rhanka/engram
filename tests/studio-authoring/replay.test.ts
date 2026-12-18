import { it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { lower, validateOntology, OntologyRefusal } from "../../src/studio-authoring/index.js";
import { a, b, r, context, node, link, refused } from "./sample.js";

const fixture = (name: string) => JSON.parse(readFileSync(`contracts/studio/fixtures/${name}.json`, "utf8"));

it("replays the pinned scene inputs in order against the empty retained view map", () => {
  const { batch, views, initial, origin } = fixture("scene");
  const c = context();
  const bea = { type: "node", attributes: { name: { kind: "text", value: "Bea" } } };
  expect(initial.semantic).toEqual({ [b]: bea });
  c.staged = initial;
  const { semantic, companion } = c.staged;
  c.staged.views = views;
  expect(validateOntology(c.staged, c)).toEqual([]);
  const commands: string[] = [];
  for (const [index, op] of batch.ops.entries()) {
    c.opIndex = index;
    c.origin = { ...origin, sourceKey: op.id };
    const result = lower(op, c);
    if (result instanceof OntologyRefusal) throw result;
    // Test-only application of the two semantic intents. Core stages them in D2.
    for (const intent of result.intents) {
      commands.push(intent.op);
      if (intent.op === "set-attribute") throw new Error("unexpected native update");
      const { id, type, attributes, source, target } = intent;
      semantic[id] = { type, attributes, ...(source ? { source, target } : {}) };
    }
    for (const delta of result.deltas) companion.facts[delta.id] = delta.after;
  }
  expect(commands).toEqual(["create-entity","create-relation"]);
  expect(semantic).toEqual({ [a]: node, [b]: bea, [r]: link });
  expect(companion.facts[a].fields).toEqual({ description: "new" });
  expect(validateOntology(c.staged, c)).toEqual([]);
});
it("replays the same indexed refusals for each host", () => {
  for (const v of fixture("refusals")) {
    const c = context();
    delete c.staged.semantic[a];
    delete c.staged.companion.facts[a];
    c.extensions = v.extensions;
    refused(lower(v.op, c), v.code, v.path, v.refs);
  }
});
