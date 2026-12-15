// RED SH3: occurrence-keyed Placement covers boxes and ordered waypoints.
import { describe, expect, it } from "vitest";
import type { Placement } from "../../src/diagram-pivot/port-change.js";
import {
  SPARX_GEOM_FRAME,
  openViewPlacements,
  sealViewPlacements,
  validatePlacement,
} from "../../src/diagram-pivot/sparx-geom.js";

const cloneJson = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

describe("sparx placement geometry (SH3)", () => {
  it("preserves a box unchanged across a round trip, keyed by occurrence", () => {
    const placements: Readonly<Record<string, Placement>> = {
      "occ-node-1": { box: [120, 80, 180, 64] },
      "occ-node-2": { box: [-40, -15.5, 90, 42] },
    };
    const sealed = sealViewPlacements({ view: "v1", frame: SPARX_GEOM_FRAME, placements });
    expect(sealed.status).toBe("ok");
    if (sealed.status !== "ok") throw new Error("box seal refused");
    const reloaded = cloneJson(sealed.viewPlacements);
    const opened = openViewPlacements(reloaded, sealed.digest);
    expect(opened.status).toBe("ok");
    if (opened.status !== "ok") throw new Error("box open refused");
    expect(opened.digest).toBe(sealed.digest);
    expect(opened.viewPlacements.frame).toBe("engram-scene-px/1");
    expect(opened.viewPlacements.placements["occ-node-1"]).toEqual({ box: [120, 80, 180, 64] });
    expect(opened.viewPlacements.placements["occ-node-2"]).toEqual({ box: [-40, -15.5, 90, 42] });
  });

  it("preserves every waypoint of a bent connector in exact order", () => {
    // Non-monotonic bend path: sorting or simplifying would alter the polyline.
    const route: Placement = {
      waypoints: [[300, 112], [360, 112], [360, 40], [220, 40], [220, 210], [150, 210]],
    };
    const sealed = sealViewPlacements({
      view: "v1",
      frame: SPARX_GEOM_FRAME,
      placements: { "occ-edge-1": route },
    });
    expect(sealed.status).toBe("ok");
    if (sealed.status !== "ok") throw new Error("route seal refused");
    const reloaded = cloneJson(sealed.viewPlacements);
    const opened = openViewPlacements(reloaded, sealed.digest);
    expect(opened.status).toBe("ok");
    if (opened.status !== "ok") throw new Error("route open refused");
    expect(opened.viewPlacements.placements["occ-edge-1"]).toEqual(route);
  });

  it("refuses unsupported frames, invalid boxes, short routes and digest mismatches", () => {
    const wrongFrame = sealViewPlacements({
      view: "v1", frame: "tool-custom/1" as typeof SPARX_GEOM_FRAME, placements: {},
    });
    expect(wrongFrame).toMatchObject({
      status: "refused", diagnostics: [{ kind: "refused", code: "codec-frame-unsupported", path: "frame" }],
    });
    expect(validatePlacement({ box: [0, 0, -10, 20] })).toMatchObject({
      status: "refused", diagnostics: [{ kind: "refused", code: "codec-input-invalid" }],
    });
    expect(validatePlacement({ box: [0, Number.NaN, 10, 20] })).toMatchObject({
      status: "refused", diagnostics: [{ kind: "refused", code: "codec-input-invalid" }],
    });
    expect(validatePlacement({ waypoints: [[10, 20]] })).toMatchObject({
      status: "refused", diagnostics: [{ kind: "refused", code: "codec-input-invalid" }],
    });
    const ok = sealViewPlacements({
      view: "v1", frame: SPARX_GEOM_FRAME, placements: { "occ-1": { box: [1, 2, 3, 4] } },
    });
    if (ok.status !== "ok") throw new Error("valid placement refused");
    const moved = { ...cloneJson(ok.viewPlacements), placements: { "occ-1": { box: [2, 2, 3, 4] } } };
    expect(openViewPlacements(moved, ok.digest)).toMatchObject({
      status: "refused", diagnostics: [{ kind: "refused", code: "codec-input-invalid", path: "digest" }],
    });
  });
});
