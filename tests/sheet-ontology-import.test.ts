import { describe, expect, it } from "vitest";
import type { NativeAttributeSchema, NativeSemanticDocument, NativeViewDocument } from "../src/ontology-guardian/diagram-native-types.js";
import type { DiagramProfileProjection } from "../src/ontology-guardian/digests.js";
import { exportDiagramToSheetRows } from "../src/sheet-ontology/diagram-export.js";
import { importSheetRowsToDiagram, stringifyHostRows } from "../src/sheet-ontology/diagram-import.js";
import { createMetamodelResolver } from "../src/sheet-ontology/metamodel-rows.js";
import { NATIVE_DIAGRAM_PROFILE_PINS } from "../src/sheet-ontology/metamodel-pins.js";
import type { DiagramTabMeta, MetamodelResolver, NativeProfilePin, ResolvedMetamodel, SheetColumn, SheetDiagnostic, ValuePolicyContext } from "../src/sheet-ontology/types.js";

// S7a import, SPEC_EVOL r3.2.1 §3.1 (`importSheetRowsToDiagram` + `stringifyHostRows`,
// 7-stage pipeline, non-adjacent `part`, default `metamodelPolicy: "refuse-modified"` with
// refusal `gapReport`, `validated`, promoted-col hook) and §1.1/§1.3/§1.4/§1.5/§3.2/§3.4,
// implemented as the exact inverse of the merged S6 export (DESIGN-NOTE-s6-export.md).
// Fixtures are minted by the merged `exportDiagramToSheetRows` wherever a cell's exact
// bytes matter, so the round-trip assertion compares the codec with itself.

const HEX_A = "aa".repeat(32), HEX_B = "bb".repeat(32);
const CONTRACT_PIN = { id: "diagram-presentation", version: "1", contentDigest: HEX_B } as const;
const TEXT: NativeAttributeSchema = { name: "name", kind: "text", required: true, maxLength: 200 };
const WEIGHT: NativeAttributeSchema = { name: "weight", kind: "quantity", units: ["unit"] };
const CAMERA = { x: 0, y: 0, zoom: 1 };
const MARK = "format: engram.sheet-diagram/1\ndocumentId: document:demo\nschemaVersion:\n  major: 1\n  minor: 1\nrevision: 1\nmetamodel: mini\nref: 1.0.0\nprofileRefs: [mini@1]";
/** The view a fixture carries: §1.3 requires `presentation.diagram`, so `{}` is never legal. */
function viewValue(diagram: string): string { return "semanticDocumentId: document:demo\nrevision: 1\nfilters: []\npresentation:\n  camera:\n    x: 0\n    y: 0\n    zoom: 1\n" + diagram; }

function projectionOf(over: Partial<DiagramProfileProjection> = {}): DiagramProfileProjection {
  return { profile: "mini@1", completeness: "complete",
    entityTypes: [{ id: "node", label: "Node", attributes: [TEXT, WEIGHT] }, { id: "store", label: "Store", attributes: [TEXT, WEIGHT] }],
    portTypes: [{ id: "p", label: "P", attributes: [] }],
    relationTypes: [{ id: "link", label: "Link", direction: "directed",
      roles: [{ role: "source", cardinality: { min: 1, max: 1 }, targets: ["entity"] }, { role: "target", cardinality: { min: 1, max: 1 }, targets: ["entity"] }],
      attributes: [{ name: "name", kind: "text" }, { name: "mode", kind: "enum", values: ["read", "write"] }] }],
    constraints: [], limits: {}, ...over } as DiagramProfileProjection;
}
function pinOf(metamodel = "mini", ref = "1.0.0", profileId = "mini@1", contentDigest = HEX_A): NativeProfilePin {
  return { metamodel, ref, profileId, lifecycle: "draft", contentDigest, artifactDigest: HEX_B, engramPackageVersion: "0.0.0-test" };
}
function resolved(over: Partial<ResolvedMetamodel> = {}): ResolvedMetamodel {
  const meta = over.metamodel ?? "mini", ref = over.ref ?? "1.0.0", id = over.profileId ?? `${meta}@1`;
  return { metamodel: meta, ref, profileId: id, contentDigest: HEX_A, projection: projectionOf({ profile: id }), sheetColumns: [], mapping: [], baseRef: null, nativeStatus: "native", pin: pinOf(meta, ref, id), ...over };
}
const resolverOf = (...entries: readonly ResolvedMetamodel[]): MetamodelResolver => ({
  resolve: (m, r) => entries.find((e) => e.metamodel === m && e.ref === r) ?? null,
  resolveByProfileId: (id) => entries.filter((e) => e.profileId === id), listPins: () => NATIVE_DIAGRAM_PROFILE_PINS,
});
function document_(over: Partial<NativeSemanticDocument> = {}): NativeSemanticDocument {
  return { documentId: "document:demo", schemaVersion: { major: 1, minor: 1 }, revision: 1, profileRefs: ["mini@1"], typeDefinitions: {},
    entities: {
      "entity:a": { id: "entity:a", profile: "mini@1", type: "node", attributes: { name: { kind: "text", value: "A" } } },
      "entity:b": { id: "entity:b", profile: "mini@1", type: "store", attributes: { name: { kind: "text", value: "B" } } },
    }, relations: {}, ports: {}, resources: {}, extensions: [], ...over };
}
function viewOf(over: Partial<NativeViewDocument> = {}): NativeViewDocument {
  return { viewId: "main", semanticDocumentId: "document:demo", revision: 1,
    entityOccurrences: {
      a: { id: "a", entity: "entity:a", geometry: { x: 0, y: 0, width: 10, height: 10 } },
      b: { id: "b", entity: "entity:b", geometry: { x: 20, y: 0, width: 10, height: 10 } },
    }, relationOccurrences: {}, portOccurrences: {}, groups: {}, filters: [],
    presentation: { camera: CAMERA, diagram: { contractPin: CONTRACT_PIN, entities: { a: { form: "card", text: { title: "A" } } }, legends: {}, categoryTokens: [] } }, ...over } as NativeViewDocument;
}
const codes = (ds: readonly SheetDiagnostic[]): string[] => ds.map((d) => d.code);
const sheet = (type: string, key: string, value: string, part = "", extras: readonly string[] = []): string[] => [type, key, value, part, ...extras];
const HEAD = ["type", "key", "value", "part"];
const HEADER = ["type", "key", "value"];
const MARK_ROW = (meta = MARK): string[] => sheet("meta", "engram.diagram", meta);
const MARKED = Array.from({ length: 245 }, (_, i) => `    line-${String(i + 1).padStart(3, "0")}`).join("\n");
/** A `|-` cell that forces one `part` split; `parts.join("\n")` must restore `MARKED`. */
const SPLIT_1 = "type: node\nattributes:\n  name: |-\n    line-001\n    line-002\n    line-003",
  SPLIT_2 = Array.from({ length: 242 }, (_, i) => `    line-${String(i + 4).padStart(3, "0")}`).join("\n");
const PART_VIEW = "  diagram:\n    categoryTokens: []\n    contractPin:\n      contentDigest: " + HEX_B + "\n      id: diagram-presentation\n      version: \"1\"\n    legends: {}";
const negZero = (): number => JSON.parse("-0") as number;
const WORKED_LONG = Array.from({ length: 245 }, (_, i) => `line-${String(i + 1).padStart(3, "0")}`).join("\n");
const WORKED_COL: SheetColumn = { header: "name", appliesTo: ["entity", "relation"], yamlPath: "/attributes/name", mode: "promoted" };
const WORKED_PROJECTION = projectionOf({
  entityTypes: [
    { id: "service", attributes: [{ name: "name", kind: "text", required: true }, { name: "notes", kind: "text" }, { name: "timeout", kind: "quantity", units: ["ms"] }] },
    { id: "store", attributes: [{ name: "name", kind: "text", required: true }, { name: "notes", kind: "text" }] },
  ], portTypes: [],
  relationTypes: [{ id: "calls", direction: "directed",
    roles: [{ role: "caller", cardinality: { min: 1, max: 1 }, targets: ["entity"] }, { role: "callee", cardinality: { min: 1, max: 1 }, targets: ["entity"] }],
    attributes: [{ name: "name", kind: "text" }, { name: "mode", kind: "enum", values: ["sync", "async"] }] }],
});
/** The §1 worked-example bundle of DESIGN-NOTE-s6-export.md, exported by the merged S6 codec. */
function workedRows(): string[][] {
  const bundle = {
    document: { documentId: "document:demo", schemaVersion: { major: 1, minor: 1 }, revision: 1, profileRefs: ["mini@1"], typeDefinitions: {}, ports: {}, resources: {}, extensions: [],
      entities: {
        "entity:api": { id: "entity:api", profile: "mini@1", type: "service", attributes: { name: { kind: "text", value: "API" }, timeout: { kind: "quantity", value: 0, unit: "ms" } } },
        "entity:db": { id: "entity:db", profile: "mini@1", type: "store", attributes: { name: { kind: "text", value: "DB" }, notes: { kind: "text", value: WORKED_LONG } } },
      },
      relations: { "relation:r1": { id: "relation:r1", profile: "mini@1", type: "calls", endpoints: [{ role: "caller", target: "entity:api" }, { role: "callee", target: "entity:db" }], attributes: { mode: { kind: "enum", value: "sync" } } } } },
    view: { viewId: "main", semanticDocumentId: "document:demo", revision: 1, filters: [], groups: {}, portOccurrences: {}, relationOccurrences: {},
      entityOccurrences: {
        "occurrence:api": { id: "occurrence:api", entity: "entity:api", geometry: { height: 60, width: 120, x: 0, y: 0 }, z: 1 },
        "occurrence:db": { id: "occurrence:db", entity: "entity:db", geometry: { height: 60, width: 120, x: 200, y: 0 } },
      },
      presentation: { camera: CAMERA, diagram: { contractPin: CONTRACT_PIN, entities: { "occurrence:api": { form: "card", text: { title: "API" } } }, legends: {}, categoryTokens: [] } },
      summaryLabels: { s1: { id: "s1", sourceOccurrence: "occurrence:api", targetOccurrence: "occurrence:db", label: "calls", relationIds: ["relation:r1"] } } } as unknown as NativeViewDocument,
  };
  const primary = resolved({ sheetColumns: [WORKED_COL], projection: WORKED_PROJECTION });
  // The ORIGINAL S6 export rows (M-4): tests compare import/re-export against these bytes, never a pre-normalized re-export.
  const markup = exportDiagramToSheetRows(bundle as never, resolverOf(primary));
  expect(markup.ok, JSON.stringify(markup).slice(0, 300)).toBe(true);
  return markup.ok ? markup.rows.map((r) => [...r]) : [];
}

