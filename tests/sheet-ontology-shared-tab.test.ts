import { describe, expect, it } from "vitest";
import type { NativeAttributeSchema, NativeSemanticDocument, NativeViewDocument } from "../src/ontology-guardian/diagram-native-types.js";
import type { DiagramProfileProjection } from "../src/ontology-guardian/digests.js";
import { exportDiagramToSheetRows } from "../src/sheet-ontology/diagram-export.js";
import { importSheetRowsToDiagram } from "../src/sheet-ontology/diagram-import.js";
import { NATIVE_DIAGRAM_PROFILE_PINS } from "../src/sheet-ontology/metamodel-pins.js";
import { flattenSharedSemanticTab, importSharedSemanticTab } from "../src/sheet-ontology/shared-semantics.js";
import { canonicalJsonBytes, joinCellParts } from "../src/sheet-ontology/yaml-cell.js";
import type { DiagramTabMeta, MetamodelResolver, NativeProfilePin, PortableDiagramBundle, ResolvedMetamodel, SheetTab } from "../src/sheet-ontology/types.js";

// S7c shared semantic tab, SPEC_EVOL r3.2.1 §1.7 (`semanticSourceTab`, D-17): workbook-context
// merge of source semantic rows with the dependent view/constraint rows, no-chain and
// `documentId` guards, local-semantic-row refusal, and the `selfContained` flatten export.
// Tabs are minted by the merged S6 export, so every cell the resolver reads is codec bytes.

const HEX_A = "aa".repeat(32);
const HEX_B = "bb".repeat(32);
const CONTRACT_PIN = { id: "diagram-presentation", version: "1", contentDigest: HEX_B } as const;
const TEXT: NativeAttributeSchema = { name: "name", kind: "text", required: true, maxLength: 200 };
const CAMERA = { x: 0, y: 0, zoom: 1 };
const META: DiagramTabMeta = { format: "engram.sheet-diagram/1", documentId: "document:demo", revision: 1,
  schemaVersion: { major: 1, minor: 1 }, metamodel: "mini", ref: "1.0.0" };

function projectionOf(over: Partial<DiagramProfileProjection> = {}): DiagramProfileProjection {
  return { profile: "mini@1", completeness: "complete",
    entityTypes: [{ id: "node", label: "Node", attributes: [TEXT] }, { id: "store", label: "Store", attributes: [TEXT] }],
    portTypes: [], relationTypes: [{ id: "link", label: "Link", direction: "directed",
      roles: [{ role: "source", cardinality: { min: 1, max: 1 }, targets: ["entity"] },
        { role: "target", cardinality: { min: 1, max: 1 }, targets: ["entity"] }],
      attributes: [{ name: "mode", kind: "enum", values: ["read", "write"] }] }],
    constraints: [], limits: {}, ...over } as DiagramProfileProjection;
}
function pinOf(): NativeProfilePin {
  return { metamodel: "mini", ref: "1.0.0", profileId: "mini@1", lifecycle: "draft", contentDigest: HEX_A,
    artifactDigest: HEX_B, engramPackageVersion: "0.0.0-test" };
}
function resolved(over: Partial<ResolvedMetamodel> = {}): ResolvedMetamodel {
  return { metamodel: "mini", ref: "1.0.0", profileId: "mini@1", contentDigest: HEX_A, projection: projectionOf(),
    sheetColumns: [], mapping: [], baseRef: null, nativeStatus: "native", pin: pinOf(), ...over };
}
const R: MetamodelResolver = { resolve: (m, r) => (m === "mini" && r === "1.0.0" ? resolved() : null),
  resolveByProfileId: (id) => (id === "mini@1" ? [resolved()] : []), listPins: () => NATIVE_DIAGRAM_PROFILE_PINS };

