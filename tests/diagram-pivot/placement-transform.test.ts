// RED SH3 (erratum r3): per-view origin, scale, mirror and mirrored extent
// persisted in the hash-pinned document holder; reload recovers translation,
// scale 2 from (100,200) and mirrored coordinates within one unit.
import { describe, expect, it } from "vitest";
import type { Placement } from "../../src/diagram-pivot/port-change.js";
import { CODEC_EXTENSION_TAMPER } from "../../src/diagram-pivot/sparx-ext.js";
import { SPARX_GEOM_FRAME } from "../../src/diagram-pivot/sparx-geom.js";
import {
  computeExtentHeight,
  invertPlacement,
  loadViewTransform,
  normalizePlacement,
  persistViewTransform,
  recoverToolPlacements,
} from "../../src/diagram-pivot/placement-transform.js";
import type { ViewPlacementTransform } from "../../src/diagram-pivot/placement-transform.js";

const cloneJson = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

function expectWithinOneUnit(actual: Placement, expected: Placement): void {
  if ("box" in expected) {
    expect("box" in actual).toBe(true);
    if ("box" in actual) expected.box.forEach((v, i) => expect(Math.abs(actual.box[i]! - v)).toBeLessThanOrEqual(1));
    return;
  }
  expect("waypoints" in actual).toBe(true);
  if (!("waypoints" in actual)) return;
  expect(actual.waypoints).toHaveLength(expected.waypoints.length);
  expected.waypoints.forEach(([ex, ey], i) => {
    expect(Math.abs(actual.waypoints[i]![0] - ex)).toBeLessThanOrEqual(1);
    expect(Math.abs(actual.waypoints[i]![1] - ey)).toBeLessThanOrEqual(1);
  });
}

function roundTrip(transform: ViewPlacementTransform, tool: Readonly<Record<string, Placement>>) {
  const persisted = persistViewTransform(undefined, transform);
  expect(persisted.status).toBe("ok");
  if (persisted.status !== "ok") throw new Error("persist transform refused");
  const pivot: Record<string, Placement> = {};
  for (const [occ, pl] of Object.entries(tool)) {
    const norm = normalizePlacement(transform, pl);
    if (norm.status !== "ok") throw new Error(`normalize refused for ${occ}`);
    pivot[occ] = norm.placement;
  }
  const reloadedHolder = cloneJson(persisted.holder);
  const recovered = recoverToolPlacements(reloadedHolder, transform.view, pivot, true);
  expect(recovered.status).toBe("ok");
  if (recovered.status !== "ok") throw new Error("recover refused");
  for (const [occ, expected] of Object.entries(tool)) expectWithinOneUnit(recovered.placements[occ]!, expected);
  return { pivot, recovered, holder: reloadedHolder };
}

