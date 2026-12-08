import { describe, expect, it } from "vitest";
import type { NativeAttributeSchema, NativeDiagramPresentation, NativeSemanticDocument, NativeViewDocument } from "../src/ontology-guardian/diagram-native-types.js";
import type { DiagramProfileProjection } from "../src/ontology-guardian/digests.js";
import { exportDiagramToSheetRows } from "../src/sheet-ontology/diagram-export.js";
import { diffMetamodelAgainstNative } from "../src/sheet-ontology/metamodel-diff.js";
import type { GapEntry } from "../src/sheet-ontology/metamodel-diff.js";
import { deriveMajor, NATIVE_DIAGRAM_PROFILE_PINS } from "../src/sheet-ontology/metamodel-pins.js";
import type { MetamodelResolver, NativeProfilePin, ResolvedMetamodel, SheetColumn, SheetDiagnostic, SheetTab, ValuePolicyContext } from "../src/sheet-ontology/types.js";

// S6 RED: exportDiagramToSheetRows (SPEC §1.1–§1.3, §1.5–§1.7, §3.1 export
// half, §3.3 level order, §3.4 closed surface). Pins the (bucketRank, key,
// part) total comparator, level-then-bucket key order, the occ.presentation
// bijection, the empty summaryLabels marker, key identity with the export-only
// detached `occ:<id>.presentation` refusal, declared sheetColumns (derived +
// promoted), the promoted-column policy hook, fx-06 `-0` -> `0` at emit, and
// the two findings carried from S4b (dead fallback, one §3.1 major rule).

const HEX_A = "aa".repeat(32);
const HEX_B = "bb".repeat(32);
const CONTRACT_PIN = { id: "diagram-presentation", version: "1", contentDigest: HEX_B } as const;
const TEXT: NativeAttributeSchema = { name: "name", kind: "text", required: true, maxLength: 200 };
const WEIGHT: NativeAttributeSchema = { name: "weight", kind: "quantity", units: ["unit"] };

function proj(over: Partial<DiagramProfileProjection> = {}): DiagramProfileProjection {
  return { profile: "mini@1", completeness: "complete",
    entityTypes: [{ id: "node", label: "Node", attributes: [TEXT, WEIGHT] }, { id: "store", label: "Store", attributes: [TEXT, WEIGHT] }],
    portTypes: [{ id: "p", label: "P", attributes: [] }],
    relationTypes: [{ id: "link", label: "Link", direction: "directed",
      roles: [{ role: "source", cardinality: { min: 1, max: 1 }, targets: ["entity"] }, { role: "target", cardinality: { min: 1, max: 1 }, targets: ["entity"] }],
      attributes: [{ name: "mode", kind: "enum", values: ["read", "write"] }] }],
    constraints: [], limits: {}, ...over } as DiagramProfileProjection;
}

function pin(over: Partial<NativeProfilePin> = {}): NativeProfilePin {
  return { metamodel: "mini", ref: "1.0.0", profileId: "mini@1", lifecycle: "draft", contentDigest: HEX_A, artifactDigest: HEX_B, engramPackageVersion: "0.0.0-test", ...over };
}

function resolved(over: Partial<ResolvedMetamodel> = {}): ResolvedMetamodel {
  const p = over.projection === undefined ? proj() : over.projection;
  return { metamodel: "mini", ref: "1.0.0", profileId: "mini@1", contentDigest: HEX_A, projection: p, sheetColumns: [], mapping: [], baseRef: null, nativeStatus: "native", pin: pin(), ...over };
}

function stubResolver(over: Partial<ResolvedMetamodel> = {}, real = true): MetamodelResolver {
  const entry = resolved(over);
  return {
    resolve: (metamodel, ref) => (metamodel === entry.metamodel && ref === entry.ref ? (real ? entry : null) : null),
    resolveByProfileId: (profileId) => (real && profileId === entry.profileId ? [entry] : []), listPins: () => NATIVE_DIAGRAM_PROFILE_PINS,
  };
}

