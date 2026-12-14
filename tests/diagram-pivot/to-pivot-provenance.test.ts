import { expect, it, vi } from "vitest";
import * as contract from "../../src/diagram-pivot/contract.js";
import { flattenLeaves, pathKey } from "../../src/diagram-pivot/project-leaves.js";
import { toPivot } from "../../src/diagram-pivot/to-pivot.js";
import { makeEnvelope, map } from "./to-pivot-fixtures.js";

function project(envelope: unknown) {
  const result = toPivot(envelope);
  expect(result.status).toBe("ok");
  if (result.status !== "ok") throw new Error(JSON.stringify(result.diagnostics));
  return result;
}

it("traces every leaf when the semantic and occurrence maps are empty", () => {
  const envelope = makeEnvelope();
  Object.assign(map(envelope.semanticSubgraph), { entities: {}, relations: {}, ports: {}, typeDefinitions: {} });
  Object.assign(map(envelope.viewDocument), { entityOccurrences: {}, relationOccurrences: {}, groups: {} });
  const { pivot, trace } = project(envelope);
  expect(pivot.profiles).toEqual([]);
  expect(trace.map(({ at }) => pathKey(at))).toEqual(flattenLeaves(pivot).map(({ at }) => pathKey(at)).sort());
  expect(trace.find(({ at }) => pathKey(at) === pathKey(["profiles"]))?.rule.kind).toBe("empty");
});

it("refuses a non-record type declaration", () => {
  const envelope = makeEnvelope();
  map(map(envelope.semanticSubgraph).typeDefinitions)["type:invalid"] = [];
  expect(toPivot(envelope)).toMatchObject({
    status: "refused",
    diagnostics: [{ kind: "refused", code: "codec-input-invalid", path: "semanticSubgraph.typeDefinitions.type:invalid" }],
  });
});

it("pins declaration-less profiles by their distinct ids", () => {
  const envelope = makeEnvelope();
  const semantic = map(envelope.semanticSubgraph);
  semantic.typeDefinitions = {};
  map(map(semantic.entities)["entity:beta"]).profile = "other@1";
  const { pivot } = project(envelope);
  expect(pivot.profiles.map(({ id }) => id)).toEqual(["neutral@1", "other@1"]);
  expect(pivot.profiles[0]?.pin).not.toBe(pivot.profiles[1]?.pin);
});

it("traces a defaulted name back to a present, non-text attribute", () => {
  const envelope = makeEnvelope();
  const entity = map(map(map(envelope.semanticSubgraph).entities)["entity:alpha"]);
  map(entity.attributes).name = { kind: "boolean", value: true };
  const { pivot, trace } = project(envelope);
  expect(pivot.elements[0]?.name).toBe("");
  expect(trace).toContainEqual({
    at: ["elements", 0, "name"],
    rule: { kind: "invalid-text", from: ["semanticSubgraph", "entities", "entity:alpha", "attributes", "name"] },
  });
});

it("returns a refusal from the P1 validator before reporting success", () => {
  const refusal = {
    status: "refused",
    diagnostics: [{ kind: "refused", code: "codec-input-invalid", path: "format", message: "Invalid pivot format" }],
  } as const;
  const validate = vi.spyOn(contract, "validatePivotDocument").mockReturnValueOnce(refusal);
  try {
    expect(toPivot(makeEnvelope())).toEqual(refusal);
    expect(validate).toHaveBeenCalledWith(expect.objectContaining({ format: contract.PIVOT_FORMAT }));
  } finally {
    validate.mockRestore();
  }
});
