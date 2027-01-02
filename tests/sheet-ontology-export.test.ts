import { describe, expect, it } from "vitest";
import type { NativeAttributeSchema, NativeDiagramPresentation, NativeSemanticDocument, NativeViewDocument } from "../src/ontology-guardian/diagram-native-types.js";
import type { DiagramProfileProjection } from "../src/ontology-guardian/digests.js";
import { exportDiagramToSheetRows } from "../src/sheet-ontology/diagram-export.js";
import { diffMetamodelAgainstNative } from "../src/sheet-ontology/metamodel-diff.js";
import type { GapEntry } from "../src/sheet-ontology/metamodel-diff.js";
import { deriveMajor, NATIVE_DIAGRAM_PROFILE_PINS } from "../src/sheet-ontology/metamodel-pins.js";
import type { DiagramTabMeta, MetamodelResolver, NativeProfilePin, ResolvedMetamodel, SheetColumn, SheetDiagnostic, ValuePolicyContext } from "../src/sheet-ontology/types.js";

// S6 export, design note DESIGN-NOTE-s6-export.md: §1 worked example (verbatim),
// §2 bucket keys and the 200-char check, §3 value/promoted/presentation and
// stripping, §4 resolution order and diagnostics in emission order, §5 hook
// context and post-split numbering.

const HEX_A = "aa".repeat(32);
const HEX_B = "bb".repeat(32);
const CONTRACT_PIN = { id: "diagram-presentation", version: "1", contentDigest: HEX_B } as const;
const TEXT: NativeAttributeSchema = { name: "name", kind: "text", required: true, maxLength: 200 };
const WEIGHT: NativeAttributeSchema = { name: "weight", kind: "quantity", units: ["unit"] };
const META: DiagramTabMeta = { format: "engram.sheet-diagram/1", documentId: "document:demo", revision: 1, schemaVersion: { major: 1, minor: 1 }, metamodel: "mini", ref: "1.0.0" };
const META_COL: SheetColumn = { header: "name", appliesTo: ["entity"], yamlPath: "/attributes/name", mode: "promoted" };
const CAMERA = { x: 0, y: 0, zoom: 1 };

function proj(over: Partial<DiagramProfileProjection> = {}): DiagramProfileProjection {
  return { profile: "mini@1", completeness: "complete",
    entityTypes: [{ id: "node", label: "Node", attributes: [TEXT, WEIGHT] }, { id: "store", label: "Store", attributes: [TEXT, WEIGHT] }],
    portTypes: [{ id: "p", label: "P", attributes: [] }],
    relationTypes: [{ id: "link", label: "Link", direction: "directed",
      roles: [{ role: "source", cardinality: { min: 1, max: 1 }, targets: ["entity"] }, { role: "target", cardinality: { min: 1, max: 1 }, targets: ["entity"] }],
      attributes: [{ name: "mode", kind: "enum", values: ["read", "write"] }] }],
    constraints: [], limits: {}, ...over } as DiagramProfileProjection;
}
function pin(metamodel = "mini", ref = "1.0.0", profileId = "mini@1", contentDigest = HEX_A): NativeProfilePin {
  return { metamodel, ref, profileId, lifecycle: "draft", contentDigest, artifactDigest: HEX_B, engramPackageVersion: "0.0.0-test" };
}
function resolved(over: Partial<ResolvedMetamodel> = {}): ResolvedMetamodel {
  const meta = over.metamodel ?? "mini", ref = over.ref ?? "1.0.0", id = over.profileId ?? `${meta}@1`;
  return { metamodel: meta, ref, profileId: id, contentDigest: HEX_A, projection: proj({ profile: id }), sheetColumns: [], mapping: [], baseRef: null, nativeStatus: "native", pin: pin(meta, ref, id), ...over };
}
function stubResolver(over: Partial<ResolvedMetamodel> = {}, real = true): MetamodelResolver {
  const entry = resolved(over);
  return {
    resolve: (metamodel, ref) => (metamodel === entry.metamodel && ref === entry.ref ? (real ? entry : null) : null),
    resolveByProfileId: (profileId) => (real && profileId === entry.profileId ? [entry] : []), listPins: () => NATIVE_DIAGRAM_PROFILE_PINS,
  };
}
/** Multi-entry resolver: `resolve`/`resolveByProfileId` scan every registered row. */
const resolverOf = (...entries: readonly ResolvedMetamodel[]): MetamodelResolver => ({
  resolve: (m, r) => entries.find((e) => e.metamodel === m && e.ref === r) ?? null,
  resolveByProfileId: (id) => entries.filter((e) => e.profileId === id), listPins: () => NATIVE_DIAGRAM_PROFILE_PINS,
});
const cameraless = { presentation: { camera: CAMERA } } as Partial<NativeViewDocument>;
function document_(over: Partial<NativeSemanticDocument> = {}): NativeSemanticDocument {
  return { documentId: "document:demo", schemaVersion: { major: 1, minor: 1 }, revision: 1, profileRefs: ["mini@1"], typeDefinitions: {},
    entities: {
      "entity:a": { id: "entity:a", profile: "mini@1", type: "node", attributes: { name: { kind: "text", value: "A" } } },
      "entity:b": { id: "entity:b", profile: "mini@1", type: "store", attributes: { name: { kind: "text", value: "B" } } },
    }, relations: {}, ports: {}, resources: {}, extensions: [], ...over };
}
function presentation(over: Partial<NativeDiagramPresentation> = {}): NativeDiagramPresentation {
  return { contractPin: CONTRACT_PIN, entities: { a: { form: "card", text: { title: "A" } }, b: { form: "card", text: { title: "B" } } }, legends: {}, categoryTokens: [], ...over };
}
function view(over: Partial<NativeViewDocument> = {}): NativeViewDocument {
  return { viewId: "main", semanticDocumentId: "document:demo", revision: 1,
    entityOccurrences: {
      a: { id: "a", entity: "entity:a", geometry: { x: 0, y: 0, width: 10, height: 10 } },
      b: { id: "b", entity: "entity:b", geometry: { x: 20, y: 0, width: 10, height: 10 } },
    }, relationOccurrences: {}, portOccurrences: {}, groups: {}, filters: [],
    presentation: { camera: CAMERA, diagram: presentation() }, ...over } as NativeViewDocument;
}
const codes = (ds: readonly SheetDiagnostic[]): string[] => ds.map((d) => d.code);
const negZero = (): number => JSON.parse("-0") as number;
const dataRows = (rows: readonly (readonly string[])[]): string[][] => rows.slice(1).map((r) => [r[0] ?? "", r[1] ?? ""]);
const cellsOf = (rows: readonly (readonly string[])[], type: string, key: string): readonly string[] => {
  const row = rows.find((r) => r[0] === type && r[1] === key);
  expect(row, `row ${type} | ${key}`).toBeDefined();
  return row!;
};

