import { describe, expect, it } from "vitest";
import { geometryEntryDigest } from "../../src/diagram-pivot/carrier-facets.js";
import { downgradePivotDocument, PIVOT_FORMAT_0_2_0, validatePivotPlacements, type PivotGeometry } from "../../src/diagram-pivot/contract.js";
import { makeValidPivot } from "./fixtures.js";
type AnyDoc = Record<string, any>;
const box = { x: 0, y: 0, width: 10, height: 10 };
const route = [{ x: 0, y: 0 }, { x: 10, y: 10 }];
function entry(changes: Partial<PivotGeometry> = {}): PivotGeometry {
  const base: AnyDoc = { ...makeValidPivot().geometry![0]!, boxes: {}, routes: {}, labels: {}, zoneBoxes: {}, ...changes };
  return { ...base, digest: geometryEntryDigest(base) } as PivotGeometry;
}
function documentWith(geometry: readonly PivotGeometry[]): AnyDoc {
  const legacy = makeValidPivot(); const view = legacy.views[0]!;
  return {
    ...legacy, format: PIVOT_FORMAT_0_2_0, geometry,
    views: [{ ...view, zones: [{ zone: "zone-1", members: ["occ-1"] }], nodes: [view.nodes[0]!, { occurrence: "occ-2", entity: "ent-2" }] }],
    elements: legacy.elements.map((element, index) => ({ ...element, profile: "archimate@2", type: index === 0 ? "node" : "system-software" })),
    relations: [{ ...legacy.relations[0]!, profile: "archimate@2", type: "composition" }],
  };
}
const validEntry = (): PivotGeometry => entry({ boxes: { "occ-1": box, "occ-2": box }, routes: { "occ-e1": route }, provenance: { "occ-1": "approximate", "occ-2": "approximate", "occ-e1": "approximate" } });
describe("r1 placement review witnesses", () => {
  it("r1_unknown_occurrence_with_nan_yields_sole_unknown_occurrence", () => {
    const bad = { ...validEntry(), boxes: { missing: { ...box, x: NaN } }, routes: {}, provenance: { missing: "approximate" } } as PivotGeometry;
    const r = validatePivotPlacements(documentWith([bad]));
    expect(r.status).toBe("refused");
    if (r.status === "refused") expect(r.diagnostics).toEqual([expect.objectContaining({ code: "codec-placement-unknown-occurrence", path: "geometry[0].boxes.missing" })]);
  });
  it("r1_repeated_view_with_nan_yields_sole_unknown_view", () => {
    const repeated = { ...validEntry(), boxes: { "occ-1": { ...box, x: NaN } } } as PivotGeometry;
    const r = validatePivotPlacements(documentWith([validEntry(), repeated]));
    expect(r.status).toBe("refused");
    if (r.status === "refused") expect(r.diagnostics).toEqual([expect.objectContaining({ code: "codec-placement-unknown-view", path: "geometry[1].view" })]);
  });
  it("r1_origin_not_emitted_after_provenance_key_refusal", () => {
    const bad = entry({ origin: "preserved", boxes: { "occ-1": box }, provenance: {} });
    const r = validatePivotPlacements(documentWith([bad]));
    expect(r.status).toBe("refused");
    if (r.status === "refused") expect(r.diagnostics).toEqual([expect.objectContaining({ code: "codec-placement-provenance-missing", path: "geometry[0].provenance.occ-1" })]);
  });
  it("r1_downgrade_blocker_sequence_permutation_invariant", () => {
    const mk = (labels: AnyDoc): AnyDoc => {
      const d = documentWith([validEntry()]); d.views[0].zones = [];
      const g = { ...d.geometry[0], labels, provenance: { "occ-1": "approximate" } };
      d.geometry = [{ ...g, digest: geometryEntryDigest(g) }];
      return d;
    };
    const paths = (d: AnyDoc): string[] => { const r = downgradePivotDocument(d); return r.status === "refused" ? r.diagnostics.map((x) => `${x.code} ${x.path}`) : []; };
    const forward = paths(mk({ a: box, b: box }));
    const reversed = paths(mk({ b: box, a: box }));
    expect(forward).toEqual(["codec-pivot-downgrade-loss geometry[0].labels.a", "codec-pivot-downgrade-loss geometry[0].labels.b"]);
    expect(reversed).toEqual(forward);
  });
});
