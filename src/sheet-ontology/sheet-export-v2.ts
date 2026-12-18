import { DiPaintRefusal } from "../bpmn-profile/di-paint.js";
import { cmp, RANK } from "./diagram-export-guards.js";
import { CELL_CHARS, bucketOfRow, type DecodedRow } from "./diagram-import-rows.js";
import { NODE_SHEET_CRYPTO_PORT } from "./node-crypto.js";
import { liftSheetImportV2, type SheetImportV2Bundle } from "./sheet-import-v2.js";
import { checkBindings, decodeTab, SheetV2Refusal } from "./sheet-rows-v2.js";
export { validateSheetTabsV2 } from "./sheet-validate-v2.js";
import type { SheetCryptoPort, SheetTab } from "./types.js";
import { render } from "./view-column-cells.js";

type Decoded = ReturnType<typeof decodeTab>;
type Outcome<T> = T | SheetV2Refusal | DiPaintRefusal;
export type ImportSheetTabsV2Result = Outcome<{ ok: true; bundles: readonly SheetImportV2Bundle[] }>;
export type ExportSheetTabsV2Result = Outcome<{ ok: true; tabs: readonly SheetTab[] }>;
function admit<T>(tabs: readonly SheetTab[], crypto: SheetCryptoPort, finish: (decoded: Decoded[], bundles: readonly SheetImportV2Bundle[]) => T): Outcome<T> {
  try {
    const decoded = tabs.map(t => decodeTab(t, crypto)), result = liftSheetImportV2(decoded, { crypto });
    if (result.ok) {
      result.bundles.forEach((b, i) => checkBindings(b, decoded[i]!.tab));
      return finish(decoded, result.bundles);
    }
    return result instanceof DiPaintRefusal ? result : new SheetV2Refusal(result.code, result.tab, result.subjectRef, result.row);
  } catch (e) { return e instanceof SheetV2Refusal ? e : new SheetV2Refusal("invalid-sheet-import-v2", ""); }
}
/** Import and validate the complete set of physical 0.2.0 diagram tabs, including links and DI. */
export function importSheetTabsV2(tabs: readonly SheetTab[], crypto = NODE_SHEET_CRYPTO_PORT): ImportSheetTabsV2Result {
  return admit(tabs, crypto, (_, bundles) => ({ ok: true as const, bundles }));
}
const rank = ({ type, key }: DecodedRow) => RANK[bucketOfRow(type, key)!.bucket as keyof typeof RANK] ?? 1;
function write({ tab: name, head, rows: groups, sheetColumns }: Decoded): SheetTab {
  const core = ["type", "key", "value", "part"].filter(h => head.includes(h)), indexes = core.map(h => head.indexOf(h));
  const rows = [[...core, ...sheetColumns.map(c => c.header)]], blanks = sheetColumns.map(() => "");
  for (const group of [...groups].sort((a, b) => rank(a) - rank(b) || cmp(a.key, b.key))) {
    const { cells, continuations, key, row } = group, project = (r: readonly string[]) => indexes.map(i => r[i]!);
    const claims = group.type === "view" && key.startsWith("view:") ? sheetColumns.map(c => {
      const cell = render(c, group.value)!.value; // C2 validated each leaf during admission.
      if (cell.length > CELL_CHARS.portable) throw new SheetV2Refusal("sheet-cell-limit-exceeded", name, c.header, row);
      return cell;
    }) : blanks;
    rows.push([...project(cells), ...claims]);
    for (const part of continuations ?? []) rows.push([...project(part.cells), ...blanks]);
  }
  return { name, rows };
}
/** Explicit writer. Re-admit the source rows atomically, preserving YAML parts and regenerating derived cells. */
export function exportSheetTabsV2(tabs: readonly SheetTab[], crypto = NODE_SHEET_CRYPTO_PORT): ExportSheetTabsV2Result {
  return admit(tabs, crypto, decoded => ({ ok: true as const, tabs: decoded.map(write) }));
}