// §1.1/§1.2: the worked-example bundle, byte for byte.
const LONG_NOTES = Array.from({ length: 245 }, (_, i) => `line-${String(i + 1).padStart(3, "0")}`).join("\n");
const WORKED_PRIMARY = resolved({ sheetColumns: [META_COL], projection: proj({
  entityTypes: [
    { id: "service", attributes: [{ name: "name", kind: "text", required: true }, { name: "notes", kind: "text" }, { name: "timeout", kind: "quantity", units: ["ms"] }] },
    { id: "store", attributes: [{ name: "name", kind: "text", required: true }, { name: "notes", kind: "text" }] },
  ], portTypes: [],
  relationTypes: [{ id: "calls", direction: "directed",
    roles: [{ role: "caller", cardinality: { min: 1, max: 1 }, targets: ["entity"] }, { role: "callee", cardinality: { min: 1, max: 1 }, targets: ["entity"] }],
    attributes: [{ name: "mode", kind: "enum", values: ["sync", "async"] }] }],
}) });
const workedBundle = (): { document: NativeSemanticDocument; view: NativeViewDocument } => ({
  document: { documentId: "document:demo", schemaVersion: { major: 1, minor: 1 }, revision: 1, profileRefs: ["mini@1"], typeDefinitions: {}, ports: {}, resources: {}, extensions: [],
    entities: {
      "entity:api": { id: "entity:api", profile: "mini@1", type: "service", attributes: { name: { kind: "text", value: "API" }, timeout: { kind: "quantity", value: negZero(), unit: "ms" } } },
      "entity:db": { id: "entity:db", profile: "mini@1", type: "store", attributes: { name: { kind: "text", value: "DB" }, notes: { kind: "text", value: LONG_NOTES } } },
    },
    relations: { "relation:r1": { id: "relation:r1", profile: "mini@1", type: "calls", endpoints: [{ role: "caller", target: "entity:api" }, { role: "callee", target: "entity:db" }], attributes: { mode: { kind: "enum", value: "sync" } } } },
  },
  view: { viewId: "main", semanticDocumentId: "document:demo", revision: 1, filters: [], groups: {}, portOccurrences: {}, relationOccurrences: {},
    entityOccurrences: {
      "occurrence:api": { id: "occurrence:api", entity: "entity:api", geometry: { x: 0, y: 0, width: 120, height: 60 }, z: 1 },
      "occurrence:db": { id: "occurrence:db", entity: "entity:db", geometry: { x: 200, y: 0, width: 120, height: 60 } },
    },
    presentation: { camera: CAMERA, diagram: { contractPin: CONTRACT_PIN, entities: { "occurrence:api": { form: "card", text: { title: "API" } } }, legends: {}, categoryTokens: [] } },
    summaryLabels: { s1: { id: "s1", sourceOccurrence: "occurrence:api", targetOccurrence: "occurrence:db", label: "calls", relationIds: ["relation:r1"] } },
  } as unknown as NativeViewDocument,
});

describe("S6 §1 worked example — the exact 10-row matrix and ExportStats", () => {
  // §1.3/§1.4: part "1" stops at physical line 241 (240 LFs), part "2" holds 242..248.
  const PART_1 = ["type: store", "attributes:", "  notes: |-", ...Array.from({ length: 238 }, (_, i) => `    line-${String(i + 1).padStart(3, "0")}`)].join("\n");
  const PART_2 = Array.from({ length: 7 }, (_, i) => `    line-${String(i + 239).padStart(3, "0")}`).join("\n");
  const VIEW_MAIN = ["semanticDocumentId: document:demo", "revision: 1", "viewSchemaVersion: \"2\"", "filters: []", "presentation:", "  camera:", "    x: 0", "    y: 0", "    zoom: 1", "  diagram:",
    "    categoryTokens: []", "    contractPin:", `      contentDigest: ${HEX_B}`, "      id: diagram-presentation", "      version: \"1\"", "    legends: {}"].join("\n");

  // RULING-s6-r3-conflicts 1: the merged yaml-emit.ts flow-map bytes are canonical, so the
  // padded typing form of the note `{ value: 0, unit: ms }` is a note error; expect the
  // emitter's own unpadded collection (`flowCollectionPadding: false`) instead.
  it("pins all 10 physical rows (50 cells) verbatim and the exact stats", () => {
    const res = exportDiagramToSheetRows(workedBundle(), resolverOf(WORKED_PRIMARY));
    expect(res.ok, JSON.stringify(res).slice(0, 600)).toBe(true);
    if (!res.ok) return;
    expect(res.rows).toEqual([
      ["type", "key", "value", "part", "name"],
      ["meta", "engram.diagram", ["format: engram.sheet-diagram/1", "documentId: document:demo", "schemaVersion:", "  major: 1", "  minor: 1", "revision: 1", "metamodel: mini", "ref: 1.0.0", `contentDigest: ${HEX_A}`, "profileRefs: [mini@1]"].join("\n"), "", ""],
      ["entity", "entity:api", ["type: service", "attributes:", "  timeout: {value: 0, unit: ms}"].join("\n"), "", "API"],
      ["entity", "entity:db", PART_1, "1", "DB"],
      ["entity", "entity:db", PART_2, "2", ""],
      ["relation", "relation:r1", ["type: calls", "caller: entity:api", "callee: entity:db", "attributes:", "  mode: sync"].join("\n"), "", ""],
      ["view", "view:main", VIEW_MAIN, "", ""],
      ["view", "occ:occurrence:api", ["entity: entity:api", "geometry:", "  height: 60", "  width: 120", "  x: 0", "  y: 0", "presentation:", "  form: card", "  text:", "    title: API", "z: 1"].join("\n"), "", ""],
      ["view", "occ:occurrence:db", ["entity: entity:db", "geometry:", "  height: 60", "  width: 120", "  x: 200", "  y: 0"].join("\n"), "", ""],
      ["view", "summary:s1", ["label: calls", "relationIds: [relation:r1]", "sourceOccurrence: occurrence:api", "targetOccurrence: occurrence:db"].join("\n"), "", ""],
    ]);
    expect(res.stats).toEqual({ rowCount: 9, splitKeyCount: 1, maxCellChars: 3129, maxCellLineFeeds: 240, partColumnEmitted: true });
  });
});