describe("S7a §3.1 inverse of the merged S6 export — byte-identical round trip", () => {
  it("imports the S6 worked example back to its document, view and normalized marker", () => {
    const primary = resolved({ sheetColumns: [WORKED_COL], projection: WORKED_PROJECTION });
    const res = importSheetRowsToDiagram(workedRows(), resolverOf(primary));
    expect(res.ok, JSON.stringify(res).slice(0, 6000)).toBe(true);
    if (!res.ok) return;
    const { bundle, meta } = res;
    expect(bundle.document.entities["entity:api"]!.attributes).toEqual({ name: { kind: "text", value: "API" }, timeout: { kind: "quantity", value: 0, unit: "ms" } });
    expect(bundle.document.entities["entity:db"]!.attributes).toEqual({ name: { kind: "text", value: "DB" }, notes: { kind: "text", value: WORKED_LONG } });
    expect(bundle.document.relations["relation:r1"]!.endpoints).toEqual([{ role: "caller", target: "entity:api" }, { role: "callee", target: "entity:db" }]);
    expect(bundle.document.relations["relation:r1"]!.attributes).toEqual({ mode: { kind: "enum", value: "sync" } });
    expect(bundle.view!.summaryLabels).toEqual({ s1: { id: "s1", sourceOccurrence: "occurrence:api", targetOccurrence: "occurrence:db", label: "calls", relationIds: ["relation:r1"] } });
    expect(bundle.view!.presentation.diagram!.entities).toEqual({ "occurrence:api": { form: "card", text: { title: "API" } } });
    expect(bundle.view!.entityOccurrences["occurrence:api"]).toEqual({ id: "occurrence:api", entity: "entity:api", geometry: { x: 0, y: 0, width: 120, height: 60 }, z: 1 });
    expect(meta).toEqual({ format: "engram.sheet-diagram/1", documentId: "document:demo", schemaVersion: { major: 1, minor: 1 }, revision: 1,
      metamodel: "mini", ref: "1.0.0", contentDigest: HEX_A, profileRefs: ["mini@1"] });
  });
  it("re-exports the imported bundle byte-identically and reports validated through the validator port", () => {
    const primary = resolved({ sheetColumns: [WORKED_COL], projection: WORKED_PROJECTION });
    const rows = workedRows();
    const back = importSheetRowsToDiagram(rows, resolverOf(primary), { profileValidator: () => [] });
    expect(back.ok, JSON.stringify(back).slice(0, 400)).toBe(true);
    if (!back.ok) return;
    expect(back.validated).toBe(true);
    const again = exportDiagramToSheetRows(back.bundle, resolverOf(primary));
    expect(again.ok).toBe(true);
    if (again.ok) expect(again.rows).toEqual(rows);
  });
  it("round-trips a rich bundle (port, secondary profile, layout, group, empty summaryLabels)", () => {
    const sec = resolved({ metamodel: "big", ref: "2.0.0", profileId: "big@2", projection: projectionOf({ profile: "big@2" }) });
    const primary = resolved({ sheetColumns: [{ header: "name", appliesTo: ["entity", "relation"], yamlPath: "/attributes/name", mode: "promoted" }, { header: "kind", appliesTo: ["entity"], yamlPath: "/type", mode: "derived" }] });
    const secs = { ...resolverOf(primary, sec), resolveByProfileId: (id: string) => [primary, sec].filter((e) => e.profileId === id) };
    const bundle = {
      document: document_({ profileRefs: ["mini@1", "big@2"],
        ports: { p1: { id: "p1", profile: "mini@1", type: "p", owner: "entity:a", name: "in", direction: "in", attributes: {} } },
        entities: {
          "entity:a": { id: "entity:a", profile: "mini@1", type: "node", attributes: { name: { kind: "text", value: "A" } } },
          "entity:b": { id: "entity:b", profile: "big@2", type: "store", attributes: { name: { kind: "text", value: "B" } } },
        },
        relations: { "relation:r1": { id: "relation:r1", profile: "mini@1", type: "link", endpoints: [{ role: "source", target: "entity:a" }, { role: "target", target: "entity:b" }], attributes: { mode: { kind: "enum", value: "write" } } } },
        resources: { r: { id: "r", uri: "u", mediaType: "m", contentHash: HEX_A } },
        extensions: [{ namespace: "n", schemaVersion: "1", scope: { kind: "document" }, validation: "validated", contentHash: HEX_A }] }),
      view: viewOf({ groups: { g: { id: "g", label: "G" } }, summaryLabels: {} }),
      layoutHints: { grids: {} }, folds: { defaultFolds: [] },
      meta: { format: "engram.sheet-diagram/1", documentId: "document:demo", revision: 1, schemaVersion: { major: 1, minor: 1 }, metamodel: "mini", ref: "1.0.0",
        extraMetamodels: [{ metamodel: "big", ref: "2.0.0" }], title: "Demo" } as DiagramTabMeta,
    };
    const exported = exportDiagramToSheetRows(bundle as never, secs);
    expect(exported.ok, JSON.stringify(exported).slice(0, 400)).toBe(true);
    if (!exported.ok) return;
    const back = importSheetRowsToDiagram(exported.rows, secs);
    expect(back.ok, JSON.stringify(back).slice(0, 6000)).toBe(true);
    if (!back.ok) return;
    expect(back.bundle.document).toEqual(bundle.document);
    expect(back.bundle.view).toEqual(bundle.view);
    expect(back.bundle.layoutHints).toEqual(bundle.layoutHints);
    expect(back.bundle.folds).toEqual(bundle.folds);
    expect(back.meta.extraMetamodels).toEqual([{ metamodel: "big", ref: "2.0.0", contentDigest: HEX_A }]);
    const again = exportDiagramToSheetRows(back.bundle, secs);
    expect(again.ok).toBe(true);
    if (again.ok) expect(again.rows).toEqual(exported.rows);
  });
});

describe("S7a §1.1/§1.5 stage 2 — `part` grouping without adjacency", () => {
  // Note §1.3: `parts.join("\n")` restores a cell, so part 1 closes after `line-003` and part 2
  // carries `line-004..line-245`; the two rows are non-adjacent in sheet order on purpose.
  const run = (rows: readonly string[][]) => importSheetRowsToDiagram([HEAD, MARK_ROW(), ...rows], resolverOf(resolved()));
  it("joins non-adjacent parts in numeric part order, not in sheet order", () => {
    // M-4(2): `part = "2"` sits ABOVE `part = "1"`, so a sheet-order join would restore the wrong bytes.
    const res = run([sheet("entity", "entity:a", SPLIT_2, "2"), sheet("entity", "entity:b", "type: store\nattributes:\n  name: B"), sheet("entity", "entity:a", SPLIT_1, "1")]);
    expect(res.ok, JSON.stringify(res).slice(0, 400)).toBe(true);
    if (!res.ok) throw new Error("expected the non-adjacent parts to assemble");
    expect(Object.keys(res.bundle.document.entities), "B=" + JSON.stringify(res.bundle.document.entities)).toEqual(["entity:a", "entity:b"]);
    expect(res.bundle.document.entities["entity:a"]!.attributes["name"]).toEqual({ kind: "text", value: WORKED_LONG });
  });
  it("refuses duplicate, gapped and mixed blank/numbered parts, and a second view row", () => {
    const cases: readonly (readonly string[][])[] = [
      [sheet("entity", "entity:a", "type: node", "1"), sheet("entity", "entity:a", "attributes: {}", "1")],
      [sheet("entity", "entity:a", "type: node", "1"), sheet("entity", "entity:a", "attributes: {}", "3")],
      [sheet("entity", "entity:a", "type: node", "1"), sheet("entity", "entity:a", "attributes: {}")],
      // B-2 fix (#7): a blank `part` is refused beside a numbered one even when its `value` is empty.
      [sheet("entity", "entity:a", "type: node", "1"), sheet("entity", "entity:a", "", "")],
    ];
    for (const rows of cases) {
      const res = run(rows);
      expect(res.ok, JSON.stringify(rows)).toBe(false);
      if (!res.ok) expect(codes(res.diagnostics)).toEqual(["sheet-part-sequence-invalid"]);
    }
    const twice = importSheetRowsToDiagram([HEAD, MARK_ROW(), sheet("view", "view:v1", viewValue(PART_VIEW)), sheet("view", "view:v2", viewValue(PART_VIEW))], resolverOf(resolved()));
    expect(twice.ok).toBe(false);
    if (!twice.ok) expect(twice.diagnostics[0]).toMatchObject({ code: "sheet-duplicate-key", subjectRef: "v2" });
  });
  it("refuses duplicate unsplit rows and a duplicate marker, and honours options.maxParts", () => {
    // B-2: two rows sharing `(type, key)` with no `part` are a duplicate, never a concatenation.
    const dupEntity = run([sheet("entity", "entity:a", "type: node"), sheet("entity", "entity:a", "type: node")]);
    expect(dupEntity.ok).toBe(false);
    if (!dupEntity.ok) expect(dupEntity.diagnostics[0]).toMatchObject({ code: "sheet-duplicate-key", subjectRef: "entity:a" });
    const dupMarker = importSheetRowsToDiagram([HEAD, MARK_ROW(), MARK_ROW()], resolverOf(resolved()));
    expect(dupMarker.ok).toBe(false);
    if (!dupMarker.ok) expect(dupMarker.diagnostics[0]).toMatchObject({ code: "sheet-marker-misplaced" });
    // §1.4: `options.maxParts` lowers the frozen `MAX_PARTS_PER_KEY` ceiling.
    const capped = importSheetRowsToDiagram([HEAD, MARK_ROW(), sheet("entity", "entity:a", "type: node", "1"), sheet("entity", "entity:a", "attributes: {}", "2")], resolverOf(resolved()), { maxParts: 1 });
    expect(capped.ok).toBe(false);
    if (!capped.ok) expect(codes(capped.diagnostics)).toEqual(["sheet-cell-limit-exceeded"]);
  });
});

describe("S7a §1.1/§1.2/§1.3 stages 1 and 4 — header, marker, type, key and extra columns", () => {
  it("refuses a bad header, a missing marker and an unknown row type", () => {
    const badHeader = importSheetRowsToDiagram([["type", "key"], MARK_ROW()], resolverOf(resolved()));
    expect(badHeader.ok).toBe(false);
    if (!badHeader.ok) expect(codes(badHeader.diagnostics)).toEqual(["sheet-header-invalid"]);
    const missing = importSheetRowsToDiagram([HEAD, sheet("entity", "entity:a", "type: node")], resolverOf(resolved()));
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(codes(missing.diagnostics)).toEqual(["sheet-marker-missing"]);
    const unknown = importSheetRowsToDiagram([HEAD, MARK_ROW(), sheet("bogus", "entity:a", "type: node")], resolverOf(resolved()));
    expect(unknown.ok).toBe(false);
    if (!unknown.ok) expect(unknown.diagnostics[0]).toMatchObject({ code: "sheet-unknown-row-type", subjectRef: "bogus" });
  });
  it("refuses a duplicate view row, an inner id that differs from the map key, and accepts a matching one (§1.3)", () => {
    const twice = importSheetRowsToDiagram([HEAD, MARK_ROW(), sheet("view", "view:v1", viewValue(PART_VIEW)), sheet("view", "view:v2", viewValue(PART_VIEW))], resolverOf(resolved()));
    expect(twice.ok).toBe(false);
    if (!twice.ok) expect(twice.diagnostics[0]).toMatchObject({ code: "sheet-duplicate-key", subjectRef: "v2" });
    const res = importSheetRowsToDiagram([HEAD, MARK_ROW(), sheet("entity", "entity:a", "id: entity:z\ntype: node\nattributes:\n  name: A")], resolverOf(resolved()));
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.diagnostics[0]).toMatchObject({ code: "sheet-invalid-key", subjectRef: "entity:z" });
    // RULING (S7a, merged-code-authoritative): the merged export STRIPS the inner `id` from every bucket,
    // `summary` included (tests/sheet-ontology-export.test.ts:133 pins `label: calls` first), so the exact
    // inverse must accept an absent one and write `id := <mapKey>`; only a *different* one refuses.
    const noId = importSheetRowsToDiagram([HEAD, MARK_ROW(), sheet("view", "view:main", viewValue(PART_VIEW)),
      sheet("view", "summary:s1", "label: L\nrelationIds: [relation:r1]\nsourceOccurrence: a\ntargetOccurrence: b")], resolverOf(resolved()));
    expect(noId.ok, JSON.stringify(noId).slice(0, 300)).toBe(true);
    if (noId.ok) expect(noId.bundle.view!.summaryLabels!["s1"]).toMatchObject({ id: "s1", label: "L" });
    // B-4/Reading 7: a bucketed row embedding its OWN map key as inner `id` is accepted and re-attaches it.
    const matching = importSheetRowsToDiagram([HEAD, MARK_ROW(), sheet("entity", "entity:a", "type: node\nattributes:\n  name: A"),
      sheet("view", "view:main", viewValue(PART_VIEW)),
      sheet("view", "occ:a", "id: a\nentity: entity:a\ngeometry:\n  height: 1\n  width: 1\n  x: 0\n  y: 0"),
      sheet("view", "summary:s1", "id: s1\nlabel: L\nrelationIds: [relation:r1]\nsourceOccurrence: a\ntargetOccurrence: b")], resolverOf(resolved()));
    expect(matching.ok, JSON.stringify(matching).slice(0, 600)).toBe(true);
    if (matching.ok) {
      expect(matching.bundle.view!.entityOccurrences["a"]).toMatchObject({ id: "a", entity: "entity:a" });
      expect(matching.bundle.view!.summaryLabels!["s1"]).toMatchObject({ id: "s1", label: "L" });
    }
  });
  it("refuses an undeclared extra column, a promoted/value disagreement and a derived mismatch", () => {
    const profile = projectionOf({ entityTypes: [{ id: "node", attributes: [TEXT] }], relationTypes: [{ id: "link", direction: "directed", roles: [{ role: "source", targets: ["entity"] }, { role: "target", targets: ["entity"] }], attributes: [TEXT] }] });
    const declared = resolved({ sheetColumns: [WORKED_COL, { header: "kind", appliesTo: ["entity"], yamlPath: "/type", mode: "derived" }], projection: profile });
    const head = [...HEAD, "name", "kind"];
    const undeclared = importSheetRowsToDiagram([[...head, "ghost"], sheet("meta", "engram.diagram", MARK, "", ["", "", ""]), sheet("entity", "entity:a", "type: node\nattributes:\n  name: A", "", ["", "", "x"])], resolverOf(declared));
    expect(undeclared.ok).toBe(false);
    if (!undeclared.ok) expect(undeclared.diagnostics[0]).toMatchObject({ code: "sheet-column-value-conflict", subjectRef: "ghost" });
    // The extra columns are `name` (promoted) then `kind` (derived), so each row's cell list starts with `part`.
    const promoted = importSheetRowsToDiagram([head, sheet("meta", "engram.diagram", MARK, "", ["", ""]), sheet("entity", "entity:a", "type: node\nattributes:\n  name: A", "", ["Z", "node"])], resolverOf(declared));
    expect(promoted.ok).toBe(false);
    if (!promoted.ok) expect(promoted.diagnostics[0]!.message).toContain("promoted-duplicate:");
    const derived = importSheetRowsToDiagram([head, sheet("meta", "engram.diagram", MARK, "", ["", ""]), sheet("entity", "entity:a", "type: node\nattributes:\n  name: A", "", ["", "store"])], resolverOf(declared));
    expect(derived.ok).toBe(false);
    if (!derived.ok) expect(derived.diagnostics[0]!.message).toContain("derived-mismatch:");
  });
  it("merges a promoted cell back into `value` before decoding", () => {
    const head = [...HEAD, "name"];
    const res = importSheetRowsToDiagram([head, sheet("meta", "engram.diagram", MARK, "", [""]), sheet("entity", "entity:a", "type: node\nattributes: {}", "", ["A"])], resolverOf(resolved({ sheetColumns: [WORKED_COL] })));
    expect(res.ok, JSON.stringify(res).slice(0, 400)).toBe(true);
    if (!res.ok) return;
    expect(res.bundle.document.entities["entity:a"]!.attributes).toEqual({ name: { kind: "text", value: "A" } });
  });
});

