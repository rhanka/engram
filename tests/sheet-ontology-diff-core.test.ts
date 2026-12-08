import { describe, expect, it } from "vitest";
import type { DiagramProfileProjection } from "../src/ontology-guardian/digests.js";
import { diffMetamodelCore } from "../src/sheet-ontology/metamodel-diff-core.js";
import type { ResolvedMetamodel } from "../src/sheet-ontology/types.js";

// S4a RED: core gap diffs (§2.3 categories 1–5 + limit-changed; §3.1 candidate).
// Envelope/baseline resolution/rename matching/matrix samples stay S4b.

const HEX = "ab".repeat(32);

function proj(over: Partial<Record<string, unknown>> = {}): DiagramProfileProjection {
  return {
    profile: "mini@1",
    completeness: "complete",
    entityTypes: [],
    portTypes: [],
    relationTypes: [],
    constraints: [],
    limits: {},
    ...over,
  } as DiagramProfileProjection;
}

function res(p: DiagramProfileProjection | null): ResolvedMetamodel {
  return {
    metamodel: "mini",
    ref: "1.0.0",
    profileId: p?.profile ?? "mini@1",
    contentDigest: HEX,
    projection: p,
    sheetColumns: [],
    mapping: [],
    baseRef: null,
    nativeStatus: "custom-unlinked",
    pin: null,
  };
}

// diff(native, custom) — candidate first per §3.1 (`diffMetamodelCore(candidate, baseline)`).
function diff(native: DiagramProfileProjection | null, custom: DiagramProfileProjection | null) {
  return diffMetamodelCore(res(custom), res(native));
}

function kinds(gaps: readonly { readonly kind: string }[]): string[] {
  return gaps.map((g) => g.kind);
}

function byKind(gaps: readonly { readonly kind: string; readonly subjectPath: string }[], kind: string) {
  return gaps.find((g) => g.kind === kind);
}

const nameAttr = (extra: Record<string, unknown> = {}) => ({ name: "name", kind: "text", required: true, maxLength: 200, ...extra });
const entity = (over: Record<string, unknown> = {}) => ({ id: "node", label: "Node", attributes: [nameAttr()], ...over });
const link = (over: Record<string, unknown> = {}) => ({
  id: "link",
  label: "Link",
  direction: "directed",
  roles: [
    { role: "source", cardinality: { min: 1, max: 1 }, targets: ["entity"] },
    { role: "target", cardinality: { min: 1, max: 1 }, targets: ["entity"] },
  ],
  attributes: [],
  ...over,
});
const port = (over: Record<string, unknown> = {}) => ({ id: "port", label: "Port", directions: ["in", "out"], attributes: [], ...over });

describe("sheet-ontology S4a core — identity, sorting, escaping (§2.3 GapEntry)", () => {
  it("returns no gaps for identical projections", () => {
    const p = proj({ entityTypes: [entity()], relationTypes: [link()], portTypes: [port()], limits: { maxEntities: 5 } });
    expect(diff(p, p)).toEqual([]);
  });

  it("returns no gaps when either projection is null (invalid carriage)", () => {
    expect(diff(null, proj())).toEqual([]);
    expect(diff(proj(), null)).toEqual([]);
  });

  it("derives id as kind + ':' + subjectPath and sorts by (subjectPath, kind, id)", () => {
    const native = proj({ entityTypes: [entity()], limits: { maxEntities: 5 } });
    const custom = proj({ profile: "mini@2", entityTypes: [entity({ label: "Node2" })], limits: { maxEntities: 9 } });
    const gaps = diff(native, custom);
    expect(kinds(gaps).sort()).toEqual(["completeness-changed", "limit-changed", "profile-id-changed", "type-label-changed"].filter((k) => k !== "completeness-changed"));
    for (const g of gaps) expect(g.id).toBe(`${g.kind}:${g.subjectPath}`);
    expect(gaps.map((g) => [g.subjectPath, g.kind, g.id])).toEqual([...gaps.map((g) => [g.subjectPath, g.kind, g.id])].sort((a, b) => {
      for (let i = 0; i < 3; i++) {
        const c = a[i]! < b[i]! ? -1 : a[i]! > b[i]! ? 1 : 0;
        if (c !== 0) return c;
      }
      return 0;
    }));
    expect(diff(native, custom).map((g) => g.kind)).toContain("profile-id-changed");
    expect(byKind(gaps, "profile-id-changed")?.subjectPath).toBe("/profile");
    expect(byKind(gaps, "limit-changed")?.subjectPath).toBe("/limits/maxEntities");
  });

  it("escapes ~ and / in type ids per RFC 6901", () => {
    const native = proj({ entityTypes: [] });
    const custom = proj({ entityTypes: [entity({ id: "a/b~c" })] });
    const gaps = diff(native, custom);
    expect(byKind(gaps, "entity-type-added")?.subjectPath).toBe("/entityTypes/a~1b~0c");
  });

  it("carries severity, mappingState, native/custom value and message on every entry", () => {
    const gaps = diff(proj(), proj({ entityTypes: [entity()] }));
    expect(gaps).toHaveLength(1);
    expect(gaps[0]).toMatchObject({ kind: "entity-type-added", severity: "compatible", mappingState: "unmapped", subjectPath: "/entityTypes/node" });
    expect(gaps[0]?.customValue).toBeTruthy();
    expect(gaps[0]?.nativeValue).toBeUndefined();
    expect(typeof gaps[0]?.message).toBe("string");
    expect(gaps[0]?.message.length).toBeGreaterThan(0);
  });
});