describe("S6 §1.1/§1.3 envelope, (bucketRank, key, part) comparator and header stats", () => {
  it("keeps the 3-col envelope when unsplit and orders constraint before view, occ:B before occ:a", () => {
    const res = exportDiagramToSheetRows({ document: document_(), view: view({ entityOccurrences: { ...view().entityOccurrences, B: { id: "B", entity: "entity:a", geometry: { x: 5, y: 5, width: 1, height: 1 } } } }), layoutHints: { grids: {} }, folds: { defaultFolds: [] } }, stubResolver());
    expect(res.ok, JSON.stringify(res)).toBe(true);
    if (!res.ok) return;
    expect(res.rows[0]).toEqual(["type", "key", "value"]);
    expect(dataRows(res.rows)).toEqual([["meta", "engram.diagram"], ["entity", "entity:a"], ["entity", "entity:b"],
      ["constraint", "layout.folds"], ["constraint", "layout.hints"], ["view", "view:main"], ["view", "occ:B"], ["view", "occ:a"], ["view", "occ:b"]]);
    expect(res.stats).toMatchObject({ rowCount: 9, partColumnEmitted: false, splitKeyCount: 0 });
  });
  it("counts the Row 1 custom header in maxCellChars", () => {
    const header = `h_${"x".repeat(300)}`;
    const res = exportDiagramToSheetRows({ document: document_({ entities: {} }), view: view({ entityOccurrences: {}, ...cameraless }) }, stubResolver({ sheetColumns: [{ header, appliesTo: ["entity"], yamlPath: "/type", mode: "derived" }] }));
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(Math.max(...res.rows.slice(1).flatMap((r) => r.map((c) => c.length)))).toBeLessThan(header.length);
    expect(res.stats.maxCellChars).toBe(header.length);
  });
});

describe("S6 §2 injective bucket prefixing, key grammar and 200-char ceiling", () => {
  it("never slices a pre-prefixed M3 map key, keeping view and occ payloads formatted", () => {
    const res = exportDiagramToSheetRows(
      { document: document_({ ports: { "port:p1": { id: "port:p1", profile: "mini@1", type: "p", owner: "entity:a", name: "in", direction: "in", attributes: {} } } }),
        view: view({ viewId: "view:main", entityOccurrences: { "occ:a": { id: "occ:a", entity: "entity:a", geometry: { x: 0, y: 0, width: 10, height: 10 } } },
          presentation: { camera: CAMERA, diagram: presentation({ entities: {} }) } }) },
      stubResolver(),
    );
    expect(res.ok, JSON.stringify(res)).toBe(true);
    if (!res.ok) return;
    expect(dataRows(res.rows)).toEqual([["meta", "engram.diagram"], ["meta", "port:port:p1"], ["entity", "entity:a"], ["entity", "entity:b"],
      ["view", "view:view:main"], ["view", "occ:occ:a"]]);
    const header = cellsOf(res.rows, "view", "view:view:main")[2]!;
    expect(header).toContain("viewSchemaVersion: \"2\"");
    expect(header).not.toContain("entityOccurrences");
    expect(cellsOf(res.rows, "view", "occ:occ:a")[2]).toBe("entity: entity:a\ngeometry:\n  height: 10\n  width: 10\n  x: 0\n  y: 0");
  });
  it("refuses sheet-invalid-key on grammar, 200-char prefixed and inner-id failures, and keeps constraint id immunity", () => {
    const cafe = exportDiagramToSheetRows({ document: document_({ entities: { "entity:café": { id: "entity:café", profile: "mini@1", type: "node", attributes: {} } } }) }, stubResolver());
    expect(cafe.ok).toBe(false);
    if (!cafe.ok) expect(codes(cafe.diagnostics)).toEqual(["sheet-invalid-key"]);
    const dash = exportDiagramToSheetRows({ document: document_({ entities: { "-bad": { id: "-bad", profile: "mini@1", type: "node", attributes: {} } } }) }, stubResolver());
    expect(dash.ok).toBe(false);
    if (!dash.ok) expect(dash.diagnostics[0]!.subjectRef).toBe("-bad");
    const long = exportDiagramToSheetRows({ document: document_({ typeDefinitions: { ["x".repeat(199)]: { id: "x".repeat(199), profile: "mini@1", baseType: "thing", attributes: [] } } }) }, stubResolver());
    expect(long.ok).toBe(false);
    if (!long.ok) expect(long.diagnostics[0]!.subjectRef).toBe(`typedef:${"x".repeat(199)}`);
    const kept = exportDiagramToSheetRows({ document: document_(), layoutHints: { id: "keep-me", grids: {} } }, stubResolver());
    expect(kept.ok).toBe(true);
    if (kept.ok) expect(cellsOf(kept.rows, "constraint", "layout.hints")[2]).toBe("grids: {}\nid: keep-me");
    const notMapping = exportDiagramToSheetRows({ document: document_(), layoutHints: [] }, stubResolver());
    expect(notMapping.ok).toBe(false);
    if (!notMapping.ok) expect(codes(notMapping.diagnostics)).toEqual(["sheet-yaml-not-mapping"]);
  });
  it("refuses differing and non-string inner ids, and an extension index at 10000", () => {
    // RULING-s6-r3-conflicts 2: a STRING inner id that diverges from its map key is key
    // identity (#5 sheet-invalid-key); only a NON-string inner id is a shape failure.
    const differ = exportDiagramToSheetRows({ document: document_({ entities: { "entity:a": { id: "entity:other", profile: "mini@1", type: "node", attributes: {} }, "entity:b": document_().entities["entity:b"]! } }) }, stubResolver());
    expect(differ.ok).toBe(false);
    if (!differ.ok) expect(differ.diagnostics[0]).toMatchObject({ code: "sheet-invalid-key", subjectRef: "entity:other" });
    // RULING-s6-r3-conflicts 2: Stage 1 runs first, so a numeric port id never reaches the key pass.
    const bad = exportDiagramToSheetRows({ document: document_({ ports: { p1: { id: 123, profile: "mini@1", type: "p", owner: "entity:a", name: "in", direction: "in", attributes: {} } } as unknown as NativeSemanticDocument["ports"] }) }, stubResolver());
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.diagnostics[0]).toMatchObject({ code: "sheet-semantic-shape-invalid", path: "/ports/p1/id" });
    const ext = { namespace: "n", schemaVersion: "1", scope: { kind: "document" }, validation: "validated", contentHash: HEX_A };
    const overflow = exportDiagramToSheetRows({ document: document_({ extensions: Array.from({ length: 10_001 }, () => ext) }) }, stubResolver());
    expect(overflow.ok).toBe(false);
    if (!overflow.ok) expect(overflow.diagnostics[0]).toMatchObject({ code: "sheet-invalid-key", subjectRef: "extension" });
  });
});

