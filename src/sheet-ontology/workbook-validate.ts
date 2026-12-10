// S7b workbook validation (SPEC_EVOL r3.2.1 §1.4 tab recognition, §1.6 workbook uniqueness,
// §3.1 `isDiagramTab` + `validateWorkbookTabs`, `[DECISION D-13]` derived index). Every diagram
// tab is decoded by the merged S7a pipeline; this module only adds workbook-level context and
// owns three codes: `sheet-duplicate-document-id` (error), `sheet-index-stale` and
// `sheet-marker-misplaced` (both `info` advisories). Zero `node:*` imports.
import { importSheetRowsToDiagram } from "./diagram-import.js";
import type { ImportDiagramOptions, ImportDiagramResult } from "./diagram-import.js";
import { coreHeader, MARKER, normHeader } from "./diagram-import-rows.js";
import { isRecord } from "./metamodel-rows.js";
import { sortDiagnostics } from "./diagram-export-guards.js";
import { canonicalJsonBytes, parseYamlCell } from "./yaml-cell.js";
import type { MetamodelResolver, PortableDiagramBundle, SheetDiagnostic, SheetTab } from "./types.js";

/** §1.2/§1.6: the one metamodels tab, recognized by its exact name (§1.4). */
export const METAMODELS_TAB = "_engram_metamodels";
/** §1.6 `[DECISION D-13]`: the derived `_workbook | index/1` format tag. */
export const INDEX_FORMAT = "engram.sheet-index/1";

export type WorkbookTabKind = "diagram" | "metamodels" | "other";

/** §1.6: one decoded diagram tab of the workbook, its identity read from the marker it carries. */
export interface WorkbookDiagramTab {
  readonly name: string;
  readonly documentId: string;
  readonly viewId: string;
  readonly metamodel: string;
  readonly ref: string;
  readonly bundle: PortableDiagramBundle;
}

export interface WorkbookTabOutcome {
  readonly name: string;
  readonly kind: WorkbookTabKind;
  readonly imported?: ImportDiagramResult;
  readonly diagnostics: readonly SheetDiagnostic[];
}

export interface WorkbookValidationResult {
  readonly ok: boolean;
  readonly validated: boolean;
  readonly tabs: readonly WorkbookTabOutcome[];
  readonly diagrams: readonly WorkbookDiagramTab[];
  readonly diagnostics: readonly SheetDiagnostic[];
}

/** §1.7: workbook context is owned here, so `tabName` and `tabs` are never caller-supplied. */
export type ValidateWorkbookOptions = Omit<ImportDiagramOptions, "tabName" | "tabs">;

type Row = readonly unknown[];

const txt = (value: unknown): string => (typeof value === "string" ? value : "");
const isBlank = (cells: Row): boolean => cells.every((cell) => txt(cell).trim() === "");
/** §1.1/§1.4: header cells read by normalized name, never by position. */
function headOf(rows: readonly Row[]): readonly string[] | null {
  const head = (rows[0] ?? []).map((cell) => (typeof cell === "string" ? normHeader(cell) : ""));
  return coreHeader(head) ? head : null;
}
function cellOf(cells: Row, head: readonly string[], name: string): string {
  return txt(cells[head.indexOf(name)]).trim();
}
/** §1.3: the marker row is `meta | engram.diagram` by normalized header lookup (M-7). */
const isMarker = (cells: Row, head: readonly string[]): boolean => cellOf(cells, head, "type") === "meta" && cellOf(cells, head, "key") === MARKER;
const dataRows = (rows: readonly Row[]): readonly { readonly cells: Row; readonly row: number }[] =>
  rows.slice(1).map((cells, i) => ({ cells, row: i + 2 }));

function diagOf(severity: "error" | "info", code: SheetDiagnostic["code"], subjectRef: string, message: string,
  tab: string | undefined, row: number, path = ""): SheetDiagnostic {
  return { origin: "engram", severity, code, nativeCode: code, path, subjectRef, message, ...(tab === undefined ? {} : { tab }), row };
}

/**
 * §1.4: a tab is a diagram tab iff row 1 holds `type | key | value` by normalized header AND the
 * first non-blank data row is `meta | engram.diagram`. A host sort that buries the marker below
 * that row leaves the tab untouched (`false`), and `validateWorkbookTabs` advises
 * `sheet-marker-misplaced`.
 */
