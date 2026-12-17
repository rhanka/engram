import { describe, expect, it } from "vitest";
import { canonicalBytes } from "../../src/ontology-guardian/canonical.js";
import { diff } from "../../src/diagram-pivot/diff.js";
import { alpha, baselineCarrier, beta, KEY_ALPHA, KEY_BETA, KEY_LINK, link, observation, section } from "./diff-fixtures.js";
import { fromEMU, sceneTransform, toEMU } from "../../src/diagram-pivot/pptx/transform.js";

const scene = { x: -2, y: 3, width: 10, height: 5 };
const slot = { x: 100, y: 40, width: 80, height: 80 };
const placements = {
  node: { box: [-1.81, 3.19, 2.49, 1.13] },
  edge: { waypoints: [[0.07, 5.99], [6.44, 7.2]] },
} as const;

describe("pptx-transform", () => {
  it("centres on either axis, accounting for both origins", () => {
    expect(sceneTransform(scene, slot)).toStrictEqual({
      status: "ok", forward: { scale: 8, dx: 116, dy: 36 }, inverse: { scale: 0.125, dx: -14.5, dy: -4.5 },
    });
    expect(sceneTransform(scene, { ...slot, height: 20 })).toMatchObject({
      status: "ok", forward: { scale: 4, dx: 128, dy: 28 },
    });
  });

  it("rounds positions and sizes separately and recovers exactly the quantised scene", () => {
    const transform = sceneTransform(scene, slot);
    if (transform.status !== "ok") throw Error("expected a transform");
    const written = toEMU(transform.forward, placements);
    expect(written).toEqual({ status: "ok", writtenEMU: {
      node: { box: { x: 102, y: 62, width: 20, height: 9 } },
      edge: { waypoints: [[117, 84], [168, 94]] },
    } });
    if (written.status !== "ok") throw Error("expected EMUs");
    const recovered = fromEMU(transform.inverse, written.writtenEMU);
    expect(recovered).toEqual({ status: "ok", placements: {
      node: { box: [-1.75, 3.25, 2.5, 1.125] },
      edge: { waypoints: [[0.125, 6], [6.5, 7.25]] },
    } });
    if (recovered.status !== "ok") throw Error("expected scene placements");
    expect(toEMU(transform.forward, recovered.placements)).toStrictEqual(written);
  });

  it("seals byte-identical placements with zero moves at a fractional scale", () => {
    const transform = sceneTransform({ ...scene, width: 13 }, slot);
    if (transform.status !== "ok") throw Error("expected a transform");
    const written = toEMU(transform.forward, {
      [KEY_ALPHA]: placements.node, [KEY_BETA]: { box: [6.44, 7.2, 1.4, 0.75] }, [KEY_LINK]: placements.edge,
    });
    if (written.status !== "ok") throw Error("expected EMUs");
    const sealed = fromEMU(transform.inverse, written.writtenEMU);
    if (sealed.status !== "ok") throw Error("expected a baseline");
    const codec = "pptx";
    const carrier = baselineCarrier({ codec, placements: sealed.placements });
    const read = JSON.parse(canonicalBytes({ inverse: transform.inverse, writtenEMU: written.writtenEMU }));
    const observed = fromEMU(read.inverse, read.writtenEMU);
    if (observed.status !== "ok") throw Error("expected observed placements");
    expect(canonicalBytes(observed.placements)).toBe(canonicalBytes(carrier.placements));
    const objects = [
      alpha({ placement: observed.placements[KEY_ALPHA] }),
      beta({ placement: observed.placements[KEY_BETA] }),
      link({ placement: observed.placements[KEY_LINK] }),
    ];
    expect(diff({ codec, sections: [section(carrier)], observation: observation(objects, { codec }) }))
      .toMatchObject({ status: "clean", changeList: { changes: [] } });
    expect(toEMU(transform.forward, observed.placements)).toStrictEqual(written);
  });

  it("normalizes negative zero before serialization, including rounded coordinates and inverse sizes", () => {
    const origin = { ...slot, x: 0, y: 0 };
    const transform = sceneTransform(origin, origin);
    if (transform.status !== "ok") throw Error("expected identity");
    expect.soft(transform.inverse.dx).toBe(0);
    expect.soft(transform.inverse.dy).toBe(0);
    expect.soft(toEMU(transform.forward, { route: { waypoints: [[-0.25, -0.5]] } }))
      .toEqual({ status: "ok", writtenEMU: { route: { waypoints: [[0, 0]] } } });
    expect.soft(fromEMU(transform.inverse, { node: { box: { ...origin, width: -0 } } }))
      .toEqual({ status: "ok", placements: { node: { box: [0, 0, 0, 80] } } });
  });

  it.each([0, -1, NaN, Infinity])("refuses invalid extents and scale %s in either direction", scale => {
    expect(sceneTransform({ ...scene, width: scale }, slot).status).toBe("refused");
    expect(sceneTransform(scene, { ...slot, height: scale }).status).toBe("refused");
    const affine = { scale, dx: 0, dy: 0 };
    expect(toEMU(affine, placements).status).toBe("refused");
    expect(fromEMU(affine, { edge: { waypoints: [[1, 2]] } }).status).toBe("refused");
  });

  it("rejects fractional or unsafe EMUs", () => {
    const affine = { scale: 1, dx: 0, dy: 0 };
    expect(fromEMU(affine, { node: { box: { ...slot, x: 1.2 } } }).status).toBe("refused");
    expect(fromEMU(affine, { edge: { waypoints: [[1, 2.1]] } }).status).toBe("refused");
    expect(toEMU(affine, { edge: { waypoints: [[1e20, 2]] } }).status).toBe("refused");
  });
});
