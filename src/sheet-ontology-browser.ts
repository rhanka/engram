// S9b: public subpath `@sentropic/engram/sheet-ontology/browser` (ESM, minified,
// self-contained for a Sheets add-on bundling it as inlined ESM in an
// HtmlService page — addendum H2/H3).
//
// Same import / validate / export API as the Node entry `./sheet-ontology`,
// minus `NODE_SHEET_CRYPTO_PORT` (no `node:crypto`) and minus the XSD surface.
// Hashing is a REQUIRED synchronous host port: `sha256Hex(text) => string`, no
// default to `node:crypto`, never Web Crypto (async). `createSheetOntologyBrowser`
// binds it once and refuses closedly when it is missing or malformed.
import { exportDiagramToSheetRows } from "./sheet-ontology/diagram-export.js";
import { importSheetRowsToDiagram } from "./sheet-ontology/diagram-import.js";
import { buildNativeMetamodelRows, exportMetamodelRows } from "./sheet-ontology/metamodel-export.js";
import { NATIVE_DIAGRAM_PROFILE_PINS } from "./sheet-ontology/metamodel-pins.js";
import { createMetamodelResolver } from "./sheet-ontology/metamodel-rows.js";
import { validateWorkbookTabs } from "./sheet-ontology/workbook-validate.js";
import type { ExportDiagramOptions, ExportDiagramResult } from "./sheet-ontology/diagram-export.js";
import type { ImportDiagramOptions, ImportDiagramResult } from "./sheet-ontology/diagram-import.js";
import type { ExportMetamodelOptions, ExportMetamodelResult, SheetMetamodelDeclaration } from "./sheet-ontology/metamodel-export.js";
import type { CreateMetamodelResolverResult } from "./sheet-ontology/metamodel-rows.js";
import type { ValidateWorkbookOptions, WorkbookValidationResult } from "./sheet-ontology/workbook-validate.js";
import type { MetamodelResolver, NativeProfilePin, PortableDiagramBundle, SheetCryptoPort, SheetTab } from "./sheet-ontology/types.js";

export { MAX_ROWS_PER_TAB, MAX_PARTS_PER_KEY, SHEET_DIAGNOSTIC_CODES } from "./sheet-ontology/types.js";
export { EXPORT_MAX_CELL_CHARS, EXPORT_MAX_CELL_LFS, parseYamlCell, canonicalJsonBytes, splitCellParts, joinCellParts } from "./sheet-ontology/yaml-cell.js";
export { stringifyYamlCell } from "./sheet-ontology/yaml-emit.js";
export { deriveMajor, NATIVE_DIAGRAM_PROFILE_PINS, expandMatrixEncoding } from "./sheet-ontology/metamodel-pins.js";
export { FORMAT, isRecord, asArray, contentPreimage, parseMetamodelRows, checkValue, classifyMetamodelRow } from "./sheet-ontology/metamodel-rows.js";
export { diffMetamodelCore } from "./sheet-ontology/metamodel-diff-core.js";
export { diffMetamodelAgainstNative } from "./sheet-ontology/metamodel-diff.js";
export { exportDiagramToSheetRows, ordered, toPointer, sortDiagnostics } from "./sheet-ontology/diagram-export.js";
export { importSheetRowsToDiagram, stringifyHostRows } from "./sheet-ontology/diagram-import.js";
export { exportMetamodelRows, buildNativeMetamodelRows } from "./sheet-ontology/metamodel-export.js";
export { METAMODELS_TAB, INDEX_FORMAT, isDiagramTab, validateWorkbookTabs } from "./sheet-ontology/workbook-validate.js";
export { importSharedSemanticTab, flattenSharedSemanticTab } from "./sheet-ontology/shared-semantics.js";
export type { SheetCryptoPort, SheetTab, PortableDiagramBundle, MetamodelResolver, NativeProfilePin, SheetDiagnostic } from "./sheet-ontology/types.js";