export function isDiagramTab(rows: readonly Row[]): boolean {
  const head = headOf(rows);
  if (head === null) return false;
  const first = dataRows(rows).find((entry) => !isBlank(entry.cells));
  return first !== undefined && isMarker(first.cells, head);
}

/** §1.4: a `meta | engram.diagram` row below the first non-blank data row of a non-recognized tab. */
function markerAdvisories(name: string, rows: readonly Row[]): readonly SheetDiagnostic[] {
  const head = headOf(rows);
  if (head === null) return [];
  const data = dataRows(rows), first = data.findIndex((entry) => !isBlank(entry.cells));
  if (first < 0) return [];
  return data.filter((entry, i) => i > first && isMarker(entry.cells, head)).map((entry) =>
    diagOf("info", "sheet-marker-misplaced", MARKER, `engram.diagram sits below the first non-blank data row of ${name} (§1.4)`, name, entry.row, "/key"));
}

/** §1.6: one `(documentId, viewId ?? "")` per tab, and one `canonicalBytes(document)` per documentId. */
function duplicateAdvisories(diagrams: readonly WorkbookDiagramTab[]): readonly SheetDiagnostic[] {
  const out: SheetDiagnostic[] = [], seen = new Map<string, string>(), documents = new Map<string, { readonly tab: string; readonly bytes: string }>();
  for (const diagram of diagrams) {
    const id = `${diagram.documentId}\u0000${diagram.viewId}`, prior = seen.get(id);
    if (prior === undefined) seen.set(id, diagram.name);
    else out.push(diagOf("error", "sheet-duplicate-document-id", diagram.documentId,
      `tab ${diagram.name} repeats (${diagram.documentId}, ${diagram.viewId}) already carried by tab ${prior} (§1.6)`, diagram.name, 2));
    const bytes = canonicalJsonBytes(diagram.bundle.document), first = documents.get(diagram.documentId);
    if (first === undefined) documents.set(diagram.documentId, { tab: diagram.name, bytes });
    else if (first.bytes !== bytes) {
      out.push(diagOf("error", "sheet-duplicate-document-id", diagram.documentId,
        `tab ${diagram.name} decodes a semantic document that differs from tab ${first.tab} under ${diagram.documentId} (§1.6)`, diagram.name, 2));
    }
  }
  return out;
}

type IndexOutcome =
  | { readonly kind: "absent" }
  | { readonly kind: "unreadable"; readonly row: number }
  | { readonly kind: "read"; readonly row: number; readonly tuples: readonly (readonly string[])[] };

/** §1.6/D-13: identity tuple of one declared index entry, or `null` when it leaves the contract. */
function indexTuple(entry: unknown): readonly string[] | null {
  if (!isRecord(entry)) return null;
  const documentId = entry["documentId"], viewId = entry["viewId"], tabName = entry["tabName"];
  const metamodel = entry["metamodel"], ref = entry["ref"];
  if (typeof documentId !== "string" || typeof tabName !== "string") return null;
  if (typeof metamodel !== "string" || typeof ref !== "string") return null;
  if (viewId !== undefined && typeof viewId !== "string") return null;
  return [documentId, typeof viewId === "string" ? viewId : "", tabName, metamodel, ref];
}

/** §1.6/D-13: the derived row is advisory, so every unreadable shape reads `unreadable`, never a refusal. */
function readIndex(tab: SheetTab): IndexOutcome {
  const head = (tab.rows[0] ?? []).map((cell) => normHeader(txt(cell)));
  const mi = head.indexOf("metamodel"), ri = head.indexOf("ref"), vi = head.indexOf("value"), pi = head.indexOf("part");
  if (mi < 0 || ri < 0 || vi < 0) return { kind: "absent" };
  const cells = dataRows(tab.rows).filter((entry) => txt(entry.cells[mi]).trim() === "_workbook" && txt(entry.cells[ri]).trim() === "index/1")
    .map((entry) => ({ text: txt(entry.cells[vi]), part: pi < 0 ? "" : txt(entry.cells[pi]).trim(), row: entry.row }));
  if (cells.length === 0) return { kind: "absent" };
  const row = cells[0]!.row, numbered = cells.filter((cell) => cell.part !== "");
  if (numbered.length > 0 && numbered.length !== cells.length) return { kind: "unreadable", row };
  const ordered = numbered.length === 0 ? cells : [...cells].sort((a, b) => Number(a.part) - Number(b.part));
  const parsed = parseYamlCell(ordered.map((cell) => cell.text).join("\n"));
  if (!parsed.ok) return { kind: "unreadable", row };
  const diagrams = parsed.value["diagrams"];
  if (parsed.value["format"] !== INDEX_FORMAT || !Array.isArray(diagrams)) return { kind: "unreadable", row };
  const tuples = (diagrams as readonly unknown[]).map(indexTuple);
  if (tuples.some((tuple) => tuple === null)) return { kind: "unreadable", row };
  return { kind: "read", row, tuples: tuples as readonly (readonly string[])[] };
}