function document_(over: Partial<NativeSemanticDocument> = {}): NativeSemanticDocument {
  return { documentId: "document:demo", schemaVersion: { major: 1, minor: 1 }, revision: 1, profileRefs: ["mini@1"], typeDefinitions: {},
    entities: {
      "entity:a": { id: "entity:a", profile: "mini@1", type: "node", attributes: { name: { kind: "text", value: "A" } } },
      "entity:b": { id: "entity:b", profile: "mini@1", type: "store", attributes: { name: { kind: "text", value: "B" } } },
    }, relations: {}, ports: {}, resources: {}, extensions: [], ...over };
}

function presentation(over: Partial<NativeDiagramPresentation> = {}): NativeDiagramPresentation {
  return { contractPin: CONTRACT_PIN, entities: { "occ:a": { form: "card", text: { title: "A" } } }, legends: {}, categoryTokens: [], ...over };
}

function view(over: Partial<NativeViewDocument> = {}): NativeViewDocument {
  return { viewId: "view:view:main", semanticDocumentId: "document:demo", revision: 1,
    entityOccurrences: {
      "occ:a": { id: "occ:a", entity: "entity:a", geometry: { x: 0, y: 0, width: 10, height: 10 } },
      "occ:b": { id: "occ:b", entity: "entity:b", geometry: { x: 20, y: 0, width: 10, height: 10 } },
      "occ:B": { id: "occ:B", entity: "entity:a", geometry: { x: 5, y: 5, width: 1, height: 1 } },
    },
    relationOccurrences: {}, portOccurrences: {}, groups: {}, filters: [],
    presentation: { camera: { x: 0, y: 0, zoom: 1 }, diagram: presentation() }, ...over };
}

const codes = (ds: readonly SheetDiagnostic[]): string[] => ds.map((d) => d.code);
/** A runtime `-0` (a literal folds to `+0` in the emitted JS). */
const negZero = (): number => JSON.parse("-0") as number;
const dataRows = (rows: readonly (readonly string[])[]): string[][] => rows.slice(1).map((r) => [r[0] ?? "", r[1] ?? ""]);
const cellsOf = (rows: readonly (readonly string[])[], type: string, key: string): readonly string[] => {
  const row = rows.find((r) => r[0] === type && r[1] === key);
  expect(row, `row ${type} | ${key}`).toBeDefined();
  return row!;
};