describe("S6 §3.1/§3.3 relation roles and §3.2 S5 value encoding", () => {
  const rel = (endpoints: readonly { role: string; target: string }[], attributes: unknown) => ({ id: "relation:r1", profile: "mini@1", type: "link", endpoints, attributes } as never);
  it("keeps declared binary role order and falls back to endpoints on a reserved role", () => {
    const res = exportDiagramToSheetRows({ document: document_({ relations: { "relation:r1": rel([{ role: "source", target: "entity:a" }, { role: "target", target: "entity:b" }], { mode: { kind: "enum", value: "write" } }) } }) }, stubResolver());
    expect(res.ok, JSON.stringify(res)).toBe(true);
    if (res.ok) expect(cellsOf(res.rows, "relation", "relation:r1")[2]).toBe("type: link\nsource: entity:a\ntarget: entity:b\nattributes:\n  mode: write");
    const nonAlpha = stubResolver({ projection: proj({ relationTypes: [{ id: "link", roles: [{ role: "caller" }, { role: "callee" }], attributes: [] }] }) });
    const ordered = exportDiagramToSheetRows({ document: document_({ relations: { "relation:r1": rel([{ role: "caller", target: "entity:a" }, { role: "callee", target: "entity:b" }], {}) } }) }, nonAlpha);
    expect(ordered.ok).toBe(true);
    if (ordered.ok) expect(cellsOf(ordered.rows, "relation", "relation:r1")[2]).toBe("type: link\ncaller: entity:a\ncallee: entity:b\nattributes: {}");
    const reserved = stubResolver({ projection: proj({ relationTypes: [{ id: "link", roles: [{ role: "type" }, { role: "attributes" }], attributes: [] }] }) });
    const explicit = exportDiagramToSheetRows({ document: document_({ relations: { "relation:r1": rel([{ role: "type", target: "entity:a" }, { role: "attributes", target: "entity:b" }], {}) } }) }, reserved);
    expect(explicit.ok, JSON.stringify(explicit)).toBe(true);
    if (explicit.ok) expect(cellsOf(explicit.rows, "relation", "relation:r1")[2]).toBe("type: link\nendpoints:\n  - role: type\n    target: entity:a\n  - role: attributes\n    target: entity:b\nattributes: {}");
  });
  it("encodes port runtime attributes via S5 and keeps typedef schemas verbatim", () => {
    const res = exportDiagramToSheetRows(
      { document: document_({ ports: { p1: { id: "p1", profile: "mini@1", type: "p", owner: "entity:a", name: "in", direction: "in", attributes: { label: { kind: "text", value: "In" } } } },
        typeDefinitions: { multiplicity: { id: "multiplicity", profile: "mini@1", baseType: "thing", attributes: [{ name: "lower", kind: "quantity", units: ["unit"] }] } } }) },
      stubResolver({ projection: proj({ portTypes: [{ id: "p", attributes: [{ name: "label", kind: "text" }] }] }) }),
    );
    expect(res.ok, JSON.stringify(res)).toBe(true);
    if (!res.ok) return;
    expect(cellsOf(res.rows, "meta", "port:p1")[2]).toBe("attributes:\n  label: In\ndirection: in\nname: in\nowner: entity:a\ntype: p");
    expect(cellsOf(res.rows, "meta", "typedef:multiplicity")[2]).toBe("attributes:\n  - kind: quantity\n    name: lower\n    units: [unit]\nbaseType: thing\nprofile: mini@1");
  });
  it("resolves struct typeDefinitions without $kind and encodes a secondary profile first", () => {
    const struct = { name: "mult", kind: "struct", type: "multiplicity" } as unknown as NativeAttributeSchema;
    const doc = document_({ typeDefinitions: { multiplicity: { id: "multiplicity", profile: "mini@1", baseType: "thing", attributes: [{ name: "lower", kind: "quantity", units: ["unit"] }] } },
      entities: { "entity:a": { id: "entity:a", profile: "mini@1", type: "node", attributes: { mult: { kind: "struct", type: "multiplicity", fields: { lower: { kind: "quantity", value: 1, unit: "unit" } } } } } } });
    const res = exportDiagramToSheetRows({ document: doc }, stubResolver({ projection: proj({ entityTypes: [{ id: "node", attributes: [struct] }] }) }));
    expect(res.ok, JSON.stringify(res)).toBe(true);
    // RULING-s6-r3-conflicts 1: the merged yaml-emit.ts writes quantity flow maps unpadded.
    if (res.ok) expect(cellsOf(res.rows, "entity", "entity:a")[2]).toBe("type: node\nattributes:\n  mult:\n    fields:\n      lower: {value: 1, unit: unit}\n    type: multiplicity");
    const sec = resolved({ metamodel: "big", ref: "2.0.0", profileId: "big@2", projection: proj({ profile: "big@2", entityTypes: [{ id: "node", attributes: [TEXT] }] }) });
    const two = exportDiagramToSheetRows({ document: document_({ profileRefs: ["mini@1", "big@2"], entities: { "entity:a": { id: "entity:a", profile: "big@2", type: "node", attributes: { name: { kind: "text", value: "A" } } } } }),
      meta: { ...META, extraMetamodels: [{ metamodel: "big", ref: "2.0.0" }] } }, resolverOf(resolved(), sec));
    expect(two.ok, JSON.stringify(two)).toBe(true);
    if (!two.ok) return;
    expect(cellsOf(two.rows, "entity", "entity:a")[2]).toBe("profile: big@2\ntype: node\nattributes:\n  name: A");
    expect(cellsOf(two.rows, "meta", "engram.diagram")[2]).toContain("extraMetamodels:\n  - metamodel: big\n    ref: 2.0.0\n    contentDigest: " + HEX_A);
  });
});