function documentOf(over: Partial<NativeSemanticDocument> = {}): NativeSemanticDocument {
  return { documentId: "document:demo", schemaVersion: { major: 1, minor: 1 }, revision: 1, profileRefs: ["mini@1"],
    typeDefinitions: {}, entities: {
      "entity:a": { id: "entity:a", profile: "mini@1", type: "node", attributes: { name: { kind: "text", value: "A" } } },
      "entity:b": { id: "entity:b", profile: "mini@1", type: "store", attributes: { name: { kind: "text", value: "B" } } },
    }, relations: { "relation:r1": { id: "relation:r1", profile: "mini@1", type: "link",
      endpoints: [{ role: "source", target: "entity:a" }, { role: "target", target: "entity:b" }],
      attributes: { mode: { kind: "enum", value: "write" } } } },
    ports: {}, resources: {}, extensions: [], ...over } as NativeSemanticDocument;
}
function viewOf(viewId = "main"): NativeViewDocument {
  return { viewId, semanticDocumentId: "document:demo", revision: 1,
    entityOccurrences: {
      a: { id: "a", entity: "entity:a", geometry: { x: 0, y: 0, width: 10, height: 10 } },
      b: { id: "b", entity: "entity:b", geometry: { x: 20, y: 0, width: 10, height: 10 } },
    }, relationOccurrences: {}, portOccurrences: {}, groups: {}, filters: [],
    presentation: { camera: CAMERA, diagram: { contractPin: CONTRACT_PIN, legends: {}, categoryTokens: [],
      entities: { a: { form: "card", text: { title: "A" } } } } } } as NativeViewDocument;
}
function mint(name: string, bundle: PortableDiagramBundle): SheetTab {
  const rows = exportDiagramToSheetRows(bundle, R);
  expect(rows.ok, JSON.stringify(rows).slice(0, 600)).toBe(true);
  return { name, rows: rows.ok ? rows.rows : [] };
}
/** The fx-09 shape in miniature: one source tab, one linked dependent carrying its own view. */
function workbookOf(): { readonly source: SheetTab; readonly linked: SheetTab; readonly dependent: PortableDiagramBundle } {
  const document = documentOf();
  const source = mint("Source", { document, view: viewOf("source-view") });
  const dependent: PortableDiagramBundle = { document, view: viewOf("main"), layoutHints: { a: 1 },
    meta: { ...META, semanticSourceTab: "Source" } };
  return { source, linked: mint("View", dependent), dependent };
}
const canonicalOf = (b: PortableDiagramBundle): string => canonicalJsonBytes({
  document: b.document,
  ...(b.view === undefined ? {} : { view: b.view }),
  ...(b.viewSchemaVersion === undefined ? {} : { viewSchemaVersion: b.viewSchemaVersion }),
  ...(b.layoutHints === undefined ? {} : { layoutHints: b.layoutHints }),
  ...(b.folds === undefined ? {} : { folds: b.folds }) });
const markerCell = (t: SheetTab): string => t.rows.find((r) => r[1] === "engram.diagram")?.[2] ?? "";
const withMarker = (t: SheetTab, cell: string): SheetTab => ({ name: t.name,
  rows: t.rows.map((r) => (r[1] === "engram.diagram" ? [r[0]!, r[1]!, cell] : [...r])) });
function splitMarker(text: string): readonly [string, string] {
  const lines = text.split("\n");
  const cut = Math.ceil(lines.length / 2);
  const first = lines.slice(0, cut).join("\n");
  const second = lines.slice(cut).join("\n");
  expect(joinCellParts([first, second])).toBe(text);
  return [first, second];
}
function duplicatedMarkerTab(t: SheetTab, withPart: boolean): SheetTab {
  const fragments = splitMarker(markerCell(t));
  const head = withPart ? [...t.rows[0]!, "part"] : [...t.rows[0]!];
  const pad = (r: readonly string[]): string[] => (withPart ? [...r, ""] : [...r]);
  const markerRow = (value: string): string[] => pad(["meta", "engram.diagram", value]);
  const rows = [head, markerRow(fragments[0]!), markerRow(fragments[1]!), ...t.rows.slice(2).map(pad)];
  return { name: t.name, rows };
}
function widenedTab(t: SheetTab, header: string, fill: (r: readonly string[]) => string): SheetTab {
  const rows = t.rows.map((r, i) => (i === 0 ? [...r, header] : [...r, fill(r)]));
  return { name: t.name, rows };
}
function renamedHeader(t: SheetTab, at: number, header: string): SheetTab {
  const rows = t.rows.map((r, i) => (i === 0 ? r.map((c, j) => (j === at ? header : c)) : [...r]));
  return { name: t.name, rows };
}
const STATUS_COLUMN = { header: "status", appliesTo: ["entity"], yamlPath: "/attributes/name", mode: "derived" } as const;
const R_STATUS: MetamodelResolver = {
  resolve: (m, r) => (m === "mini" && r === "1.0.0" ? resolved({ sheetColumns: [STATUS_COLUMN] }) : null),
  resolveByProfileId: (id) => (id === "mini@1" ? [resolved({ sheetColumns: [STATUS_COLUMN] })] : []),
  listPins: () => NATIVE_DIAGRAM_PROFILE_PINS,
};

