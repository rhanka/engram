import { describe, expect, it } from "vitest";
import type { NativeSemanticDocument } from "../src/ontology-guardian/diagram-native-types.js";
import type { DiagramProfileProjection } from "../src/ontology-guardian/digests.js";
import { exportDiagramToSheetRows } from "../src/sheet-ontology/diagram-export.js";
import { importSheetRowsToDiagram } from "../src/sheet-ontology/diagram-import.js";
import { NATIVE_DIAGRAM_PROFILE_PINS } from "../src/sheet-ontology/metamodel-pins.js";
import type { MetamodelResolver, NativeProfilePin, ResolvedMetamodel } from "../src/sheet-ontology/types.js";

// S9p prerequisite (S9 review B4, builder finding 5), SPEC_EVOL r3.2.1 §3.2: a relation whose
// declared role name is reserved (`profile | type | attributes | endpoints`) has no shorthand form,
// so export MUST write `endpoints: [{ role, target }]` and import MUST read that list back — the
// structural keys of the row are not shorthand, and the record round-trips unchanged.

const HEX = "aa".repeat(32);
const MARK = "format: engram.sheet-diagram/1\ndocumentId: document:demo\nschemaVersion:\n  major: 1\n  minor: 1\nrevision: 1\nmetamodel: mini\nref: 1.0.0\nprofileRefs: [mini@1]";
const ROLES = (names: readonly string[]): readonly unknown[] => names.map((role) => ({ role }));
const ATTRS: readonly unknown[] = [{ name: "weight", kind: "quantity" }, { name: "note", kind: "text" }];
const RELATIONS: readonly unknown[] = [
  { id: "retype", direction: "directed", roles: ROLES(["type", "source"]), attributes: [] },
  { id: "reattr", direction: "directed", roles: ROLES(["attributes", "source"]), attributes: [] },
  { id: "reprof", direction: "directed", roles: ROLES(["profile", "source"]), attributes: [] },
  { id: "rboth", direction: "directed", roles: ROLES(["type", "attributes"]), attributes: [] },
  { id: "rtern", direction: "directed", roles: ROLES(["type", "attributes", "profile"]), attributes: [] },
  // MAJOR-1 (a): `endpoints` is the fourth §3.2 reserved name; `RELATION`-level coverage skipped it.
  { id: "rend", direction: "directed", roles: ROLES(["endpoints", "source"]), attributes: [] },
  { id: "rq4", direction: "directed", roles: ROLES(["profile", "type", "attributes", "endpoints"]), attributes: [] },
  // MINOR-1: a populated attribute schema beside a role named `attributes`.
  { id: "rattrv", direction: "directed", roles: ROLES(["attributes", "source"]), attributes: ATTRS },
  // MAJOR-1 (b): both roles reserved, so `shorthandKeys` is empty and only the `endpoints` shape guard can refuse.
  { id: "rte", direction: "directed", roles: ROLES(["endpoints", "type"]), attributes: [] },
];
const SECONDARY: readonly unknown[] = [{ id: "reprof2", direction: "directed", roles: ROLES(["profile", "source"]), attributes: [] }];

function projectionOfId(profile: string, relationTypes: readonly unknown[]): DiagramProfileProjection {
  return { profile, completeness: "complete", entityTypes: [{ id: "node", label: "Node", attributes: [] }], portTypes: [], relationTypes, constraints: [], limits: {} } as unknown as DiagramProfileProjection;
}
function pinOf(metamodel: string, ref: string, profileId: string): NativeProfilePin {
  return { metamodel, ref, profileId, lifecycle: "draft", contentDigest: HEX, artifactDigest: HEX, engramPackageVersion: "0.0.0-test" };
}
function resolvedOf(metamodel: string, ref: string, profileId: string, relationTypes: readonly unknown[]): ResolvedMetamodel {
  return { metamodel, ref, profileId, contentDigest: HEX, projection: projectionOfId(profileId, relationTypes), sheetColumns: [], mapping: [], baseRef: null, nativeStatus: "native", pin: pinOf(metamodel, ref, profileId) };
}
const PRIMARY = resolvedOf("mini", "1.0.0", "mini@1", RELATIONS);
const SECOND = resolvedOf("big", "2.0.0", "big@2", SECONDARY);
const RESOLVER: MetamodelResolver = {
  resolve: (m, r) => [PRIMARY, SECOND].find((x) => x.metamodel === m && x.ref === r) ?? null,
  resolveByProfileId: (id) => [PRIMARY, SECOND].filter((x) => x.profileId === id),
  listPins: () => NATIVE_DIAGRAM_PROFILE_PINS,
};