describe("S6 §3.2/§4 governed view gate and view-side bijections", () => {
  it("refuses an explicit 0.3.0 selector in the legacy Sheet even without a marker", () => {
    const candidate = view({ presentation: { camera: CAMERA } });
    for (const retainedView of [candidate, undefined]) {
      const result = exportDiagramToSheetRows({
        document: document_(), view: retainedView, viewSchemaVersion: "0.3.0" as never,
      }, stubResolver());
      expect(result).toMatchObject({ ok: false, diagnostics: [
        expect.objectContaining({ code: "sheet-meta-field-invalid", path: "/viewSchemaVersion" }),
      ] });
    }
  });
  it("gates checkGovernedViewShape before any V dereference and refuses a foreign semanticDocumentId", () => {
    for (const bad of [null as never, 7 as never]) {
      const res = exportDiagramToSheetRows({ document: document_(), view: bad }, stubResolver());
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.diagnostics[0]).toMatchObject({ code: "sheet-semantic-shape-invalid", subjectRef: "" });
    }
    const mismatch = exportDiagramToSheetRows({ document: document_(), view: view({ semanticDocumentId: "document:other" }) }, stubResolver());
    expect(mismatch.ok).toBe(false);
    if (!mismatch.ok) expect(mismatch.diagnostics[0]!.path).toBe("/semanticDocumentId");
  });
  it("relocates diagram entities by M3 mapKey and refuses an orphan occurrence", () => {
    const res = exportDiagramToSheetRows({ document: document_(), view: view() }, stubResolver());
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(cellsOf(res.rows, "view", "occ:a")[2]).toBe("entity: entity:a\ngeometry:\n  height: 10\n  width: 10\n  x: 0\n  y: 0\npresentation:\n  form: card\n  text:\n    title: A");
    expect(cellsOf(res.rows, "view", "view:main")[2]).not.toContain("entities");
    const bare = exportDiagramToSheetRows({ document: document_(), view: view({ entityOccurrences: {}, ...cameraless }) }, stubResolver());
    expect(bare.ok).toBe(true);
    if (bare.ok) expect(cellsOf(bare.rows, "view", "view:main")[2]).not.toContain("diagram");
    const ghost = exportDiagramToSheetRows({ document: document_(), view: view({ presentation: { camera: CAMERA, diagram: presentation({ entities: { ghost: { form: "card", text: { title: "G" } } } }) } }) }, stubResolver());
    expect(ghost.ok).toBe(false);
    if (!ghost.ok) expect(ghost.diagnostics[0]).toMatchObject({ code: "sheet-dangling-reference", subjectRef: "ghost", row: 2, path: "/presentation/diagram/entities" });
  });
  it("preserves a v1 view and pins the summaryLabels markers", () => {
    const slot = { id: "s1", sourceOccurrence: "a", targetOccurrence: "b", label: "sum", relationIds: ["relation:r1"] };
    const v1 = exportDiagramToSheetRows({ document: document_(), viewSchemaVersion: "1", view: view({ summaryLabels: { s1: slot } }) }, stubResolver());
    expect(v1.ok, JSON.stringify(v1)).toBe(true);
    if (v1.ok) {
      expect(cellsOf(v1.rows, "view", "view:main")[2]).toContain("viewSchemaVersion: \"1\"");
      expect(cellsOf(v1.rows, "meta", "engram.diagram")[2]).not.toContain("viewSchemaVersion");
      expect(dataRows(v1.rows).slice(-1)).toEqual([["view", "summary:s1"]]);
    }
    // RULING-s6-r3-conflicts 4: the governed-view shape guard fires first, so an omitted
    // v1 summary id is a shape failure at its exact path, never a key-identity failure.
    const noId = exportDiagramToSheetRows({ document: document_(), viewSchemaVersion: "1", view: view({ summaryLabels: { s1: { ...slot, id: undefined } } }) }, stubResolver());
    expect(noId.ok).toBe(false);
    if (!noId.ok) expect(noId.diagnostics[0]).toMatchObject({ code: "sheet-semantic-shape-invalid", path: "/summaryLabels/s1/id" });
    const empty = exportDiagramToSheetRows({ document: document_(), view: view({ summaryLabels: {} }) }, stubResolver());
    expect(empty.ok).toBe(true);
    if (empty.ok) expect(cellsOf(empty.rows, "view", "view:main")[2]!.endsWith("summaryLabels: {}")).toBe(true);
    const absent = exportDiagramToSheetRows({ document: document_(), view: view() }, stubResolver());
    expect(absent.ok).toBe(true);
    if (absent.ok) expect(cellsOf(absent.rows, "view", "view:main")[2]).not.toContain("summaryLabels");
  });
});