/** The API `createSheetOntologyBrowser` binds to one host port. */
export interface SheetOntologyBrowser {
  readonly crypto: SheetCryptoPort;
  readonly nativeProfilePins: readonly NativeProfilePin[];
  createMetamodelResolver(rows: readonly (readonly string[])[], pins?: readonly NativeProfilePin[]): CreateMetamodelResolverResult;
  importSheetRowsToDiagram(rawRows: readonly (readonly unknown[])[], resolver: MetamodelResolver, options?: ImportDiagramOptions): ImportDiagramResult;
  validateWorkbookTabs(tabs: readonly SheetTab[], resolver: MetamodelResolver, options?: ValidateWorkbookOptions): WorkbookValidationResult;
  exportDiagramToSheetRows(bundle: PortableDiagramBundle, resolver: MetamodelResolver, options?: ExportDiagramOptions): ExportDiagramResult;
  exportMetamodelRows(declarations: readonly SheetMetamodelDeclaration[], options?: ExportMetamodelOptions): ExportMetamodelResult;
  buildNativeMetamodelRows(options?: ExportMetamodelOptions): ExportMetamodelResult;
}

/**
 * H2: the port must be synchronous and total. It is proved once, on the empty
 * string, before a whole workbook is pushed through it: a promise, an async
 * function or a non-hex answer refuses instead of corrupting every digest.
 */
export function requireSheetCryptoPort(crypto: SheetCryptoPort): SheetCryptoPort {
  if (crypto === null || typeof crypto !== "object" || typeof crypto.sha256Hex !== "function") {
    throw new Error("sheet-crypto-port-missing: createSheetOntologyBrowser requires a synchronous sha256Hex(text: string): string port (H2)");
  }
  let probe: unknown;
  try {
    probe = crypto.sha256Hex("");
  } catch (error) {
    throw new Error(`sheet-crypto-port-invalid: sha256Hex("") threw: ${(error as Error).message}`);
  }
  if (typeof probe !== "string" || !/^[0-9a-f]{64}$/.test(probe)) {
    throw new Error('sheet-crypto-port-invalid: sha256Hex("") must return 64 lowercase hex digits, synchronously (H2)');
  }
  return crypto;
}

/** Browser entry: one required host port, everything the sheet codec hashes goes through it. */
export function createSheetOntologyBrowser(crypto: SheetCryptoPort): SheetOntologyBrowser {
  const port = requireSheetCryptoPort(crypto);
  return Object.freeze({
    crypto: port,
    nativeProfilePins: NATIVE_DIAGRAM_PROFILE_PINS,
    createMetamodelResolver: (rows: readonly (readonly string[])[], pins: readonly NativeProfilePin[] = NATIVE_DIAGRAM_PROFILE_PINS) =>
      createMetamodelResolver(rows, pins, port),
    importSheetRowsToDiagram: (rawRows: readonly (readonly unknown[])[], resolver: MetamodelResolver, options?: ImportDiagramOptions) =>
      importSheetRowsToDiagram(rawRows, resolver, { ...options, crypto: port }),
    validateWorkbookTabs: (tabs: readonly SheetTab[], resolver: MetamodelResolver, options?: ValidateWorkbookOptions) =>
      validateWorkbookTabs(tabs, resolver, { ...options, crypto: port }),
    exportDiagramToSheetRows: (bundle: PortableDiagramBundle, resolver: MetamodelResolver, options?: ExportDiagramOptions) =>
      exportDiagramToSheetRows(bundle, resolver, { ...options, crypto: port }),
    exportMetamodelRows: (declarations: readonly SheetMetamodelDeclaration[], options?: ExportMetamodelOptions) =>
      exportMetamodelRows(declarations, { ...options, crypto: port }),
    buildNativeMetamodelRows: (options?: ExportMetamodelOptions) => buildNativeMetamodelRows({ ...options, crypto: port }),
  });
}
