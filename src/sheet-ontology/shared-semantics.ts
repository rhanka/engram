// S7c shared semantic tab (SPEC_EVOL r3.2.1 §1.7, D-17): resolve a linked
// `semanticSourceTab` view tab against workbook context (`options.tabs`) by merging
// the source semantic rows under the dependent marker/view/constraint rows and running
// S7a over the merge. Unknown/non-diagram/chained/mismatched links refuse
// `sheet-dangling-reference`; local semantic rows beside the link refuse
// `sheet-duplicate-key` (§1.2). S7a/S6/S7b reused unmodified. Zero `node:*`.
import { importSheetRowsToDiagram } from "./diagram-import.js";
import type { ImportDiagramOptions, ImportDiagramResult } from "./diagram-import.js";
import { exportDiagramToSheetRows } from "./diagram-export.js";
import type { ExportDiagramOptions, ExportDiagramResult } from "./diagram-export.js";
import { sortDiagnostics } from "./diagram-export-guards.js";
import { MARKER, partIndex } from "./diagram-import-rows.js";
import { readMarker } from "./diagram-import-values.js";
import { splitCellParts } from "./yaml-cell.js";
import { isSemantic, markerOf, typeKeyOf } from "./shared-semantics-marker.js";
import { stringifyYamlCell } from "./yaml-emit.js";
import type { MetamodelResolver, SheetDiagnostic, SheetDiagnosticCode, SheetTab } from "./types.js";
type Cells = readonly unknown[];
const MARKER_KEYS = new Set([
  "format", "documentId", "schemaVersion", "revision", "metamodel", "ref", "contentDigest", "profileRefs",
  "extraMetamodels", "viewKind", "subjectRepos", "language", "ruleSheetPin", "semanticSourceTab",
  "viewSchemaVersion", "title", "shortTitle", "description",
]);
function diag(tab: string, row: number, subjectRef: string, message: string,
  code: SheetDiagnosticCode = "sheet-dangling-reference", path = "/semanticSourceTab"): SheetDiagnostic {
  return { origin: "engram", severity: "error", code, nativeCode: code, path, subjectRef, message, tab, row, column: 2 };
}
type Refusal = { readonly ok: false; readonly bundle: null; readonly metamodelStatus: "native"; readonly diagnostics: readonly SheetDiagnostic[] };
const refuse = (diagnostics: readonly SheetDiagnostic[]): Refusal =>
  ({ ok: false, bundle: null, metamodelStatus: "native", diagnostics: sortDiagnostics(diagnostics) });
