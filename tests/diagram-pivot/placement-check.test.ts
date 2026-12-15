import { describe, expect, it } from "vitest";
import { geometryEntryDigest, pivotFacetDigests, verifyPivotGeometry } from "../../src/diagram-pivot/carrier-facets.js";
import { PIVOT_FORMAT_0_2_0, validatePivotPlacements, type PivotGeometry } from "../../src/diagram-pivot/contract.js";
import { makeValidPivot } from "./fixtures.js";

const box = { x: 0, y: 0, width: 10, height: 10 };
const route = [{ x: 0, y: 0 }, { x: 10, y: 10 }];

function entry(changes: Partial<PivotGeometry> = {}): PivotGeometry {
  const geometry: PivotGeometry = {
    ...makeValidPivot().geometry![0]!, boxes: {}, routes: {}, ...changes,
  };
  return { ...geometry, digest: geometryEntryDigest(geometry) };
}

function documentWith(geometry: readonly PivotGeometry[], nested = false) {
  const legacy = makeValidPivot();
  const view = legacy.views[0]!;
  return {
    ...legacy, format: PIVOT_FORMAT_0_2_0, geometry,
    views: [{
      ...view, zones: [{ zone: "zone-1", members: ["occ-1"] }],
      nodes: [view.nodes[0]!, nested
        ? { ...view.nodes[1]!, nestedBy: "rel-1" }
        : { occurrence: "occ-2", entity: "ent-2" }],
    }],
    elements: legacy.elements.map((element, index) => ({
      ...element, profile: "archimate@2", type: index === 0 ? "node" : "system-software",
    })),
    relations: [{ ...legacy.relations[0]!, profile: "archimate@2", type: "composition" }],
  };
}

