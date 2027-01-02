// S7b workbook validation (SPEC_EVOL r3.2.1 §1.4 tab recognition, §1.6 workbook uniqueness,
// §3.1 `isDiagramTab` + `validateWorkbookTabs`, `[DECISION D-13]` derived index). Every diagram
// tab is decoded by the merged S7a pipeline; this module only adds workbook-level context and
// owns three codes: `sheet-duplicate-document-id` (error), `sheet-index-stale` and
// `sheet-marker-misplaced` (both `info` advisories). Zero `node:*` imports.
import { importSheetRowsToDiagram } from "./diagram-import.js";
import type { ImportDiagramOptions, ImportDiagramResult } from "./diagram-import.js";
import { coreHeader, MARKER, normHeader } from "./diagram-import-rows.js";
import { INDEX_KEYS, isRecord } from "./metamodel-rows.js";
import { sortDiagnostics } from "./diagram-export-guards.js";
import { canonicalJsonBytes, parseYamlCell } from "./yaml-cell.js";
import type { MetamodelResolver, PortableDiagramBundle, SheetDiagnostic, SheetTab } from "./types.js";

/** §1.2/§1.6: the one metamodels tab, recognized by its exact name (§1.4). */
export const METAMODELS_TAB = "_engram_metamodels";
/** §1.6 `[DECISION D-13]`: the derived `_workbook | index/1` format tag. */
export const INDEX_FORMAT = "engram.sheet-index/1";
/** §4: the same stem at the canonical `/0.1.0` spelling; `INDEX_KEYS` is the one list, and a key pairs only with its own tag. */
export const INDEX_KEY_FORMATS: Readonly<Record<string, string>> = Object.freeze(Object.fromEntries([...INDEX_KEYS].map((key) => [key, key === "index/1" ? INDEX_FORMAT : "engram.sheet-index/0.1.0"])));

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
/** §1.6: a workbook-level diagnostic paired with the index of the tab that carries it (§1.7). */
type TabbedDiagnostic = readonly [number, SheetDiagnostic];
/** §1.6: one decoded diagram tab with the marker row its own diagnostics point at (§1.4). */
type DiagramEntry = { readonly tabIndex: number; readonly markerRow: number; readonly diagram: WorkbookDiagramTab };

const txt = (value: unknown): string => (typeof value === "string" ? value : "");
/** §1.4: only a trimmed string cell is blank, so a numeric or boolean data row never hides the marker. */
const isBlank = (cells: Row): boolean => cells.every((cell) => cell === null || cell === undefined || (typeof cell === "string" && cell.trim() === ""));
/** §1.1/§1.4: header cells read by normalized name, never by position. */
function headOf(rows: readonly Row[]): readonly string[] | null {
  const head = (rows[0] ?? []).map((cell) => (typeof cell === "string" ? normHeader(cell) : ""));
  return coreHeader(head) ? head : null;
}
const cellOf = (cells: Row, head: readonly string[], name: string): string => txt(cells[head.indexOf(name)]).trim();
/** §1.3: the marker row is `meta | engram.diagram` by normalized header lookup (M-7). */
const isMarker = (cells: Row, head: readonly string[]): boolean => cellOf(cells, head, "type") === "meta" && cellOf(cells, head, "key") === MARKER;
const dataRows = (rows: readonly Row[]): readonly { readonly cells: Row; readonly row: number }[] =>
  rows.slice(1).map((cells, i) => ({ cells, row: i + 2 }));

function diagOf(severity: "error" | "info", code: SheetDiagnostic["code"], subjectRef: string, message: string,
  tab: string | undefined, row: number, path = ""): SheetDiagnostic {
  return { origin: "engram", severity, code, nativeCode: code, path, subjectRef, message, ...(tab === undefined ? {} : { tab }), row };
}

/**
 * §1.4: the marker row of a diagram tab — row 1 holds `type | key | value` by normalized header
 * and the first non-blank data row is `meta | engram.diagram`; `null` for every other shape, so a
 * host sort that buries the marker leaves the tab untouched.
 */
function markerRowOf(rows: readonly Row[]): number | null {
  const head = headOf(rows), first = dataRows(rows).find((entry) => !isBlank(entry.cells));
  return head !== null && first !== undefined && isMarker(first.cells, head) ? first.row : null;
}

/** §1.4: a tab is a diagram tab iff `markerRowOf` finds the marker on its first non-blank data row. */
export const isDiagramTab = (rows: readonly Row[]): boolean => markerRowOf(rows) !== null;

/** §1.4: a `meta | engram.diagram` row below the first non-blank data row of a non-recognized tab. */
function markerAdvisories(name: string, rows: readonly Row[]): readonly SheetDiagnostic[] {
  const head = headOf(rows), data = dataRows(rows), first = data.findIndex((entry) => !isBlank(entry.cells));
  if (head === null || first < 0) return [];
  return data.filter((entry, i) => i > first && isMarker(entry.cells, head)).map((entry) =>
    diagOf("info", "sheet-marker-misplaced", MARKER, `engram.diagram sits below the first non-blank data row of ${name} (§1.4)`, name, entry.row, "/key"));
}

