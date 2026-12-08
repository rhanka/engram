import { describe, expect, it } from "vitest";
import type { DiagramProfileProjection } from "../src/ontology-guardian/digests.js";
import { diffMetamodelAgainstNative } from "../src/sheet-ontology/metamodel-diff.js";
import type { GapEntry } from "../src/sheet-ontology/metamodel-diff.js";
import type { NativeProfilePin, ResolvedMetamodel } from "../src/sheet-ontology/types.js";

// S4b RED: constraint + matrix diff, rename matching, all-pairs suggestions,
// declaration-changed guard, envelope, baseline resolution (§2.3, §3.1).
// S4a core diff stays in metamodel-diff-core.ts; this file pins S4b duties.

const HEX_A = "aa".repeat(32);
const HEX_B = "bb".repeat(32);
const HEX_C = "cc".repeat(32);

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

function pin(metamodel: string, ref: string, digest = HEX_A, lifecycle: NativeProfilePin["lifecycle"] = "draft"): NativeProfilePin {
  const major = /^(0|[1-9][0-9]*)(?:[.-]|$)/.exec(ref)?.[1] ?? "1";
  return { metamodel, ref, profileId: `${metamodel}@${major}`, lifecycle, contentDigest: digest, artifactDigest: HEX_B, engramPackageVersion: "0.0.0" };
}

function res(over: Partial<ResolvedMetamodel> & { projection?: DiagramProfileProjection | null }): ResolvedMetamodel {
  const p = over.projection === undefined ? proj() : over.projection;
  return {
    metamodel: "mini",
    ref: "1.0.0",
    profileId: p?.profile ?? "mini@1",
    contentDigest: HEX_A,
    projection: p,
    sheetColumns: [],
    mapping: [],
    baseRef: null,
    nativeStatus: "custom-unlinked",
    pin: null,
    ...over,
  };
}

// diff(nativeProj, customProj, pins, candidate over, options) — candidate first.
function diff(
  native: DiagramProfileProjection | null,
  custom: DiagramProfileProjection | null,
  pins: readonly NativeProfilePin[] = [],
  candidateOver: Partial<ResolvedMetamodel> = {},
  options?: { nativeViewAdmissions?: unknown; candidateViewAdmissions?: unknown },
) {
  const candidate = res({ projection: custom, ...candidateOver });
  return diffMetamodelAgainstNative(candidate, pins, { baselineProjection: native, ...options });
}

function kinds(report: { gaps: readonly { kind: string }[] }): string[] {
  return report.gaps.map((g) => g.kind);
}