describe("sheet-ontology S4a core — profile/completeness (§2.3 cat 1)", () => {
  it("flags profile-id-changed and completeness-changed", () => {
    const gaps = diff(proj({ profile: "mini@1", completeness: "complete" }), proj({ profile: "mini@2", completeness: "skeleton" }));
    expect(byKind(gaps, "profile-id-changed")).toMatchObject({ subjectPath: "/profile", severity: "breaking", nativeValue: "mini@1", customValue: "mini@2" });
    expect(byKind(gaps, "completeness-changed")).toMatchObject({ subjectPath: "/completeness", severity: "breaking", nativeValue: "complete", customValue: "skeleton" });
  });
});

describe("sheet-ontology S4a core — entity types, labels, flags (§2.3 cat 2)", () => {
  it("flags entity-type-added (compatible) and entity-type-removed (breaking)", () => {
    expect(byKind(diff(proj(), proj({ entityTypes: [entity()] })), "entity-type-added")).toMatchObject({ severity: "compatible" });
    expect(byKind(diff(proj({ entityTypes: [entity()] }), proj()), "entity-type-removed")).toMatchObject({ severity: "breaking", subjectPath: "/entityTypes/node" });
  });

  it("flags type-label-changed as info/not-needed on the label path", () => {
    const gaps = diff(proj({ entityTypes: [entity({ label: "Node" })] }), proj({ entityTypes: [entity({ label: "Renamed" })] }));
    expect(byKind(gaps, "type-label-changed")).toMatchObject({ subjectPath: "/entityTypes/node/label", severity: "info", mappingState: "not-needed", nativeValue: "Node", customValue: "Renamed" });
  });

  it("flags entity-type-flag-changed for container/abstract/supertypes", () => {
    const native = proj({ entityTypes: [entity({ container: true, supertypes: ["element"] })] });
    const custom = proj({ entityTypes: [entity({ abstract: true, supertypes: ["element", "other"] })] });
    expect(byKind(diff(native, custom), "entity-type-flag-changed")).toMatchObject({ subjectPath: "/entityTypes/node", severity: "breaking" });
    expect(byKind(diff(proj({ entityTypes: [entity()] }), proj({ entityTypes: [entity({ container: true })] })), "entity-type-flag-changed")).toMatchObject({ subjectPath: "/entityTypes/node", severity: "breaking" });
    expect(byKind(diff(proj({ entityTypes: [entity()] }), proj({ entityTypes: [entity({ abstract: true })] })), "entity-type-flag-changed")).toMatchObject({ subjectPath: "/entityTypes/node", severity: "breaking" });
    expect(byKind(diff(proj({ entityTypes: [entity()] }), proj({ entityTypes: [entity({ supertypes: ["element"] })] })), "entity-type-flag-changed")).toMatchObject({ subjectPath: "/entityTypes/node", severity: "breaking" });
  });

  it("defers renames to S4b: identical-schema removed+added stay removed+added, never *-renamed", () => {
    const gaps = diff(proj({ entityTypes: [entity()] }), proj({ entityTypes: [entity({ id: "node2" })] }));
    expect(kinds(gaps)).toContain("entity-type-removed");
    expect(kinds(gaps)).toContain("entity-type-added");
    expect(kinds(gaps)).not.toContain("entity-type-renamed");
  });
});