/** §1.6: one `(documentId, viewId ?? "")` per tab, then one `canonicalBytes(document)` per documentId. */
function duplicateAdvisories(entries: readonly DiagramEntry[]): readonly TabbedDiagnostic[] {
  const out: TabbedDiagnostic[] = [], seen = new Map<string, string>(), documents = new Map<string, { readonly tab: string; readonly bytes: string }>();
  for (const { tabIndex, markerRow, diagram } of entries) {
    const id = `${diagram.documentId}\u0000${diagram.viewId}`, prior = seen.get(id);
    if (prior !== undefined) {
      out.push([tabIndex, diagOf("error", "sheet-duplicate-document-id", diagram.documentId,
        `tab ${diagram.name} repeats (${diagram.documentId}, ${diagram.viewId}) already carried by tab ${prior} (§1.6)`, diagram.name, markerRow)]);
      continue;
    }
    seen.set(id, diagram.name);
    const bytes = canonicalJsonBytes(diagram.bundle.document), first = documents.get(diagram.documentId);
    if (first === undefined) documents.set(diagram.documentId, { tab: diagram.name, bytes });
    else if (first.bytes !== bytes) out.push([tabIndex, diagOf("error", "sheet-duplicate-document-id", diagram.documentId,
      `tab ${diagram.name} decodes a semantic document that differs from tab ${first.tab} under ${diagram.documentId} (§1.6)`, diagram.name, markerRow)]);
  }
  return out;
}

type IndexOutcome = { readonly kind: "absent" } | { readonly kind: "unreadable"; readonly row: number }
  | { readonly kind: "read"; readonly row: number; readonly tuples: readonly (readonly string[])[]; readonly key: string; readonly value: Record<string, unknown> };

/** §1.6/D-13: identity tuple of one declared index entry, or `null` when it leaves the contract. */
function indexTuple(entry: unknown): readonly string[] | null {
  if (!isRecord(entry)) return null;
  const documentId = entry["documentId"], viewId = entry["viewId"], tabName = entry["tabName"], metamodel = entry["metamodel"], ref = entry["ref"];
  if (typeof documentId !== "string" || typeof tabName !== "string" || typeof metamodel !== "string" || typeof ref !== "string") return null;
  if (viewId !== undefined && typeof viewId !== "string") return null;
  return [documentId, viewId ?? "", tabName, metamodel, ref];
}

/** §1.6/D-13: one `part` cell of the index — a 1-based position, `none` when blank, `bad` otherwise. */
const parsePart = (value: unknown): number | "none" | "bad" => value === null || value === undefined ? "none"
  : typeof value === "number" ? (Number.isInteger(value) && value >= 1 ? value : "bad")
  : typeof value === "string" ? (value.trim() === "" ? "none" : /^[1-9]\d*$/.test(value.trim()) ? Number(value.trim()) : "bad") : "bad";
/** §1.6/D-13: only a string `value` cell joins the index text, a blank cell contributes nothing. */
const parseIndexText = (value: unknown): string | null => typeof value === "string" ? value : value === null || value === undefined ? "" : null;

/** §1.6/D-13: the derived row is advisory, so every unreadable shape reads `unreadable`, never a refusal. */
export function sameSheetIndex(left: readonly (readonly string[])[], right: readonly (readonly string[])[]): boolean {
  const sorted = (rows: readonly (readonly string[])[]) => rows.map(row => JSON.stringify(row)).sort().join("\u0000");
  return sorted(left) === sorted(right);
}

export function readIndex(tab: SheetTab): IndexOutcome {
  const head = (tab.rows[0] ?? []).map((cell) => normHeader(txt(cell)));
  const mi = head.indexOf("metamodel"), ri = head.indexOf("ref"), vi = head.indexOf("value"), pi = head.indexOf("part");
  if (mi < 0 || ri < 0 || vi < 0) return { kind: "absent" };
  const cells = dataRows(tab.rows).filter((entry) => txt(entry.cells[mi]).trim() === "_workbook" && Object.hasOwn(INDEX_KEY_FORMATS, txt(entry.cells[ri]).trim()))
    .map((entry) => ({ text: parseIndexText(entry.cells[vi]), part: parsePart(pi < 0 ? null : entry.cells[pi]), row: entry.row, key: txt(entry.cells[ri]).trim() }));
  const row = cells[0]?.row;
  if (row === undefined) return { kind: "absent" };
  if (cells.some((cell) => cell.text === null || cell.part === "bad" || cell.key !== cells[0]?.key)) return { kind: "unreadable", row };
  // `part` order, never row order: unnumbered cells all sort as 0, so a stable sort keeps them as listed.
  const ordered = [...cells].sort((a, b) => (Number(a.part) || 0) - (Number(b.part) || 0));
  const unnumbered = cells.every((cell) => cell.part === "none");
  if (unnumbered ? cells.length !== 1 : !ordered.every((cell, i) => cell.part === i + 1)) return { kind: "unreadable", row };
  const parsed = parseYamlCell(ordered.map((cell) => cell.text ?? "").join("\n")), diagrams = parsed.ok ? parsed.value["diagrams"] : null;
  if (!parsed.ok || parsed.value["format"] !== INDEX_KEY_FORMATS[cells[0]?.key ?? ""] || !Array.isArray(diagrams)) return { kind: "unreadable", row };
  const tuples = (diagrams as readonly unknown[]).map(indexTuple);
  return tuples.some((tuple) => tuple === null) ? { kind: "unreadable", row } : { kind: "read", row, tuples: tuples as readonly (readonly string[])[], key: cells[0]!.key!, value: parsed.value };
}