describe("S7a §3.1 stage 5 — metamodel resolution, digest check and the `metamodelPolicy` gate", () => {
  const markWith = (digest: string): string[] => MARK_ROW(`${MARK}\ncontentDigest: ${digest}`);
  const ENTITY = sheet("entity", "entity:a", "type: node\nattributes:\n  name: A");
  /** A resolver over one `mini | 1.0.0` row whose recomputed native status is `native`. */
  const native = (): MetamodelResolver => {
    const row = resolved({ nativeStatus: "native", pin: { ...pinOf(), lifecycle: "published" } });
    return { ...resolverOf(row), resolveByProfileId: () => [row] };
  };
  it("accepts a native row, refuses `invalid` with #20 and leaves gapReport absent when nothing is refused", () => {
    const res = importSheetRowsToDiagram([HEAD, markWith(HEX_A), ENTITY], native());
    expect(res.ok, JSON.stringify(res).slice(0, 400)).toBe(true);
    if (res.ok) {
      expect(res.metamodelStatus).toBe("native");
      expect(res.gapReport).toBeUndefined();
      expect(res.validated).toBe(false);
      // A1 (§6): the accepted legacy `/1` tab reports one `info` event and nothing else.
      expect(codes(res.diagnostics)).toEqual(["sheet-meta-field-invalid"]);
      expect(res.diagnostics[0]).toMatchObject({ severity: "info", nativeCode: "sheet-format-deprecated" });
    }
    const invalid = importSheetRowsToDiagram([HEAD, markWith(HEX_A), ENTITY], resolverOf(resolved({ projection: null, nativeStatus: "invalid" })));
    expect(invalid.ok).toBe(false);
    if (!invalid.ok) expect(invalid.diagnostics[0]).toMatchObject({ code: "sheet-metamodel-invalid", path: "/metamodel" });
  });
  // SPEC §3.1 + `[DECISION D-16]`: a `modified` official row refuses under the default policy
  // with `sheet-metamodel-digest-mismatch`, and the refusal still carries `metamodelStatus` +
  // `gapReport` so the mapping UI needs no second pass.
  it("refuses `modified` by default, attaching status and gapReport, and imports it under `allow`", () => {
    // M-2/M-4(4): a real digest drift — the row carries HEX_B, its official pin still says HEX_A.
    const drift = resolved({ contentDigest: HEX_B, nativeStatus: "native", pin: pinOf("mini", "1.0.0", "mini@1", HEX_A) });
    const refused = importSheetRowsToDiagram([HEAD, markWith(HEX_B), ENTITY], resolverOf(drift));
    const strict = importSheetRowsToDiagram([HEAD, markWith(HEX_A), ENTITY], resolverOf(resolved({ nativeStatus: "native-draft", pin: pinOf("mini", "1.0.0", "mini@1", HEX_A) })), { metamodelPolicy: "refuse-non-native" });
    expect(refused.ok).toBe(false);
    if (refused.ok) return;
    expect(refused.bundle).toBeNull();
    expect(refused.diagnostics[0]).toMatchObject({ code: "sheet-metamodel-digest-mismatch", path: "/metamodel", subjectRef: "mini|1.0.0" });
    expect(refused.metamodelStatus).toBe("modified");
    expect(refused.gapReport?.format).toBe("engram.metamodel-gap-report/1");
    const allowed = importSheetRowsToDiagram([HEAD, markWith(HEX_B), ENTITY], resolverOf(drift), { metamodelPolicy: "allow" });
    expect(allowed.ok, JSON.stringify(allowed).slice(0, 300)).toBe(true);
    if (allowed.ok) expect(allowed.metamodelStatus).toBe("modified");
    expect(strict.ok).toBe(true);
    const custom = resolved({ ref: "1.0.0-org.1", contentDigest: HEX_B, nativeStatus: "custom-derived", pin: null });
    // A custom row carries its own label, so the marker names that ref (§2.2: the official `(metamodel, ref)`
    // pair has no pin, which is exactly what makes the row `custom-*`).
    const customRow = sheet("meta", "engram.diagram", `${MARK.replace("ref: 1.0.0", "ref: 1.0.0-org.1")}\ncontentDigest: ${HEX_B}`);
    const customStrict = importSheetRowsToDiagram([HEAD, customRow, ENTITY], resolverOf(custom), { metamodelPolicy: "refuse-non-native" });
    expect(customStrict.ok).toBe(false);
    if (!customStrict.ok) expect(customStrict.metamodelStatus).toBe("custom-derived");
  });
  it("refuses an unresolved primary pair and a declared digest that disagrees with the resolved row", () => {
    const unresolved = importSheetRowsToDiagram([HEAD, markWith(HEX_A), ENTITY], resolverOf());
    expect(unresolved.ok).toBe(false);
    if (!unresolved.ok) expect(codes(unresolved.diagnostics)).toContain("sheet-metamodel-unresolved");
    const mismatched = importSheetRowsToDiagram([HEAD, markWith(HEX_B), ENTITY], native());
    expect(mismatched.ok).toBe(false);
    if (!mismatched.ok) expect(codes(mismatched.diagnostics)).toEqual(["sheet-metamodel-digest-mismatch"]);
  });
});