describe("IP2 placement semantics", () => {
  it.each([
    ["negative-size", "boxes.occ-1.width", { boxes: { "occ-1": { ...box, width: -1 } }, provenance: { "occ-1": "approximate" } }],
    ["degenerate-size", "labels.occ-e1.height", { labels: { "occ-e1": { ...box, height: 0 } }, provenance: { "occ-e1": "approximate" } }],
    ["degenerate-size", "zoneBoxes.zone-1.width", { zoneBoxes: { "zone-1": { ...box, width: 0 } }, provenance: { "zone-1": "approximate" } }],
    ["route-short", "routes.occ-e1", { routes: { "occ-e1": [route[0]!] }, provenance: { "occ-e1": "approximate" } }],
    ["unknown-view", "view", { view: "missing" }],
    ["unknown-occurrence", "boxes.missing", { boxes: { missing: box }, provenance: { missing: "approximate" } }],
    ["unknown-occurrence", "zoneBoxes.occ-1", { zoneBoxes: { "occ-1": box }, provenance: { "occ-1": "approximate" } }],
    ["wrong-kind", "routes.occ-1", { routes: { "occ-1": route }, provenance: { "occ-1": "approximate" } }],
    ["wrong-kind", "boxes.occ-e1", { boxes: { "occ-e1": box }, provenance: { "occ-e1": "approximate" } }],
    ["wrong-kind", "labels.zone-1", { labels: { "zone-1": box }, provenance: { "zone-1": "approximate" } }],
    ["duplicate", "routes.occ-1", { boxes: { "occ-1": box }, routes: { "occ-1": route }, provenance: { "occ-1": "approximate" } }],
    ["provenance-missing", "provenance.occ-1", { boxes: { "occ-1": box } }],
    ["provenance-missing", "provenance.occ-e1", { provenance: { "occ-e1": "approximate" } }],
  ] as const)("refuses %s at %s", (code, path, changes) => {
    expect(validatePivotPlacements(documentWith([entry(changes)]))).toMatchObject({
      status: "refused",
      diagnostics: expect.arrayContaining([expect.objectContaining({ kind: "refused", code: `codec-placement-${code}`, path: `geometry[0].${path}` })]),
    });
  });

  it.each([
    ["boxes.occ-1.z", { boxes: { "occ-1": { ...box, z: NaN } } }],
    ["labels.occ-1.x", { labels: { "occ-1": { ...box, x: Infinity } } }],
    ["routes.occ-e1[1].y", { routes: { "occ-e1": [route[0]!, { x: 0, y: -Infinity }] } }],
  ] as const)("refuses non-finite numeric input at %s", (path, changes) => {
    expect(validatePivotPlacements(documentWith([{ ...entry(), ...changes }]))).toMatchObject({
      status: "refused",
      diagnostics: [expect.objectContaining({ kind: "refused", code: "codec-placement-non-finite", path: `geometry[0].${path}` })],
    });
  });

  it("requires sole unknown-view for a repeated view entry", () => {
    const geometry = entry({ boxes: { "occ-1": box }, provenance: { "occ-1": "approximate" } });
    expect(validatePivotPlacements(documentWith([geometry, geometry]))).toEqual({
      status: "refused", diagnostics: [expect.objectContaining({ kind: "refused", code: "codec-placement-unknown-view", path: "geometry[1].view" })],
    });
  });

  it("requires sole duplicate for a node in boxes and routes", () => {
    const geometry = entry({ boxes: { "occ-1": box }, routes: { "occ-1": route }, provenance: { "occ-1": "approximate" } });
    expect(validatePivotPlacements(documentWith([geometry]))).toEqual({
      status: "refused", diagnostics: [expect.objectContaining({ kind: "refused", code: "codec-placement-duplicate", path: "geometry[0].routes.occ-1" })],
    });
  });

  it("refuses a coarse origin that disagrees with provenance", () => {
    expect(validatePivotPlacements(documentWith([entry({ origin: "preserved" })]))).toMatchObject({
      status: "refused", diagnostics: [expect.objectContaining({ code: "codec-input-invalid", path: "geometry[0].origin" })],
    });
  });

  function twoBoxes(x: number) {
    return entry({ boxes: { "occ-1": box, "occ-2": { ...box, x } }, provenance: {
      "occ-1": "approximate", "occ-2": "approximate",
    } });
  }

  it("leaves overlapping peers parent-free and flag-free", () => {
    const pivot = documentWith([twoBoxes(2)]);
    expect(validatePivotPlacements(pivot)).toEqual({ status: "ok", pivot });
  });

  it("allows nested overflow of exactly one scene unit", () => {
    const pivot = documentWith([twoBoxes(-1)], true);
    expect(validatePivotPlacements(pivot)).toEqual({ status: "ok", pivot });
  });

  it("flags a disjoint nested child with both keys and per-side overflow, preserving all digests", () => {
    const pivot = documentWith([twoBoxes(20)], true);
    const before = pivotFacetDigests(pivot);
    const result = validatePivotPlacements(pivot);
    expect(result).toMatchObject({ status: "ok", pivot, diagnostics: [{
      kind: "unverified", code: "codec-placement-outside-parent", path: "geometry[0].boxes.occ-2",
      key: "occ-2", parent: "occ-1", overflow: { left: 0, top: 0, right: 20, bottom: 0 },
    }] });
    if (result.status === "ok") expect(pivotFacetDigests(result.pivot)).toEqual(before);
    expect(verifyPivotGeometry(pivot).status).toBe("ok");
  });

  it("allows unplaced children and labels that extend beyond their hosts", () => {
    const geometry = entry({ origin: "preserved", boxes: { "occ-1": box }, labels: { "occ-1": { ...box, x: 100 } },
      provenance: { "occ-1": "author" } });
    const pivot = documentWith([geometry], true);
    expect(validatePivotPlacements(pivot)).toEqual({ status: "ok", pivot });
  });

  const authored = entry({ origin: "preserved", labels: { "occ-1": box }, zoneBoxes: { "zone-1": box },
    provenance: { "occ-1": "author", "zone-1": "approximate" } });
  it.each([
    ["labels", { labels: { "occ-1": { ...box, x: 1 } } }],
    ["zoneBoxes", { zoneBoxes: { "zone-1": { ...box, y: 1 } } }],
    ["provenance", { provenance: { "occ-1": "approximate", "zone-1": "approximate" } }],
  ] as const)("seals %s independently of model and view and checks the digest before semantics", (_map, changes) => {
    const original = documentWith([authored]);
    const tampered = documentWith([{ ...authored, ...changes }]);
    expect(validatePivotPlacements(original)).toEqual({ status: "ok", pivot: original });
    const before = pivotFacetDigests(original);
    const after = pivotFacetDigests(tampered);
    expect(after).toEqual({ ...before, geometry: expect.not.stringMatching(before.geometry) });
    expect(validatePivotPlacements(tampered)).toMatchObject({ status: "unverified", diagnostics: [
      expect.objectContaining({ code: "codec-carrier-mismatch", path: "geometry[0].digest" }),
    ] });
  });

  it("prioritizes closed shape errors and returns a result for unreadable inputs", () => {
    const geometry = { ...entry(), boxes: { "occ-1": { ...box, x: NaN, extra: true } } };
    expect(validatePivotPlacements(documentWith([geometry]))).toMatchObject({ status: "refused", diagnostics: [
      expect.objectContaining({ code: "codec-input-invalid", path: "geometry[0].boxes.occ-1.extra" }),
    ] });
    for (const bad of [null, {}, 42, new Proxy({}, { get: () => { throw Error("unreadable"); } })]) {
      expect(validatePivotPlacements(bad).status).toBe("refused");
    }
  });
});
