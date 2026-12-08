import { describe, expect, it } from "vitest";
import type { NativeAttributeSchema, NativeDiagramPresentation, NativeSemanticDocument, NativeViewDocument } from "../src/ontology-guardian/diagram-native-types.js";
import type { DiagramProfileProjection } from "../src/ontology-guardian/digests.js";
import { exportDiagramToSheetRows } from "../src/sheet-ontology/diagram-export.js";
import { diffMetamodelAgainstNative } from "../src/sheet-ontology/metamodel-diff.js";
import type { GapEntry } from "../src/sheet-ontology/metamodel-diff.js";
import { deriveMajor, NATIVE_DIAGRAM_PROFILE_PINS } from "../src/sheet-ontology/metamodel-pins.js";
import type { DiagramTabMeta, MetamodelResolver, NativeProfilePin, ResolvedMetamodel, SheetColumn, SheetDiagnostic, ValuePolicyContext } from "../src/sheet-ontology/types.js";

// S6: exportDiagramToSheetRows (SPEC §1.1–§1.7, §3.1 export half, §3.2 codec
// reuse, §3.3(a) diagram-row key order, §3.4 diagnostic sort). Pins the single
// §1.3 comparator (bucketRank, key, part) — no level tier — the §1.3 key
// identity (bucket-prefixed sheet keys, dropped inner id/viewId, dropped
// primary-equal profile), the §1.5 part column, the §3.2 bijection on
// entity/relation/port values, the occ.presentation relocation and §1.3
// summaryLabels bijection, §1.1 promoted schema/path eligibility with
// promoted paths stripped from value, and the §3.4 hook closure.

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
  return { viewId: "main", semanticDocumentId: "document:demo", revision: 1,
    entityOccurrences: {
      "occ:a": { id: "occ:a", entity: "entity:a", geometry: { x: 0, y: 0, width: 10, height: 10 } },
      "occ:b": { id: "occ:b", entity: "entity:b", geometry: { x: 20, y: 0, width: 10, height: 10 } },
      "occ:B": { id: "occ:B", entity: "entity:a", geometry: { x: 5, y: 5, width: 1, height: 1 } },
    },
    relationOccurrences: {}, portOccurrences: {}, groups: {}, filters: [],
    presentation: { camera: { x: 0, y: 0, zoom: 1 }, diagram: presentation() }, ...over };
}