describe("placement-transform (SH3 erratum)", () => {
  it("persists and reloads a translated origin and recovers boxes and ordered routes", () => {
    const transform: ViewPlacementTransform = {
      view: "v-translate", frame: SPARX_GEOM_FRAME, origin: [50, -30], scale: 1, mirror: false,
    };
    const tool: Readonly<Record<string, Placement>> = {
      "occ-a": { box: [80, 10, 120, 40] },
      "occ-e": { waypoints: [[200, 30], [240, 30], [240, -10], [300, -10]] },
    };
    const { pivot } = roundTrip(transform, tool);
    expect(pivot["occ-a"]).toEqual({ box: [30, 40, 120, 40] });
    expect(pivot["occ-e"]).toEqual({ waypoints: [[150, 60], [190, 60], [190, 20], [250, 20]] });
  });

  it("recovers scale 2 from origin (100,200) after reload when pivot alone loses origin and scale", () => {
    const transform: ViewPlacementTransform = {
      view: "v-scale", frame: SPARX_GEOM_FRAME, origin: [100, 200], scale: 2, mirror: false,
    };
    const tool: Readonly<Record<string, Placement>> = {
      "occ-box": { box: [100, 200, 50, 30] },
      "occ-bend": { waypoints: [[100, 200], [150, 240], [220, 240]] },
    };
    const { pivot } = roundTrip(transform, tool);
    expect(pivot["occ-box"]).toEqual({ box: [0, 0, 100, 60] });
    expect(pivot["occ-bend"]).toEqual({ waypoints: [[0, 0], [100, 80], [240, 80]] });
  });

  it("persists mirror and mirrored extentHeight and recovers y-up coordinates within one unit", () => {
    const tool: Readonly<Record<string, Placement>> = {
      "occ-node": { box: [120, 40, 60, 30] },
      "occ-route": { waypoints: [[120, 40], [180, 110], [240, 500]] },
    };
    const extentHeight = computeExtentHeight(tool);
    expect(extentHeight).toBe(500);
    const transform: ViewPlacementTransform = {
      view: "v-mirror", frame: SPARX_GEOM_FRAME, origin: [100, 200], scale: 2, mirror: true, extentHeight: extentHeight!,
    };
    const { pivot } = roundTrip(transform, tool);
    expect(pivot["occ-node"]).toEqual({ box: [40, 460, 120, 60] });
    expect(pivot["occ-route"]).toEqual({ waypoints: [[40, 520], [160, 380], [280, -400]] });
    expect(invertPlacement(transform, pivot["occ-node"]!)).toEqual({ status: "ok", placement: tool["occ-node"] });
  });

  it("refuses stateless recovery when holder storage or the view record is missing", () => {
    const pivot = { "occ-1": { box: [0, 0, 100, 60] } as Placement };
    expect(loadViewTransform(undefined, "v-missing")).toMatchObject({
      status: "refused", diagnostics: [{ kind: "refused", code: "codec-input-missing" }],
    });
    expect(recoverToolPlacements(undefined, "v-missing", pivot, true)).toMatchObject({
      status: "refused", diagnostics: [{ kind: "refused", code: "codec-strict" }],
    });
    const other = persistViewTransform(undefined, {
      view: "v-other", frame: SPARX_GEOM_FRAME, origin: [0, 0], scale: 1, mirror: false,
    });
    if (other.status !== "ok") throw new Error("other view persist refused");
    expect(recoverToolPlacements(cloneJson(other.holder), "v-missing", pivot, true)).toMatchObject({
      status: "refused", diagnostics: [{ kind: "refused", code: "codec-strict" }],
    });
  });

  it("refuses tampered transform holder with codec-extension-tamper and rejects bad inputs", () => {
    const persisted = persistViewTransform(undefined, {
      view: "v1", frame: SPARX_GEOM_FRAME, origin: [100, 200], scale: 2, mirror: false,
    });
    if (persisted.status !== "ok") throw new Error("persist refused");
    const ext = persisted.holder.extensions[0]!;
    const flipped = (Number.parseInt(ext.payload.slice(0, 2), 16) ^ 0x01).toString(16).padStart(2, "0");
    const tampered = { ...persisted.holder, extensions: [{ ...ext, payload: flipped + ext.payload.slice(2) }] };
    expect(loadViewTransform(tampered, "v1")).toMatchObject({
      status: "refused", diagnostics: [{ kind: "refused", code: CODEC_EXTENSION_TAMPER }],
    });
    expect(recoverToolPlacements(tampered, "v1", { "occ-1": { box: [0, 0, 10, 10] } }, true)).toMatchObject({
      status: "refused", diagnostics: [{ kind: "refused", code: CODEC_EXTENSION_TAMPER }],
    });
    expect(persistViewTransform(undefined, {
      view: "v1", frame: "wrong/1" as typeof SPARX_GEOM_FRAME, origin: [0, 0], scale: 1, mirror: false,
    })).toMatchObject({ status: "refused", diagnostics: [{ code: "codec-frame-unsupported" }] });
    expect(persistViewTransform(undefined, {
      view: "v1", frame: SPARX_GEOM_FRAME, origin: [0, 0], scale: 0, mirror: false,
    })).toMatchObject({ status: "refused", diagnostics: [{ code: "codec-input-invalid" }] });
    expect(persistViewTransform(undefined, {
      view: "v1", frame: SPARX_GEOM_FRAME, origin: [0, 0], scale: 1, mirror: true,
    })).toMatchObject({ status: "refused", diagnostics: [{ code: "codec-input-invalid" }] });
  });
});
