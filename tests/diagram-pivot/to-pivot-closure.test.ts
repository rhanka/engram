import { expect, it } from "vitest";
import { toPivot } from "../../src/diagram-pivot/to-pivot.js";
import { makeEnvelope, map } from "./to-pivot-fixtures.js";

function expectRefusal(envelope: unknown, code: string, path: string): void {
  const result = toPivot(envelope);
  expect(result.status).toBe("refused");
  if (result.status === "refused") {
    expect(result.diagnostics).toContainEqual(expect.objectContaining({ kind: "refused", code, path }));
  }
}

it.each([
  ["missing", undefined, "codec-input-invalid"],
  ["unknown", "entity:missing", "codec-occurrence-unresolved"],
  ["inherited", "__proto__", "codec-occurrence-unresolved"],
])("refuses a port when its owner reference is %s", (_, owner, code) => {
  const envelope = makeEnvelope();
  const port = map(map(map(envelope.semanticSubgraph).ports)["port:alpha-1"]);
  if (owner === undefined) delete port.owner;
  else port.owner = owner;
  expectRefusal(envelope, code, "semanticSubgraph.ports.port:alpha-1.owner");
});

it("checks a port id against its key", () => {
  const envelope = makeEnvelope();
  const ports = map(map(envelope.semanticSubgraph).ports);
  map(ports["port:alpha-1"]).id = "port:other";
  expectRefusal(envelope, "codec-projection-incomplete", "semanticSubgraph.ports.port:alpha-1.id");
});

it("refuses ports that would emit duplicate part ids", () => {
  const envelope = makeEnvelope();
  const ports = map(map(envelope.semanticSubgraph).ports);
  ports["port:alpha-2"] = { ...map(ports["port:alpha-1"]) };
  expectRefusal(envelope, "codec-projection-incomplete", "semanticSubgraph.ports.port:alpha-2.id");
});

it.each([
  ["semanticSubgraph", "relations", "relation:link", ["endpoints", "0"], "target", "entity:missing"],
  ["viewDocument", "entityOccurrences", "occurrence:o-alpha", [], "entity", "__proto__"],
  ["viewDocument", "relationOccurrences", "occurrence:r-1", [], "relation", "relation:missing"],
  ["viewDocument", "relationOccurrences", "occurrence:r-1", ["endpoints", "0"], "occurrence", "occurrence:missing"],
] as const)("resolves %s.%s.%s %j %s", (block, collection, key, trail, field, missing) => {
  const envelope = makeEnvelope();
  let holder = map(map(map(envelope[block])[collection])[key]);
  for (const segment of trail) holder = map(holder[segment]);
  holder[field] = missing;
  expectRefusal(envelope, "codec-occurrence-unresolved", [block, collection, key, ...trail, field].join("."));
});

it("refuses a key shared by a node and an edge occurrence", () => {
  const envelope = makeEnvelope();
  const edges = map(map(envelope.viewDocument).relationOccurrences);
  edges["occurrence:o-alpha"] = { ...map(edges["occurrence:r-1"]), id: "occurrence:o-alpha" };
  delete edges["occurrence:r-1"];
  expectRefusal(envelope, "codec-key-collision", "viewDocument.relationOccurrences.occurrence:o-alpha.id");
});

it.each([
  ["semanticSubgraph", "entities", "entity:alpha"],
  ["semanticSubgraph", "relations", "relation:link"],
  ["viewDocument", "entityOccurrences", "occurrence:o-alpha"],
  ["viewDocument", "relationOccurrences", "occurrence:r-1"],
] as const)("refuses a blank key in %s.%s", (block, collection, key) => {
  const envelope = makeEnvelope();
  const records = map(map(envelope[block])[collection]);
  records[" "] = { ...map(records[key]), id: " " };
  expectRefusal(envelope, "codec-input-invalid", `${block}.${collection}. .id`);
});
