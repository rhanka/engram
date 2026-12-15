import Ajv2020 from "ajv/dist/2020.js";
import { describe, expect, it } from "vitest";
import { geometryEntryDigest, verifyPivotGeometry } from "../../src/diagram-pivot/carrier-facets.js";
import {
  downgradePivotDocument, PIVOT_FORMAT_0_1_0, PIVOT_FORMAT_0_2_0, PIVOT_SCHEMA,
  validatePivotDocument, validatePivotPlacements,
} from "../../src/diagram-pivot/contract.js";
import { makeValidPivot } from "./fixtures.js";
type AnyDoc = Record<string, any>;
const oldReader = new Ajv2020({ strict: true, allErrors: true }).compile(PIVOT_SCHEMA);
const box = { x: 0, y: 0, width: 10, height: 10 };
function seal(d: AnyDoc): AnyDoc { d.geometry[0].digest = geometryEntryDigest(d.geometry[0]); return d; }
function flatDoc(): AnyDoc {
  const d = structuredClone(makeValidPivot()) as AnyDoc; d.format = PIVOT_FORMAT_0_2_0;
  d.elements = d.elements.map((e: AnyDoc, i: number) => ({ ...e, profile: "archimate@2", type: i === 0 ? "node" : "system-software" }));
  d.relations = [{ ...d.relations[0], profile: "archimate@2", type: "composition", ends: [{ role: "source", entity: "ent-1" }, { role: "target", entity: "ent-2" }] }];
  delete d.views[0].nodes[1].parent;
  d.geometry[0].provenance = { "occ-1": "approximate", "occ-2": "approximate", "occ-e1": "approximate" };
  return seal(d);
}
function nestedDoc(): AnyDoc {
  const d = flatDoc(); d.views[0].nodes[1].parent = "occ-1"; d.views[0].nodes[1].nestedBy = "rel-1"; return d;
}
const loss = (d: AnyDoc) => downgradePivotDocument(d);
const pathsOf = (r: ReturnType<typeof loss>): string[] => (r.status === "refused" ? r.diagnostics.map((x) => `${x.code} ${x.kind} ${x.path}`) : []);
describe("placement version upgrade (IP2.1)", () => {
  it("admits a zero-width box by shape but refuses it as degenerate-size through the placement validator", () => {
    const d = nestedDoc(); d.geometry[0].boxes["occ-1"].width = 0; seal(d);
    expect(validatePivotDocument(d).status).toBe("ok");
    expect(validatePivotPlacements(d)).toEqual({ status: "refused", diagnostics: [expect.objectContaining({ kind: "refused", code: "codec-placement-degenerate-size", path: "geometry[0].boxes.occ-1.width" })] });
  });
  it("reopens a positive-width upgraded box at the same coordinates", () => {
    const d = nestedDoc(); expect(validatePivotPlacements(d)).toMatchObject({ status: "ok", pivot: d });
  });
});
describe("pivot downgrade combined loss predicate (IP2.1)", () => {
  it("refuses nestedBy with approximate-only geometry at the nestedBy path", () => {
    expect(pathsOf(loss(nestedDoc()))).toEqual(["codec-pivot-downgrade-loss refused views[0].nodes[1].nestedBy"]);
  });
  it("refuses a zone at the zones path", () => {
    const d = flatDoc(); d.views[0].zones = [{ zone: "zone-1", members: ["occ-1"] }];
    expect(pathsOf(loss(d))).toEqual(["codec-pivot-downgrade-loss refused views[0].zones"]);
  });
  it("refuses a collapsed visual container in another profile at the collapsed path", () => {
    const d = structuredClone(makeValidPivot()) as AnyDoc; d.format = PIVOT_FORMAT_0_2_0; d.views[0].nodes[0].collapsed = true;
    expect(pathsOf(loss(d))).toEqual(["codec-pivot-downgrade-loss refused views[0].nodes[0].collapsed"]);
  });
  it("refuses author provenance at its provenance path", () => {
    const d = flatDoc(); d.geometry[0].origin = "preserved"; d.geometry[0].provenance["occ-1"] = "author"; seal(d);
    expect(pathsOf(loss(d))).toEqual(["codec-pivot-downgrade-loss refused geometry[0].provenance.occ-1"]);
  });
  it("refuses label entries at their labels path", () => {
    const d = flatDoc(); d.geometry[0].labels = { "occ-1": box }; seal(d);
    expect(pathsOf(loss(d))).toEqual(["codec-pivot-downgrade-loss refused geometry[0].labels.occ-1"]);
  });
  it("refuses a zone box with its declared zone at both paths", () => {
    const d = flatDoc(); d.views[0].zones = [{ zone: "zone-1", members: ["occ-1"] }];
    d.geometry[0].zoneBoxes = { "zone-1": box }; d.geometry[0].provenance["zone-1"] = "approximate"; seal(d);
    expect(pathsOf(loss(d))).toEqual(expect.arrayContaining(["codec-pivot-downgrade-loss refused views[0].zones", "codec-pivot-downgrade-loss refused geometry[0].zoneBoxes.zone-1"]));
  });
  it("collects view and placement blockers in one refusal before output", () => {
    const d = nestedDoc(); d.geometry[0].labels = { "occ-2": box }; seal(d);
    expect(pathsOf(loss(d))).toEqual(expect.arrayContaining(["codec-pivot-downgrade-loss refused views[0].nodes[1].nestedBy", "codec-pivot-downgrade-loss refused geometry[0].labels.occ-2"]));
  });
  it("downgrades flat approximate-only geometry, strips the three maps, omits empty zones and reseals", () => {
    const d = flatDoc(); d.views[0].zones = []; d.geometry[0].labels = {}; d.geometry[0].zoneBoxes = {}; seal(d);
    const before = structuredClone(d.geometry[0]); const r = loss(d); expect(r.status).toBe("ok"); if (r.status !== "ok") return;
    expect(r.pivot.format).toBe(PIVOT_FORMAT_0_1_0); expect(oldReader(r.pivot)).toBe(true); expect(verifyPivotGeometry(r.pivot).status).toBe("ok");
    expect(r.pivot.geometry![0]!.boxes).toEqual(before.boxes); expect(r.pivot.geometry![0]!.routes).toEqual(before.routes);
    expect(r.pivot.geometry![0]).not.toHaveProperty("labels"); expect(r.pivot.geometry![0]).not.toHaveProperty("zoneBoxes"); expect(r.pivot.geometry![0]).not.toHaveProperty("provenance");
    expect(r.pivot.views[0]).not.toHaveProperty("zones");
  });
});
