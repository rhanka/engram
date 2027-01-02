import type { NativeSemanticDocument0xy } from "../ontology-guardian/diagram-native-types.js";
import { DiPaintRefusal } from "../bpmn-profile/di-paint.js";
import { cmp, RANK } from "./diagram-export-guards.js";
import { CELL_CHARS, bucketOfRow, type DecodedRow } from "./diagram-import-rows.js";
import { NODE_SHEET_CRYPTO_PORT } from "./node-crypto.js";
import { liftSheetImportV2, type SheetImportV2Bundle } from "./sheet-import-v2.js";
import { checkBindings, decodeTab, SheetV2Refusal, caughtRefusal, type CaughtRefusal } from "./sheet-rows-v2.js";
export { validateSheetTabsV2 } from "./sheet-validate-v2.js";
import type { SheetCryptoPort, SheetTab } from "./types.js";
import { render } from "./view-column-cells.js";
import { checkCurrentMetamodelTab } from "./workbook-0xy.js";
import { METAMODELS_TAB } from "./workbook-validate.js";
import { markerOf } from "./shared-semantics-marker.js";

type Decoded = ReturnType<typeof decodeTab>;
type Outcome<T> = T | SheetV2Refusal | DiPaintRefusal | CaughtRefusal;
export type ImportSheetTabsV2Result = Outcome<{ ok: true; bundles: readonly SheetImportV2Bundle[] }>;
export type ExportSheetTabsV2Result = Outcome<{ ok: true; tabs: readonly SheetTab[] }>;
function admit<T>(tabs: readonly SheetTab[], crypto: SheetCryptoPort, finish: (decoded: Decoded[], bundles: readonly SheetImportV2Bundle[], snapshot: readonly SheetTab[]) => T, current = false): Outcome<T> {
  try {
    const snapshot = current ? tabs.map(tab => ({ ...tab, rows: tab.rows.map(row => [...row]) })) : tabs;
    const metamodels = current ? snapshot.find(tab => tab.name === METAMODELS_TAB) : undefined;
    const diagrams = current ? snapshot.filter(tab => tab.name !== METAMODELS_TAB && (markerOf(tab) || tab.rows.some(row => row.includes("engram.diagram")))) : snapshot;
    if (current && (diagrams.length === 0 || new Set(snapshot.map(tab => tab.name)).size !== snapshot.length))
      return new SheetV2Refusal("invalid-sheet-import-v2", "");
    const decoded = diagrams.map(t => decodeTab(t, crypto, current ? "current" : false)), result = liftSheetImportV2(decoded, { crypto });
    if (result.ok) {
      result.bundles.forEach((b, i) => checkBindings(b, decoded[i]!.tab));
      if (metamodels) checkCurrentMetamodelTab(metamodels, decoded, result.bundles, crypto);
      return finish(decoded, result.bundles, snapshot);
    }
    return result instanceof DiPaintRefusal ? result : new SheetV2Refusal(result.code, result.tab, result.subjectRef, result.row);
  } catch (e) { return caughtRefusal(e); }
}
/** Import and validate the complete set of physical 0.2.0 diagram tabs, including links and DI. */
export function importSheetTabsV2(tabs: readonly SheetTab[], crypto = NODE_SHEET_CRYPTO_PORT): ImportSheetTabsV2Result {
  return admit(tabs, crypto, (_, bundles) => ({ ok: true as const, bundles }));
}
const rank = ({ type, key }: DecodedRow) => RANK[bucketOfRow(type, key)!.bucket as keyof typeof RANK] ?? 1;
function write({ tab: name, head, rows: groups, sheetColumns }: Decoded): SheetTab {
  const core = ["type", "key", "value", "part"].filter(h => head.includes(h)), indexes = core.map(h => head.indexOf(h));
  const declared = new Set(sheetColumns.map(column => column.header));
  const user = head.flatMap((header, i) => core.includes(header) || declared.has(header) ? [] : [i]);
  const rows = [[...core, ...sheetColumns.map(c => c.header), ...user.map(i => head[i]!)]], blanks = sheetColumns.map(() => "");
  for (const group of [...groups].sort((a, b) => rank(a) - rank(b) || cmp(a.key, b.key))) {
    const { cells, continuations, key, row } = group, project = (r: readonly string[]) => indexes.map(i => r[i]!);
    const userCells = (r: readonly string[]) => user.map(i => r[i] ?? "");
    const claims = group.type === "view" && key.startsWith("view:") ? sheetColumns.map(c => {
      const cell = render(c, group.value)!.value; // C2 validated each leaf during admission.
      if (cell.length > CELL_CHARS.portable) throw new SheetV2Refusal("sheet-cell-limit-exceeded", name, c.header, row);
      return cell;
    }) : blanks;
    rows.push([...project(cells), ...claims, ...userCells(cells)]);
    for (const part of continuations ?? []) rows.push([...project(part.cells), ...blanks, ...userCells(part.cells)]);
  }
  return { name, rows };
}
/** Explicit writer. Re-admit the source rows atomically, preserving YAML parts and regenerating derived cells. */
export function exportSheetTabsV2(tabs: readonly SheetTab[], crypto = NODE_SHEET_CRYPTO_PORT): ExportSheetTabsV2Result {
  return admit(tabs, crypto, decoded => ({ ok: true as const, tabs: decoded.map(write) }));
}

export type SheetImport0xyBundle = Omit<SheetImportV2Bundle, "document"> & { readonly document: NativeSemanticDocument0xy };
export type ImportSheetTabs0xyResult = Outcome<{ ok: true; bundles: readonly SheetImport0xyBundle[] }>;

/** Open C4 tabs whose semantic documents, profile refs and view pins use current definitions. */
export function importSheetTabs0xy(tabs: readonly SheetTab[], crypto = NODE_SHEET_CRYPTO_PORT): ImportSheetTabs0xyResult {
  return admit(tabs, crypto, (_, bundles) => ({
    ok: true as const, bundles: bundles as unknown as readonly SheetImport0xyBundle[],
  }), true);
}

export function exportSheetTabs0xy(tabs: readonly SheetTab[], crypto = NODE_SHEET_CRYPTO_PORT): ExportSheetTabsV2Result {
  return admit(tabs, crypto, (decoded, _, snapshot) => {
    const written = new Map(decoded.map(tab => [tab.tab, write(tab)]));
    return { ok: true as const, tabs: snapshot.map(tab => written.get(tab.name) ?? tab) };
  }, true);
}