describe("S6 §4 resolution order and emission-order diagnostics", () => {
  it("gates the document id before resolution, the format before the fields, and each #18 once", () => {
    const badId = exportDiagramToSheetRows({ document: document_({ documentId: "doc:no-prefix" }), meta: META }, stubResolver());
    expect(badId.ok).toBe(false);
    if (!badId.ok) expect(badId.diagnostics[0]!.code).toBe("sheet-semantic-shape-invalid");
    const format = exportDiagramToSheetRows({ document: document_(), meta: { ...META, format: "engram.sheet-diagram/9" as DiagramTabMeta["format"] } }, stubResolver());
    expect(format.ok).toBe(false);
    if (!format.ok) expect(format.diagnostics[0]!.code).toBe("sheet-format-unsupported");
    for (const [meta, path] of [[{ ...META, documentId: "document:other" }, "/documentId"], [{ ...META, revision: 2 }, "/revision"], [{ ...META, schemaVersion: { major: 2, minor: 1 } }, "/schemaVersion"],
      [{ ...META, metamodel: "Mini" }, "/metamodel"], [{ ...META, ref: "" }, "/ref"], [{ ...META, contentDigest: "not-hex" }, "/contentDigest"]] as readonly (readonly [DiagramTabMeta, string])[]) {
      const res = exportDiagramToSheetRows({ document: document_(), meta }, stubResolver());
      expect(res.ok, JSON.stringify(meta)).toBe(false);
      if (!res.ok) expect(res.diagnostics[0]).toMatchObject({ code: "sheet-meta-field-invalid", path });
    }
  });
  it("never falls back to resolveByProfileId for the declared primary pair, and refuses invalid/digest-mismatched rows", () => {
    const declared = exportDiagramToSheetRows({ document: document_(), meta: { ...META, ref: "9.9.9" } }, stubResolver());
    expect(declared.ok).toBe(false);
    if (!declared.ok) expect(codes(declared.diagnostics)).toEqual(["sheet-metamodel-unresolved"]);
    const headless = exportDiagramToSheetRows({ document: document_({ profileRefs: [] }) }, stubResolver());
    expect(headless.ok).toBe(false);
    if (!headless.ok) expect(codes(headless.diagnostics)).toEqual(["sheet-metamodel-unresolved"]);
    const ambiguous: MetamodelResolver = { ...resolverOf(resolved()), resolveByProfileId: () => [resolved(), resolved({ ref: "1.1.0" })] };
    const two = exportDiagramToSheetRows({ document: document_(), }, ambiguous);
    expect(two.ok).toBe(false);
    if (!two.ok) expect(codes(two.diagnostics)).toEqual(["sheet-metamodel-unresolved"]);
    const invalid = exportDiagramToSheetRows({ document: document_(), meta: META }, stubResolver({ projection: null, nativeStatus: "invalid" }));
    expect(invalid.ok).toBe(false);
    if (!invalid.ok) expect(codes(invalid.diagnostics)).toEqual(["sheet-metamodel-invalid"]);
    const digest = exportDiagramToSheetRows({ document: document_(), meta: { ...META, contentDigest: HEX_B } }, stubResolver());
    expect(digest.ok).toBe(false);
    if (!digest.ok) expect(codes(digest.diagnostics)).toEqual(["sheet-metamodel-digest-mismatch"]);
    const sec = exportDiagramToSheetRows({ document: document_({ profileRefs: ["mini@1", "big@2"] }) },
      resolverOf(resolved(), resolved({ metamodel: "big", ref: "2.0.0", profileId: "big@2", projection: null, nativeStatus: "invalid" })));
    expect(sec.ok).toBe(false);
    if (!sec.ok) expect(sec.diagnostics[0]).toMatchObject({ code: "sheet-metamodel-invalid", path: "/extraMetamodels" });
  });
  it("refuses unresolved pins and profileRefs, emitting pins sorted inside the §1.2 marker order", () => {
    const unpinned = exportDiagramToSheetRows({ document: document_({ profileRefs: ["mini@1", "big@2"] }) }, stubResolver());
    expect(unpinned.ok).toBe(false);
    if (!unpinned.ok) expect(codes(unpinned.diagnostics)).toEqual(["sheet-metamodel-unresolved"]);
    const ghostPin = exportDiagramToSheetRows({ document: document_({ profileRefs: ["mini@1", "big@2"] }), meta: { ...META, extraMetamodels: [{ metamodel: "big", ref: "9.9.9" }] } },
      resolverOf(resolved(), resolved({ metamodel: "big", ref: "2.0.0", profileId: "big@2" })));
    expect(ghostPin.ok).toBe(false);
    if (!ghostPin.ok) expect(codes(ghostPin.diagnostics)).toEqual(["sheet-metamodel-unresolved"]);
    const disagree = exportDiagramToSheetRows({ document: document_({ profileRefs: ["big@2"] }), meta: { ...META, extraMetamodels: [{ metamodel: "big", ref: "2.0.0" }] } },
      resolverOf(resolved(), resolved({ metamodel: "big", ref: "2.0.0", profileId: "big@2" })));
    expect(disagree.ok).toBe(false);
    if (!disagree.ok) expect(disagree.diagnostics[0]).toMatchObject({ code: "sheet-meta-field-invalid", path: "/profileRefs" });
    const three = resolverOf(resolved(), resolved({ metamodel: "big", ref: "2.0.0", profileId: "big@2" }), resolved({ metamodel: "acid", ref: "1.0.0", profileId: "acid@1" }));
    const ok = exportDiagramToSheetRows({ document: document_({ profileRefs: ["mini@1", "big@2", "acid@1"] }),
      meta: { ...META, extraMetamodels: [{ metamodel: "big", ref: "2.0.0" }, { metamodel: "acid", ref: "1.0.0" }] } }, three);
    expect(ok.ok, JSON.stringify(ok)).toBe(true);
    if (!ok.ok) return;
    const marker = cellsOf(ok.rows, "meta", "engram.diagram")[2]!;
    expect(marker.split("\n").slice(0, 6)).toEqual(["format: engram.sheet-diagram/1", "documentId: document:demo", "schemaVersion:", "  major: 1", "  minor: 1", "revision: 1"]);
    expect(marker).toContain("extraMetamodels:\n  - metamodel: acid\n    ref: 1.0.0\n    contentDigest: " + HEX_A + "\n  - metamodel: big\n    ref: 2.0.0\n    contentDigest: " + HEX_A);
  });
  it("filters semantic buckets on a shared semantic tab and restores them when self-contained", () => {
    const linked = { document: document_(), view: view(), layoutHints: { a: 1 }, meta: { ...META, semanticSourceTab: "demo" } };
    const res = exportDiagramToSheetRows(linked, stubResolver(), { tabName: "demo view" });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(dataRows(res.rows).map((p) => p.join("|"))).toEqual(["meta|engram.diagram", "constraint|layout.hints", "view|view:main", "view|occ:a", "view|occ:b"]);
    expect(cellsOf(res.rows, "meta", "engram.diagram")[2]).toContain("semanticSourceTab: demo");
    const self = exportDiagramToSheetRows(linked, stubResolver(), { tabName: "demo view", selfContained: true });
    expect(self.ok).toBe(true);
    if (!self.ok) return;
    // §1.7/§3.4: the self-contained export restores ranks 2..7 — here the two `entity` rows
    // the same `document_()` fixture has always carried — and drops the link from `marker`.
    expect(dataRows(self.rows).map((p) => `${p[0]}|${p[1]}`)).toEqual(["meta|engram.diagram", "entity|entity:a", "entity|entity:b",
      "constraint|layout.hints", "view|view:main", "view|occ:a", "view|occ:b"]);
    expect(cellsOf(self.rows, "meta", "engram.diagram")[2]).not.toContain("semanticSourceTab");
  });
});