describe("sheet-ontology S4a core — relation types (§2.3 cat 3)", () => {
  it("flags relation-type-added/removed", () => {
    expect(byKind(diff(proj(), proj({ relationTypes: [link()] })), "relation-type-added")).toMatchObject({ severity: "compatible" });
    expect(byKind(diff(proj({ relationTypes: [link()] }), proj()), "relation-type-removed")).toMatchObject({ severity: "breaking" });
  });

  it("flags relation-direction-changed and relation-hierarchy-changed", () => {
    expect(byKind(diff(proj({ relationTypes: [link()] }), proj({ relationTypes: [link({ direction: "undirected" })] })), "relation-direction-changed")).toMatchObject({ subjectPath: "/relationTypes/link/direction", severity: "breaking" });
    const withH = link({ hierarchy: { id: "h", shape: "tree", parentRole: "source", childRole: "target" } });
    expect(byKind(diff(proj({ relationTypes: [link()] }), proj({ relationTypes: [withH] })), "relation-hierarchy-changed")).toMatchObject({ subjectPath: "/relationTypes/link/hierarchy", severity: "breaking" });
  });

  it("flags relation-endpoint-changed on role/target/cardinality (widening is breaking)", () => {
    const narrowed = link({ roles: [{ role: "source", cardinality: { min: 1, max: 1 }, targets: ["entity"] }, { role: "target", cardinality: { min: 2, max: 1 }, targets: ["entity"] }] });
    expect(byKind(diff(proj({ relationTypes: [link()] }), proj({ relationTypes: [narrowed] })), "relation-endpoint-changed")).toMatchObject({ severity: "breaking" });
    const widened = link({ roles: [{ role: "source", cardinality: { min: 1, max: 5 }, targets: ["entity"] }, { role: "target", cardinality: { min: 1, max: 1 }, targets: ["entity"] }] });
    expect(byKind(diff(proj({ relationTypes: [link()] }), proj({ relationTypes: [widened] })), "relation-endpoint-changed")).toMatchObject({ severity: "breaking" });
  });
});