const META: DiagramTabMeta = { format: "engram.sheet-diagram/1", documentId: "document:demo", revision: 1, schemaVersion: { major: 1, minor: 1 }, metamodel: "mini", ref: "1.0.0" };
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
  it("writes the frozen header, marker row and the (bucketRank, key, part) order", () => {
    // One total comparator: `constraint` (rank 8) before every `view|*` (9..14);
    // no `level` tier exists. `occ:B` sorts after `occ:a` inside bucketRank 11.
    const res = exportDiagramToSheetRows({ document: document_(), view: view(), layoutHints: { grids: {} } }, stubResolver());
    expect(res.ok, JSON.stringify(res)).toBe(true);
    if (!res.ok) return;
    expect(res.rows[0]).toEqual(["type", "key", "value"]);
    expect(dataRows(res.rows)).toEqual([
      ["meta", "engram.diagram"],
      ["entity", "entity:a"],
      ["entity", "entity:b"],
      ["constraint", "layout.hints"],
      ["view", "view:main"],
      ["view", "occ:B"],
      ["view", "occ:a"],
      ["view", "occ:b"],
    ]);
    expect(res.stats).toMatchObject({ rowCount: 8, partColumnEmitted: false, splitKeyCount: 0 });
    expect(cellsOf(res.rows, "constraint", "layout.hints")[2]).toBe("grids: {}");
  });

  it("keeps folds before hints, prefixes bucket keys and encodes the relation value (§1.3, §3.2)", () => {
    const res = exportDiagramToSheetRows(
      { document: document_({ relations: { "relation:r1": { id: "relation:r1", profile: "mini@1", type: "link", endpoints: [{ role: "source", target: "entity:a" }, { role: "target", target: "entity:b" }], attributes: { mode: { kind: "enum", value: "write" } } } } }),
        layoutHints: { b: 1 }, folds: { a: 1 } },
      stubResolver(),
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(dataRows(res.rows).map((p) => p.join("|"))).toEqual(["meta|engram.diagram", "entity|entity:a", "entity|entity:b", "relation|relation:r1", "constraint|layout.folds", "constraint|layout.hints"]);
    expect(cellsOf(res.rows, "relation", "relation:r1")[2]).toBe("type: link\nattributes:\n  mode: write\nsource: entity:a\ntarget: entity:b");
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
      ["view", "view:main"],
    ]);
    // port.attributes are §3.2 runtime values: `{}` is concise, `id`/primary `profile` drop.
    expect(cellsOf(res.rows, "meta", "port:p1")[2]).toBe("profile: mini@1\ntype: p\nowner: entity:a\nname: in\ndirection: in\nattributes: {}");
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

  it("refuses a >200-char prefixed sheet key even when the M3 map key fits (§1.1, §3.4 #5)", () => {
    const id = "x".repeat(200);
    const res = exportDiagramToSheetRows({ document: document_({ typeDefinitions: { [id]: { id, profile: "mini@1", baseType: "thing", attributes: [] } } }) }, stubResolver());
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(codes(res.diagnostics)).toEqual(["sheet-invalid-key"]);
    expect(res.diagnostics[0]!.subjectRef).toBe(`typedef:${id}`);
  });

  it("constructs sheet keys from M3 map keys: unprefixed bucket ids and viewId: \"main\" (§1.3, B-5)", () => {
    const res = exportDiagramToSheetRows(
      { document: document_({ typeDefinitions: { multiplicity: { id: "multiplicity", profile: "mini@1", baseType: "thing", attributes: [{ name: "lower", kind: "quantity", units: ["unit"] }] } } }),
        view: view({ groups: { g1: { id: "g1", label: "G" } }, relationOccurrences: {}, portOccurrences: {} }) },
      stubResolver(),
    );
    expect(res.ok, JSON.stringify(res)).toBe(true);
    if (!res.ok) return;
    expect(dataRows(res.rows)).toEqual([
      ["meta", "engram.diagram"], ["meta", "typedef:multiplicity"], ["entity", "entity:a"], ["entity", "entity:b"],
      ["view", "view:main"], ["view", "group:g1"], ["view", "occ:B"], ["view", "occ:a"], ["view", "occ:b"],
    ]);
    // typedef.attributes stay verbatim declaration schemas (§1.3): the §3.2 codec never runs here.
    expect(cellsOf(res.rows, "meta", "typedef:multiplicity")[2]).toBe("profile: mini@1\nbaseType: thing\nattributes:\n  - kind: quantity\n    name: lower\n    units: [unit]");
  });
});