describe("S7a §3.2 stages 3 and 6 — value decode, presentation rebuild and bundle assembly", () => {
  it("decodes schema-pinned values and threads the RFC 6901 cell path into the codec (S5 FIX3)", () => {
    const ok = importSheetRowsToDiagram([HEAD, MARK_ROW(), sheet("entity", "entity:a", "type: node\nattributes:\n  weight: {value: 3, unit: kg}\n  name: A")], resolverOf(resolved()));
    expect(ok.ok, JSON.stringify(ok).slice(0, 300)).toBe(true);
    if (ok.ok) expect(ok.bundle.document.entities["entity:a"]!.attributes["weight"]).toEqual({ kind: "quantity", value: 3, unit: "kg" });
    const undeclared = importSheetRowsToDiagram([HEAD, MARK_ROW(), sheet("entity", "entity:a", "type: node\nattributes:\n  absent: 1")], resolverOf(resolved()));
    expect(undeclared.ok).toBe(false);
    if (!undeclared.ok) expect(undeclared.diagnostics[0]).toMatchObject({ code: "sheet-attribute-codec-error", subjectRef: "entity|entity:a" });
  });
  it("rebuilds the occ presentation bijection and refuses an inline diagram.entities", () => {
    const OCC = "entity: entity:a\ngeometry:\n  height: 1\n  width: 1\n  x: 0\n  y: 0\npresentation:\n  form: card\n  text:\n    title: A";
    const res = importSheetRowsToDiagram([HEAD, MARK_ROW(), sheet("entity", "entity:a", "type: node\nattributes:\n  name: A"), sheet("view", "view:main", viewValue(PART_VIEW)), sheet("view", "occ:a", OCC)], resolverOf(resolved()));
    expect(res.ok, JSON.stringify(res).slice(0, 400)).toBe(true);
    if (!res.ok) return;
    expect(res.bundle.view!.presentation.diagram!.entities).toEqual({ a: { form: "card", text: { title: "A" } } });
    expect(res.bundle.view!.entityOccurrences["a"]).toEqual({ id: "a", entity: "entity:a", geometry: { x: 0, y: 0, width: 1, height: 1 } });
    const inline = importSheetRowsToDiagram([HEAD, MARK_ROW(), sheet("view", "view:main", viewValue("  diagram:\n    entities:\n      a:\n        form: card\n        text:\n          title: A"))], resolverOf(resolved()));
    expect(inline.ok).toBe(false);
    if (!inline.ok) expect(inline.diagnostics[0]).toMatchObject({ code: "sheet-semantic-shape-invalid", path: "/presentation/diagram/entities" });
  });
  it("keeps layout constraint rows out of the view and refuses a dangling relation endpoint", () => {
    const dangling = importSheetRowsToDiagram([HEAD, MARK_ROW(), sheet("constraint", "layout.hints", "grids: {}"), sheet("entity", "entity:a", "type: node\nattributes:\n  name: A"),
      sheet("relation", "relation:r1", "type: link\nsource: entity:a\ntarget: entity:missing")], resolverOf(resolved()));
    expect(dangling.ok).toBe(false);
    if (!dangling.ok) expect(dangling.diagnostics[0]).toMatchObject({ code: "sheet-attribute-codec-error" });
    const good = importSheetRowsToDiagram([HEAD, MARK_ROW(), sheet("constraint", "layout.hints", "grids: {}"), sheet("entity", "entity:a", "type: node\nattributes:\n  name: A"),
      sheet("relation", "relation:r1", "type: link\nsource: entity:a\ntarget: entity:a")], resolverOf(resolved()));
    expect(good.ok, JSON.stringify(good).slice(0, 300)).toBe(true);
    if (good.ok) {
      expect(good.bundle.layoutHints).toEqual({ grids: {} });
      expect(good.bundle.folds).toBeUndefined();
      expect(good.bundle.document.relations["relation:r1"]!.endpoints).toEqual([{ role: "source", target: "entity:a" }, { role: "target", target: "entity:a" }]);
    }
  });
  it("reports validated true only when the profileValidator port ran with zero errors", () => {
    const rows = [HEAD, MARK_ROW(), sheet("entity", "entity:a", "type: node\nattributes:\n  name: A")];
    const seen: string[] = [];
    const clean = importSheetRowsToDiagram(rows, resolverOf(resolved()), { profileValidator: (b) => { seen.push(b.meta.metamodel); return []; } });
    expect(clean.ok && clean.validated).toBe(true);
    expect(seen).toEqual(["mini"]);
    const refuse = importSheetRowsToDiagram(rows, resolverOf(resolved()), { profileValidator: () => [{ origin: "engram", severity: "error", code: "sheet-semantic-shape-invalid", nativeCode: "x", path: "", subjectRef: "s", message: "m" }] });
    expect(refuse.ok).toBe(false);
  });
  it("runs the valuePolicyHook once per row after promoted merging, and aborts on a thrown hook", () => {
    const rows = [[...HEAD, "name"], sheet("meta", "engram.diagram", MARK, "", [""]), sheet("entity", "entity:a", "type: node\nattributes: {}", "", ["A"])];
    const seen: ValuePolicyContext[] = [];
    const res = importSheetRowsToDiagram(rows, resolverOf(resolved({ sheetColumns: [WORKED_COL] })), { valuePolicyHook: (ctx) => { seen.push(ctx); return []; } });
    expect(res.ok).toBe(true);
    const entity = seen.find((c) => c.path === "" && c.key === "entity:a");
    expect(entity).toMatchObject({ direction: "import", row: 3, rowType: "entity", profile: "mini@1", recordType: "node" });
    expect(entity!.value).toEqual({ type: "node", attributes: { name: "A" } });
    expect(seen.find((c) => c.path === "/columns/name")).toMatchObject({ row: 3, value: "A" });
    const thrown = importSheetRowsToDiagram(rows, resolverOf(resolved({ sheetColumns: [WORKED_COL] })), { valuePolicyHook: () => { throw new Error("boom"); } });
    expect(thrown.ok).toBe(false);
    if (!thrown.ok) expect(thrown.diagnostics[0]).toMatchObject({ code: "sheet-policy-hook-error", message: "boom" });
  });
  it("refuses a valuePolicyHook that returns an error diagnostic instead of importing it (B-3)", () => {
    const rows = [HEAD, MARK_ROW(), sheet("entity", "entity:a", "type: node\nattributes:\n  name: A")];
    const res = importSheetRowsToDiagram(rows, resolverOf(resolved()), { valuePolicyHook: () => [{ origin: "engram", severity: "error", code: "sheet-column-value-conflict", nativeCode: "x", path: "", subjectRef: "entity|entity:a", message: "policy says no" }] });
    expect(res.ok, JSON.stringify(res).slice(0, 300)).toBe(false);
    if (!res.ok) expect(res.diagnostics[0]).toMatchObject({ code: "sheet-column-value-conflict", message: "policy says no" });
    const tolerated = importSheetRowsToDiagram(rows, resolverOf(resolved()), { valuePolicyHook: () => [{ origin: "engram", severity: "info", code: "sheet-marker-misplaced", nativeCode: "x", path: "", subjectRef: "s", message: "advisory" }] });
    expect(tolerated.ok).toBe(true);
    if (tolerated.ok) expect(codes(tolerated.diagnostics)).toEqual(["sheet-marker-misplaced", "sheet-meta-field-invalid"]);
  });
});

describe("S7a §1.3 view bijection — absent `summaryLabels`, v1 diagram and inline shapes (B-1)", () => {
  const viewRows = (view: string): string[][] => [HEAD, MARK_ROW(), sheet("entity", "entity:a", "type: node\nattributes:\n  name: A"), sheet("view", "view:main", view)];
  it("leaves `summaryLabels` absent and round-trips a view that never carried it (export→import→export byte-identical, M-4)", () => {
    const exported = exportDiagramToSheetRows({ document: document_(), view: viewOf() } as never, resolverOf(resolved()));
    expect(exported.ok, JSON.stringify(exported).slice(0, 400)).toBe(true);
    if (!exported.ok) return;
    const back = importSheetRowsToDiagram(exported.rows, resolverOf(resolved()));
    expect(back.ok, JSON.stringify(back).slice(0, 600)).toBe(true);
    if (!back.ok) return;
    expect(back.bundle.view!.summaryLabels).toBeUndefined();
    expect(Object.keys(back.bundle.view!)).not.toContain("summaryLabels");
    const again = exportDiagramToSheetRows(back.bundle, resolverOf(resolved()));
    expect(again.ok, JSON.stringify(again).slice(0, 400)).toBe(true);
    if (again.ok) expect(again.rows).toEqual(exported.rows);
  });
  it("round-trips a `viewSchemaVersion: \"1\"` view that omits `presentation.diagram` byte-identically (M-4)", () => {
    const v1rows = exportDiagramToSheetRows({ document: document_(), view: viewOf({ presentation: { camera: CAMERA } as never }), viewSchemaVersion: "1" } as never, resolverOf(resolved()));
    expect(v1rows.ok, JSON.stringify(v1rows).slice(0, 400)).toBe(true);
    if (!v1rows.ok) return;
    const res = importSheetRowsToDiagram(v1rows.rows, resolverOf(resolved()));
    expect(res.ok, JSON.stringify(res).slice(0, 600)).toBe(true);
    if (!res.ok) return;
    expect(res.bundle.viewSchemaVersion).toBe("1");
    expect(res.bundle.view!.presentation.diagram).toBeUndefined();
    const again = exportDiagramToSheetRows(res.bundle, resolverOf(resolved()));
    expect(again.ok, JSON.stringify(again).slice(0, 400)).toBe(true);
    if (again.ok) expect(again.rows).toEqual(v1rows.rows);
    const v1 = "semanticDocumentId: document:demo\nrevision: 1\nviewSchemaVersion: \"1\"\nfilters: []\npresentation:\n  camera:\n    x: 0\n    y: 0\n    zoom: 1";
    // §1.3: an `occ:*.presentation` with no `presentation.diagram` to hold it refuses.
    const orphanOcc = importSheetRowsToDiagram([...viewRows(v1).slice(0, 3), sheet("view", "view:main", v1),
      sheet("view", "occ:a", "entity: entity:a\ngeometry:\n  height: 1\n  width: 1\n  x: 0\n  y: 0\npresentation:\n  form: card")], resolverOf(resolved()));
    expect(orphanOcc.ok).toBe(false);
    if (!orphanOcc.ok) expect(orphanOcc.diagnostics[0]).toMatchObject({ code: "sheet-semantic-shape-invalid", path: "/presentation/diagram" });
  });
  it("refuses an inline `entities: {}` key, a non-empty inline `summaryLabels` and a mismatched inner viewId", () => {
    const inlineEmpty = importSheetRowsToDiagram(viewRows(viewValue(PART_VIEW.replace("  diagram:\n", "  diagram:\n    entities: {}\n"))), resolverOf(resolved()));
    expect(inlineEmpty.ok).toBe(false);
    if (!inlineEmpty.ok) expect(inlineEmpty.diagnostics[0]).toMatchObject({ code: "sheet-semantic-shape-invalid", path: "/presentation/diagram/entities" });
    const inlineLabels = importSheetRowsToDiagram(viewRows(viewValue(PART_VIEW) + "\nsummaryLabels:\n  s1:\n    label: L"), resolverOf(resolved()));
    expect(inlineLabels.ok).toBe(false);
    if (!inlineLabels.ok) expect(inlineLabels.diagnostics[0]).toMatchObject({ code: "sheet-semantic-shape-invalid", path: "/summaryLabels" });
    const wrongId = importSheetRowsToDiagram(viewRows(viewValue(PART_VIEW) + "\nviewId: other"), resolverOf(resolved()));
    expect(wrongId.ok).toBe(false);
    if (!wrongId.ok) expect(wrongId.diagnostics[0]).toMatchObject({ code: "sheet-invalid-key", subjectRef: "other" });
  });
});

describe("S7a §1.3 key grammar and identity — buckets, colon-free keys, extensions (B-4)", () => {
  const run = (rows: readonly string[][]) => importSheetRowsToDiagram([HEAD, MARK_ROW(), ...rows], resolverOf(resolved()));
  it("accepts colon-free entity keys, `entity | svc:gw` and strips only the bucket prefix", () => {
    const res = run([sheet("entity", "gw", "type: node\nattributes:\n  name: A"), sheet("entity", "svc:gw", "type: node\nattributes:\n  name: B")]);
    expect(res.ok, JSON.stringify(res).slice(0, 400)).toBe(true);
    if (!res.ok) return;
    expect(Object.keys(res.bundle.document.entities)).toEqual(["gw", "svc:gw"]);
    expect(res.bundle.document.entities["gw"]!.id).toBe("gw");
    expect(res.bundle.document.entities["svc:gw"]!.id).toBe("svc:gw");
  });
  it("refuses an empty bucket remainder", () => {
    for (const row of [sheet("meta", "typedef:", "profile: mini@1"), sheet("meta", "port:", "type: p"), sheet("view", "occ:", "entity: entity:a")]) {
      const res = run([row]);
      expect(res.ok, JSON.stringify(row)).toBe(false);
      if (!res.ok) expect(codes(res.diagnostics)).toEqual(["sheet-invalid-key"]);
    }
  });
  it("sorts `extension:*` by index and refuses a gap or a non-padded index", () => {
    const EXT = (n: string): string => `namespace: n${n}\nschemaVersion: "1"\nscope: {kind: document}\nvalidation: validated\ncontentHash: ${HEX_A}`;
    const sorted = run([sheet("meta", "extension:0001", EXT("b")), sheet("meta", "extension:0000", EXT("a"))]);
    expect(sorted.ok, JSON.stringify(sorted).slice(0, 400)).toBe(true);
    if (sorted.ok) expect((sorted.bundle.document.extensions as readonly { namespace: string }[]).map((e) => e.namespace)).toEqual(["na", "nb"]);
    const gap = run([sheet("meta", "extension:0000", EXT("a")), sheet("meta", "extension:0002", EXT("c"))]);
    expect(gap.ok).toBe(false);
    if (!gap.ok) expect(gap.diagnostics[0]).toMatchObject({ code: "sheet-invalid-key", subjectRef: "extension" });
    const short = run([sheet("meta", "extension:0", EXT("a"))]);
    expect(short.ok).toBe(false);
    if (!short.ok) expect(short.diagnostics[0]).toMatchObject({ code: "sheet-invalid-key", subjectRef: "extension" });
  });
});