describe("S7c §1.7 importSharedSemanticTab — workbook-context merge (fx-09)", () => {
  it("merges source semantics with the dependent view/constraint rows into one bundle", () => {
    const { source, linked } = workbookOf();
    expect(linked.rows.slice(1).map((r) => `${r[0]}|${r[1]}`)).not.toContain("entity|entity:a");
    const res = importSharedSemanticTab(linked, [source, linked], R);
    expect(res.ok, JSON.stringify(res).slice(0, 600)).toBe(true);
    if (!res.ok) return;
    expect(res.bundle.document).toEqual(documentOf());
    expect(res.bundle.view?.viewId).toBe("main"); // the source tab's own view is ignored (§1.7)
    expect(res.bundle.layoutHints).toEqual({ a: 1 });
    expect(res.meta.semanticSourceTab).toBe("Source");
    expect(res.bundle.meta?.semanticSourceTab).toBe("Source");
  });
  it("linked ≡ flattened: canonical bytes and flattened rows match the self-contained form", () => {
    const { source, linked, dependent } = workbookOf();
    const tabs = [source, linked];
    const viaLink = importSharedSemanticTab(linked, tabs, R);
    expect(viaLink.ok, JSON.stringify(viaLink).slice(0, 600)).toBe(true);
    const flat = flattenSharedSemanticTab(linked, tabs, R);
    expect(flat.ok, JSON.stringify(flat).slice(0, 600)).toBe(true);
    if (!viaLink.ok || !flat.ok) return;
    expect(flat.rows.slice(1).map((r) => `${r[0]}|${r[1]}`)).toEqual(["meta|engram.diagram", "entity|entity:a",
      "entity|entity:b", "relation|relation:r1", "constraint|layout.hints", "view|view:main", "view|occ:a", "view|occ:b"]);
    expect(flat.rows[1]![2]).not.toContain("semanticSourceTab");
    const viaFlat = importSheetRowsToDiagram(flat.rows, R);
    expect(viaFlat.ok, JSON.stringify(viaFlat).slice(0, 600)).toBe(true);
    if (!viaFlat.ok) return;
    expect(canonicalOf(viaLink.bundle)).toBe(canonicalOf(viaFlat.bundle));
    const direct = exportDiagramToSheetRows(dependent, R, { selfContained: true });
    expect(direct.ok).toBe(true);
    if (direct.ok) expect(flat.rows).toEqual(direct.rows);
  });
  it("resolves all 15 linked views of one source to the same flattened canonical bytes (fx-09)", () => {
    const document = documentOf();
    const source = mint("Source", { document, view: viewOf("source-view") });
    for (let i = 0; i < 15; i += 1) {
      const dependent: PortableDiagramBundle = { document, view: viewOf(`v${i}`), meta: { ...META, semanticSourceTab: "Source" } };
      const linked = mint(`View ${i}`, dependent);
      const tabs = [source, linked];
      const res = importSharedSemanticTab(linked, tabs, R);
      const flat = flattenSharedSemanticTab(linked, tabs, R);
      expect(res.ok, `view v${i}`).toBe(true);
      expect(flat.ok, `view v${i}`).toBe(true);
      if (!res.ok || !flat.ok) continue;
      const viaFlat = importSheetRowsToDiagram(flat.rows, R);
      expect(viaFlat.ok, `view v${i}`).toBe(true);
      if (viaFlat.ok) expect(canonicalOf(res.bundle)).toBe(canonicalOf(viaFlat.bundle));
      expect(res.bundle.view?.viewId).toBe(`v${i}`);
    }
  });
  it("passes a self-contained tab through the merged S7a pipeline unchanged", () => {
    const { source } = workbookOf();
    const res = importSharedSemanticTab(source, [], R);
    expect(res.ok, JSON.stringify(res).slice(0, 600)).toBe(true);
    if (res.ok) expect(res.bundle.view?.viewId).toBe("source-view");
  });
  it("runs the merged dangling checks: a relation endpoint into nowhere still refuses", () => {
    const { source, linked } = workbookOf();
    const broken: SheetTab = { name: source.name, rows: source.rows.map((r) =>
      r[1] === "relation:r1" ? [r[0]!, r[1]!, (r[2] ?? "").replace("source: entity:a", "source: entity:missing")] : [...r]) };
    const res = importSharedSemanticTab(linked, [broken, linked], R);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.diagnostics).toContainEqual(expect.objectContaining({
      code: "sheet-attribute-codec-error", path: "/relations/relation:r1/source" }));
  });
  it("reports a merged error from the source rows on the source physical tab and row", () => {
    const { source, linked } = workbookOf();
    const ent = source.rows.find((r) => r[1] === "entity:a")!;
    const broken: SheetTab = { name: source.name, rows: [...source.rows.map((r) => [...r]), [...ent]] };
    const res = importSharedSemanticTab(linked, [broken, linked], R);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.diagnostics).toContainEqual(expect.objectContaining({
      code: "sheet-duplicate-key", tab: "Source", row: broken.rows.length }));
  });
  it("reports a merged error from the dependent rows on its own physical tab and row", () => {
    const { source, linked } = workbookOf();
    const occ = linked.rows.find((r) => r[1] === "occ:a")!;
    const dupOwn: SheetTab = { name: linked.name, rows: [...linked.rows.map((r) => [...r]), [...occ]] };
    const res = importSharedSemanticTab(dupOwn, [source, dupOwn], R);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.diagnostics).toContainEqual(expect.objectContaining({
      code: "sheet-duplicate-key", tab: "View", row: dupOwn.rows.length }));
  });
});

