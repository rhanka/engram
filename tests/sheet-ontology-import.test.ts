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
const PART_VIEW = "  diagram:\n    categoryTokens: []\n    contractPin:\n      contentDigest: " + HEX_B + "\n      id: diagram-presentation\n      version: \"1\"\n    entities: {}\n    legends: {}";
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
  // A hand-written markup view cannot satisfy §3.3 key order, so the export normalizes it first.
  const markup = exportDiagramToSheetRows(bundle as never, resolverOf(primary));
  expect(markup.ok, JSON.stringify(markup).slice(0, 300)).toBe(true);
  const back = markup.ok ? importSheetRowsToDiagram(markup.rows, resolverOf(primary)) : null;
  expect(back !== null && back.ok, JSON.stringify(back).slice(0, 6000)).toBe(true);
  const exported = exportDiagramToSheetRows(back !== null && back.ok ? back.bundle : ({ document: document_(), view: viewOf() } as never), resolverOf(primary));
  expect(exported.ok, JSON.stringify(exported).slice(0, 300)).toBe(true);
  return exported.ok ? exported.rows.map((r) => [...r]) : [];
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
    const res = run([sheet("entity", "entity:a", SPLIT_1, "1"), sheet("entity", "entity:b", "type: store\nattributes:\n  name: B"), sheet("entity", "entity:a", SPLIT_2, "2")]);
    expect(res.ok, JSON.stringify(res).slice(0, 400)).toBe(true);
    expect(Object.keys(res.bundle.document.entities), "B=" + JSON.stringify(res.bundle.document.entities)).toEqual(["entity:a", "entity:b"]);
    expect(Object.keys(res.bundle.document.entities)).toEqual(["entity:a", "entity:b"]);
    expect(res.bundle.document.entities["entity:a"]!.attributes["name"]).toEqual({ kind: "text", value: WORKED_LONG });
  });
  it("refuses duplicate, gapped and mixed blank/numbered parts, and a second view row", () => {
    const cases: readonly (readonly string[][])[] = [
      [sheet("entity", "entity:a", "type: node", "1"), sheet("entity", "entity:a", "attributes: {}", "1")],
      [sheet("entity", "entity:a", "type: node", "1"), sheet("entity", "entity:a", "attributes: {}", "3")],
      [sheet("entity", "entity:a", "type: node", "1"), sheet("entity", "entity:a", "attributes: {}")],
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
  it("refuses a duplicate view row, an inner id that differs from the map key, and a summary row without its own id", () => {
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
    const row = resolved({ nativeStatus: "native", pin: pinOf() });
    return { ...resolverOf(row), resolveByProfileId: () => [row] };
  };
  it("accepts a native row, refuses `invalid` with #20 and leaves gapReport absent when nothing is refused", () => {
    const res = importSheetRowsToDiagram([HEAD, markWith(HEX_A), ENTITY], native());
    expect(res.ok, JSON.stringify(res).slice(0, 400)).toBe(true);
    if (res.ok) {
      expect(res.metamodelStatus).toBe("native");
      expect(res.gapReport).toBeUndefined();
      expect(res.validated).toBe(false);
      expect(res.diagnostics).toEqual([]);
    }
    const invalid = importSheetRowsToDiagram([HEAD, markWith(HEX_A), ENTITY], resolverOf(resolved({ projection: null, nativeStatus: "invalid" })));
    expect(invalid.ok).toBe(false);
    if (!invalid.ok) expect(invalid.diagnostics[0]).toMatchObject({ code: "sheet-metamodel-invalid", path: "/metamodel" });
  });
  // SPEC §3.1 + `[DECISION D-16]`: a `modified` official row refuses under the default policy
  // with `sheet-metamodel-digest-mismatch`, and the refusal still carries `metamodelStatus` +
  // `gapReport` so the mapping UI needs no second pass.
  it("refuses `modified` by default, attaching status and gapReport, and imports it under `allow`", () => {
    const drift = resolved({ contentDigest: HEX_B, nativeStatus: "modified", pin: { ...pinOf(), contentDigest: HEX_B } });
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
    const inline = importSheetRowsToDiagram([HEAD, MARK_ROW(), sheet("view", "view:main", viewValue(PART_VIEW.replace("entities: {}\n", "entities:\n      a:\n        form: card\n        text:\n          title: A\n")))], resolverOf(resolved()));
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
});