describe("S7a §1.1 extra columns — promoted and derived targets (B-5)", () => {
  const FLAG: SheetColumn = { header: "flag", appliesTo: ["entity"], yamlPath: "/attributes/flag", mode: "promoted" };
  const BOOL_PROJ = projectionOf({ entityTypes: [{ id: "node", attributes: [{ name: "flag", kind: "boolean" }, TEXT] }], portTypes: [], relationTypes: [] });
  it("refuses a `quantity` promoted column and accepts a `boolean` one round-trip", () => {
    const quantity = resolved({ sheetColumns: [{ header: "w", appliesTo: ["entity"], yamlPath: "/attributes/weight", mode: "promoted" }] });
    const refused = importSheetRowsToDiagram([[...HEAD, "w"], sheet("meta", "engram.diagram", MARK, "", [""]), sheet("entity", "entity:a", "type: node\nattributes:\n  name: A", "", ["3"])], resolverOf(quantity));
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.diagnostics[0]).toMatchObject({ code: "sheet-meta-field-invalid", subjectRef: "w" });
    const bools = resolved({ sheetColumns: [FLAG], projection: BOOL_PROJ });
    // M-4: byte-identity against the ORIGINAL S6 export of a boolean-promoted bundle, not a bare re-export success.
    const boolDoc = document_({ entities: {
      "entity:a": { id: "entity:a", profile: "mini@1", type: "node", attributes: { name: { kind: "text", value: "A" }, flag: { kind: "boolean", value: true } } },
      "entity:b": { id: "entity:b", profile: "mini@1", type: "node", attributes: { name: { kind: "text", value: "B" }, flag: { kind: "boolean", value: false } } },
    } });
    const exported = exportDiagramToSheetRows({ document: boolDoc } as never, resolverOf(bools));
    expect(exported.ok, JSON.stringify(exported).slice(0, 400)).toBe(true);
    if (!exported.ok) return;
    const back = importSheetRowsToDiagram(exported.rows, resolverOf(bools));
    expect(back.ok, JSON.stringify(back).slice(0, 600)).toBe(true);
    if (!back.ok) return;
    expect(back.bundle.document.entities["entity:a"]!.attributes["flag"]).toEqual({ kind: "boolean", value: true });
    expect(back.bundle.document.entities["entity:b"]!.attributes["flag"]).toEqual({ kind: "boolean", value: false });
    const again = exportDiagramToSheetRows(back.bundle, resolverOf(bools));
    expect(again.ok, JSON.stringify(again).slice(0, 400)).toBe(true);
    if (again.ok) expect(again.rows).toEqual(exported.rows);
  });
  it("keeps a `typedef` entity promoted column eligible", () => {
    const DEF = "profile: mini@1\nbaseType: node\nattributes:\n  - name: name\n    kind: text\n    required: true";
    const typedef = resolved({ sheetColumns: [{ header: "name", appliesTo: ["entity"], yamlPath: "/attributes/name", mode: "promoted" }] });
    const res = importSheetRowsToDiagram([[...HEAD, "name"], sheet("meta", "engram.diagram", MARK, "", [""]), sheet("meta", "typedef:svc", DEF, "", [""]),
      sheet("entity", "entity:a", "type: svc\nattributes: {}", "", ["A"])], resolverOf(typedef));
    expect(res.ok, JSON.stringify(res).slice(0, 600)).toBe(true);
    if (res.ok) expect(res.bundle.document.entities["entity:a"]!.attributes).toEqual({ name: { kind: "text", value: "A" } });
  });
  it("refuses a non-blank `derived` cell whose pointer reads nothing, and a cell on a non-applying row", () => {
    const derived = resolved({ sheetColumns: [{ header: "kind", appliesTo: ["entity"], yamlPath: "/absent", mode: "derived" }] });
    const missing = importSheetRowsToDiagram([[...HEAD, "kind"], sheet("meta", "engram.diagram", MARK, "", [""]), sheet("entity", "entity:a", "type: node\nattributes:\n  name: A", "", ["node"])], resolverOf(derived));
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.diagnostics[0]!.message).toContain("derived-mismatch:");
    const narrow = resolved({ sheetColumns: [{ header: "kind", appliesTo: ["relation"], yamlPath: "/type", mode: "derived" }] });
    const off = importSheetRowsToDiagram([[...HEAD, "kind"], sheet("meta", "engram.diagram", MARK, "", [""]), sheet("entity", "entity:a", "type: node\nattributes:\n  name: A", "", ["node"])], resolverOf(narrow));
    expect(off.ok).toBe(false);
    if (!off.ok) expect(off.diagnostics[0]).toMatchObject({ code: "sheet-column-value-conflict", subjectRef: "kind" });
  });
  it("renders a `derived` claim with §1.1 canonical scalar rules", () => {
    const derived = resolved({ sheetColumns: [{ header: "kind", appliesTo: ["entity"], yamlPath: "/type", mode: "derived" }] });
    const ok = importSheetRowsToDiagram([[...HEAD, "kind"], sheet("meta", "engram.diagram", MARK, "", [""]), sheet("entity", "entity:a", "type: node\nattributes:\n  name: A", "", ["node"])], resolverOf(derived));
    expect(ok.ok, JSON.stringify(ok).slice(0, 300)).toBe(true);
  });
});

describe("S7a §1.2/§1.3 secondary metamodels — `extraMetamodels` and `profileRefs` (B-6)", () => {
  const ENTITY = sheet("entity", "entity:a", "type: node\nattributes:\n  name: A");
  const secondary = resolved({ metamodel: "big", ref: "2.0.0", profileId: "big@2", pin: null, projection: projectionOf({ profile: "big@2" }) });
  const markExtra = `contentDigest: ${HEX_A}\nextraMetamodels:\n  - metamodel: big\n    ref: 2.0.0`;
  /** MARK with the secondary profile declared, so §1.2's `profileRefs` grammar still applies. */
  const MARKED_SEC = (): string => MARK.replace("profileRefs: [mini@1]", "profileRefs: [mini@1, big@2]") + "\n" + markExtra;
  it("resolves a declared secondary pin and consumes it", () => {
    const res = importSheetRowsToDiagram([HEAD, MARK_ROW(MARKED_SEC()), ENTITY], resolverOf(resolved(), secondary));
    expect(res.ok, JSON.stringify(res).slice(0, 600)).toBe(true);
  });
  it("refuses an unresolved secondary pin and an ambiguous secondary profile", () => {
    const unresolved = importSheetRowsToDiagram([HEAD, MARK_ROW(MARKED_SEC()), ENTITY], resolverOf(resolved()));
    expect(unresolved.ok).toBe(false);
    if (!unresolved.ok) expect(unresolved.diagnostics[0]).toMatchObject({ code: "sheet-metamodel-unresolved", path: "/extraMetamodels" });
    const loose = MARK.replace("profileRefs: [mini@1]", "profileRefs: [mini@1, big@2]") + `\ncontentDigest: ${HEX_A}`;
    const twin = resolved({ metamodel: "big", ref: "2.0.1", profileId: "big@2", pin: null });
    const ambiguous = importSheetRowsToDiagram([HEAD, MARK_ROW(loose), ENTITY], resolverOf(resolved(), secondary, twin));
    expect(ambiguous.ok).toBe(false);
    if (!ambiguous.ok) expect(ambiguous.diagnostics[0]).toMatchObject({ code: "sheet-metamodel-unresolved", subjectRef: "big@2", path: "/profileRefs" });
  });
});

describe("S7a §3.2/§3.3 RFC 6901 threading and numeric spelling (B-7, B-8)", () => {
  it("names /ports/<id>/attributes for a port codec refusal and escapes `/` in keys (B-8/M-5: /entities, not /entitys)", () => {
    const port = importSheetRowsToDiagram([HEAD, MARK_ROW(), sheet("entity", "entity:a", "type: node\nattributes:\n  name: A"),
      sheet("meta", "port:p1", "type: p\nowner: entity:a\nname: in\ndirection: in\nattributes:\n  ghost: 1")], resolverOf(resolved()));
    expect(port.ok).toBe(false);
    if (!port.ok) expect(port.diagnostics[0]).toMatchObject({ code: "sheet-attribute-codec-error", path: "/ports/p1/attributes/ghost" });
    const slashed = importSheetRowsToDiagram([HEAD, MARK_ROW(), sheet("entity", "acme/gw", "type: node\nattributes:\n  ghost: 1")], resolverOf(resolved()));
    expect(slashed.ok).toBe(false);
    if (!slashed.ok) expect(slashed.diagnostics[0]!.path).toBe("/entities/acme~1gw/attributes/ghost");
  });
  it("accepts a colon-free entity endpoint and rejects a dangling one at its escaped pointer", () => {
    const good = importSheetRowsToDiagram([HEAD, MARK_ROW(), sheet("entity", "gw", "type: node\nattributes:\n  name: A"),
      sheet("relation", "relation:r1", "type: link\nsource: gw\ntarget: gw")], resolverOf(resolved()));
    expect(good.ok, JSON.stringify(good).slice(0, 400)).toBe(true);
    // MINOR (round 3): `gw` exists and `gone` does not, so `crossCheck` names the `target` role only.
    const bad = importSheetRowsToDiagram([HEAD, MARK_ROW(), sheet("entity", "gw", "type: node\nattributes:\n  name: A"), sheet("relation", "relation:r1", "type: link\nsource: gw\ntarget: gone")], resolverOf(resolved()));
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.diagnostics[0]).toMatchObject({ code: "sheet-attribute-codec-error", path: "/relations/relation:r1/target" });
  });
  it("does not refuse ordinary text attributes containing numeric-looking tokens", () => {
    const res = importSheetRowsToDiagram([HEAD, MARK_ROW(), sheet("entity", "entity:a", "type: node\nattributes:\n  name: 1e5 0x10 -0")], resolverOf(resolved()));
    expect(res.ok, JSON.stringify(res).slice(0, 400)).toBe(true);
    if (res.ok) expect(res.bundle.document.entities["entity:a"]!.attributes["name"]).toEqual({ kind: "text", value: "1e5 0x10 -0" });
  });
});

describe("S7a §1.1/§1.4/§1.5 stage 1 normalization and limits (M-1, m-1)", () => {
  it("normalizes headers with NFD strip and `[\\s-]+` -> `_`, and drops trailing blank headers", () => {
    const accented = importSheetRowsToDiagram([["  TYPE ", "Key", "V\u00c4lue"], MARK_ROW()], resolverOf(resolved()));
    expect(accented.ok, JSON.stringify(accented).slice(0, 300)).toBe(true);
    const blankTail = importSheetRowsToDiagram([["type", "key", "value", ""], MARK_ROW()], resolverOf(resolved()));
    expect(blankTail.ok, JSON.stringify(blankTail).slice(0, 300)).toBe(true);
    const dup = importSheetRowsToDiagram([["type", "key", "value", "Key"], MARK_ROW()], resolverOf(resolved()));
    expect(dup.ok).toBe(false);
    if (!dup.ok) expect(dup.diagnostics[0]).toMatchObject({ code: "sheet-header-invalid" });
  });
  it("refuses a non-string host cell, normalizes CRLF and refuses a lone surrogate", () => {
    const typed = importSheetRowsToDiagram([HEAD, [1, "entity:a", "type: node"]], resolverOf(resolved()));
    expect(typed.ok).toBe(false);
    if (!typed.ok) expect(typed.diagnostics[0]).toMatchObject({ code: "sheet-cell-type-invalid" });
    const crlf = importSheetRowsToDiagram([HEAD, [MARK_ROW()[0]!, MARK_ROW()[1]!, MARK.replace(/\n/g, "\r\n"), ""], sheet("entity", "entity:a", "type: node\r\nattributes:\r\n  name: A")], resolverOf(resolved()));
    expect(crlf.ok, JSON.stringify(crlf).slice(0, 300)).toBe(true);
    const lone = importSheetRowsToDiagram([HEAD, MARK_ROW(), sheet("entity", "entity:a", "type: node\nattributes:\n  name: \ud800")], resolverOf(resolved()));
    expect(lone.ok).toBe(false);
    if (!lone.ok) expect(lone.diagnostics[0]).toMatchObject({ code: "sheet-unicode-invalid" });
  });
  it("enforces the §1.5 per-cell ceilings, wide open in `sheets-only` mode", () => {
    const huge = "type: node\nattributes:\n  name: " + "x".repeat(32_768);
    const portable = importSheetRowsToDiagram([HEAD, MARK_ROW(), sheet("entity", "entity:a", huge)], resolverOf(resolved()));
    expect(portable.ok).toBe(false);
    if (!portable.ok) expect(portable.diagnostics[0]).toMatchObject({ code: "sheet-cell-limit-exceeded" });
    const sheetsOnly = importSheetRowsToDiagram([HEAD, MARK_ROW(), sheet("entity", "entity:a", huge)], resolverOf(resolved()), { mode: "sheets-only" });
    expect(sheetsOnly.ok, JSON.stringify(sheetsOnly).slice(0, 300)).toBe(true);
  });
  it("reports marker-row and policy diagnostics at the real row (§1.2 blank rows, m-1)", () => {
    const rows = [HEAD, ["", "", ""], MARK_ROW(MARK), sheet("entity", "entity:a", "type: node\nattributes:\n  name: A")];
    const drift = resolved({ contentDigest: HEX_B, nativeStatus: "native", pin: pinOf("mini", "1.0.0", "mini@1", HEX_A) });
    const res = importSheetRowsToDiagram(rows, resolverOf(drift), { metamodelPolicy: "allow" });
    expect(res.ok, JSON.stringify(res).slice(0, 400)).toBe(true);
    if (res.ok) expect(res.metamodelStatus).toBe("modified");
    const invalid = importSheetRowsToDiagram([HEAD, ["", "", ""], MARK_ROW()], resolverOf());
    expect(invalid.ok).toBe(false);
    if (!invalid.ok) expect(invalid.diagnostics[0]).toMatchObject({ code: "sheet-metamodel-unresolved", row: 3 });
  });
});

