import assert from "node:assert/strict";
import { expect, it } from "vitest";
import { canonicalBytes } from "../../src/ontology-guardian/canonical.js";
import { diff } from "../../src/diagram-pivot/diff.js";
import { OBSERVATION_FORMAT } from "../../src/diagram-pivot/observation.js";
import { attach } from "../../src/diagram-pivot/pptx/carriers.js";
import { fromEMU } from "../../src/diagram-pivot/pptx/transform.js";
import { fixture, tagged } from "./pptx-sealing-fixtures.js";

it("inverts the written integer boxes and routes into byte-equal engram-scene-px/1 placements", () => {
  const f = fixture();
  const { record } = tagged(f);
  expect(record.writtenEMU).toEqual(f.drawing.writtenEMU);
  expect(record.inverse).toEqual(f.drawing.inverse);
  expect(f.diagram.geometry.frame).toBe("engram-scene-px/1");
  expect(record.carrier.frame).toBe(f.bindings.slot.frame);
  const { dx, dy, scale } = f.drawing.inverse;
  for (const [key, value] of Object.entries(f.drawing.writtenEMU)) {
    const expected = "box" in value
      ? { box: [value.box.x * scale + dx, value.box.y * scale + dy, value.box.width * scale, value.box.height * scale] }
      : { waypoints: value.waypoints.map(([x, y]) => [x * scale + dx, y * scale + dy]) };
    expect(expected).not.toEqual(f.inputs[key]);
    expect(canonicalBytes(record.carrier.placements[key])).toBe(canonicalBytes(expected));
  }
});

it("reports zero moves for untouched fractional inputs through P5 and detects a one-EMU edit", () => {
  const f = fixture();
  const { record } = tagged(f);
  const { sectionId, carrier, parents, styles } = record;
  const observed = fromEMU(record.inverse, record.writtenEMU);
  assert(observed.status === "ok");
  const objects = carrier.ledger.map(({ key, foreignId, recordRef }) => ({
    foreignId, tag: foreignId, ref: recordRef, placement: observed.placements[key], style: styles[key],
    parent: parents[key] ? carrier.ledger.find(row => row.key === parents[key])!.foreignId : null,
  }));
  const observation = { format: OBSERVATION_FORMAT, sectionId, codec: "pptx", frame: f.diagram.frame, viewId: f.diagram.viewId, objects };
  const request = { codec: "pptx", observation, sections: [{ sectionId, carrier, parents, styles }] };
  expect(diff(request)).toMatchObject({ status: "clean", changeList: { changes: [] } });
  const value = record.writtenEMU[f.a]!;
  assert("box" in value);
  const edited = fromEMU(record.inverse, { [f.a]: { box: { ...value.box, x: value.box.x + 1 } } });
  assert(edited.status === "ok");
  objects.find(obj => obj.ref === "host")!.placement = edited.placements[f.a];
  expect(diff(request)).toMatchObject({ status: "changed", changeList: { changes: [{ kind: "moved", key: f.a }] } });
});

it("seals the route actually drawn when it differs from the requested geometry", () => {
  const f = fixture();
  const waypoints = [[3210, 4567], [8920, 4567], [8920, 8910]] as const;
  const writtenEMU = { ...f.drawing.writtenEMU, [f.e]: { waypoints } };
  const drawing = { ...f.drawing, writtenEMU, approximations: { [f.e]: ["route-approximated"] as const } };
  const { record } = tagged({ ...f, drawing });
  expect(record.writtenEMU[f.e]).toEqual({ waypoints });
  expect(record.approximations[f.e]).toEqual(["route-approximated"]);
  const { scale, dx, dy } = drawing.inverse;
  expect(record.carrier.placements[f.e]).toEqual({
    waypoints: waypoints.map(([x, y]) => [x * scale + dx, y * scale + dy]),
  });
});

it("refuses fractional EMUs and an inverse inconsistent with the slot", () => {
  const { drawing, bindings, diagram, e } = fixture();
  const writtenEMU = { ...drawing.writtenEMU, [e]: { waypoints: [[1.5, 2] as const] } };
  expect(attach({ ...drawing, writtenEMU }, bindings, diagram)).toMatchObject({ status: "refused" });
  const inverse = { ...drawing.inverse, dx: 123 };
  expect(attach({ ...drawing, inverse }, bindings, diagram)).toMatchObject({ status: "refused" });
});