describe("S7c §1.7 guards — unknown, non-diagram, chained and mismatched links", () => {
  const dangling = (res: ReturnType<typeof importSharedSemanticTab>, subjectRef: string): void => {
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.diagnostics[0]).toMatchObject({ code: "sheet-dangling-reference",
      subjectRef, path: "/semanticSourceTab", tab: "View", row: 2, column: 2 });
  };
  it("refuses without workbook context and with an empty tab list", () => {
    const { linked } = workbookOf();
    dangling(importSharedSemanticTab(linked, undefined, R), "Source");
    dangling(importSharedSemanticTab(linked, [], R), "Source");
  });
  it("refuses an unknown source tab name", () => {
    const { source, linked } = workbookOf();
    const renamed = withMarker(linked, markerCell(linked).replace("semanticSourceTab: Source", "semanticSourceTab: Nope"));
    dangling(importSharedSemanticTab(renamed, [source, renamed], R), "Nope");
  });
  it("refuses a target that is not a diagram tab", () => {
    const { linked } = workbookOf();
    const business: SheetTab = { name: "Source", rows: [["account", "amount"], ["a", "1"]] };
    dangling(importSharedSemanticTab(linked, [business, linked], R), "Source");
  });
  it("refuses a chained link whose source itself carries semanticSourceTab", () => {
    const { linked } = workbookOf();
    const document = documentOf();
    const root = mint("Root", { document, view: viewOf("root-view") });
    const mid = mint("Source", { document, view: viewOf("mid"),
      meta: { ...META, semanticSourceTab: "Root" } });
    dangling(importSharedSemanticTab(linked, [root, mid, linked], R), "Source");
  });
  it("resolves tabs passed via options.tabs when positional tabs is undefined", () => {
    const { source, linked } = workbookOf();
    const res = importSharedSemanticTab(linked, undefined, R, { tabs: [source, linked] });
    expect(res.ok, JSON.stringify(res).slice(0, 600)).toBe(true);
    const flat = flattenSharedSemanticTab(linked, undefined, R, { importOptions: { tabs: [source, linked] } });
    expect(flat.ok, JSON.stringify(flat).slice(0, 600)).toBe(true);
  });
  it("refuses a documentId mismatch between dependent and source markers", () => {
    const { linked } = workbookOf();
    const other = mint("Source", { document: documentOf({ documentId: "document:other" }) });
    dangling(importSharedSemanticTab(linked, [other, linked], R), "Source");
  });
  it("refuses a metamodel/ref mismatch between dependent and source markers", () => {
    const { source, linked } = workbookOf();
    const drifted = withMarker(source, markerCell(source).replace("ref: 1.0.0", "ref: 2.0.0"));
    dangling(importSharedSemanticTab(linked, [drifted, linked], R), "Source");
  });
  it("refuses local semantic rows carried alongside the link (sheet-duplicate-key)", () => {
    const { source, linked } = workbookOf();
    const local: SheetTab = { name: linked.name, rows: [...linked.rows.map((r) => [...r]),
      ["entity", "entity:local-only", "type: node\nattributes:\n  name: L"]] };
    const res = importSharedSemanticTab(local, [source, local], R);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.diagnostics).toContainEqual(expect.objectContaining({
      code: "sheet-duplicate-key", subjectRef: "entity:local-only" }));
  });
  it("refuses a source tab whose marker format is not engram.sheet-diagram/1", () => {
    const { source, linked } = workbookOf();
    const bogus = withMarker(source, markerCell(source).replace("engram.sheet-diagram/1", "bogus/99"));
    dangling(importSharedSemanticTab(linked, [bogus, linked], R), "Source");
  });
  it("refuses a source marker carrying an unknown field (closed §1.2 marker)", () => {
    const { source, linked } = workbookOf();
    const bogus = withMarker(source, `${markerCell(source)}\nunknownField: x`);
    const res = importSharedSemanticTab(linked, [bogus, linked], R);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.diagnostics).toContainEqual(expect.objectContaining({
      code: "sheet-meta-field-invalid", path: "/unknownField", tab: "Source", row: 2 }));
  });
  it("refuses a source marker with a malformed known field via the S7a marker validator", () => {
    const { source, linked } = workbookOf();
    const bogus = withMarker(source, markerCell(source).replace("revision: 1", "revision: one"));
    const res = importSharedSemanticTab(linked, [bogus, linked], R);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.diagnostics).toContainEqual(expect.objectContaining({
      code: "sheet-meta-field-invalid", path: "/revision", tab: "Source", row: 2 }));
  });
  it("refuses when both markers lack documentId, metamodel and ref pins", () => {
    const { source, linked } = workbookOf();
    const stripPins = (cell: string): string => cell.split("\n")
      .filter((l) => !/^(documentId|metamodel|ref):/.test(l)).join("\n");
    const bareSource = withMarker(source, stripPins(markerCell(source)));
    const bareLinked = withMarker(linked, stripPins(markerCell(linked)));
    dangling(importSharedSemanticTab(bareLinked, [bareSource, bareLinked], R), "Source");
  });
  it("refuses a blank semanticSourceTab even when a blank-named tab exists", () => {
    const { source, linked } = workbookOf();
    const blankLinked = withMarker(linked, markerCell(linked)
      .replace("semanticSourceTab: Source", 'semanticSourceTab: ""'));
    const blankSource: SheetTab = { name: "", rows: source.rows.map((r) => [...r]) };
    dangling(importSharedSemanticTab(blankLinked, [blankSource, blankLinked], R), "");
  });
  it("refuses a source tab with duplicate unnumbered marker rows (no part column)", () => {
    const { source, linked } = workbookOf();
    const dup = duplicatedMarkerTab(source, false);
    dangling(importSharedSemanticTab(linked, [dup, linked], R), "Source");
  });
  it("refuses a source tab with duplicate unnumbered marker rows (blank part column)", () => {
    const { source, linked } = workbookOf();
    const dup = duplicatedMarkerTab(source, true);
    dangling(importSharedSemanticTab(linked, [dup, linked], R), "Source");
  });
  it("refuses a dependent tab with duplicate unnumbered marker rows (no part column)", () => {
    const { source, linked } = workbookOf();
    const dup = duplicatedMarkerTab(linked, false);
    const res = importSharedSemanticTab(dup, [source, dup], R);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.diagnostics).toContainEqual(expect.objectContaining({ code: "sheet-marker-misplaced" }));
      expect(res.diagnostics.map((d) => d.code)).not.toContain("sheet-yaml-syntax");
    }
  });
  it("refuses a dependent tab with duplicate unnumbered marker rows (blank part column)", () => {
    const { source, linked } = workbookOf();
    const dup = duplicatedMarkerTab(linked, true);
    const res = importSharedSemanticTab(dup, [source, dup], R);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.diagnostics).toContainEqual(expect.objectContaining({ code: "sheet-marker-misplaced" }));
      expect(res.diagnostics.map((d) => d.code)).not.toContain("sheet-yaml-syntax");
    }
  });
});

