import { canonicalBytes } from "../ontology-guardian/canonical.js";
import {
  DIAGRAM_VIEW_SCHEMA_0_3_0,
} from "../ontology-guardian/diagram-schemas.js";
import { encodeViewKey } from "../sheet-ontology/view-key.js";
import { NATIVE_EXACT_PINS } from "../sheet-ontology/metamodel-pins.js";
import { isRecord } from "../sheet-ontology/metamodel-rows.js";
import { NODE_SHEET_CRYPTO_PORT as crypto } from "../sheet-ontology/node-crypto.js";
import { importSheetTabs0xy, importSheetTabsV2 } from "../sheet-ontology/sheet-export-v2.js";
import { SHEET_FORMAT_FAMILY } from "../sheet-ontology/sheet-format.js";
import { currentResolver, decodeTab, SheetV2Refusal } from "../sheet-ontology/sheet-rows-v2.js";
import { exportSemanticRows0xy } from "../sheet-ontology/diagram-export.js";
import type { NativeSemanticDocument0xy } from "../ontology-guardian/diagram-native-types.js";
import { markerOf } from "../sheet-ontology/shared-semantics-marker.js";
import type { SheetTab } from "../sheet-ontology/types.js";
import { splitCellParts } from "../sheet-ontology/yaml-cell.js";
import { stringifyYamlCell } from "../sheet-ontology/yaml-emit.js";

import { migrateNativeDiagram, migratePresentation, targetProfile, type NativeVersionMappings } from "./native.js";
import { migrateMetamodelTab } from "./metamodel-tab.js";
import { METAMODELS_TAB } from "../sheet-ontology/workbook-validate.js";
import { sheetIndexTuples } from "../sheet-ontology/workbook-0xy.js";
import { assembleBookLinks } from "../sheet-ontology/book-links.js";
import { isSemantic } from "../sheet-ontology/shared-semantics-marker.js";

function decodeForMigration(tab: SheetTab, mode: false | "migration" | "current") {
  try {
    return decodeTab(tab, crypto, mode);
  } catch (error) {
    if (!(error instanceof SheetV2Refusal)) throw error;
    throw new Error(`${tab.name} row ${error.row}: ${error.reason} ${error.subjectRef}`.trim());
  }
}

function pinOf(value: Record<string, unknown>) {
  const source = NATIVE_EXACT_PINS.find(pin => pin.metamodel === value.metamodel && pin.ref === value.ref);
  if (!source || (value.contentDigest !== undefined && source.contentDigest !== value.contentDigest))
    throw new Error(`Unverified metamodel pin ${value.metamodel}@${value.ref}`);
  const { ref, contentDigest } = targetProfile(source.profileId);
  return { ...value, ref, contentDigest };
}

function currentView(value: Record<string, unknown>) {
  const { viewSchemaVersion, ...fields } = value;
  if (viewSchemaVersion !== undefined && viewSchemaVersion !== "1" && viewSchemaVersion !== "2")
    throw new Error(`Unregistered view schema ${viewSchemaVersion}`);
  const presentation = fields.presentation;
  if (isRecord(presentation) && isRecord(presentation.diagram)) {
    fields.presentation = migratePresentation(presentation);
  }
  return { ...fields, viewSchemaPin: DIAGRAM_VIEW_SCHEMA_0_3_0.pin };
}