function relationOf(type: string, endpointRoles: readonly string[], profile = "mini@1", attributes: Record<string, unknown> = {}): Record<string, unknown> {
  const endpoints = endpointRoles.map((role, index) => ({ role, target: index % 2 === 0 ? "entity:a" : "entity:b" }));
  return { id: "relation:r", profile, type, endpoints, attributes };
}
function documentOf(relation: Record<string, unknown>): NativeSemanticDocument {
  return { documentId: "document:demo", schemaVersion: { major: 1, minor: 1 }, revision: 1, profileRefs: ["mini@1", "big@2"], typeDefinitions: {},
    entities: { "entity:a": { id: "entity:a", profile: "mini@1", type: "node", attributes: {} }, "entity:b": { id: "entity:b", profile: "mini@1", type: "node", attributes: {} } },
    relations: { "relation:r": relation }, ports: {}, resources: {}, extensions: [] } as unknown as NativeSemanticDocument;
}
function exportOf(relation: Record<string, unknown>): string[][] {
  const out = exportDiagramToSheetRows({ document: documentOf(relation) } as never, RESOLVER);
  expect(out.ok, JSON.stringify(out).slice(0, 500)).toBe(true);
  return out.ok ? out.rows.map((row) => [...row]) : [];
}
/** §3.2: the explicit form the reserved-role contract forces — one `endpoints:` list, no role shorthand. */
function roundTrip(relation: Record<string, unknown>): void {
  const doc = documentOf(relation), rows = exportOf(relation);
  const back = importSheetRowsToDiagram(rows, RESOLVER);
  expect(back.ok, JSON.stringify(back).slice(0, 900)).toBe(true);
  if (!back.ok) return;
  expect(back.bundle.document).toEqual(doc);
  const again = exportDiagramToSheetRows(back.bundle, RESOLVER);
  expect(again.ok).toBe(true);
  if (again.ok) expect(again.rows).toEqual(rows);
}
const rowOf = (value: string): string[][] => [["type", "key", "value", "part"], ["meta", "engram.diagram", MARK], ["entity", "entity:a", "type: node\nattributes: {}"], ["relation", "relation:r", value]];

describe("S9p §3.2 reserved role names — explicit endpoints survive the round trip", () => {
  it("round-trips a relation whose role is named `type`", () => roundTrip(relationOf("retype", ["type", "source"])));
  it("round-trips a relation whose role is named `attributes`", () => roundTrip(relationOf("reattr", ["attributes", "source"])));
  it("round-trips a relation whose role is named `profile`", () => roundTrip(relationOf("reprof", ["profile", "source"])));
  it("round-trips a reserved `profile` role on a secondary profile (the row then carries a structural `profile`)", () => roundTrip(relationOf("reprof2", ["profile", "source"], "big@2")));
  it("round-trips two reserved roles together (`type` + `attributes`)", () => roundTrip(relationOf("rboth", ["type", "attributes"])));
  it("round-trips three reserved roles together, n-ary (`type` + `attributes` + `profile`)", () => roundTrip(relationOf("rtern", ["type", "attributes", "profile"])));
  it("round-trips a relation whose role is named `endpoints`", () => roundTrip(relationOf("rend", ["endpoints", "source"])));
  it("round-trips four reserved roles together, n-ary (`profile` + `type` + `attributes` + `endpoints`)", () => roundTrip(relationOf("rq4", ["profile", "type", "attributes", "endpoints"])));
  it("round-trips a populated `attributes` payload beside a role named `attributes`", () => roundTrip(relationOf("rattrv", ["attributes", "source"], "mini@1",
    { weight: { kind: "quantity", value: 12, unit: "kg" }, note: { kind: "text", value: "heavy" } })));
  it("pins the exported form: one `endpoints:` list, never a role shorthand key", () => {
    const value = exportOf(relationOf("rboth", ["type", "attributes"])).find((row) => row[0] === "relation")![2] ?? "";
    expect(value.match(/^endpoints:$/gm)).toHaveLength(1);
    expect(value).not.toMatch(/^type: entity:/m);
    expect(value).not.toMatch(/^attributes: entity:/m);
    expect(value).toContain("role: type");
    expect(value).toContain("role: attributes");
  });
  it("pins the exported form for a role named `endpoints`: one `endpoints:` list, never `endpoints: entity:...`", () => {
    const value = exportOf(relationOf("rend", ["endpoints", "source"])).find((row) => row[0] === "relation")![2] ?? "";
    expect(value.match(/^endpoints:$/gm)).toHaveLength(1);
    expect(value).not.toMatch(/^endpoints: entity:/m);
    expect(value).toContain("role: endpoints");
  });
});

describe("S9p §3.2 reserved role names — the refusal contract is unchanged", () => {
  it("still refuses a shorthand target written on a reserved role name", () => {
    const res = importSheetRowsToDiagram(rowOf("type: reprof\nprofile: mini@1\nsource: entity:a"), RESOLVER);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.diagnostics[0]).toMatchObject({ code: "sheet-attribute-codec-error", path: "/relations/relation:r/profile", message: "shorthand on reserved role" });
  });
  it("still refuses shorthand beside explicit endpoints for a non-reserved role", () => {
    const res = importSheetRowsToDiagram(rowOf("type: retype\nsource: entity:a\nendpoints:\n  - role: type\n    target: entity:b"), RESOLVER);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.diagnostics[0]).toMatchObject({ code: "sheet-attribute-codec-error", path: "/relations/relation:r/endpoints" });
  });
  // MAJOR-1 (b): with both roles reserved `shorthandKeys` is empty, so `endpoints:` is reached as a
  // shorthand-on-reserved-key attempt and only the endpoint shape guards can refuse it.
  it("still refuses a scalar endpoint written on `endpoints` when both roles are reserved", () => {
    const res = importSheetRowsToDiagram(rowOf("type: rte\nendpoints: entity:a"), RESOLVER);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.diagnostics[0]).toMatchObject({ code: "sheet-attribute-codec-error", path: "/relations/relation:r/endpoints", message: "endpoints must be a sequence" });
  });
  it("still refuses a bare target inside `endpoints` when both roles are reserved", () => {
    const res = importSheetRowsToDiagram(rowOf("type: rte\nendpoints:\n  - entity:a"), RESOLVER);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.diagnostics[0]).toMatchObject({ code: "sheet-attribute-codec-error", path: "/relations/relation:r/endpoints", message: "bad endpoint" });
  });
});
