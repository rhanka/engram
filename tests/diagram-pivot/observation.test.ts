import { describe, expect, it } from "vitest";
import { OBSERVATION_FORMAT, readObservation } from "../../src/diagram-pivot/observation.js";
import {
  FRAME,
  OBSERVATION_FORMAT as FIXTURE_FORMAT,
  SECTION,
  VIEW,
  link,
  observation,
  untouched,
} from "./diff-fixtures.js";

function refusals(value: unknown): readonly { readonly code: string }[] {
  const read = readObservation(value);
  if (read.status !== "refused") throw new Error("expected a refused observation");
  return read.diagnostics;
}

function withoutFormat(): Record<string, unknown> {
  const value = observation(untouched());
  delete value.format;
  return value;
}

describe("observation (P5)", () => {
  it("publishes the format and reads an extract in file order", () => {
    expect(OBSERVATION_FORMAT).toBe(FIXTURE_FORMAT);
    const read = readObservation(observation(untouched()));
    if (read.status !== "ok") throw new Error(`refused: ${JSON.stringify(read.diagnostics)}`);
    expect(read.observation.sectionId).toBe(SECTION);
    expect(read.observation.viewId).toBe(VIEW);
    expect(read.observation.frame).toBe(FRAME);
    expect(read.observation.objects.map((object) => object.foreignId)).toEqual(["f-alpha", "f-beta", "f-link"]);
    expect(read.observation.objects[2]?.ends?.map((end) => end.role)).toEqual(["source", "target"]);
  });

  it("refuses a malformed observation by name, never by throwing", () => {
    const cases: readonly (readonly [string, unknown])[] = [
      ["a non-object", "not an observation"],
      ["a missing format", withoutFormat()],
      ["another observation format", observation(untouched(), { format: "engram.diagram-observation/0.2.0" })],
      ["an unknown document field", observation(untouched(), { extra: 1 })],
      ["a blank section id", observation(untouched(), { sectionId: " " })],
      ["a non-array object list", observation(untouched(), { objects: {} })],
      ["an object without a foreign id", observation([{ ref: "entity:alpha" }])],
      ["an unknown object field", observation([{ foreignId: "f-alpha", extra: 1 }])],
      ["a placement of three numbers", observation([{ foreignId: "f-alpha", placement: { box: [1, 2, 3] } }])],
      ["a sparse placement box", observation([{ foreignId: "f-alpha", placement: { box: [, 2, 3, 4] } }])],
      ["a repeated end role", observation([link({ ends: [{ role: "source", foreignId: "f-alpha" }, { role: "source", foreignId: "f-beta" }] })])],
    ];
    for (const [name, value] of cases) {
      const diagnostics = refusals(value);
      expect(diagnostics.length, name).toBeGreaterThan(0);
      expect(diagnostics.every((diagnostic) => diagnostic.code === "codec-input-invalid"), name).toBe(true);
    }
  });
});