function convertTab(tab: SheetTab, decoded: ReturnType<typeof decodeTab>, baseline: boolean, mappings?: NativeVersionMappings): SheetTab {
  const { head, rows, legacy } = decoded;
  const type = head.indexOf("type"), key = head.indexOf("key"), value = head.indexOf("value"), part = head.indexOf("part");
  const partIndex = part < 0 ? head.length : part;
  const changed = new Map<number, readonly (readonly string[])[]>();
  const firstGeneration = decoded.document.profileRefs.some(ref => ["generic@1", "archimate@1", "uml@1"].includes(ref));
  const semantic = new Map<string, Record<string, unknown>>();
  if (firstGeneration && rows.some(row => row.type === "view"))
    throw new Error(`${tab.name}: migrate the editable first-generation native document with its views before re-exporting to Sheets`);
  if (firstGeneration && decoded.sourceTab === undefined) {
    const document = migrateNativeDiagram(decoded.document as unknown as Record<string, unknown>, mappings) as unknown as NativeSemanticDocument0xy;
    const rendered = exportSemanticRows0xy(document, currentResolver);
    if (!rendered.ok) throw new Error(JSON.stringify(rendered.diagnostics[0]));
    const source = decodeForMigration({ name: tab.name, rows: rendered.rows }, "current");
    for (const row of source.rows) if (isSemantic(row.type, row.key)) semantic.set(row.key, row.value);
  }
  const make = (row: typeof rows[number], nextKey: string, nextValue: Record<string, unknown>) => {
    const physical = [row, ...(row.continuations ?? [])];
    if (nextKey === row.key && nextValue === row.value) return;
    const split = splitCellParts(stringifyYamlCell(nextValue));
    if (!split.ok) throw new Error(`${tab.name} ${row.key} ${split.code}`);
    const count = Math.max(physical.length, split.parts.length);
    changed.set(row.row, Array.from({ length: count }, (_, i) => {
      const cells = [...(physical[i]?.cells ?? [])];
      cells[type] = row.type;
      cells[key] = nextKey;
      cells[value] = split.parts[i] ?? "";
      cells[partIndex] = count > 1 ? String(i + 1) : "";
      return Array.from(cells, cell => cell ?? "");
    }));
    for (const cont of row.continuations ?? []) changed.set(cont.row, []);
  };
  for (const row of rows) {
    let next = row.value, nextKey = row.key;
    if (row.type === "meta" && row.key === "engram.diagram") {
      const { viewSchemaVersion, ...fields } = row.value;
      if (viewSchemaVersion !== undefined && (!legacy?.view || viewSchemaVersion !== legacy.version))
        throw new Error(`${tab.name} conflicting tab and view selectors`);
      const { extraMetamodels } = fields;
      next = { ...pinOf(fields), format: `${SHEET_FORMAT_FAMILY}/0.2.0`, schemaVersion: "0.2.0",
        profileRefs: decoded.document.profileRefs.map(profile => targetProfile(profile).profileId),
        ...(Array.isArray(extraMetamodels) ? { extraMetamodels: extraMetamodels.map(pinOf) } : {}) };
    } else if (row.type === "view" && row.key.startsWith("view:")) {
      next = currentView(row.value);
      if (baseline && legacy?.view) {
        // The baseline selected absolute positions. Keep them even when no layout mode was written.
        const presentation = next.presentation;
        if (isRecord(presentation) && presentation.layoutMode === undefined && Object.keys(legacy.view.entityOccurrences).length)
          next.presentation = { ...presentation, layoutMode: "manual" };
      }
    } else if (row.type === "view" && baseline && legacy?.view) {
      const colon = row.key.indexOf(":");
      const scoped = encodeViewKey({ bucket: row.key.slice(0, colon), viewId: legacy.view.viewId, id: row.key.slice(colon + 1) });
      if (!scoped.ok) throw new Error(`${tab.name} unrepresentable view key ${row.key}`);
      nextKey = scoped.key;
    } else if (firstGeneration && isSemantic(row.type, row.key)) {
      const value = semantic.get(row.key);
      if (!value) throw new Error(`${tab.name}: self-contained Sheet row ${row.key} has no unique migrated row`);
      semantic.delete(row.key);
      next = value;
    } else if ((row.type === "entity" || row.type === "relation" || row.key.startsWith("port:")) && typeof next.profile === "string") {
      next = { ...next, profile: targetProfile(next.profile).profileId };
    }
    make(row, nextKey, next);
  }
  if (semantic.size) throw new Error(`${tab.name}: new semantic rows require a fresh Sheet export`);
  const rowsOut = tab.rows.flatMap((cells, i) => changed.get(i + 1) ?? [cells]);
  if (part < 0 && rowsOut.some(cells => cells[partIndex])) rowsOut[0] = [...rowsOut[0]!, "part"];
  return { ...tab, rows: rowsOut };
}

export function migrateSheetTabs(input: readonly SheetTab[], mappings?: NativeVersionMappings): readonly SheetTab[] {
  const tabs = structuredClone(input);
  if (new Set(tabs.map(tab => tab.name)).size !== tabs.length) throw new Error("Duplicate Sheet tab names");
  const current = importSheetTabs0xy(tabs);
  if (current.ok) return tabs;
  const diagrams = tabs.filter(tab => tab.name !== METAMODELS_TAB && (markerOf(tab) || tab.rows.some(row => row.includes("engram.diagram"))));
  if (!diagrams.length) throw new Error("No diagram tabs in the workbook");
  const legacy = diagrams.map(tab => {
    const format = markerOf(tab)?.value.format;
    const baseline = format === `${SHEET_FORMAT_FAMILY}/1` || format === `${SHEET_FORMAT_FAMILY}/0.1.0`;
    return { tab, baseline, decoded: decodeForMigration(tab, baseline ? "migration" : false) };
  });
  const links = assembleBookLinks(legacy.map(({ decoded, tab }) => {
    if (decoded.sourceTab && decoded.rows.some(row => isSemantic(row.type, row.key))) throw new Error(`${tab.name} contains semantic rows beside a source link`);
    const source = decoded.sourceTab ? legacy.find(item => item.tab.name === decoded.sourceTab)?.decoded : decoded;
    if (source && (decoded.document.revision !== source.document.revision ||
        canonicalBytes(decoded.document.profileRefs) !== canonicalBytes(source.document.profileRefs)))
      throw new Error(`${tab.name} has contradictory source revision or profiles`);
    return { ...decoded, version: decoded.format, graphBytes: source ? canonicalBytes(source.document) : "" };
  }));
  if (!links.ok) throw new Error(`${links.tab}: ${links.code} ${links.subjectRef}`);
  if (legacy.every(tab => !tab.baseline)) {
    const old = importSheetTabsV2(diagrams);
    if (!old.ok) throw new Error(`Sheet workbook: ${old.reason ?? old.code} in ${old.tab ?? "unknown tab"}`);
  }
  const converted = new Map(legacy.map(({ tab, decoded, baseline }) => [tab.name, convertTab(tab, decoded, baseline, mappings)]));
  const mm = tabs.find(tab => tab.name === METAMODELS_TAB);
  if (mm) {
    const decoded = legacy.map(item => item.decoded);
    const viewKeys = decoded.map(tab => ({ views: Object.fromEntries(tab.rows.filter(row => row.type === "view" && row.key.startsWith("view:")).map(row => [row.key.slice(5), true])) }));
    converted.set(mm.name, migrateMetamodelTab(mm, sheetIndexTuples(decoded, viewKeys)));
  }
  const result = tabs.map(tab => converted.get(tab.name) ?? tab);
  const opened = importSheetTabs0xy(result);
  if (!opened.ok) throw new Error(`Converted Sheet workbook: ${opened.reason ?? opened.code} in ${opened.tab ?? "unknown tab"}`);
  return result;
}