describe("sheet-ontology S6 export envelope and total order (§1.1, §1.3 ordering)", () => {
  it("writes the frozen header, marker row and the (level, bucketRank, key, part) order", () => {
    // Level 0 (marker + every semantic row) precedes level 1 (view half + layout
    // constraints); `occ:B` still sorts after `occ:a` inside bucketRank 11.
    const res = exportDiagramToSheetRows({ document: document_(), view: view(), layoutHints: { grids: {} } }, stubResolver());
    expect(res.ok, JSON.stringify(res)).toBe(true);
    if (!res.ok) return;
    expect(res.rows[0]).toEqual(["type", "key", "value"]);
    expect(dataRows(res.rows)).toEqual([
      ["meta", "engram.diagram"],
      ["entity", "entity:a"],
      ["entity", "entity:b"],
      ["view", "view:view:main"],
      ["view", "occ:B"],
      ["view", "occ:a"],
      ["view", "occ:b"],
      ["constraint", "layout.hints"],
    ]);
    expect(res.stats).toMatchObject({ rowCount: 8, partColumnEmitted: false, splitKeyCount: 0 });
    expect(cellsOf(res.rows, "constraint", "layout.hints")[2]).toBe("grids: {}");
  });

  it("keeps folds before hints and strips only one bucket tag (§1.3 key grammar)", () => {
    const res = exportDiagramToSheetRows(
      { document: document_({ relations: { "relation:r1": { id: "relation:r1", profile: "mini@1", type: "link", endpoints: [{ role: "source", target: "entity:a" }, { role: "target", target: "entity:b" }], attributes: {} } } }),
        layoutHints: { b: 1 }, folds: { a: 1 } },
      stubResolver(),
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(dataRows(res.rows).map((p) => p.join("|"))).toEqual(["meta|engram.diagram", "entity|entity:a", "entity|entity:b", "relation|relation:r1", "constraint|layout.folds", "constraint|layout.hints"]);
    const rel = cellsOf(res.rows, "relation", "relation:r1")[2]!;
    expect(rel.startsWith("id: relation:r1")).toBe(true);
    expect(rel).toContain("target: entity:a");
  });

  it("strips only the single leading bucket tag so colons inside a non-leading segment survive", () => {
    const res = exportDiagramToSheetRows(
      { document: document_({ ports: { "port:p1": { id: "port:p1", profile: "mini@1", type: "p", owner: "entity:a", name: "in", direction: "in", attributes: {} } } }),
        view: view({ entityOccurrences: {}, presentation: { camera: { x: 0, y: 0, zoom: 1 }, diagram: presentation({ entities: {} }) } }) },
      stubResolver(),
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(dataRows(res.rows)).toEqual([
      ["meta", "engram.diagram"], ["meta", "port:p1"], ["entity", "entity:a"], ["entity", "entity:b"],
      ["view", "view:view:main"],
    ]);
    expect(cellsOf(res.rows, "meta", "port:p1")[2]).toBe("id: port:p1\nattributes: {}\ndirection: in\nname: in\nowner: entity:a\nprofile: mini@1\ntype: p");
  });

  it("refuses an inner id that differs from the map key with sheet-invalid-key (§1.3)", () => {
    const res = exportDiagramToSheetRows({ document: document_({ entities: { "entity:a": { id: "entity:other", profile: "mini@1", type: "node", attributes: {} } } }) }, stubResolver());
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(codes(res.diagnostics)).toEqual(["sheet-invalid-key"]);
    expect(res.diagnostics[0]!.subjectRef).toBe("entity:other");
  });

  it("refuses an inner id outside the §1.1 key grammar with sheet-invalid-key", () => {
    const detached = exportDiagramToSheetRows({ document: document_({ entities: { "entity:café": { id: "entity:café", profile: "mini@1", type: "node", attributes: {} } } }) }, stubResolver());
    expect(detached.ok).toBe(false);
    if (detached.ok) return;
    expect(codes(detached.diagnostics)).toEqual(["sheet-invalid-key"]);
    expect(detached.diagnostics[0]!.message).toContain("does not match the §1.1 key grammar");
  });
});

describe("sheet-ontology S6 view half: occ.presentation and summaryLabels (§1.3)", () => {
  it("relocates diagram.entities onto occ:<id>.presentation and drops them from the view row", () => {
    const res = exportDiagramToSheetRows({ document: document_(), view: view() }, stubResolver());
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const viewCell = cellsOf(res.rows, "view", "view:view:main")[2]!;
    expect(viewCell.startsWith("entityOccurrences:\n  occ:B:\n    entity: entity:a")).toBe(true);
    expect(viewCell).toContain("presentation:\n  camera:\n    x: 0\n    y: 0\n    zoom: 1\n  diagram:\n    contractPin:\n      id: diagram-presentation\n      version: \"1\"");
    expect(viewCell).not.toContain("entities:");
    expect(cellsOf(res.rows, "view", "occ:a")[2]).toBe("id: occ:a\nentity: entity:a\ngeometry:\n  height: 10\n  width: 10\n  x: 0\n  y: 0\npresentation:\n  form: card\n  text:\n    title: A");
  });

  it("refuses a detached diagram.entities id with sheet-dangling-reference", () => {
    const res = exportDiagramToSheetRows(
      { document: document_(), view: view({ presentation: { camera: { x: 0, y: 0, zoom: 1 }, diagram: presentation({ entities: { "occ:ghost": { form: "card", text: { title: "G" } } } }) } }) },
      stubResolver(),
    );
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(codes(res.diagnostics)).toEqual(["sheet-dangling-reference"]);
    expect(res.diagnostics[0]!.subjectRef).toBe("occ:ghost");
  });

  it("writes the empty summaryLabels marker iff the map is present and empty", () => {
    const marker = exportDiagramToSheetRows({ document: document_(), view: view({ summaryLabels: {} }) }, stubResolver());
    expect(marker.ok).toBe(true);
    if (!marker.ok) return;
    expect(cellsOf(marker.rows, "view", "view:view:main")[2]!.includes("summaryLabels: {}")).toBe(true);
    const absent = exportDiagramToSheetRows({ document: document_(), view: view() }, stubResolver());
    expect(absent.ok).toBe(true);
    if (!absent.ok) return;
    expect(cellsOf(absent.rows, "view", "view:view:main")[2]).not.toContain("summaryLabels");
  });

  it("keeps summary definitions on the view row and refuses a bad summary slot with sheet-semantic-shape-invalid", () => {
    // §1.3 S7a: S6 renders the empty `summaryLabels: {}` marker only; a populated map stays a view-row value.
    const def = { "summary:s1": { id: "summary:s1", sourceOccurrence: "occ:a", targetOccurrence: "occ:b", label: "sum", relationIds: ["relation:r1"] } };
    const withMarker = exportDiagramToSheetRows({ document: document_(), view: { ...view(), summaryLabels: def } as NativeViewDocument }, stubResolver());
    expect(withMarker.ok).toBe(true);
    if (!withMarker.ok) return;
    expect(dataRows(withMarker.rows)).not.toContainEqual(["view", "summary:s1"]);
    expect(cellsOf(withMarker.rows, "view", "view:view:main")[2]).not.toContain("summaryLabels: {}");

    const badSlot = { "summary:s1": { ...def["summary:s1"], pad: 1 } };
    const shaped = exportDiagramToSheetRows({ document: document_(), view: { ...view(), summaryLabels: badSlot } as unknown as NativeViewDocument }, stubResolver());
    expect(shaped.ok).toBe(false);
    if (shaped.ok) return;
    expect(codes(shaped.diagnostics)).toEqual(["sheet-semantic-shape-invalid"]);
    expect(shaped.diagnostics[0]!.message).toContain("summaryLabels");
  });

  it("refuses a view of another semantic document with sheet-semantic-shape-invalid", () => {
    const res = exportDiagramToSheetRows({ document: document_(), view: view({ semanticDocumentId: "document:other" }) }, stubResolver());
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(codes(res.diagnostics)).toEqual(["sheet-semantic-shape-invalid"]);
  });
});

describe("sheet-ontology S6 declared sheetColumns (§1.1, §1.3)", () => {
  const COLUMNS: readonly SheetColumn[] = [
    { header: "name", appliesTo: ["entity"], yamlPath: "/attributes/name", mode: "promoted" },
    { header: "kind", appliesTo: ["entity"], yamlPath: "/type", mode: "derived" },
  ];

  it("appends declared columns in declaration order and promotes scalars out of value", () => {
    const res = exportDiagramToSheetRows({ document: document_(), view: view() }, stubResolver({ sheetColumns: COLUMNS }));
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.rows[0]).toEqual(["type", "key", "value", "name", "kind"]);
    const entity = cellsOf(res.rows, "entity", "entity:a");
    expect(entity[3]).toBe("A");
    expect(entity[4]).toBe("node");
    expect(entity[2]).toBe("id: entity:a\nattributes:\n  name:\n    kind: text\n    value: A\nprofile: mini@1\ntype: node");
    const viewRow = cellsOf(res.rows, "view", "view:view:main");
    expect([viewRow[3], viewRow[4]]).toEqual(["", ""]);
  });

  it("refuses an ineligible promoted target and a promoted path that does not resolve", () => {
    const inst = exportDiagramToSheetRows(
      { document: document_({ entities: { "entity:a": { id: "entity:a", profile: "mini@1", type: "node", attributes: { weight: { kind: "quantity", value: 1, unit: "kg" } } } } }) },
      stubResolver({ sheetColumns: [{ header: "w", appliesTo: ["entity"], yamlPath: "/attributes/weight", mode: "promoted" }] }),
    );
    expect(inst.ok).toBe(false);
    if (inst.ok) return;
    expect(codes(inst.diagnostics)).toContain("sheet-meta-field-invalid");
    const missing = exportDiagramToSheetRows({ document: document_() }, stubResolver({ sheetColumns: [{ header: "n", appliesTo: ["entity"], yamlPath: "/attributes/absent", mode: "promoted" }] }));
    expect(missing.ok).toBe(false);
    if (missing.ok) return;
    expect(codes(missing.diagnostics)).toContain("sheet-meta-field-invalid");
  });

  it("fires the valuePolicyHook on a promoted-column value while the YAML value stays clean", () => {
    const seen: ValuePolicyContext[] = [];
    const hook = (ctx: ValuePolicyContext): readonly SheetDiagnostic[] => {
      seen.push(ctx);
      return ctx.path === "/columns/name" && ctx.value === "A"
        ? [{ origin: "engram", severity: "error", code: "sheet-policy-hook-error", nativeCode: "RESTRICTED", path: ctx.path, subjectRef: ctx.key, message: "restricted name", row: 3 }]
        : [];
    };
    const res = exportDiagramToSheetRows({ document: document_(), view: view() }, stubResolver({ sheetColumns: COLUMNS }), { valuePolicyHook: hook });
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(codes(res.diagnostics).slice(-1)).toEqual(["sheet-policy-hook-error"]);
    expect(seen.find((c) => c.path === "/columns/name")).toMatchObject({ direction: "export", rowType: "entity", key: "entity:a", path: "/columns/name", value: "A" });
    expect(seen.find((c) => c.path === "" && c.key === "entity:a")!.value).toEqual({ id: "entity:a", profile: "mini@1", type: "node", attributes: { name: { kind: "text", value: "A" } } });
    expect(seen.some((c) => c.rowType === "meta" && c.key === "engram.diagram")).toBe(true);
  });

  it("converts a throwing hook into one sheet-policy-hook-error and passes info through", () => {
    const throwing = exportDiagramToSheetRows({ document: document_({ entities: {} }) }, stubResolver(), { valuePolicyHook: () => { throw new Error("boom"); } });
    expect(throwing.ok).toBe(false);
    if (throwing.ok) return;
    expect(codes(throwing.diagnostics)).toEqual(["sheet-policy-hook-error"]);
    expect(throwing.diagnostics[0]!.message).toBe("boom");
    const warns = exportDiagramToSheetRows({ document: document_(), view: view() }, stubResolver({ sheetColumns: COLUMNS }), {
      valuePolicyHook: (ctx) => [{ origin: "engram", severity: "info", code: "sheet-marker-misplaced", nativeCode: "ADV", path: "", subjectRef: ctx.key, message: "advisory" }],
    });
    expect(warns.ok).toBe(true);
    if (!warns.ok) return;
    expect(warns.diagnostics.length).toBe(11);
    expect(warns.diagnostics.every((d) => d.severity === "info")).toBe(true);
  });
});

describe("sheet-ontology S6 emit duties (§3.3, fx-06, §3.4 gates)", () => {
  it("renders a negative zero quantity as 0 in the emitted cell", () => {
    const res = exportDiagramToSheetRows(
      { document: document_({ entities: { "entity:a": { id: "entity:a", profile: "mini@1", type: "node", attributes: { weight: { kind: "quantity", value: negZero(), unit: "kg" } } } } }) },
      stubResolver(),
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const cell = cellsOf(res.rows, "entity", "entity:a")[2]!;
    expect(cell).toContain("value: 0");
    expect(cell).not.toContain("-0");
  });

  it("refuses an invalid primary with sheet-metamodel-invalid (#20) and a missing one with #19", () => {
    const invalid = exportDiagramToSheetRows({ document: document_(), meta: { format: "engram.sheet-diagram/1", documentId: "document:demo", revision: 1, schemaVersion: { major: 1, minor: 1 }, metamodel: "mini", ref: "1.0.0" } }, stubResolver({ projection: null, nativeStatus: "invalid", contentDigest: "" }));
    expect(invalid.ok).toBe(false);
    if (invalid.ok) return;
    expect(codes(invalid.diagnostics)).toEqual(["sheet-metamodel-invalid"]);
    const missing = exportDiagramToSheetRows({ document: document_(), meta: { format: "engram.sheet-diagram/1", documentId: "document:demo", revision: 1, schemaVersion: { major: 1, minor: 1 }, metamodel: "mini", ref: "1.0.0" } }, stubResolver({}, false));
    expect(missing.ok).toBe(false);
    if (missing.ok) return;
    expect(codes(missing.diagnostics)).toEqual(["sheet-metamodel-unresolved"]);
  });

  it("gates the marker shape before resolving: bad documentId refuses sheet-semantic-shape-invalid", () => {
    const res = exportDiagramToSheetRows({ document: document_({ documentId: "doc:no-prefix" }) }, stubResolver());
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(codes(res.diagnostics)).toEqual(["sheet-semantic-shape-invalid"]);
  });

  it("emits document profileRefs on the marker row (§3.1 canonical meta)", () => {
    const res = exportDiagramToSheetRows({ document: document_({ profileRefs: ["mini@1", "big@2"] }) }, stubResolver());
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const marker = cellsOf(res.rows, "meta", "engram.diagram")[2]!;
    expect(marker.split("\n").slice(0, 4)).toEqual(["format: engram.sheet-diagram/1", "documentId: document:demo", "schemaVersion:", "  major: 1"]);
    expect(marker).toContain("profileRefs: [mini@1, big@2]");
    expect(marker).toContain(`contentDigest: ${HEX_A}`);
  });

  it("keeps semantic rows out when a shared semantic tab is declared (§1.7)", () => {
    const res = exportDiagramToSheetRows(
      { document: document_(), view: view(), meta: { format: "engram.sheet-diagram/1", documentId: "document:demo", revision: 1, schemaVersion: { major: 1, minor: 1 }, metamodel: "mini", ref: "1.0.0", semanticSourceTab: "demo" } },
      stubResolver(),
      { tabName: "demo view" },
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(dataRows(res.rows).map((p) => p[0])).toEqual(["meta"]);
    expect(cellsOf(res.rows, "meta", "engram.diagram")[2]).toContain("semanticSourceTab: demo");
  });
});

describe("sheet-ontology S6 carried S4b findings", () => {
  it("keeps both reachable declaration-changed producers and no null-projection disjunct (nit 2)", () => {
    const base = pin("mini", "1.0.0", HEX_A);
    const candidate = resolved({ contentDigest: HEX_B, pin: base });
    const nullBaseline = diffMetamodelAgainstNative(candidate, [base]);
    expect(nullBaseline.gaps.map((g: GapEntry) => g.kind)).toEqual(["declaration-changed"]);
    expect(nullBaseline.gaps[0]!.customValue).toBe(HEX_B);
    // An equal projection whose digest still moved falls through the enumeration to the digest catch-all.
    const sameProjection = diffMetamodelAgainstNative(candidate, [base], { baselineProjection: proj() });
    expect(sameProjection.gaps.map((g: GapEntry) => g.kind)).toEqual(["declaration-changed"]);
  });

  it("derives the major through one §3.1 rule bound to the §3.4 closed surface (minor 5)", () => {
    expect(deriveMajor("2.0.0")).toBe("2");
    expect(deriveMajor("2.0.0-fx.1")).toBe("2");
    expect(deriveMajor("1-rc")).toBe("1");
    expect(deriveMajor("not-a-version")).toBeNull();
  });
});