/** §1.6 `[DECISION D-13]`: `sheet-index-stale` (`info`) when the derived index leaves the workbook truth. */
function indexAdvisories(tabs: readonly SheetTab[], diagrams: readonly WorkbookDiagramTab[]): readonly TabbedDiagnostic[] {
  const tabIndex = tabs.findIndex((candidate) => candidate.name === METAMODELS_TAB);
  if (tabIndex < 0) return [];
  const tab = tabs[tabIndex]!, read = readIndex(tab);
  if (read.kind === "absent") return [];
  const stale = (message: string): readonly TabbedDiagnostic[] =>
    [[tabIndex, diagOf("info", "sheet-index-stale", "_workbook|index/1", message, METAMODELS_TAB, read.row, "/value")]];
  if (read.kind === "unreadable") return stale(`the derived _workbook | index/1 value of tab ${tab.name} is unreadable or not ${INDEX_FORMAT} (§1.6)`);
  const actual = diagrams.map(d => [d.documentId, d.viewId, d.name, d.metamodel, d.ref]);
  if (sameSheetIndex(read.tuples, actual)) return [];
  return stale(`the derived _workbook | index/1 of tab ${tab.name} disagrees with ${diagrams.length} diagram tab(s) (§1.6)`);
}

/**
 * §3.1: validate a whole workbook — every diagram tab through the S7a pipeline, then the §1.6
 * uniqueness rules and the `[DECISION D-13]` index advisories. `ok` is false on any `error`
 * diagnostic; `validated` is true only when a `profileValidator` ran over at least one diagram
 * tab and the workbook carries no `error` diagnostic (§3.1).
 */
export function validateWorkbookTabs(tabs: readonly SheetTab[], resolver: MetamodelResolver, options?: ValidateWorkbookOptions): WorkbookValidationResult {
  const outcomes: WorkbookTabOutcome[] = [], entries: DiagramEntry[] = [], diagnostics: SheetDiagnostic[] = [];
  for (const [index, tab] of tabs.entries()) {
    const markerRow = tab.name === METAMODELS_TAB ? null : markerRowOf(tab.rows);
    if (markerRow === null) {
      const advisories = markerAdvisories(tab.name, tab.rows), kind: WorkbookTabKind = tab.name === METAMODELS_TAB ? "metamodels" : "other";
      diagnostics.push(...advisories);
      outcomes.push({ name: tab.name, kind, diagnostics: advisories });
      continue;
    }
    const imported = importSheetRowsToDiagram(tab.rows, resolver, { ...options, tabName: tab.name });
    diagnostics.push(...imported.diagnostics);
    if (imported.ok) {
      const { documentId, metamodel, ref } = imported.meta, viewId = imported.bundle.view?.viewId ?? "";
      entries.push({ tabIndex: index, markerRow, diagram: { name: tab.name, documentId, viewId, metamodel, ref, bundle: imported.bundle } });
    }
    outcomes.push({ name: tab.name, kind: "diagram", imported, diagnostics: imported.diagnostics });
  }
  const diagrams = entries.map((entry) => entry.diagram);
  for (const [tabIndex, diagnostic] of duplicateAdvisories(entries).concat(indexAdvisories(tabs, diagrams))) {
    diagnostics.push(diagnostic);
    const outcome = outcomes[tabIndex]!;
    outcomes[tabIndex] = { ...outcome, diagnostics: sortDiagnostics([...outcome.diagnostics, diagnostic]) };
  }
  const sorted = sortDiagnostics(diagnostics), ok = !sorted.some((diagnostic) => diagnostic.severity === "error");
  const validated = ok && diagrams.length !== 0
    && outcomes.every((outcome) => outcome.kind !== "diagram" || Boolean(outcome.imported?.ok && outcome.imported.validated));
  return { ok, validated, tabs: outcomes, diagrams, diagnostics: sorted };
}