const identityOf = (diagram: WorkbookDiagramTab): readonly string[] =>
  [diagram.documentId, diagram.viewId, diagram.name, diagram.metamodel, diagram.ref];

/** §1.6 `[DECISION D-13]`: `sheet-index-stale` (`info`) when the derived index leaves the workbook truth. */
function indexAdvisories(tabs: readonly SheetTab[], diagrams: readonly WorkbookDiagramTab[]): readonly SheetDiagnostic[] {
  const tab = tabs.find((candidate) => candidate.name === METAMODELS_TAB);
  if (tab === undefined) return [];
  const read = readIndex(tab);
  if (read.kind === "absent") return [];
  const stale = (message: string): readonly SheetDiagnostic[] =>
    [diagOf("info", "sheet-index-stale", "_workbook|index/1", message, METAMODELS_TAB, read.row, "/value")];
  if (read.kind === "unreadable") return stale(`the derived _workbook | index/1 value of tab ${tab.name} is unreadable or not ${INDEX_FORMAT} (§1.6)`);
  const declared = read.tuples.map((tuple) => JSON.stringify(tuple)).sort().join("\u0000");
  const actual = diagrams.map((diagram) => JSON.stringify(identityOf(diagram))).sort().join("\u0000");
  if (declared === actual) return [];
  return stale(`the derived _workbook | index/1 of tab ${tab.name} disagrees with ${diagrams.length} diagram tab(s) (§1.6)`);
}

/**
 * §3.1: validate a whole workbook — every diagram tab through the S7a pipeline, then the §1.6
 * uniqueness rules and the `[DECISION D-13]` index advisories. `ok` is false on any `error`
 * diagnostic; `validated` is true only when a `profileValidator` ran over at least one diagram
 * tab with zero `error` diagnostics (§3.1).
 */
export function validateWorkbookTabs(tabs: readonly SheetTab[], resolver: MetamodelResolver, options?: ValidateWorkbookOptions): WorkbookValidationResult {
  const outcomes: WorkbookTabOutcome[] = [], diagrams: WorkbookDiagramTab[] = [], diagnostics: SheetDiagnostic[] = [];
  for (const tab of tabs) {
    if (!isDiagramTab(tab.rows)) {
      const advisories = markerAdvisories(tab.name, tab.rows), kind: WorkbookTabKind = tab.name === METAMODELS_TAB ? "metamodels" : "other";
      diagnostics.push(...advisories);
      outcomes.push({ name: tab.name, kind, diagnostics: advisories });
      continue;
    }
    const imported = importSheetRowsToDiagram(tab.rows, resolver, { ...options, tabName: tab.name });
    diagnostics.push(...imported.diagnostics);
    if (imported.ok) {
      const { documentId, metamodel, ref } = imported.meta, viewId = imported.bundle.view?.viewId ?? "";
      diagrams.push({ name: tab.name, documentId, viewId, metamodel, ref, bundle: imported.bundle });
    }
    outcomes.push({ name: tab.name, kind: "diagram", imported, diagnostics: imported.diagnostics });
  }
  diagnostics.push(...duplicateAdvisories(diagrams), ...indexAdvisories(tabs, diagrams));
  const sorted = sortDiagnostics(diagnostics), validated = diagrams.length > 0
    && outcomes.every((outcome) => outcome.kind !== "diagram" || (outcome.imported !== undefined && outcome.imported.ok && outcome.imported.validated));
  return { ok: !sorted.some((diagnostic) => diagnostic.severity === "error"), validated, tabs: outcomes, diagrams, diagnostics: sorted };
}