describe("sheet-ontology S6 view half: occ.presentation and summaryLabels (§1.3)", () => {
  it("relocates diagram.entities onto occ:<id>.presentation and drops them from the view row", () => {
    const res = exportDiagramToSheetRows({ document: document_(), view: view() }, stubResolver());
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    // §1.3/§3.3(a): view:<viewId> = semanticDocumentId, revision, viewSchemaVersion, filters, presentation.
    expect(cellsOf(res.rows, "view", "view:main")[2]).toBe("semanticDocumentId: document:demo\nrevision: 1\nviewSchemaVersion: \"2\"\nfilters: []\npresentation:\n  camera:\n    x: 0\n    y: 0\n    zoom: 1\n  diagram:\n    categoryTokens: []\n    contractPin:\n      contentDigest: " + HEX_B + "\n      id: diagram-presentation\n      version: \"1\"\n    legends: {}");
    expect(cellsOf(res.rows, "view", "occ:a")[2]).toBe("entity: entity:a\ngeometry:\n  height: 10\n  width: 10\n  x: 0\n  y: 0\npresentation:\n  form: card\n  text:\n    title: A");
  });

  it("keeps presentation.diagram absent when the view has none, and refuses a detached entities id", () => {
    const bare = view({ presentation: { camera: { x: 0, y: 0, zoom: 1 } }, entityOccurrences: {} });
    delete (bare as { summaryLabels?: unknown }).summaryLabels;
    const noDiagram = exportDiagramToSheetRows({ document: document_(), view: bare }, stubResolver());
    expect(noDiagram.ok).toBe(true);
    if (!noDiagram.ok) return;
    expect(cellsOf(noDiagram.rows, "view", "view:main")[2]).not.toContain("diagram");
    const detached = exportDiagramToSheetRows(
      { document: document_(), view: view({ presentation: { camera: { x: 0, y: 0, zoom: 1 }, diagram: presentation({ entities: { "occ:ghost": { form: "card", text: { title: "G" } } } }) } }) },
      stubResolver(),
    );
    expect(detached.ok).toBe(false);
    if (detached.ok) return;
    expect(codes(detached.diagnostics)).toEqual(["sheet-dangling-reference"]);
    expect(detached.diagnostics[0]!.subjectRef).toBe("occ:ghost");
  });

  it("writes the empty summaryLabels marker iff the map is present and empty", () => {
    const marker = exportDiagramToSheetRows({ document: document_(), view: view({ summaryLabels: {} }) }, stubResolver());
    expect(marker.ok).toBe(true);
    if (!marker.ok) return;
    expect(cellsOf(marker.rows, "view", "view:main")[2]!.endsWith("summaryLabels: {}")).toBe(true);
    const absent = exportDiagramToSheetRows({ document: document_(), view: view() }, stubResolver());
    expect(absent.ok).toBe(true);
    if (!absent.ok) return;
    expect(cellsOf(absent.rows, "view", "view:main")[2]).not.toContain("summaryLabels");
  });

  it("emits a populated summaryLabels map as view | summary:<id> rows at bucketRank 14 (§1.3, B-4)", () => {
    const def = { "summary:s1": { id: "summary:s1", sourceOccurrence: "occ:a", targetOccurrence: "occ:b", label: "sum", relationIds: ["relation:r1"] } };
    const withRows = exportDiagramToSheetRows({ document: document_(), view: { ...view(), summaryLabels: def } as NativeViewDocument }, stubResolver());
    expect(withRows.ok, JSON.stringify(withRows)).toBe(true);
    if (!withRows.ok) return;
    expect(dataRows(withRows.rows).slice(-1)).toEqual([["view", "summary:s1"]]);
    expect(cellsOf(withRows.rows, "view", "summary:s1")[2]).toBe("sourceOccurrence: occ:a\ntargetOccurrence: occ:b\nlabel: sum\nrelationIds: [relation:r1]");
    expect(cellsOf(withRows.rows, "view", "view:main")[2]).not.toContain("summaryLabels");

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

  it("exports a v1 view through checkGovernedViewShape(\"1\") and keeps viewSchemaVersion: \"1\" (§3.1, M-1)", () => {
    const base = view({ presentation: { camera: { x: 0, y: 0, zoom: 1 }, diagram: presentation({ entities: {} }) } });
    delete (base as { summaryLabels?: unknown }).summaryLabels;
    const v1 = base as NativeViewDocument;
    const res = exportDiagramToSheetRows({ document: document_(), view: v1, viewSchemaVersion: "1" }, stubResolver());
    expect(res.ok, JSON.stringify(res)).toBe(true);
    if (!res.ok) return;
    expect(cellsOf(res.rows, "view", "view:main")[2]).toContain("viewSchemaVersion: \"1\"");
    const empty = exportDiagramToSheetRows({ document: document_({ entities: {}, }) as NativeSemanticDocument, view: { ...v1, summaryLabels: {} } as NativeViewDocument, viewSchemaVersion: "1" }, stubResolver());
    expect(empty.ok, JSON.stringify(empty)).toBe(true);
  });

  it("refuses a v1 summary whose optional id is absent with sheet-invalid-key (§1.3, §3.4 #5)", () => {
    const v1 = { ...view(), entityOccurrences: {}, summaryLabels: { "summary:s1": { sourceOccurrence: "occ:a", targetOccurrence: "occ:b", label: "sum", relationIds: ["relation:r1"] } }, presentation: { camera: { x: 0, y: 0, zoom: 1 }, diagram: presentation({ entities: {} }) } } as unknown as NativeViewDocument;
    const res = exportDiagramToSheetRows({ document: document_(), view: v1, viewSchemaVersion: "1" }, stubResolver());
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(codes(res.diagnostics)).toEqual(["sheet-invalid-key"]);
    expect(res.diagnostics[0]!.subjectRef).toBe("summary:s1");
  });
});

describe("sheet-ontology S6 declared sheetColumns (§1.1, §1.3)", () => {
  const COLUMNS: readonly SheetColumn[] = [
    { header: "name", appliesTo: ["entity"], yamlPath: "/attributes/name", mode: "promoted" },
    { header: "kind", appliesTo: ["entity"], yamlPath: "/type", mode: "derived" },
  ];

  it("appends declared columns in declaration order and strips promoted paths from value", () => {
    const res = exportDiagramToSheetRows({ document: document_(), view: view() }, stubResolver({ sheetColumns: COLUMNS }));
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.rows[0]).toEqual(["type", "key", "value", "name", "kind"]);
    const entity = cellsOf(res.rows, "entity", "entity:a");
    expect(entity[3]).toBe("A");
    expect(entity[4]).toBe("node");
    // §1.1 promoted: `attributes.name` is omitted from `value` on canonical export.
    expect(entity[2]).toBe("type: node\nattributes: {}");
    const viewRow = cellsOf(res.rows, "view", "view:main");
    expect([viewRow[3], viewRow[4]]).toEqual(["", ""]);
  });

  it("refuses a promoted target whose schema kind is ineligible or whose path is absent (§1.1, B-3)", () => {
    const heavy = document_({ entities: { "entity:a": { id: "entity:a", profile: "mini@1", type: "node", attributes: { weight: { kind: "quantity", value: 1, unit: "kg" } } } } });
    const inst = exportDiagramToSheetRows({ document: heavy }, stubResolver({ sheetColumns: [{ header: "w", appliesTo: ["entity"], yamlPath: "/attributes/weight", mode: "promoted" }] }));
    expect(inst.ok).toBe(false);
    if (inst.ok) return;
    expect(codes(inst.diagnostics)).toContain("sheet-meta-field-invalid");
    const missing = exportDiagramToSheetRows({ document: document_() }, stubResolver({ sheetColumns: [{ header: "n", appliesTo: ["entity"], yamlPath: "/attributes/absent", mode: "promoted" }] }));
    expect(missing.ok).toBe(false);
    if (missing.ok) return;
    expect(codes(missing.diagnostics)).toContain("sheet-meta-field-invalid");
    const geometry = exportDiagramToSheetRows({ document: document_(), view: view() }, stubResolver({ sheetColumns: [{ header: "g", appliesTo: ["view"], yamlPath: "/filters", mode: "promoted" }] }));
    expect(geometry.ok).toBe(false);
    if (geometry.ok) return;
    expect(codes(geometry.diagnostics)).toContain("sheet-meta-field-invalid");
  });

  it("renders \"\" for an optional eligible promoted attribute omitted on a row (§1.1, B-3)", () => {
    const optional: SheetColumn[] = [{ header: "owner", appliesTo: ["entity"], yamlPath: "/attributes/owner", mode: "promoted" }];
    const projection = proj({ entityTypes: [{ id: "node", label: "Node", attributes: [TEXT, { name: "owner", kind: "reference", refKind: "entity" }] }, { id: "store", label: "Store", attributes: [TEXT, { name: "owner", kind: "reference", refKind: "entity" }] }] });
    const res = exportDiagramToSheetRows(
      { document: document_({ entities: { "entity:a": { id: "entity:a", profile: "mini@1", type: "node", attributes: { name: { kind: "text", value: "A" }, owner: { kind: "reference", value: "entity:b" } } }, "entity:b": { id: "entity:b", profile: "mini@1", type: "store", attributes: { name: { kind: "text", value: "B" } } } } }) },
      stubResolver({ projection, sheetColumns: optional }),
    );
    expect(res.ok, JSON.stringify(res)).toBe(true);
    if (!res.ok) return;
    expect(cellsOf(res.rows, "entity", "entity:a")[3]).toBe("entity:b");
    expect(cellsOf(res.rows, "entity", "entity:b")[3]).toBe("");
  });

  it("fires the valuePolicyHook on a promoted-column value while the YAML value stays clean", () => {
    const seen: ValuePolicyContext[] = [];
    const hook = (ctx: ValuePolicyContext): readonly SheetDiagnostic[] => {
      seen.push(ctx);
      return ctx.path === "/columns/name" && ctx.value === "A"
        ? [{ origin: "engram", severity: "error", code: "sheet-policy-hook-error", nativeCode: "RESTRICTED", path: ctx.path, subjectRef: ctx.key, message: "restricted name", row: 4 }]
        : [];
    };
    const res = exportDiagramToSheetRows({ document: document_(), view: view() }, stubResolver({ sheetColumns: COLUMNS }), { valuePolicyHook: hook });
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(codes(res.diagnostics).slice(-1)).toEqual(["sheet-policy-hook-error"]);
    expect(seen.find((c) => c.path === "/columns/name")).toMatchObject({ direction: "export", rowType: "entity", key: "entity:a", path: "/columns/name", value: "A", row: 3, recordType: "node" });
    // §5#5 D-11: the whole-record call sees the complete pre-extraction mapping, `name` included.
    expect(seen.find((c) => c.path === "" && c.key === "entity:a")!.value).toEqual({ type: "node", attributes: { name: "A" } });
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

describe("sheet-ontology S6 part column and cell limits (§1.5, B-2, m-2)", () => {
  it("emits the part column with \"\" on single-part rows and \"1\"..\"k\" on a split key", () => {
    const long = `line\n${"x".repeat(99)}`.repeat(400);
    const payload = document_({ entities: { "entity:a": { id: "entity:a", profile: "mini@1", type: "node", attributes: { name: { kind: "text", value: long } } } } });
    const res = exportDiagramToSheetRows({ document: payload, view: view() }, stubResolver());
    expect(res.ok, JSON.stringify(res).slice(0, 400)).toBe(true);
    if (!res.ok) return;
    expect(res.rows[0]).toEqual(["type", "key", "value", "part"]);
    const split = res.rows.filter((r) => r[1] === "entity:a");
    expect(split.length).toBeGreaterThan(1);
    expect(split.map((r) => r[3])).toEqual(split.map((_, i) => String(i + 1)));
    // §1.5/B-2: once one key splits, every row carries the column — `""` on unsplit keys.
    const short = exportDiagramToSheetRows({ document: document_(), view: view() }, stubResolver());
    expect(short.ok).toBe(true);
    if (!short.ok) return;
    expect(short.rows[0]).toEqual(["type", "key", "value"]);
    expect(short.rows.every((r) => r.length === 3)).toBe(true);
    expect(short.stats.partColumnEmitted).toBe(false);
    expect(split[0]![3]).toBe("1");
    expect(res.stats).toMatchObject({ partColumnEmitted: true, splitKeyCount: 1 });
    // §1.5: joinCellParts(parts) reassembles one YAML mapping; §3.4 m-2 counts every emitted cell.
    expect(split.length).toBeGreaterThan(1);
    expect(res.stats.maxCellChars).toBe(Math.max(...res.rows.slice(1).flatMap((r) => [r[1]!.length, r[2]!.length, r[3]!.length])));
  });
});

describe("sheet-ontology S6 emit duties (§3.3, fx-06, §3.4 gates)", () => {
  it("renders a negative zero quantity as 0 in the emitted cell", () => {
    const zero = document_({ entities: { "entity:a": { id: "entity:a", profile: "mini@1", type: "node", attributes: { weight: { kind: "quantity", value: negZero(), unit: "kg" } } } } });
    const res = exportDiagramToSheetRows({ document: zero }, stubResolver());
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const cell = cellsOf(res.rows, "entity", "entity:a")[2]!;
    expect(cell).toContain("value: 0");
    expect(cell).not.toContain("-0");
  });

  it("renders -0 as 0 in promoted and derived cells outside quantity (fx-06)", () => {
    const columns: SheetColumn[] = [
      { header: "x", appliesTo: ["constraint"], yamlPath: "/x", mode: "derived" },
      { header: "y", appliesTo: ["entity"], yamlPath: "/type", mode: "promoted" },
    ];
    const res = exportDiagramToSheetRows({ document: document_(), layoutHints: { x: negZero(), y: negZero() } }, stubResolver({ sheetColumns: columns }));
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const row = cellsOf(res.rows, "constraint", "layout.hints");
    expect(row[3]).toBe("0");
    expect(cellsOf(res.rows, "entity", "entity:a")[4]).toBe("node");
    expect(row[2]).toBe("x: 0\ny: 0");
  });

  it("refuses an invalid primary with sheet-metamodel-invalid (#20) and a missing one with #19", () => {
    const invalid = exportDiagramToSheetRows({ document: document_(), meta: META }, stubResolver({ projection: null, nativeStatus: "invalid", contentDigest: "" }));
    expect(invalid.ok).toBe(false);
    if (invalid.ok) return;
    expect(codes(invalid.diagnostics)).toEqual(["sheet-metamodel-invalid"]);
    const missing = exportDiagramToSheetRows({ document: document_(), meta: META }, stubResolver({}, false));
    expect(missing.ok).toBe(false);
    if (missing.ok) return;
    expect(codes(missing.diagnostics)).toEqual(["sheet-metamodel-unresolved"]);
    // §3.1: an unresolvable primary refuses #19 even without a caller-supplied meta.
    const noMeta = exportDiagramToSheetRows({ document: document_({ profileRefs: ["giant@2"] }) }, stubResolver());
    expect(noMeta.ok).toBe(false);
    if (noMeta.ok) return;
    expect(codes(noMeta.diagnostics)).toEqual(["sheet-metamodel-unresolved"]);
  });

  it("validates the caller meta: format, fields and contentDigest (§1.2, #3/#18/#21)", () => {
    const format = exportDiagramToSheetRows({ document: document_(), meta: { ...META, format: "engram.sheet-diagram/9" as DiagramTabMeta["format"] } }, stubResolver());
    expect(format.ok).toBe(false);
    if (format.ok) return;
    expect(codes(format.diagnostics)).toEqual(["sheet-format-unsupported"]);
    const revision = exportDiagramToSheetRows({ document: document_(), meta: { ...META, revision: 2 } }, stubResolver());
    expect(revision.ok).toBe(false);
    if (revision.ok) return;
    expect(codes(revision.diagnostics)).toEqual(["sheet-meta-field-invalid"]);
    const metamodel = exportDiagramToSheetRows({ document: document_(), meta: { ...META, metamodel: "Mini" } }, stubResolver());
    expect(metamodel.ok).toBe(false);
    if (metamodel.ok) return;
    expect(codes(metamodel.diagnostics)).toEqual(["sheet-meta-field-invalid"]);
    const digest = exportDiagramToSheetRows({ document: document_(), meta: { ...META, contentDigest: HEX_B } }, stubResolver());
    expect(digest.ok).toBe(false);
    if (digest.ok) return;
    expect(codes(digest.diagnostics)).toEqual(["sheet-metamodel-digest-mismatch"]);
  });

  it("gates the marker shape before resolving: bad documentId refuses sheet-semantic-shape-invalid", () => {
    const res = exportDiagramToSheetRows({ document: document_({ documentId: "doc:no-prefix" }) }, stubResolver());
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(codes(res.diagnostics)).toEqual(["sheet-semantic-shape-invalid"]);
  });

  it("emits document profileRefs on the marker row in §1.2 table order (§3.1, §3.3(a))", () => {
    // §1.2: a secondary `<id>@<major>` that does not resolve uniquely needs an explicit extraMetamodels pin.
    const secondary = { document: document_({ profileRefs: ["mini@1", "big@2"] }), meta: { ...META, extraMetamodels: [{ metamodel: "big", ref: "2.0.0", contentDigest: HEX_B }] } };
    const res = exportDiagramToSheetRows(secondary, stubResolver());
    expect(res.ok, JSON.stringify(res)).toBe(true);
    if (!res.ok) return;
    const marker = cellsOf(res.rows, "meta", "engram.diagram")[2]!;
    expect(marker.split("\n").slice(0, 4)).toEqual(["format: engram.sheet-diagram/1", "documentId: document:demo", "revision: 1", "schemaVersion:"]);
    expect(marker).toContain("profileRefs: [mini@1, big@2]");
    expect(marker).toContain(`contentDigest: ${HEX_A}`);
    expect(marker).not.toContain("viewSchemaVersion");
    const unpinned = exportDiagramToSheetRows({ document: document_({ profileRefs: ["mini@1", "big@2"] }) }, stubResolver());
    expect(unpinned.ok).toBe(false);
    if (unpinned.ok) return;
    expect(codes(unpinned.diagnostics)).toEqual(["sheet-metamodel-unresolved"]);
  });

  it("keeps view and constraint rows but drops semantic rows when a shared semantic tab is declared (§1.7)", () => {
    const linked = { document: document_(), view: view(), layoutHints: { a: 1 }, meta: { ...META, semanticSourceTab: "demo" } };
    const res = exportDiagramToSheetRows(linked, stubResolver(), { tabName: "demo view" });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(dataRows(res.rows).map((p) => p[0])).toEqual(["meta", "constraint", "view", "view", "view", "view"]);
    expect(cellsOf(res.rows, "meta", "engram.diagram")[2]).toContain("semanticSourceTab: demo");
    // selfContained inlines the semantic rows and drops the link (§1.7).
    const self = exportDiagramToSheetRows(linked, stubResolver(), { tabName: "demo view", selfContained: true });
    expect(self.ok).toBe(true);
    if (!self.ok) return;
    expect(dataRows(self.rows).map((p) => p[0])).toEqual(["meta", "entity", "entity", "constraint", "view", "view", "view", "view"]);
    expect(cellsOf(self.rows, "meta", "engram.diagram")[2]).not.toContain("semanticSourceTab");
  });

  it("refuses a typed value whose kind contradicts the schema with sheet-attribute-codec-error (§3.2)", () => {
    const wrong = document_({ entities: { "entity:a": { id: "entity:a", profile: "mini@1", type: "node", attributes: { name: { kind: "quantity", value: 1, unit: "kg" } } } } });
    const res = exportDiagramToSheetRows({ document: wrong }, stubResolver());
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(codes(res.diagnostics)).toEqual(["sheet-attribute-codec-error"]);
  });
});

describe("sheet-ontology S6 carried S4b findings", () => {
  it("keeps both reachable declaration-changed producers and no null-projection disjunct (nit 2)", () => {
    const base = pin();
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