/** §1.7: remap one physical row onto the merged header by normalized column name. */
function remap(cells: Cells, from: readonly string[], head: readonly string[]): unknown[] {
  return head.map((name) => {
    const at = from.indexOf(name);
    return at < 0 ? "" : cells[at] ?? "";
  });
}
/** §1.7 import: a linked tab merges its source semantics under its own rows for S7a; no-link tabs delegate unchanged. */
export function importSharedSemanticTab(tab: SheetTab, tabs: readonly SheetTab[] | undefined,
  resolver: MetamodelResolver, options?: ImportDiagramOptions): ImportDiagramResult {
  const workbook = tabs ?? options?.tabs;
  const linked = markerOf(tab);
  const link = linked?.value["semanticSourceTab"];
  if (linked === null || typeof link !== "string") {
    return importSheetRowsToDiagram(tab.rows, resolver, { ...options, tabName: tab.name, tabs: workbook });
  }
  const at = (message: string): Refusal => refuse([diag(tab.name, linked.row, link, message)]);
  if (link.trim() === "") return at("semanticSourceTab must name a non-empty tab (§1.7)");
  const source = workbook?.find((candidate) => candidate.name === link);
  if (source === undefined) return at(`semanticSourceTab ${link} names no tab in the workbook context (§1.7)`);
  const srcMarker = markerOf(source);
  if (srcMarker === null) return at(`semanticSourceTab ${link} is not a diagram tab (§1.7)`);
  if (srcMarker.value["format"] !== "engram.sheet-diagram/1") {
    return at(`semanticSourceTab ${link} is not a supported diagram tab (§1.7)`);
  }
  if (srcMarker.value["semanticSourceTab"] !== undefined) {
    return at(`semanticSourceTab ${link} is chained: its source tab carries its own link (§1.7)`);
  }
  const nonEmpty = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";
  const samePin = nonEmpty(linked.value["documentId"]) && nonEmpty(linked.value["metamodel"])
    && nonEmpty(linked.value["ref"])
    && srcMarker.value["documentId"] === linked.value["documentId"]
    && srcMarker.value["metamodel"] === linked.value["metamodel"]
    && srcMarker.value["ref"] === linked.value["ref"];
  if (!samePin) return at(`semanticSourceTab ${link} does not share documentId and metamodel/ref with this tab (§1.7)`);
  // B1 (§1.2): the merge discards the source marker, so validate it here in full — closed keys plus S7a's readMarker.
  const unknownKeys = Object.keys(srcMarker.value).filter((k) => !MARKER_KEYS.has(k));
  if (unknownKeys.length > 0) {
    return refuse(unknownKeys.map((k) => diag(source.name, srcMarker.row, k,
      `source marker field /${k} leaves the §1.2 contract (#18)`, "sheet-meta-field-invalid", `/${k}`)));
  }
  const srcRow = { cells: [], row: srcMarker.row, type: "meta", key: MARKER, value: srcMarker.value };
  const srcRead = readMarker(srcRow, (code, subjectRef, message, path, row) =>
    diag(source.name, row ?? srcMarker.row, subjectRef, message, code, path ?? ""));
  if (!srcRead.ok) return refuse(srcRead.diagnostics);
  const local = tab.rows.flatMap((cells, i) => {
    if (i === 0 || linked.markerIndexes.has(i)) return [];
    const [type, key] = typeKeyOf(cells, linked.head);
    return isSemantic(type, key)
      ? [diag(tab.name, i + 1, key, `local semantic row ${type} | ${key} beside a semanticSourceTab link (§1.2)`, "sheet-duplicate-key", "")]
      : [];
  });
  if (local.length > 0) return refuse(local);
  const markerValue = { ...linked.value };
  delete markerValue["semanticSourceTab"];
  const split = splitCellParts(stringifyYamlCell(markerValue));
  if (!split.ok) {
    return refuse([diag(tab.name, linked.row, String(markerValue["documentId"] ?? link),
      `the unlinked marker does not fit a cell: ${split.message}`, split.code, "")]);
  }
  // M1 (§1.7): one merged header row cannot carry two spellings of one normalized name, so refuse the conflict.
  const spellingConflicts: SheetDiagnostic[] = [];
  srcMarker.head.forEach((h, i) => {
    const at = linked.head.indexOf(h);
    if (h === "" || at < 0) return;
    const from = srcMarker.raw[i] ?? "";
    const to = linked.raw[at] ?? "";
    if (from !== to) spellingConflicts.push(diag(tab.name, 1, h,
      `conflicting header spellings for ${h}: source tab ${link} reads ${from}, this tab reads ${to} (§1.7)`,
      "sheet-header-invalid", ""));
  });
  if (spellingConflicts.length > 0) return refuse(spellingConflicts);
  const baseHead = [...linked.head, ...srcMarker.head.filter((h) => h !== "" && !linked.head.includes(h))];
  const needPart = split.parts.length > 1 && partIndex(baseHead) < 0;
  const head = needPart ? [...baseHead, "part"] : baseHead;
  const rawExtras = srcMarker.head.flatMap((h, i) => (h !== "" && !linked.head.includes(h) ? [srcMarker.raw[i]!] : []));
  const rawHead = needPart ? [...linked.raw, ...rawExtras, "part"] : [...linked.raw, ...rawExtras];
  const vi = head.indexOf("value");
  const pi = partIndex(head);
  const firstMarker = tab.rows[linked.markerIndexes.values().next().value as number]!;
  const markerRows = split.parts.map((part, i) => {
    const cells = remap(i === 0 ? firstMarker : [], linked.head, head);
    cells[head.indexOf("type")] = "meta";
    cells[head.indexOf("key")] = MARKER;
    cells[vi] = part;
    if (pi >= 0) cells[pi] = split.parts.length > 1 ? String(i + 1) : "";
    return cells;
  });
  const sourceKept = source.rows.slice(1).map((cells, i) => ({ cells, row: i + 2 }))
    .filter((r) => isSemantic(...typeKeyOf(r.cells, srcMarker.head)));
  const sourceRows = sourceKept.map((r) => remap(r.cells, srcMarker.head, head));
  const ownKept = tab.rows.slice(1).map((cells, i) => ({ cells, row: i + 2 }))
    .filter((r) => !linked.markerIndexes.has(r.row - 1));
  const ownRows = ownKept.map((r) => remap(r.cells, linked.head, head));
  const origins = [{ tab: tab.name, row: 1 }, ...markerRows.map(() => ({ tab: tab.name, row: linked.row })),
    ...sourceKept.map((r) => ({ tab: source.name, row: r.row })), ...ownKept.map((r) => ({ tab: tab.name, row: r.row }))];
  const merged = [rawHead, ...markerRows, ...sourceRows, ...ownRows] as unknown as readonly (readonly unknown[])[];
  const res = importSheetRowsToDiagram(merged, resolver, { ...options, tabName: tab.name, tabs: workbook });
  if (!res.ok) {
    return { ...res, diagnostics: sortDiagnostics(res.diagnostics.map((d) => {
      const origin = d.row !== undefined ? origins[d.row - 1] : undefined;
      return origin === undefined ? d : { ...d, tab: origin.tab, row: origin.row };
    })) };
  }
  const meta = { ...res.meta, semanticSourceTab: link };
  return { ...res, meta, bundle: { ...res.bundle, meta } };
}
export interface FlattenSharedOptions {
  readonly importOptions?: ImportDiagramOptions;
  readonly exportOptions?: ExportDiagramOptions;
}
/** §1.7 one-click self-contained export: resolve the linked tab, then export it flattened. */
export function flattenSharedSemanticTab(tab: SheetTab, tabs: readonly SheetTab[] | undefined,
  resolver: MetamodelResolver, options?: FlattenSharedOptions): ExportDiagramResult {
  const imported = importSharedSemanticTab(tab, tabs, resolver, options?.importOptions);
  if (!imported.ok) return { ok: false, diagnostics: imported.diagnostics };
  return exportDiagramToSheetRows(imported.bundle, resolver, { ...options?.exportOptions, selfContained: true });
}