describe("sheet-ontology S4a core — attribute fields (§2.3 cat 4)", () => {
  it("flags field-added optional (compatible) vs required (breaking), field-removed breaking", () => {
    const opt = entity({ attributes: [nameAttr(), { name: "note", kind: "text" }] });
    const req = entity({ attributes: [nameAttr(), { name: "note", kind: "text", required: true }] });
    expect(byKind(diff(proj({ entityTypes: [entity()] }), proj({ entityTypes: [opt] })), "field-added")).toMatchObject({ severity: "compatible", subjectPath: "/entityTypes/node/attributes/note" });
    expect(byKind(diff(proj({ entityTypes: [entity()] }), proj({ entityTypes: [req] })), "field-added")).toMatchObject({ severity: "breaking" });
    expect(byKind(diff(proj({ entityTypes: [opt] }), proj({ entityTypes: [entity()] })), "field-removed")).toMatchObject({ severity: "breaking" });
  });

  it("flags field-required-changed both directions", () => {
    const without = entity({ attributes: [{ name: "name", kind: "text", maxLength: 200 }] });
    expect(byKind(diff(proj({ entityTypes: [without] }), proj({ entityTypes: [entity()] })), "field-required-changed")).toMatchObject({ severity: "breaking" });
    expect(byKind(diff(proj({ entityTypes: [entity()] }), proj({ entityTypes: [without] })), "field-required-changed")).toMatchObject({ severity: "compatible" });
  });

  it("flags field-kind-changed and field-kind-unknown (outside the 8 M3 kinds)", () => {
    const asNum = entity({ attributes: [{ name: "name", kind: "quantity", units: ["unit"] }] });
    expect(byKind(diff(proj({ entityTypes: [entity()] }), proj({ entityTypes: [asNum] })), "field-kind-changed")).toMatchObject({ severity: "breaking" });
    const unknown = entity({ attributes: [{ name: "name", kind: "magic" }] });
    expect(byKind(diff(proj({ entityTypes: [entity()] }), proj({ entityTypes: [unknown] })), "field-kind-unknown")).toMatchObject({ severity: "breaking" });
  });

  it("flags field-enum-changed and field-constraint-changed", () => {
    const enumNative = entity({ attributes: [{ name: "state", kind: "enum", values: ["a", "b"] }] });
    const enumCustom = entity({ attributes: [{ name: "state", kind: "enum", values: ["a", "b", "c"] }] });
    expect(byKind(diff(proj({ entityTypes: [enumNative] }), proj({ entityTypes: [enumCustom] })), "field-enum-changed")).toMatchObject({ severity: "breaking" });
    const tightened = entity({ attributes: [nameAttr({ maxLength: 50 })] });
    expect(byKind(diff(proj({ entityTypes: [entity()] }), proj({ entityTypes: [tightened] })), "field-constraint-changed")).toMatchObject({ severity: "breaking" });
    const unitless = entity({ attributes: [{ name: "weight", kind: "quantity", units: ["unit"] }] });
    const units = entity({ attributes: [{ name: "weight", kind: "quantity", units: ["unit", "s"] }] });
    expect(byKind(diff(proj({ entityTypes: [unitless] }), proj({ entityTypes: [units] })), "field-constraint-changed")).toBeTruthy();
  });

  it("diffs relation and port attributes through the same field-* kinds", () => {
    const relNative = proj({ relationTypes: [link({ attributes: [{ name: "weight", kind: "quantity", units: ["unit"] }] })] });
    const relCustom = proj({ relationTypes: [link({ attributes: [] })] });
    expect(byKind(diff(relNative, relCustom), "field-removed")).toMatchObject({ subjectPath: "/relationTypes/link/attributes/weight" });
    const portCustom = proj({ portTypes: [port({ attributes: [{ name: "label", kind: "text" }] })] });
    expect(byKind(diff(proj({ portTypes: [port()] }), portCustom), "field-added")).toMatchObject({ subjectPath: "/portTypes/port/attributes/label" });
  });
});

describe("sheet-ontology S4a core — port types and limits (§2.3 cats 5–6)", () => {
  it("flags port-type-added/removed/changed (labels use type-label-changed)", () => {
    expect(byKind(diff(proj(), proj({ portTypes: [port()] })), "port-type-added")).toMatchObject({ severity: "compatible" });
    expect(byKind(diff(proj({ portTypes: [port()] }), proj()), "port-type-removed")).toMatchObject({ severity: "breaking" });
    expect(byKind(diff(proj({ portTypes: [port()] }), proj({ portTypes: [port({ directions: ["in"] })] })), "port-type-changed")).toMatchObject({ subjectPath: "/portTypes/port", severity: "breaking" });
    expect(byKind(diff(proj({ portTypes: [port({ label: "Port" })] }), proj({ portTypes: [port({ label: "Port2" })] })), "type-label-changed")).toMatchObject({ subjectPath: "/portTypes/port/label", severity: "info" });
    expect(byKind(diff(proj({ portTypes: [port({ attributes: [{ name: "x", kind: "text" }] })] }), proj({ portTypes: [port()] })), "port-type-changed")).toBeUndefined();
  });

  it("flags limit-changed per limit key", () => {
    const gaps = diff(proj({ limits: { maxEntities: 5, maxRelations: 10, maxEndpointsPerRelation: 2 } }), proj({ limits: { maxEntities: 6, maxRelations: 11, maxEndpointsPerRelation: 3 } }));
    expect(gaps.filter((g) => g.kind === "limit-changed").map((g) => g.subjectPath)).toEqual(["/limits/maxEndpointsPerRelation", "/limits/maxEntities", "/limits/maxRelations"]);
  });

  it("ignores constraints in core (S4b owns constraint/matrix diff)", () => {
    const native = proj({ constraints: [{ kind: "hierarchy", relationType: "link" }] });
    const custom = proj({ constraints: [] });
    expect(diff(native, custom)).toEqual([]);
  });
});