describe("S7c §1.7 header casing — conflicting spellings refuse, source-only labels survive", () => {
  it("refuses conflicting spellings of a shared core header (source Value vs dependent value)", () => {
    const { source, linked } = workbookOf();
    const recased = renamedHeader(source, 2, "Value");
    const res = importSharedSemanticTab(linked, [recased, linked], R);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.diagnostics).toContainEqual(expect.objectContaining({
      code: "sheet-header-invalid", subjectRef: "value", tab: "View", row: 1 }));
  });
  it("refuses conflicting spellings of an extra column (source Status vs dependent status)", () => {
    const { source, linked } = workbookOf();
    const fill = (r: readonly string[]): string => (r[1] === "entity:a" ? "A" : r[1] === "entity:b" ? "B" : "");
    const srcStatus = widenedTab(source, "Status", fill);
    const depStatus = widenedTab(linked, "status", () => "");
    const res = importSharedSemanticTab(depStatus, [srcStatus, depStatus], R_STATUS);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.diagnostics).toContainEqual(expect.objectContaining({
      code: "sheet-header-invalid", subjectRef: "status" }));
  });
  it("preserves a source-only mixed-case column when the dependent has no such column", () => {
    const { source, linked } = workbookOf();
    const fill = (r: readonly string[]): string => (r[1] === "entity:a" ? "A" : r[1] === "entity:b" ? "B" : "");
    const srcStatus = widenedTab(source, "Status", fill);
    const res = importSharedSemanticTab(linked, [srcStatus, linked], R_STATUS);
    expect(res.ok, JSON.stringify(res).slice(0, 600)).toBe(true);
    if (res.ok) expect(res.bundle.document).toEqual(documentOf());
  });
  it("synthesizes the part column for a split dependent marker when neither tab declares one", () => {
    const { source, linked } = workbookOf();
    expect(source.rows[0]).not.toContain("part");
    expect(linked.rows[0]).not.toContain("part");
    const longDescription = "word ".repeat(8_000).trim();
    const longLinked = withMarker(linked, `${markerCell(linked)}\ndescription: ${longDescription}`);
    const res = importSharedSemanticTab(longLinked, [source, longLinked], R);
    expect(res.ok, JSON.stringify(res).slice(0, 600)).toBe(true);
    if (!res.ok) return;
    expect((res.meta.description ?? "").length).toBeGreaterThan(30_000);
    expect(flattenSharedSemanticTab(longLinked, [source, longLinked], R).ok).toBe(true);
  });
});
