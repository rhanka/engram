import { exportMetamodelRows, NATIVE_DECLARATIONS_0XY } from "../sheet-ontology/metamodel-export.js";
import { NATIVE_EXACT_PINS } from "../sheet-ontology/metamodel-pins.js";
import { classifyMetamodelRow, parseMetamodelRows } from "../sheet-ontology/metamodel-rows.js";
import { NODE_SHEET_CRYPTO_PORT } from "../sheet-ontology/node-crypto.js";
import type { SheetTab } from "../sheet-ontology/types.js";
import { INDEX_KEY_FORMATS, readIndex, sameSheetIndex } from "../sheet-ontology/workbook-validate.js";
import { splitCellParts } from "../sheet-ontology/yaml-cell.js";
import { stringifyYamlCell } from "../sheet-ontology/yaml-emit.js";
import { targetProfile } from "./native.js";

export function migrateMetamodelTab(tab: SheetTab, expected: readonly (readonly string[])[]): SheetTab {
  const entries = parseMetamodelRows(tab.rows);
  if (!entries.ok) throw new Error(`${tab.name}: ${entries.diagnostics[0]?.code} ${entries.diagnostics[0]?.subjectRef}`);
  const header = tab.rows[0]!, head = header.map(cell => cell.trim().toLowerCase());
  while (head.at(-1) === "") head.pop();
  const metamodel = head.indexOf("metamodel"), ref = head.indexOf("ref"), value = head.indexOf("value"), oldPart = head.indexOf("part");
  const part = oldPart < 0 ? head.length : oldPart;
  const edits = new Map<number, readonly (readonly string[])[]>();
  const emitted = new Set<string>();
  const docs = new Set<string>();
  const write = (name: string, oldRef: string, nextRef: string, parts: readonly string[]) => {
    const physical = tab.rows.flatMap((cells, i) => cells[metamodel]?.trim() === name && cells[ref]?.trim() === oldRef ? [{ cells, i }] : []);
    const ordered = [...physical].sort((a, b) => Number(a.cells[part] ?? "0") - Number(b.cells[part] ?? "0"));
    const count = Math.max(physical.length, parts.length);
    for (const { i } of physical) edits.set(i, []);
    edits.set(physical[0]!.i, Array.from({ length: count }, (_, index) => {
      const cells = [...(ordered[index]?.cells ?? [])];
      cells[metamodel] = index < parts.length ? name : "";
      cells[ref] = index < parts.length ? nextRef : "";
      cells[value] = parts[index] ?? "";
      cells[part] = index < parts.length && parts.length > 1 ? String(index + 1) : "";
      return Array.from(cells, cell => cell ?? "");
    }));
  };
  const admitted = entries.entries.map(row => {
    const { pin, ok } = classifyMetamodelRow(row, NATIVE_EXACT_PINS, NODE_SHEET_CRYPTO_PORT);
    if (!ok || !pin || row.value.contentDigest !== pin.contentDigest) throw new Error(`Unverified metamodel row ${row.metamodel}@${row.ref}`);
    const target = targetProfile(pin.profileId);
    if (row.value.docs !== undefined) docs.add(target.profileId);
    return { row, target };
  });
  for (const { row, target } of admitted) {
    if (emitted.has(target.profileId)) {
      write(row.metamodel, row.ref, target.ref, []);
      continue;
    }
    emitted.add(target.profileId);
    const rendered = exportMetamodelRows([{ ...target, declaration: NATIVE_DECLARATIONS_0XY[target.profileId]! }],
      { includeDocs: docs.has(target.profileId), crypto: NODE_SHEET_CRYPTO_PORT }, true);
    if (!rendered.ok) throw new Error(`${tab.name}: ${target.profileId} ${rendered.diagnostics[0]?.message}`);
    write(row.metamodel, row.ref, target.ref, rendered.rows.slice(1).map(cells => cells[2]!));
  }
  const index = readIndex(tab);
  if (index.kind === "unreadable") throw new Error(`${tab.name}: malformed workbook index`);
  if (index.kind === "read") {
    if (!sameSheetIndex(index.tuples, expected)) throw new Error(`${tab.name}: stale workbook index`);
    const declared = index.value.diagrams as readonly Record<string, unknown>[];
    const diagrams = index.tuples.map(([, , , metamodel, ref], i) => {
      const pin = NATIVE_EXACT_PINS.find(pin => pin.metamodel === metamodel && pin.ref === ref);
      if (!pin) throw new Error(`Unverified index pin ${metamodel}@${ref}`);
      return { ...declared[i], ref: targetProfile(pin.profileId).ref };
    });
    const split = splitCellParts(stringifyYamlCell({ ...index.value, format: INDEX_KEY_FORMATS["index/0.1.0"], diagrams }));
    if (!split.ok) throw new Error(`${tab.name}: ${split.code} on index`);
    write("_workbook", index.key, "index/0.1.0", split.parts);
  }
  const rows = tab.rows.flatMap((cells, i) => edits.get(i) ?? [cells]);
  if (oldPart < 0 && rows.some(cells => cells[part])) rows[0] = [...header.slice(0, part), "part"];
  return { ...tab, rows };
}