describe("S7a §1.2 marker field grammar (M-3)", () => {
  it("refuses negative or fractional schemaVersion, a bad ruleSheetPin and a bad profileRefs entry", () => {
    const neg = importSheetRowsToDiagram([HEAD, MARK_ROW(MARK.replace("major: 1", "major: -1"))], resolverOf(resolved()));
    expect(neg.ok).toBe(false);
    if (!neg.ok) expect(neg.diagnostics[0]).toMatchObject({ code: "sheet-meta-field-invalid", path: "/schemaVersion" });
    const frac = importSheetRowsToDiagram([HEAD, MARK_ROW(MARK.replace("minor: 1", "minor: 1.5"))], resolverOf(resolved()));
    expect(frac.ok).toBe(false);
    if (!frac.ok) expect(frac.diagnostics[0]).toMatchObject({ code: "sheet-meta-field-invalid", path: "/schemaVersion" });
    const pin = importSheetRowsToDiagram([HEAD, MARK_ROW(`${MARK}\nruleSheetPin:\n  id: rules\n  version: "1"\n  contentDigest: nope`)], resolverOf(resolved()));
    expect(pin.ok).toBe(false);
    if (!pin.ok) expect(pin.diagnostics[0]).toMatchObject({ code: "sheet-meta-field-invalid", path: "/ruleSheetPin" });
    const refs = importSheetRowsToDiagram([HEAD, MARK_ROW(MARK.replace("profileRefs: [mini@1]", "profileRefs: [mini-1]"))], resolverOf(resolved()));
    expect(refs.ok).toBe(false);
    if (!refs.ok) expect(refs.diagnostics[0]).toMatchObject({ code: "sheet-meta-field-invalid", path: "/profileRefs" });
  });
});

describe("S7a §1.4 adapter — `stringifyHostRows`", () => {
  it("stringifies host cells per the §1.4 table and refuses non-text kinds on `type | key | value`", () => {
    // §1.4 table: `null`/`undefined` read `""`; a `boolean` renders `"true"`/`"false"` in a DECLARED extra
    // column and is refused on `type | key | value`, so the boolean lives in a declared column here.
    const ok = stringifyHostRows([[null, undefined, "1"], ["entity", "entity:a", "x", "1", true]], { columns: [...HEAD, "flag"] });
    expect(ok.ok, JSON.stringify(ok)).toBe(true);
    if (ok.ok) expect(ok.rows).toEqual([[...HEAD, "flag"], ["", "", "1", "", ""], ["entity", "entity:a", "x", "1", "true"]]);
    const capped = stringifyHostRows([["entity", "entity:a", true]], { columns: HEADER });
    expect(capped.ok).toBe(false);
    if (!capped.ok) expect(capped.diagnostics[0]).toMatchObject({ code: "sheet-cell-type-invalid" });
    const text = stringifyHostRows([["entity", 7, "x"]], { columns: HEADER });
    expect(text.ok).toBe(false);
    if (!text.ok) expect(text.diagnostics[0]).toMatchObject({ code: "sheet-cell-type-invalid" });
    const date = stringifyHostRows([[new Date(0), "entity:a", "x"]], { columns: HEADER });
    expect(date.ok).toBe(false);
    if (!date.ok) expect(date.diagnostics[0]).toMatchObject({ code: "sheet-cell-type-invalid" });
  });
  it("bounds `part` numbers and refuses typed numbers on `type | key | value`", () => {
    const part = stringifyHostRows([["1", "", "3", 0]], { columns: HEAD });
    expect(part.ok).toBe(false);
    if (!part.ok) expect(codes(part.diagnostics)).toEqual(["sheet-part-sequence-invalid"]);
    const typed = stringifyHostRows([[1, "", ""]], { columns: HEAD });
    expect(typed.ok).toBe(false);
    if (!typed.ok) expect(codes(typed.diagnostics)).toEqual(["sheet-cell-type-invalid"]);
    // §1.4: a 4-column host (`HEAD`) keeps the 4-column envelope, so the trimmed `part` is the last cell and no
    // `""` extension cell is invented; `value` is never trimmed (only `part` is).
    const trimmed = stringifyHostRows([["entity", "entity:a", "val: x ", " 1 "]], { columns: HEAD });
    expect(trimmed.ok).toBe(true);
    if (trimmed.ok) expect(trimmed.rows[1]).toEqual(["entity", "entity:a", "val: x ", "1"]);
  });
  it("keeps a 4-column sheet without `part` and validates string `part` values (B-9, M-4(1))", () => {
    // B-9(1): `{ type, key, value, name }` declares `name`, not `part`, so nothing is sliced away.
    const four = stringifyHostRows([["entity", "entity:a", "type: node", "A"]], { columns: ["type", "key", "value", "name"], extraColumns: ["name"] });
    expect(four.ok, JSON.stringify(four)).toBe(true);
    if (four.ok) expect(four.rows).toEqual([["type", "key", "value", "name"], ["entity", "entity:a", "type: node", "A"]]);
    // B-9(2): a string `part` cell is trimmed and must match `^[1-9][0-9]*$` (safe int).
    const badPart = stringifyHostRows([["entity", "entity:a", "type: node", "abc"]], { columns: HEAD });
    expect(badPart.ok).toBe(false);
    if (!badPart.ok) expect(codes(badPart.diagnostics)).toEqual(["sheet-part-sequence-invalid"]);
    // M-4(1): `-0` renders `"0"` in a declared extra column (§1.4).
    const zero = stringifyHostRows([["entity", "entity:a", "type: node", "", negZero()]], { columns: [...HEAD, "num"] });
    expect(zero.ok, JSON.stringify(zero)).toBe(true);
    if (zero.ok) expect(zero.rows[1]).toEqual(["entity", "entity:a", "type: node", "", "0"]);
  });
});

describe("S7a round-3 B-10..B-14 — namespaces, promoted /type, selected profile, pin conflicts, linked tabs", () => {
  const ENTITY = sheet("entity", "entity:a", "type: node\nattributes:\n  name: A");
  it("B-10: keeps `(type, key)` namespaces through assembly — `extension:`/`typedef:` entity keys and a shared entity/relation key", () => {
    const named = importSheetRowsToDiagram([HEAD, MARK_ROW(), sheet("entity", "extension:service", "type: node\nattributes:\n  name: A"), sheet("entity", "typedef:foo", "type: node\nattributes:\n  name: B")], resolverOf(resolved()));
    expect(named.ok, JSON.stringify(named).slice(0, 400)).toBe(true);
    if (named.ok) {
      expect(Object.keys(named.bundle.document.entities)).toEqual(["extension:service", "typedef:foo"]);
      expect(named.bundle.document.typeDefinitions).toEqual({});
      expect(named.bundle.document.extensions).toEqual([]);
    }
    const shared = importSheetRowsToDiagram([HEAD, MARK_ROW(), sheet("relation", "r1", "type: link\nsource: r1\ntarget: r1"), sheet("entity", "r1", "type: node\nattributes:\n  name: A")], resolverOf(resolved()));
    expect(shared.ok, JSON.stringify(shared).slice(0, 400)).toBe(true);
    if (shared.ok) {
      expect(shared.bundle.document.relations["r1"]!.endpoints).toEqual([{ role: "source", target: "r1" }, { role: "target", target: "r1" }]);
      expect(shared.bundle.document.entities["r1"]!.attributes["name"]).toEqual({ kind: "text", value: "A" });
    }
  });
  it("B-11: a promoted `/type` does not break a promoted `/attributes/name` (or a derived copy of it) — byte-identical round trip", () => {
    const cols: SheetColumn[] = [
      { header: "kind", appliesTo: ["entity"], yamlPath: "/type", mode: "promoted" },
      { header: "name", appliesTo: ["entity"], yamlPath: "/attributes/name", mode: "promoted" },
      { header: "copy", appliesTo: ["entity"], yamlPath: "/attributes/name", mode: "derived" },
    ];
    const primary = resolved({ sheetColumns: cols });
    const exported = exportDiagramToSheetRows({ document: document_() } as never, resolverOf(primary));
    expect(exported.ok, JSON.stringify(exported).slice(0, 400)).toBe(true);
    if (!exported.ok) return;
    const back = importSheetRowsToDiagram(exported.rows, resolverOf(primary));
    expect(back.ok, JSON.stringify(back).slice(0, 600)).toBe(true);
    if (!back.ok) return;
    expect(back.bundle.document).toEqual(document_());
    const again = exportDiagramToSheetRows(back.bundle, resolverOf(primary));
    expect(again.ok, JSON.stringify(again).slice(0, 400)).toBe(true);
    if (again.ok) expect(again.rows).toEqual(exported.rows);
  });
  it("B-12: eligibility and boolean materialization use the row's resolved profile only", () => {
    const primary = resolved({ sheetColumns: [WORKED_COL] });
    const secondary = resolved({ metamodel: "big", ref: "2.0.0", profileId: "big@2", pin: null,
      projection: projectionOf({ profile: "big@2", entityTypes: [{ id: "node", attributes: [{ name: "name", kind: "boolean" }] }] }) });
    const mark = MARK.replace("profileRefs: [mini@1]", "profileRefs: [mini@1, big@2]") + `\ncontentDigest: ${HEX_A}\nextraMetamodels:\n  - metamodel: big\n    ref: 2.0.0`;
    const head = [...HEAD, "name"];
    const text = importSheetRowsToDiagram([head, sheet("meta", "engram.diagram", mark, "", [""]), sheet("entity", "entity:a", "profile: mini@1\ntype: node\nattributes: {}", "", ["true"])], resolverOf(primary, secondary));
    expect(text.ok, JSON.stringify(text).slice(0, 600)).toBe(true);
    if (text.ok) expect(text.bundle.document.entities["entity:a"]!.attributes["name"]).toEqual({ kind: "text", value: "true" });
    const bool = importSheetRowsToDiagram([head, sheet("meta", "engram.diagram", mark, "", [""]), sheet("entity", "entity:a", "profile: big@2\ntype: node\nattributes: {}", "", ["true"])], resolverOf(primary, secondary));
    expect(bool.ok, JSON.stringify(bool).slice(0, 400)).toBe(true);
    if (bool.ok) expect(bool.bundle.document.entities["entity:a"]!.attributes["name"]).toEqual({ kind: "boolean", value: true });
  });
  it("B-13: one metamodel binding per profile id — conflicting or undeclared extra pins refuse", () => {
    const alt = resolved({ ref: "9.9.9", contentDigest: HEX_B, pin: null });
    const vsPrimary = importSheetRowsToDiagram([HEAD, MARK_ROW(`${MARK}\nextraMetamodels:\n  - metamodel: mini\n    ref: 9.9.9`), ENTITY], resolverOf(resolved(), alt));
    expect(vsPrimary.ok, JSON.stringify(vsPrimary).slice(0, 400)).toBe(false);
    if (!vsPrimary.ok) expect(vsPrimary.diagnostics[0]).toMatchObject({ code: "sheet-meta-field-invalid", path: "/extraMetamodels" });
    const big1 = resolved({ metamodel: "big", ref: "2.0.0", profileId: "big@2", pin: null, projection: projectionOf({ profile: "big@2" }) });
    const big2 = resolved({ metamodel: "big", ref: "2.0.1", profileId: "big@2", pin: null, contentDigest: HEX_B, projection: projectionOf({ profile: "big@2" }) });
    const markBoth = MARK.replace("profileRefs: [mini@1]", "profileRefs: [mini@1, big@2]") + "\nextraMetamodels:\n  - metamodel: big\n    ref: 2.0.0\n  - metamodel: big\n    ref: 2.0.1";
    const twoPins = importSheetRowsToDiagram([HEAD, MARK_ROW(markBoth), ENTITY], resolverOf(resolved(), big1, big2));
    expect(twoPins.ok, JSON.stringify(twoPins).slice(0, 400)).toBe(false);
    if (!twoPins.ok) expect(twoPins.diagnostics[0]).toMatchObject({ code: "sheet-meta-field-invalid", path: "/extraMetamodels" });
    const undeclared = importSheetRowsToDiagram([HEAD, MARK_ROW(`${MARK}\nextraMetamodels:\n  - metamodel: big\n    ref: 2.0.0`), ENTITY], resolverOf(resolved(), big1));
    expect(undeclared.ok, JSON.stringify(undeclared).slice(0, 400)).toBe(false);
    if (!undeclared.ok) expect(undeclared.diagnostics[0]).toMatchObject({ code: "sheet-meta-field-invalid", path: "/extraMetamodels" });
  });
  it("B-14: a linked `semanticSourceTab` tab refuses `sheet-dangling-reference` (S7c owns resolution; never an empty ok)", () => {
    const linked = `${MARK}\nsemanticSourceTab: source-tab`;
    const rows = [HEAD, sheet("meta", "engram.diagram", linked), ENTITY];
    for (const options of [undefined, { tabs: [{ name: "source-tab", rows: [HEAD] }] }] as const) {
      const res = importSheetRowsToDiagram(rows, resolverOf(resolved()), options);
      expect(res.ok, JSON.stringify(res).slice(0, 400)).toBe(false);
      if (!res.ok) expect(res.diagnostics[0]).toMatchObject({ code: "sheet-dangling-reference", subjectRef: "source-tab", path: "/semanticSourceTab" });
    }
  });
});