function byKind(report: { gaps: readonly GapEntry[] }, kind: string): GapEntry[] {
  return report.gaps.filter((g) => g.kind === kind);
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
const tuple = (r: string, s: string, t: string) => ({ relationType: r, sourceType: s, targetType: t });
const matrix = (tuples: unknown[] = [tuple("access", "a", "b")]) => ({ kind: "relationship-matrix", matrixId: "m-1", tuples });
const constraint = (over: Record<string, unknown> = {}) => ({ kind: "acyclic-hierarchy", hierarchyId: "h1", ...over });

describe("sheet-ontology S4b — envelope (§2.3 MetamodelGapReport/1)", () => {
  it("wraps candidate identity, baseline pin, summary and sorted gaps", () => {
    const base = pin("mini", "1.0.0");
    const report = diff(proj(), proj({ entityTypes: [entity()] }), [base], { pin: base, nativeStatus: "modified" });
    expect(report.format).toBe("engram.metamodel-gap-report/1");
    expect(report.candidate).toEqual({ metamodel: "mini", ref: "1.0.0", contentDigest: HEX_A, nativeStatus: "modified" });
    expect(report.baseline).toBe(base);
    expect(report.gaps).toHaveLength(1);
    expect(report.gaps[0]).toMatchObject({ kind: "entity-type-added", id: "entity-type-added:/entityTypes/node" });
    expect(report.summary).toEqual({ total: 1, breaking: 0, compatible: 1, info: 0, unmapped: 1, mapped: 0 });
    expect(report.renameSuggestions).toEqual([]);
  });

  it("sorts gaps by (subjectPath, kind, id) and counts severity/mappingState", () => {
    const base = pin("mini", "1.0.0");
    const report = diff(proj({ entityTypes: [entity()], limits: { maxEntities: 5 } }), proj({ profile: "mini@2", entityTypes: [entity({ label: "Node2" })], limits: { maxEntities: 9 } }), [base], { pin: base });
    const ordered = report.gaps.map((g) => [g.subjectPath, g.kind]);
    expect(ordered).toEqual([
      ["/entityTypes/node/label", "type-label-changed"],
      ["/limits/maxEntities", "limit-changed"],
      ["/profile", "profile-id-changed"],
    ]);
    expect(report.summary.breaking).toBe(2);
    expect(report.summary.info).toBe(1);
    expect(report.summary.total).toBe(report.gaps.length);
  });

  it("derives id as kind + ':' + subjectPath with #n suffixes for duplicate paths", () => {
    const native = proj({ constraints: [constraint({ note: "a" }), constraint({ note: "b" })] });
    const custom = proj({ constraints: [constraint({ note: "a2" }), constraint({ note: "b2" })] });
    const report = diff(native, custom, [pin("mini", "1.0.0")], { pin: pin("mini", "1.0.0") });
    const changed = byKind(report, "constraint-changed");
    expect(changed).toHaveLength(2);
    expect(changed.map((g) => g.id).sort()).toEqual(["constraint-changed:/constraints/acyclic-hierarchy:h1#1", "constraint-changed:/constraints/acyclic-hierarchy:h1#2"]);
  });

  it("returns summary-only report when baseline is null (custom-unlinked)", () => {
    const report = diff(proj(), proj({ entityTypes: [entity()] }), [], {});
    expect(report.baseline).toBeNull();
    expect(report.gaps).toEqual([]);
    expect(report.summary).toEqual({ total: 0, breaking: 0, compatible: 0, info: 0, unmapped: 0, mapped: 0 });
  });

  it("gates invalid carriage: null projection yields no gaps", () => {
    const base = pin("mini", "1.0.0");
    const report = diff(proj(), null, [base], { pin: base, nativeStatus: "invalid" });
    expect(report.gaps).toEqual([]);
  });
});

describe("sheet-ontology S4b — baseline resolution (§2.3 four steps)", () => {
  it("prefers explicit baseRef pin over the same-ref pin", () => {
    const same = pin("mini", "1.0.0", HEX_A);
    const baseRefPin = pin("mini", "1.0.0", HEX_C);
    const report = diff(proj(), proj(), [same, baseRefPin], { pin: same, baseRef: { metamodel: "mini", ref: "1.0.0", contentDigest: HEX_C } });
    // baseRef matches on the full triple (metamodel, ref, contentDigest).
    expect(report.baseline?.contentDigest).toBe(HEX_C);
  });

  it("falls back to candidate.pin, then to same (metamodel, ref) lookup", () => {
    const p = pin("mini", "1.0.0");
    expect(diff(proj(), proj(), [], { pin: p }).baseline).toBe(p);
    expect(diff(proj(), proj(), [p], {}).baseline).toBe(p);
  });

  it("picks max semver in the same major first, prerelease below release", () => {
    const pins = [pin("mini", "2.0.0"), pin("mini", "2.1.0"), pin("mini", "3.0.0")];
    const report = diff(proj(), proj(), pins, { ref: "2.5.0" });
    expect(report.baseline?.ref).toBe("2.1.0");
    const pre = [pin("mini", "2.0.0-alpha"), pin("mini", "2.0.0")];
    expect(diff(proj(), proj(), pre, { ref: "2.5.0" }).baseline?.ref).toBe("2.0.0");
  });

  it("breaks semver ties by UTF-16 contentDigest", () => {
    const pins = [pin("mini", "2.0.0", HEX_A), pin("mini", "2.0.0", HEX_B)];
    expect(diff(proj(), proj(), pins, {}).baseline?.contentDigest).toBe(HEX_B);
  });

  it("falls back to other majors when no same-major pin exists", () => {
    const pins = [pin("mini", "2.0.0"), pin("mini", "3.2.0")];
    expect(diff(proj(), proj(), pins, { ref: "4.0.0" }).baseline?.ref).toBe("3.2.0");
  });
});

describe("sheet-ontology S4b — constraints and bounded matrix diff (§2.3 cat 6)", () => {
  it("flags constraint-added (compatible) and constraint-removed (breaking)", () => {
    const base = pin("mini", "1.0.0");
    expect(byKind(diff(proj(), proj({ constraints: [constraint()] }), [base], { pin: base }), "constraint-added")).toMatchObject([{ severity: "compatible", subjectPath: "/constraints/acyclic-hierarchy:h1" }]);
    expect(byKind(diff(proj({ constraints: [constraint()] }), proj(), [base], { pin: base }), "constraint-removed")).toMatchObject([{ severity: "breaking" }]);
  });

  it("flags constraint-changed for same discriminator with different body", () => {
    const base = pin("mini", "1.0.0");
    const report = diff(proj({ constraints: [constraint({ note: "a" })] }), proj({ constraints: [constraint({ note: "b" })] }), [base], { pin: base });
    expect(byKind(report, "constraint-changed")).toMatchObject([{ severity: "breaking", subjectPath: "/constraints/acyclic-hierarchy:h1" }]);
    expect(kinds(report)).not.toContain("declaration-changed");
  });

  it("bounds matrix samples to 25 sorted by (relationType, sourceType, targetType)", () => {
    const many = (n: number) => Array.from({ length: n }, (_, i) => tuple("r", "s", `t${String(i).padStart(3, "0")}`));
    const native = matrix([tuple("r", "s", "t999")]);
    const custom = matrix(many(40));
    const base = pin("mini", "1.0.0");
    const report = diff(proj({ constraints: [native] }), proj({ constraints: [custom] }), [base], { pin: base });
    const changed = byKind(report, "constraint-changed")[0]!;
    const value = changed.customValue as { addedCount: number; removedCount: number; sampleAdded: unknown[]; sampleRemoved: unknown[] };
    expect(value.addedCount).toBe(40);
    expect(value.removedCount).toBe(1);
    expect(value.sampleAdded).toHaveLength(25);
    expect(value.sampleRemoved).toHaveLength(1);
    expect(changed.nativeValue).toEqual(value);
  });

  it("diffs matrix tuples added/removed as sorted samples", () => {
    const base = pin("mini", "1.0.0");
    const native = matrix([tuple("access", "a", "b"), tuple("access", "a", "c")]);
    const custom = matrix([tuple("access", "a", "c"), tuple("access", "a", "d")]);
    const changed = byKind(diff(proj({ constraints: [native] }), proj({ constraints: [custom] }), [base], { pin: base }), "constraint-changed")[0]!;
    const value = changed.customValue as { addedCount: number; removedCount: number; sampleAdded: unknown[]; sampleRemoved: unknown[] };
    expect(value).toMatchObject({ addedCount: 1, removedCount: 1 });
    expect(value.sampleAdded).toEqual([tuple("access", "a", "d")]);
    expect(value.sampleRemoved).toEqual([tuple("access", "a", "b")]);
  });
});

describe("sheet-ontology S4b — G0 rename matching and renameSuggestions (§2.3)", () => {
  it("emits entity-type-renamed only with an explicit rename mapping", () => {
    const base = pin("mini", "1.0.0");
    const report = diff(proj({ entityTypes: [entity()] }), proj({ entityTypes: [entity({ id: "node2" })] }), [base], { pin: base, mapping: [{ kind: "rename", from: "node", to: "node2" }] });
    expect(byKind(report, "entity-type-renamed")).toMatchObject([{ severity: "compatible", mappingState: "mapped", subjectPath: "/entityTypes/node" }]);
    expect(report.gaps).toHaveLength(1);
    expect(kinds(report)).not.toContain("entity-type-removed");
    expect(report.summary.mapped).toBe(1);
  });

  it("emits relation-type-renamed with mapping and excludes it from suggestions", () => {
    const base = pin("mini", "1.0.0");
    const report = diff(proj({ relationTypes: [link()] }), proj({ relationTypes: [link({ id: "link2" })] }), [base], { pin: base, mapping: [{ kind: "rename", from: "link", to: "link2" }] });
    expect(byKind(report, "relation-type-renamed")).toHaveLength(1);
    expect(report.renameSuggestions).toEqual([]);
  });

  it("emits field-renamed with mapping under the same parent", () => {
    const base = pin("mini", "1.0.0");
    const native = proj({ entityTypes: [entity({ attributes: [{ name: "old", kind: "text" }] })] });
    const custom = proj({ entityTypes: [entity({ attributes: [{ name: "new", kind: "text" }] })] });
    const report = diff(native, custom, [base], { pin: base, mapping: [{ kind: "rename", from: "old", to: "new" }] });
    expect(byKind(report, "field-renamed")).toMatchObject([{ subjectPath: "/entityTypes/node/attributes/old", mappingState: "mapped" }]);
  });

  it("keeps unmapped identical-schema removed+added and suggests all pairs", () => {
    const base = pin("mini", "1.0.0");
    const native = proj({ entityTypes: [entity({ id: "a" }), entity({ id: "b" })] });
    const custom = proj({ entityTypes: [entity({ id: "c" }), entity({ id: "d" })] });
    const report = diff(native, custom, [base], { pin: base });
    expect(kinds(report)).toContain("entity-type-removed");
    expect(kinds(report)).toContain("entity-type-added");
    expect(kinds(report)).not.toContain("entity-type-renamed");
    expect(report.renameSuggestions).toEqual([
      { from: "a", to: "c", reason: "identical-schema" },
      { from: "a", to: "d", reason: "identical-schema" },
      { from: "b", to: "c", reason: "identical-schema" },
      { from: "b", to: "d", reason: "identical-schema" },
    ]);
  });

  it("suggests normalized-name-match when schemas differ but names normalize equal", () => {
    const base = pin("mini", "1.0.0");
    const native = proj({ entityTypes: [entity({ id: "User Service" })] });
    const custom = proj({ entityTypes: [entity({ id: "user-service", label: "Changed" })] });
    const report = diff(native, custom, [base], { pin: base });
    expect(report.renameSuggestions).toEqual([{ from: "User Service", to: "user-service", reason: "normalized-name-match" }]);
  });

  it("never suggests a mapped pair", () => {
    const base = pin("mini", "1.0.0");
    const report = diff(proj({ entityTypes: [entity()] }), proj({ entityTypes: [entity({ id: "node2" })] }), [base], { pin: base, mapping: [{ kind: "rename", from: "node", to: "node2" }] });
    expect(report.renameSuggestions).toEqual([]);
  });
});

describe("sheet-ontology S4b — declaration-changed guard and view admissions (cat 7)", () => {
  it("never fires declaration-changed on enumerated cases", () => {
    const base = pin("mini", "1.0.0", HEX_A);
    const report = diff(proj(), proj({ entityTypes: [entity()] }), [base], { pin: base, contentDigest: HEX_B });
    expect(kinds(report)).not.toContain("declaration-changed");
  });

  it("satisfies digest completeness with the residual catch-all", () => {
    const base = pin("mini", "1.0.0", HEX_A);
    const report = diff(proj(), proj(), [base], { pin: base, contentDigest: HEX_B });
    expect(report.gaps.length).toBeGreaterThan(0);
    expect(byKind(report, "declaration-changed")).toHaveLength(1);
  });

  it("flags view-admission-changed only on rule-sheet comparison", () => {
    const base = pin("mini", "1.0.0");
    expect(byKind(diff(proj(), proj(), [base], { pin: base }, { nativeViewAdmissions: { a: 1 }, candidateViewAdmissions: { a: 2 } }), "view-admission-changed")).toMatchObject([{ severity: "breaking", subjectPath: "/viewAdmissions" }]);
    expect(byKind(diff(proj(), proj(), [base], { pin: base }), "view-admission-changed")).toHaveLength(0);
    expect(byKind(diff(proj(), proj(), [base], { pin: base }, { nativeViewAdmissions: { a: 1 }, candidateViewAdmissions: { a: 1 } }), "view-admission-changed")).toHaveLength(0);
  });
});

describe("sheet-ontology S4b — rename parent scoping (review F1/F2)", () => {
  it("F1 probe: entity rename keeps unrelated relation removed+added", () => {
    const base = pin("mini", "1.0.0");
    const report = diff(proj({ entityTypes: [entity()], relationTypes: [link()] }), proj({ entityTypes: [entity({ id: "node2" })], relationTypes: [link({ id: "other" })] }), [base], { pin: base, mapping: [{ kind: "rename", from: "node", to: "node2" }] });
    expect(kinds(report)).toEqual(expect.arrayContaining(["entity-type-renamed", "relation-type-removed", "relation-type-added"]));
    expect(byKind(report, "entity-type-renamed")).toHaveLength(1);
    expect(byKind(report, "relation-type-removed")).toMatchObject([{ severity: "breaking", subjectPath: "/relationTypes/link" }]);
  });

  it("F2 probe: field rename on node keeps unrelated field-removed on other", () => {
    const base = pin("mini", "1.0.0");
    const native = proj({ entityTypes: [entity({ attributes: [{ name: "old", kind: "text" }] }), entity({ id: "other", attributes: [{ name: "name", kind: "text" }] })] });
    const custom = proj({ entityTypes: [entity({ attributes: [{ name: "new", kind: "text" }] }), entity({ id: "other", attributes: [] })] });
    const report = diff(native, custom, [base], { pin: base, mapping: [{ kind: "rename", from: "old", to: "new" }] });
    expect(byKind(report, "field-renamed")).toMatchObject([{ subjectPath: "/entityTypes/node/attributes/old" }]);
    expect(byKind(report, "field-removed")).toMatchObject([{ subjectPath: "/entityTypes/other/attributes/name", severity: "breaking" }]);
  });

  it("F2 kill: one rename entry renames fields of at most one parent", () => {
    const base = pin("mini", "1.0.0");
    const native = proj({ entityTypes: [entity({ attributes: [{ name: "old", kind: "text" }] }), entity({ id: "other", attributes: [{ name: "old", kind: "text" }] })] });
    const custom = proj({ entityTypes: [entity({ attributes: [{ name: "new", kind: "text" }] }), entity({ id: "other", attributes: [{ name: "new", kind: "text" }] })] });
    const report = diff(native, custom, [base], { pin: base, mapping: [{ kind: "rename", from: "old", to: "new" }] });
    expect(byKind(report, "field-renamed")).toHaveLength(1);
    expect(byKind(report, "field-renamed")).toMatchObject([{ subjectPath: "/entityTypes/node/attributes/old" }]);
    expect(byKind(report, "field-removed")).toMatchObject([{ subjectPath: "/entityTypes/other/attributes/old" }]);
    expect(byKind(report, "field-added")).toMatchObject([{ subjectPath: "/entityTypes/other/attributes/new" }]);
  });

  it("F1 kill: one rename entry applies to at most one type list", () => {
    const base = pin("mini", "1.0.0");
    const native = proj({ entityTypes: [entity()], relationTypes: [link({ id: "node" })] });
    const custom = proj({ entityTypes: [entity({ id: "node2" })], relationTypes: [link({ id: "node2" })] });
    const report = diff(native, custom, [base], { pin: base, mapping: [{ kind: "rename", from: "node", to: "node2" }] });
    expect(byKind(report, "entity-type-renamed")).toHaveLength(1);
    expect(byKind(report, "relation-type-renamed")).toHaveLength(0);
    expect(byKind(report, "relation-type-removed")).toMatchObject([{ subjectPath: "/relationTypes/node" }]);
    expect(byKind(report, "relation-type-added")).toMatchObject([{ subjectPath: "/relationTypes/node2" }]);
  });
});

describe("sheet-ontology S4b — review pins (F3–F6, F9, F11)", () => {
  it("F6: renamed gaps expose mappingEntry and suggestedMappingKind", () => {
    const base = pin("mini", "1.0.0");
    const r1 = diff(proj({ entityTypes: [entity()] }), proj({ entityTypes: [entity({ id: "node2" })] }), [base], { pin: base, mapping: [{ kind: "rename", from: "node", to: "node2" }] });
    expect(byKind(r1, "entity-type-renamed")).toMatchObject([{ mappingEntry: { kind: "rename", from: "node", to: "node2" }, suggestedMappingKind: "rename" }]);
    const native = proj({ entityTypes: [entity({ attributes: [{ name: "old", kind: "text" }] })] });
    const custom = proj({ entityTypes: [entity({ attributes: [{ name: "new", kind: "text" }] })] });
    const r2 = diff(native, custom, [base], { pin: base, mapping: [{ kind: "rename", from: "old", to: "new" }] });
    expect(byKind(r2, "field-renamed")).toMatchObject([{ mappingEntry: { kind: "rename", from: "old", to: "new" }, suggestedMappingKind: "rename" }]);
  });

  it("F3: profile change with no resolvable baseline is summary-only", () => {
    const report = diff(proj({ profile: "mini@1" }), proj({ profile: "mini@2" }), [], {});
    expect(report.baseline).toBeNull();
    expect(report.gaps).toEqual([]);
  });

  it("F4: valid candidate with unresolvable baseline stays summary-only on digest change", () => {
    const report = diff(proj(), proj({ entityTypes: [entity()] }), [], { contentDigest: HEX_B });
    expect(report.baseline).toBeNull();
    expect(report.gaps).toEqual([]);
    expect(report.candidate.nativeStatus).toBe("custom-unlinked");
  });

  it("F5: GapEntry admits acknowledged; summary keeps the six keys", () => {
    const g: GapEntry = { id: "field-added:/x", kind: "field-added", subjectPath: "/x", severity: "info", mappingState: "acknowledged", message: "m" };
    expect(g.mappingState).toBe("acknowledged");
    const base = pin("mini", "1.0.0");
    const report = diff(proj(), proj(), [base], { pin: base });
    expect(Object.keys(report.summary).sort()).toEqual(["breaking", "compatible", "info", "mapped", "total", "unmapped"]);
  });

  it("F9: absent baselineProjection with resolvable pin yields bare declaration-changed", () => {
    const base = pin("mini", "1.0.0", HEX_A);
    const report = diff(null, proj(), [base], { pin: base, contentDigest: HEX_B });
    expect(report.baseline).toBe(base);
    expect(report.gaps).toHaveLength(1);
    expect(report.gaps[0]).toMatchObject({ kind: "declaration-changed", subjectPath: "", severity: "breaking" });
  });

  it("F11a pins prerelease ordering (string compare; release above prerelease)", () => {
    const pre = [pin("mini", "2.0.0-alpha"), pin("mini", "2.0.0-rc.2")];
    expect(diff(proj(), proj(), pre, { ref: "2.5.0" }).baseline?.ref).toBe("2.0.0-rc.2");
    const str = [pin("mini", "2.0.0-rc.10"), pin("mini", "2.0.0-rc.9")];
    expect(diff(proj(), proj(), str, { ref: "2.5.0" }).baseline?.ref).toBe("2.0.0-rc.9");
    const rel = [pin("mini", "2.0.0", HEX_A), pin("mini", "2.0.0-alpha", HEX_B)];
    expect(diff(proj(), proj(), rel, { ref: "2.5.0" }).baseline?.ref).toBe("2.0.0");
  });

  it("F11b caps matrix sampleRemoved at 25 for 40 removed tuples", () => {
    const many = (n: number) => Array.from({ length: n }, (_, i) => tuple("r", "s", `t${String(i).padStart(3, "0")}`));
    const base = pin("mini", "1.0.0");
    const report = diff(proj({ constraints: [matrix(many(40))] }), proj({ constraints: [matrix([tuple("r", "s", "t999")])] }), [base], { pin: base });
    const changed = byKind(report, "constraint-changed")[0]!;
    const value = changed.customValue as { addedCount: number; removedCount: number; sampleAdded: unknown[]; sampleRemoved: unknown[] };
    expect(value.removedCount).toBe(40);
    expect(value.sampleRemoved).toHaveLength(25);
    expect(value.addedCount).toBe(1);
    expect(changed.subjectPath).toBe("/constraints/relationship-matrix:m-1");
  });

  it("F11c sorts renameSuggestions across types (field pairs)", () => {
    const base = pin("mini", "1.0.0");
    const native = proj({ entityTypes: [entity({ id: "b", attributes: [{ name: "m1", kind: "text" }] }), entity({ id: "a", attributes: [{ name: "a0", kind: "text" }] })] });
    const custom = proj({ entityTypes: [entity({ id: "b", attributes: [{ name: "z9", kind: "text" }] }), entity({ id: "a", attributes: [{ name: "q0", kind: "text" }] })] });
    const report = diff(native, custom, [base], { pin: base });
    expect(report.renameSuggestions).toEqual([
      { from: "a0", to: "q0", reason: "identical-schema" },
      { from: "m1", to: "z9", reason: "identical-schema" },
    ]);
  });

  it("F11e gates invalid nativeStatus even with a projection", () => {
    const base = pin("mini", "1.0.0");
    expect(diff(proj(), proj({ entityTypes: [entity()] }), [base], { pin: base, nativeStatus: "invalid" }).gaps).toEqual([]);
  });

  it("F11f resolves baseline by same (metamodel, ref) before max semver", () => {
    const pins = [pin("mini", "1.0.0"), pin("mini", "1.5.0")];
    expect(diff(proj(), proj(), pins, { ref: "1.0.0" }).baseline?.ref).toBe("1.0.0");
  });

  it("pins constraint identity by matrixId and escapes / in discriminator", () => {
    const base = pin("mini", "1.0.0");
    expect(byKind(diff(proj({ constraints: [matrix()] }), proj(), [base], { pin: base }), "constraint-removed")).toMatchObject([{ subjectPath: "/constraints/relationship-matrix:m-1" }]);
    expect(byKind(diff(proj({ constraints: [constraint({ hierarchyId: "a/b" })] }), proj(), [base], { pin: base }), "constraint-removed")).toMatchObject([{ subjectPath: "/constraints/acyclic-hierarchy:a~1b" }]);
  });
});