describe("S6 §3.3 promoted/derived columns, RFC 6901 and the part column", () => {
  it("validates sheetColumns upfront even on an empty document", () => {
    for (const col of [{ header: "v", appliesTo: ["view"], yamlPath: "/type", mode: "promoted" },
      { header: "f", appliesTo: ["entity"], yamlPath: "/filters", mode: "promoted" },
      { header: "q", appliesTo: ["entity"], yamlPath: "/attributes/weight", mode: "promoted" },
      { header: "x", appliesTo: ["entity"], yamlPath: "/attributes/absent", mode: "promoted" }] as readonly SheetColumn[]) {
      const res = exportDiagramToSheetRows({ document: document_({ entities: {} }) }, stubResolver({ sheetColumns: [col] }));
      expect(res.ok, JSON.stringify(col)).toBe(false);
      if (!res.ok) expect(res.diagnostics[0]).toMatchObject({ code: "sheet-meta-field-invalid", row: 2, subjectRef: col.header });
    }
  });
  it("refuses a per-row ineligible promoted target through Stage 4, at its own path and row", () => {
    // RULING-s6-r3-conflicts "Ruling 2" (which supersedes ruling 3): the note's stage order
    // stands, so a promoted column whose declared schema is ineligible is caught UPFRONT by
    // Stage 4 (`validateSheetColumns`, §3.3.1) and NOT row-wise by Stage 5 eligibility. Code
    // AND path are pinned: `#18 sheet-meta-field-invalid` at the column's own yamlPath, row 2.
    const sec = resolved({ metamodel: "big", ref: "2.0.0", profileId: "big@2", projection: proj({ profile: "big@2", entityTypes: [{ id: "node", attributes: [WEIGHT] }] }) });
    const columns = [{ header: "w", appliesTo: ["entity"], yamlPath: "/attributes/weight", mode: "promoted" }] as const;
    const primary = resolved({ projection: proj({ entityTypes: [{ id: "node", attributes: [WEIGHT] }, { id: "store", attributes: [{ name: "weight", kind: "text" }] }] }), sheetColumns: [...columns] });
    const res = exportDiagramToSheetRows({ document: document_({ profileRefs: ["mini@1", "big@2"], entities: { "entity:a": { id: "entity:a", profile: "big@2", type: "node", attributes: { weight: { kind: "quantity", value: 1, unit: "kg" } } } } }),
      meta: { ...META, extraMetamodels: [{ metamodel: "big", ref: "2.0.0" }] } }, resolverOf(primary, sec));
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.diagnostics[0]).toMatchObject({ code: "sheet-meta-field-invalid", subjectRef: "w", row: 2, path: "/attributes/weight" });
    const metaRow = exportDiagramToSheetRows({ document: document_({ ports: { p1: { id: "p1", profile: "mini@1", type: "p", owner: "entity:a", name: "in", direction: "in", attributes: {} } } }), view: view() },
      stubResolver({ projection: proj({ portTypes: [{ id: "p", attributes: [{ name: "owner", kind: "struct" }] }] }), sheetColumns: [{ header: "n", appliesTo: ["meta"], yamlPath: "/attributes/owner", mode: "promoted" }] }));
    expect(metaRow.ok).toBe(false);
    if (!metaRow.ok) expect(metaRow.diagnostics[0]).toMatchObject({ code: "sheet-meta-field-invalid", subjectRef: "n", row: 2, path: "/attributes/owner" });
  });
  it("keeps a Stage-4-eligible promoted target that the S5 codec refuses a sheet-attribute-codec-error", () => {
    // RULING-s6-r3-conflicts "Ruling 2": this case must clear Stage 4. Every schema that
    // declares `mult` is scalar (the `struct` kind has no SCALAR membership, so a declared
    // struct would be refused upfront), and the instance value is what the codec refuses:
    // the declared kind is `enum`, the instance claims `text`, so encodeValue fails at
    // `/mult` with `#22`. That is the reachable Stage-5 codec failure, and it fires before
    // any hook claim.
    const columns = [{ header: "m", appliesTo: ["entity"], yamlPath: "/attributes/mult", mode: "promoted" }] as const;
    const primary = resolved({ projection: proj({ entityTypes: [{ id: "node", attributes: [{ name: "mult", kind: "enum", values: ["a"] }] }, { id: "store", attributes: [{ name: "mult", kind: "enum", values: ["a"] }] }] }), sheetColumns: [...columns] });
    const res = exportDiagramToSheetRows({ document: document_({ entities: { "entity:a": { id: "entity:a", profile: "mini@1", type: "node", attributes: { mult: { kind: "text", value: "a" } } } } }) }, resolverOf(primary));
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.diagnostics[0]).toMatchObject({ code: "sheet-attribute-codec-error", row: 3, subjectRef: "entity|entity:a", path: "/mult" });
  });
  it("renders optional promoted attributes as \"\" and unescapes RFC 6901 tokens", () => {
    const optional = proj({ entityTypes: [{ id: "node", attributes: [TEXT, { name: "owner", kind: "reference" }] }, { id: "store", attributes: [TEXT, { name: "owner", kind: "reference" }] }] });
    const res = exportDiagramToSheetRows({ document: document_() }, stubResolver({ projection: optional, sheetColumns: [{ header: "owner", appliesTo: ["entity"], yamlPath: "/attributes/owner", mode: "promoted" }] }));
    expect(res.ok).toBe(true);
    if (res.ok) expect(cellsOf(res.rows, "entity", "entity:a")[3]).toBe("");
    const slash = proj({ entityTypes: [{ id: "node", attributes: [{ name: "a/b~c", kind: "text" }] }, { id: "store", attributes: [{ name: "a/b~c", kind: "text" }] }] });
    const escaped = exportDiagramToSheetRows({ document: document_({ entities: { "entity:a": { id: "entity:a", profile: "mini@1", type: "node", attributes: { "a/b~c": { kind: "text", value: "V" } } }, "entity:b": { id: "entity:b", profile: "mini@1", type: "store", attributes: {} } } }) },
      stubResolver({ projection: slash, sheetColumns: [{ header: "ab", appliesTo: ["entity"], yamlPath: "/attributes/a~1b~0c", mode: "promoted" }] }));
    expect(escaped.ok, JSON.stringify(escaped)).toBe(true);
    if (!escaped.ok) return;
    expect(cellsOf(escaped.rows, "entity", "entity:a")[3]).toBe("V");
    expect(cellsOf(escaped.rows, "entity", "entity:a")[2]).toBe("type: node\nattributes: {}");
  });
  it("blanks continuation extra columns, writes \"\" into part on unsplit rows and refuses long lines", () => {
    const columns: readonly SheetColumn[] = [{ header: "name", appliesTo: ["entity"], yamlPath: "/attributes/name", mode: "promoted" }, { header: "kind", appliesTo: ["entity"], yamlPath: "/type", mode: "derived" }];
    const long = `${"y".repeat(99)}\n`.repeat(400);
    const res = exportDiagramToSheetRows({ document: document_({ entities: { "entity:a": { id: "entity:a", profile: "mini@1", type: "node", attributes: { name: { kind: "text", value: "A" }, notes: { kind: "text", value: long } } }, "entity:b": { id: "entity:b", profile: "mini@1", type: "store", attributes: { name: { kind: "text", value: "B" } } } } }), view: view() }, stubResolver({ sheetColumns: columns }));
    expect(res.ok, JSON.stringify(res).slice(0, 400)).toBe(true);
    if (!res.ok) return;
    expect(res.rows[0]).toEqual(["type", "key", "value", "part", "name", "kind"]);
    expect(cellsOf(res.rows, "entity", "entity:b").slice(3)).toEqual(["", "B", "store"]);
    const split = res.rows.filter((r) => r[1] === "entity:a");
    expect(split.length).toBeGreaterThan(1);
    expect(split.map((r) => r[3])).toEqual(split.map((_, i) => String(i + 1)));
    expect(split[0]!.slice(4)).toEqual(["A", "node"]);
    expect(split.slice(1).every((r) => r[4] === "" && r[5] === "")).toBe(true);
    const unbreakable = exportDiagramToSheetRows({ document: document_({ entities: { "entity:a": { id: "entity:a", profile: "mini@1", type: "node", attributes: { name: { kind: "text", value: "z".repeat(30_001) } } }, "entity:b": { id: "entity:b", profile: "mini@1", type: "store", attributes: {} } } }) }, stubResolver());
    expect(unbreakable.ok).toBe(false);
    if (!unbreakable.ok) expect(unbreakable.diagnostics[0]).toMatchObject({ code: "sheet-cell-limit-exceeded", row: 3 });
  });
});