describe("S7a round-3 B-15/B-16 + M-6..M-13/B-7 — continuation claims, RFC 6901, headers, marker, refusal metadata", () => {
  const SPLIT_A = "type: node\nattributes:\n  notes: |-\n    l1\n    l2", SPLIT_B = "    l3\n    l4";
  const notesProj = projectionOf({ entityTypes: [{ id: "node", attributes: [TEXT, { name: "notes", kind: "text" }] }] });
  it("B-15: refuses a non-empty promoted claim on a continuation row instead of discarding it", () => {
    const head = [...HEAD, "name"];
    const res = importSheetRowsToDiagram([head, sheet("meta", "engram.diagram", MARK, "", [""]), sheet("entity", "entity:a", SPLIT_A, "1", ["A"]), sheet("entity", "entity:a", SPLIT_B, "2", ["Z"])],
      resolverOf(resolved({ sheetColumns: [WORKED_COL], projection: notesProj })));
    expect(res.ok, JSON.stringify(res).slice(0, 400)).toBe(false);
    if (!res.ok) {
      const hit = res.diagnostics.find((d) => d.message.includes("continuation"));
      expect(hit).toMatchObject({ code: "sheet-column-value-conflict", row: 4 });
    }
  });
  it("B-15: refuses a non-empty derived claim on a continuation row instead of discarding it", () => {
    const kind: SheetColumn = { header: "kind", appliesTo: ["entity"], yamlPath: "/type", mode: "derived" };
    const head = [...HEAD, "kind"];
    const res = importSheetRowsToDiagram([head, sheet("meta", "engram.diagram", MARK, "", [""]), sheet("entity", "entity:a", SPLIT_A, "1", ["node"]), sheet("entity", "entity:a", SPLIT_B, "2", ["store"])],
      resolverOf(resolved({ sheetColumns: [kind], projection: notesProj })));
    expect(res.ok, JSON.stringify(res).slice(0, 400)).toBe(false);
    if (!res.ok) {
      const hit = res.diagnostics.find((d) => d.message.includes("continuation"));
      expect(hit).toMatchObject({ code: "sheet-column-value-conflict", row: 4 });
    }
  });
  it("B-16: refuses a malformed (non-scalar or blocked) inline promoted value instead of overwriting it", () => {
    const head = [...HEAD, "name"];
    for (const value of ["type: node\nattributes:\n  name: {}", "type: node\nattributes:\n  name: [A]", "type: node\nattributes: nope"]) {
      const res = importSheetRowsToDiagram([head, sheet("meta", "engram.diagram", MARK, "", [""]), sheet("entity", "entity:a", value, "", ["A"])], resolverOf(resolved({ sheetColumns: [WORKED_COL] })));
      expect(res.ok, JSON.stringify(value)).toBe(false);
      if (!res.ok) expect(res.diagnostics[0]!.message).toContain("promoted-duplicate:");
    }
  });
  it("M-6: validates RFC 6901 escapes and canonical array indices in column pointers", () => {
    const idx: SheetColumn = { header: "second", appliesTo: ["entity"], yamlPath: "/tags/01", mode: "derived" };
    const byIndex = importSheetRowsToDiagram([[...HEAD, "second"], sheet("meta", "engram.diagram", MARK, "", [""]), sheet("entity", "entity:a", "type: node\ntags: [a, b]\nattributes:\n  name: A", "", ["b"])],
      resolverOf(resolved({ sheetColumns: [idx] })));
    expect(byIndex.ok, JSON.stringify(byIndex).slice(0, 400)).toBe(false);
    if (!byIndex.ok) expect(byIndex.diagnostics.some((d) => d.code === "sheet-column-value-conflict" && d.message.includes("derived-mismatch:"))).toBe(true);
    const esc: SheetColumn = { header: "bad", appliesTo: ["entity"], yamlPath: "/attributes/~2", mode: "derived" };
    const byEscape = importSheetRowsToDiagram([[...HEAD, "bad"], sheet("meta", "engram.diagram", MARK, "", [""]), sheet("entity", "entity:a", "type: node\nattributes:\n  name: A", "", ["x"])],
      resolverOf(resolved({ sheetColumns: [esc] })));
    expect(byEscape.ok, JSON.stringify(byEscape).slice(0, 400)).toBe(false);
    if (!byEscape.ok) expect(byEscape.diagnostics[0]).toMatchObject({ code: "sheet-meta-field-invalid", path: "/attributes/~2" });
  });
  it("M-7/M-1: locates columns by normalized header (reordered core, extra first), refuses non-string and non-normalized headers", () => {
    const reordered = importSheetRowsToDiagram([["key", "value", "type", "part"], ["engram.diagram", MARK, "meta", ""], ["entity:a", "type: node\nattributes:\n  name: A", "entity", ""]], resolverOf(resolved()));
    expect(reordered.ok, JSON.stringify(reordered).slice(0, 400)).toBe(true);
    if (reordered.ok) expect(reordered.bundle.document.entities["entity:a"]!.id).toBe("entity:a");
    const extraFirst = importSheetRowsToDiagram([["name", "key", "value", "type"], ["", "engram.diagram", MARK, "meta"], ["A", "entity:a", "type: node\nattributes: {}", "entity"]],
      resolverOf(resolved({ sheetColumns: [WORKED_COL] })));
    expect(extraFirst.ok, JSON.stringify(extraFirst).slice(0, 400)).toBe(true);
    if (extraFirst.ok) expect(extraFirst.bundle.document.entities["entity:a"]!.attributes["name"]).toEqual({ kind: "text", value: "A" });
    const typed = importSheetRowsToDiagram([["type", "key", "value", 42], MARK_ROW()], resolverOf(resolved()));
    expect(typed.ok, JSON.stringify(typed).slice(0, 300)).toBe(false);
    if (!typed.ok) expect(codes(typed.diagnostics)).toEqual(["sheet-header-invalid"]);
    const lone = importSheetRowsToDiagram([["type", "key", "value\ud800"], ["meta", "engram.diagram", MARK]], resolverOf(resolved()));
    expect(lone.ok, JSON.stringify(lone).slice(0, 300)).toBe(false);
    if (!lone.ok) expect(codes(lone.diagnostics)).toEqual(["sheet-unicode-invalid"]);
  });
  it("M-8: marker grammar requires actual strings (no array coercion for `metamodel`/`language`)", () => {
    const mm = importSheetRowsToDiagram([HEAD, MARK_ROW(MARK.replace("metamodel: mini", "metamodel: [mini]")), sheet("entity", "entity:a", "type: node\nattributes:\n  name: A")], resolverOf(resolved()));
    expect(mm.ok, JSON.stringify(mm).slice(0, 300)).toBe(false);
    if (!mm.ok) expect(mm.diagnostics[0]).toMatchObject({ code: "sheet-meta-field-invalid", path: "/metamodel" });
    const lang = importSheetRowsToDiagram([HEAD, MARK_ROW(`${MARK}\nlanguage: [en]`), sheet("entity", "entity:a", "type: node\nattributes:\n  name: A")], resolverOf(resolved()));
    expect(lang.ok, JSON.stringify(lang).slice(0, 300)).toBe(false);
    if (!lang.ok) expect(lang.diagnostics[0]).toMatchObject({ code: "sheet-meta-field-invalid", path: "/language" });
  });
  it("M-9: invalid and digest-drifted primary refusals preserve the resolved status (and gap report)", () => {
    const invalid = importSheetRowsToDiagram([HEAD, MARK_ROW(), sheet("entity", "entity:a", "type: node\nattributes:\n  name: A")], resolverOf(resolved({ projection: null, nativeStatus: "invalid" })));
    expect(invalid.ok).toBe(false);
    if (!invalid.ok) {
      expect(invalid.diagnostics[0]).toMatchObject({ code: "sheet-metamodel-invalid" });
      expect(invalid.metamodelStatus).toBe("invalid");
    }
    const drift = resolved({ contentDigest: HEX_B, nativeStatus: "native", pin: pinOf("mini", "1.0.0", "mini@1", HEX_A) });
    const drifted = importSheetRowsToDiagram([HEAD, MARK_ROW(`${MARK}\ncontentDigest: ${HEX_A}`), sheet("entity", "entity:a", "type: node\nattributes:\n  name: A")], resolverOf(drift));
    expect(drifted.ok).toBe(false);
    if (!drifted.ok) {
      expect(drifted.diagnostics[0]).toMatchObject({ code: "sheet-metamodel-digest-mismatch", path: "/contentDigest" });
      expect(drifted.metamodelStatus).toBe("modified");
      expect(drifted.gapReport?.format).toBe("engram.metamodel-gap-report/1");
    }
  });
  it("M-10: checks `viewId` and `id` independently on the view header", () => {
    const res = importSheetRowsToDiagram([HEAD, MARK_ROW(), sheet("entity", "entity:a", "type: node\nattributes:\n  name: A"), sheet("view", "view:main", viewValue(PART_VIEW) + "\nviewId: main\nid: other")], resolverOf(resolved()));
    expect(res.ok, JSON.stringify(res).slice(0, 300)).toBe(false);
    if (!res.ok) expect(res.diagnostics[0]).toMatchObject({ code: "sheet-invalid-key", subjectRef: "other" });
  });
  it("M-11: a duplicate unsplit extension index refuses `sheet-invalid-key` with subjectRef `extension`", () => {
    const ext = `namespace: n\nschemaVersion: "1"\nscope: {kind: document}\nvalidation: validated\ncontentHash: ${HEX_A}`;
    const res = importSheetRowsToDiagram([HEAD, MARK_ROW(), sheet("meta", "extension:0000", ext), sheet("meta", "extension:0000", ext)], resolverOf(resolved()));
    expect(res.ok, JSON.stringify(res).slice(0, 300)).toBe(false);
    if (!res.ok) expect(res.diagnostics[0]).toMatchObject({ code: "sheet-invalid-key", subjectRef: "extension" });
  });
  it("M-12: a bucket remainder of `__proto__` is stored as an own map key", () => {
    const res = importSheetRowsToDiagram([HEAD, MARK_ROW(), sheet("meta", "resource:__proto__", `uri: u\nmediaType: m\ncontentHash: ${HEX_A}`)], resolverOf(resolved()));
    expect(res.ok, JSON.stringify(res).slice(0, 400)).toBe(true);
    if (res.ok) {
      expect(Object.hasOwn(res.bundle.document.resources, "__proto__")).toBe(true);
      expect((res.bundle.document.resources as Record<string, { id: string }>)["__proto__"]!.id).toBe("__proto__");
    }
    const def = importSheetRowsToDiagram([HEAD, MARK_ROW(), sheet("meta", "typedef:__proto__", "profile: mini@1\nbaseType: node\nattributes:\n  - name: name\n    kind: text\n    required: true")], resolverOf(resolved()));
    expect(def.ok, JSON.stringify(def).slice(0, 400)).toBe(true);
    if (def.ok) expect(Object.hasOwn(def.bundle.document.typeDefinitions, "__proto__")).toBe(true);
  });
  it.each([-1, NaN, Infinity, -Infinity, 1.5])("refuses an invalid maxRows of %s before decoding rows", maxRows => {
    const result = importSheetRowsToDiagram([HEAD, MARK_ROW()], resolverOf(resolved()), { maxRows });
    expect(result).toMatchObject({ ok: false, bundle: null, diagnostics: [{ code: "sheet-cell-limit-exceeded", row: 1 }] });
  });
  it("accepts exactly maxRows data rows without counting the header", () => {
    expect(importSheetRowsToDiagram([HEAD, MARK_ROW()], resolverOf(resolved()), { maxRows: 1 }).ok).toBe(true);
  });
  it("M-13: `options.maxParts: NaN` never defeats the frozen parts ceiling", () => {
    const parts = Array.from({ length: 1001 }, (_, i) => sheet("entity", "entity:a", i === 0 ? "type: node\nattributes:\n  name: |-\n    l1" : `    l${i + 1}`, String(i + 1)));
    const res = importSheetRowsToDiagram([HEAD, MARK_ROW(), ...parts], resolverOf(resolved()), { maxParts: NaN });
    expect(res.ok, JSON.stringify(res).slice(0, 300)).toBe(false);
    if (!res.ok) expect(codes(res.diagnostics)).toContain("sheet-cell-limit-exceeded");
  });
  it("B-7: refuses prohibited numeric spellings (`0x10`, `0o7`, `.inf`, `-.inf`, `.nan`) as codec errors", () => {
    for (const sp of ["0x10", "0o7", ".inf", "-.inf", ".nan"]) {
      const res = importSheetRowsToDiagram([HEAD, MARK_ROW(), sheet("entity", "entity:a", `type: node\nattributes:\n  name: A\n  weight: ${sp}`)], resolverOf(resolved()));
      expect(res.ok, sp).toBe(false);
      if (!res.ok) {
        expect(res.diagnostics[0]).toMatchObject({ code: "sheet-attribute-codec-error" });
        expect(res.diagnostics[0]!.message).toContain(`forbidden numeric spelling ${sp}`);
      }
    }
  });
});

describe("S7a round-4 B-17..B-21 + MINOR — header-addressed grouping, header width, promoted claims, lifecycle, verdict", () => {
  const REORD = ["key", "value", "type", "part"];
  const reord = (type: string, key: string, value: string, part = ""): string[] => [key, value, type, part];
  const ENTITY = sheet("entity", "entity:a", "type: node\nattributes:\n  name: A");
  it("B-17: groups by the normalized header, not by cell position (reordered headers, non-adjacent parts, shared key)", () => {
    // Two parts of one record carry different YAML fragments, `part = 2` sits above `part = 1` and a
    // second record separates them: a positional id reads `(key, value)` and splits the record in two.
    const split = importSheetRowsToDiagram([REORD, reord("meta", "engram.diagram", MARK), reord("entity", "entity:a", SPLIT_2, "2"),
      reord("entity", "entity:b", "type: store\nattributes:\n  name: B"), reord("entity", "entity:a", SPLIT_1, "1")], resolverOf(resolved()));
    expect(split.ok, JSON.stringify(split).slice(0, 800)).toBe(true);
    if (split.ok) {
      expect(Object.keys(split.bundle.document.entities)).toEqual(["entity:a", "entity:b"]);
      expect(split.bundle.document.entities["entity:a"]!.attributes["name"]).toEqual({ kind: "text", value: WORKED_LONG });
    }
    // Two row types sharing one key stay two groups.
    const shared = importSheetRowsToDiagram([REORD, reord("meta", "engram.diagram", MARK), reord("entity", "gw", "type: node\nattributes:\n  name: A"),
      reord("relation", "gw", "type: link\nsource: gw\ntarget: gw")], resolverOf(resolved()));
    expect(shared.ok, JSON.stringify(shared).slice(0, 800)).toBe(true);
    if (shared.ok) {
      expect(Object.keys(shared.bundle.document.entities)).toEqual(["gw"]);
      expect(Object.keys(shared.bundle.document.relations)).toEqual(["gw"]);
    }
    // The host adapter classifies its cells by normalized header too: `part` sits 5th here.
    const host = stringifyHostRows([["entity", "entity:a", "type: node", "note", 0]], { columns: ["type", "key", "value", "note", "part"] });
    expect(host.ok, JSON.stringify(host)).toBe(false);
    if (!host.ok) expect(codes(host.diagnostics)).toEqual(["sheet-part-sequence-invalid"]);
  });
  it("B-18: refuses a nonempty cell beyond the normalized header width (empty padding stays legal)", () => {
    const stray = importSheetRowsToDiagram([[...HEAD, ""], sheet("meta", "engram.diagram", MARK, "", [""]),
      sheet("entity", "entity:a", "type: node\nattributes:\n  name: A", "", ["oops"])], resolverOf(resolved()));
    expect(stray.ok, JSON.stringify(stray).slice(0, 400)).toBe(false);
    if (!stray.ok) expect(stray.diagnostics[0]).toMatchObject({ code: "sheet-column-value-conflict", row: 3 });
    const padded = importSheetRowsToDiagram([[...HEAD, ""], sheet("meta", "engram.diagram", MARK, "", [""]),
      sheet("entity", "entity:a", "type: node\nattributes:\n  name: A", "", [""])], resolverOf(resolved()));
    expect(padded.ok, JSON.stringify(padded).slice(0, 400)).toBe(true);
    const host = stringifyHostRows([["entity", "entity:a", "type: node", "", "stray"]], { columns: HEAD });
    expect(host.ok, JSON.stringify(host)).toBe(false);
    if (!host.ok) expect(codes(host.diagnostics)).toEqual(["sheet-column-value-conflict"]);
  });
  it("B-19: two promoted headers claiming one pointer never overwrite each other", () => {
    const cols: SheetColumn[] = [
      { header: "name_a", appliesTo: ["entity"], yamlPath: "/attributes/name", mode: "promoted" },
      { header: "name_b", appliesTo: ["entity"], yamlPath: "/attributes/name", mode: "promoted" },
    ];
    const head = [...HEAD, "name_a", "name_b"];
    const markRow = sheet("meta", "engram.diagram", MARK, "", ["", ""]);
    const differing = importSheetRowsToDiagram([head, markRow, sheet("entity", "entity:a", "type: node\nattributes: {}", "", ["A", "B"])], resolverOf(resolved({ sheetColumns: cols })));
    expect(differing.ok, JSON.stringify(differing).slice(0, 400)).toBe(false);
    if (!differing.ok) expect(codes(differing.diagnostics)).toContain("sheet-column-value-conflict");
    const agreeing = importSheetRowsToDiagram([head, markRow, sheet("entity", "entity:a", "type: node\nattributes: {}", "", ["A", "A"])], resolverOf(resolved({ sheetColumns: cols })));
    expect(agreeing.ok, JSON.stringify(agreeing).slice(0, 400)).toBe(true);
    if (agreeing.ok) expect(agreeing.bundle.document.entities["entity:a"]!.attributes["name"]).toEqual({ kind: "text", value: "A" });
  });
  // B-20 (conductor ruling 10/12): `native-superseded` is a FOUND native pin whose digest still matches, so
  // only the lifecycle differs — `refuse-non-native` accepts it. Digest drift stays `modified`, which the two
  // strict policies refuse and `allow` imports.
  it("B-20: a matching-digest deprecated and superseded pin import under every policy, a modified pin only under `allow`", () => {
    const POLICIES = ["allow", "refuse-modified", "refuse-non-native"] as const;
    const preserved = (["deprecated", "superseded"] as const).flatMap((lifecycle) => POLICIES.map((metamodelPolicy) => ({
      label: `${lifecycle}/${metamodelPolicy}`, metamodelPolicy, digest: HEX_A, status: "native-superseded" as const, ok: true,
      row: resolved({ pin: { ...pinOf(), lifecycle } }),
    })));
    const drifted = POLICIES.map((metamodelPolicy) => ({
      label: `modified/${metamodelPolicy}`, metamodelPolicy, digest: HEX_B, status: "modified" as const, ok: metamodelPolicy === "allow",
      row: resolved({ contentDigest: HEX_B, pin: pinOf("mini", "1.0.0", "mini@1", HEX_A) }),
    }));
    for (const c of [...preserved, ...drifted]) {
      const res = importSheetRowsToDiagram([HEAD, MARK_ROW(`${MARK}\ncontentDigest: ${c.digest}`), ENTITY], resolverOf(c.row), { metamodelPolicy: c.metamodelPolicy });
      expect(res.ok, c.label).toBe(c.ok);
      expect(res.metamodelStatus, c.label).toBe(c.status);
      if (!res.ok) expect(res.diagnostics[0], c.label).toMatchObject({ code: "sheet-metamodel-digest-mismatch", path: "/metamodel", subjectRef: "mini|1.0.0" });
    }
  });
  it("B-21: a secondary-resolution refusal keeps the primary verdict (modified + gapReport)", () => {
    const drift = resolved({ contentDigest: HEX_B, pin: pinOf("mini", "1.0.0", "mini@1", HEX_A) });
    const marker = `${MARK.replace("profileRefs: [mini@1]", "profileRefs: [mini@1, other@1]")}\ncontentDigest: ${HEX_B}`;
    const res = importSheetRowsToDiagram([HEAD, MARK_ROW(marker), ENTITY], resolverOf(drift), { metamodelPolicy: "allow" });
    expect(res.ok, JSON.stringify(res).slice(0, 400)).toBe(false);
    if (!res.ok) {
      expect(codes(res.diagnostics)).toEqual(["sheet-metamodel-unresolved"]);
      expect(res.metamodelStatus).toBe("modified");
      expect(res.gapReport?.format).toBe("engram.metamodel-gap-report/1");
    }
  });
  it("MINOR: the reconstructed row reports the physical row that supplies part 1", () => {
    const seen: ValuePolicyContext[] = [];
    const res = importSheetRowsToDiagram([HEAD, MARK_ROW(), sheet("entity", "entity:a", SPLIT_2, "2"), sheet("entity", "entity:a", SPLIT_1, "1")],
      resolverOf(resolved()), { valuePolicyHook: (ctx) => { seen.push(ctx); return []; } });
    expect(res.ok, JSON.stringify(res).slice(0, 400)).toBe(true);
    expect(seen.find((c) => c.path === "" && c.key === "entity:a")).toMatchObject({ row: 4 });
  });
});