describe("S6 §5 valuePolicyHook context, immutability, numbering and origin sort", () => {
  it("passes the effective profile and record type, and never mutates the claim value", () => {
    const seen: ValuePolicyContext[] = [];
    const res = exportDiagramToSheetRows({ document: document_({ ports: { p1: { id: "p1", profile: "mini@1", type: "p", owner: "entity:a", name: "in", direction: "in", attributes: {} } } }) },
      stubResolver({ sheetColumns: [META_COL] }), { valuePolicyHook: (ctx) => { seen.push(ctx); return []; } });
    expect(res.ok, JSON.stringify(res)).toBe(true);
    const entity = seen.find((c) => c.key === "entity:a" && c.path === "");
    expect(entity).toMatchObject({ direction: "export", row: 4, rowType: "entity", profile: "mini@1", recordType: "node" });
    expect(entity!.value).toEqual({ type: "node", attributes: { name: "A" } });
    expect(seen.find((c) => c.key === "entity:a" && c.path === "/columns/name")).toMatchObject({ row: 4, value: "A" });
    expect(seen.find((c) => c.key === "port:p1" && c.path === "")).toMatchObject({ profile: "mini@1", recordType: "p" });
    expect(seen.find((c) => c.key === "engram.diagram")!.profile).toBeUndefined();
    expect(seen.find((c) => c.key === "engram.diagram")!.recordType).toBeUndefined();
  });
  it("advances row by parts.length and fires no hook when a later row fails the codec", () => {
    const seen: ValuePolicyContext[] = [];
    const long = `${"y".repeat(99)}\n`.repeat(400);
    const res = exportDiagramToSheetRows({ document: document_({ entities: { "entity:a": { id: "entity:a", profile: "mini@1", type: "node", attributes: { name: { kind: "text", value: long } } }, "entity:b": { id: "entity:b", profile: "mini@1", type: "store", attributes: { name: { kind: "text", value: "B" } } } } }) },
      stubResolver(), { valuePolicyHook: (ctx) => { seen.push(ctx); return []; } });
    expect(res.ok).toBe(true);
    const parts = res.ok ? res.rows.filter((r) => r[1] === "entity:a").length : 0;
    expect(seen.filter((c) => c.path === "").map((c) => `${c.key}@${c.row}`)).toEqual(["engram.diagram@2", "entity:a@3", `entity:b@${3 + parts}`]);
    seen.length = 0;
    const broken = exportDiagramToSheetRows({ document: document_({ entities: { "entity:a": { id: "entity:a", profile: "mini@1", type: "node", attributes: { name: { kind: "text", value: "A" } } }, "entity:b": { id: "entity:b", profile: "mini@1", type: "store", attributes: { name: { kind: "quantity", value: 1, unit: "kg" } } } } }) },
      stubResolver(), { valuePolicyHook: (ctx) => { seen.push(ctx); return []; } });
    expect(broken.ok).toBe(false);
    if (!broken.ok) expect(codes(broken.diagnostics)).toEqual(["sheet-attribute-codec-error"]);
    expect(seen.length).toBe(0);
  });
  it("turns a throw into sheet-policy-hook-error and sorts engram diagnostics ahead of adapter ones", () => {
    const throwing = exportDiagramToSheetRows({ document: document_({ entities: {} }) }, stubResolver(), { valuePolicyHook: () => { throw new Error("boom"); } });
    expect(throwing.ok).toBe(false);
    if (!throwing.ok) expect(throwing.diagnostics[0]).toMatchObject({ code: "sheet-policy-hook-error", subjectRef: "engram.diagram", path: "", message: "boom" });
    const colliding = resolved({ sheetColumns: [{ header: "bad", appliesTo: ["entity"], yamlPath: "/attributes/absent", mode: "promoted" }] });
    const sorted = exportDiagramToSheetRows({ document: document_() }, stubResolver(colliding), {
      valuePolicyHook: () => [{ origin: "custom", severity: "error", code: "sheet-policy-hook-error", nativeCode: "X", path: "", subjectRef: "hook", message: "adapter", row: 1, column: 2 } as unknown as SheetDiagnostic],
    });
    expect(sorted.ok).toBe(false);
    if (sorted.ok) return;
    expect(sorted.diagnostics.map((d) => d.origin)).toEqual(["engram"]);
  });
});

describe("S6 carried S4b findings", () => {
  it("keeps both reachable declaration-changed producers and no null-projection disjunct (nit 2)", () => {
    const base = pin(), candidate = resolved({ contentDigest: HEX_B, pin: base });
    const nullBaseline = diffMetamodelAgainstNative(candidate, [base]);
    expect(nullBaseline.gaps.map((g: GapEntry) => g.kind)).toEqual(["declaration-changed"]);
    expect(nullBaseline.gaps[0]!.customValue).toBe(HEX_B);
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
