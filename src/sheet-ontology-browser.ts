// S9b: public subpath `@sentropic/engram/sheet-ontology/browser` (ESM, minified,
// self-contained for a Sheets add-on bundling it as inlined ESM in an
// HtmlService page — addendum H2/H3).
//
// Same import / validate / export API as the Node entry `./sheet-ontology`,
// minus `NODE_SHEET_CRYPTO_PORT` (no `node:crypto`) and minus the XSD surface.
// Hashing is a REQUIRED synchronous host port: `sha256Hex(text) => string`, no
// default to `node:crypto`, never Web Crypto (async). `createSheetOntologyBrowser`
// binds it once and refuses closedly when it is missing or malformed.
//
// B1: this module exports NO unbound port-carrying operation. Every operation whose surface admits
// `SheetCryptoPort` — classify, resolve, metamodel export and the diagram codec — is reached only through
// `createSheetOntologyBrowser`, whose every call carries the validated port; re-exporting the raw twin as
// well would hand a caller the copy that skips that validation. The module-level surface is the hash-free
// half of the codec. tests/sheet-ontology-browser.test.ts derives the list instead of naming it.
import { validateSheetTabsV2, importSheetTabsV2, exportSheetTabsV2, importSheetTabs0xy, exportSheetTabs0xy, type ImportSheetTabs0xyResult, type ImportSheetTabsV2Result, type ExportSheetTabsV2Result } from "./sheet-ontology/sheet-export-v2.js";
import { exportDiagramToSheetRows } from "./sheet-ontology/diagram-export.js";
import { importSheetRowsToDiagram } from "./sheet-ontology/diagram-import.js";
import { buildNativeMetamodelRows, buildNativeMetamodelRows0xy, exportMetamodelRows } from "./sheet-ontology/metamodel-export.js";
import { NATIVE_DIAGRAM_PROFILE_PINS } from "./sheet-ontology/metamodel-pins.js";
import { resolveNativeExactPin0xy, type NativePinClaim, type NativePinBytes, type NativeExactPinResolution } from "./sheet-ontology/native-exact-pins.js";
import { createMetamodelResolver } from "./sheet-ontology/metamodel-rows.js";
import { validateWorkbookTabs } from "./sheet-ontology/workbook-validate.js";
import type { ExportDiagramOptions, ExportDiagramResult } from "./sheet-ontology/diagram-export.js";
import type { ImportDiagramOptions, ImportDiagramResult } from "./sheet-ontology/diagram-import.js";
import type { ExportMetamodelOptions, ExportMetamodelResult, SheetMetamodelDeclaration } from "./sheet-ontology/metamodel-export.js";
import type { CreateMetamodelResolverResult } from "./sheet-ontology/metamodel-rows.js";
import type { ValidateWorkbookOptions, WorkbookValidationResult } from "./sheet-ontology/workbook-validate.js";
import type { MetamodelResolver, NativeProfilePin, PortableDiagramBundle, SheetCryptoPort, SheetTab } from "./sheet-ontology/types.js";
import { exportSemanticSheet, importSemanticSheet, SemanticSheetRefusal, type SemanticSheetOptions } from "./bpmn-profile/semantic-sheet.js";
import { BpmnExchangeRefusal, exchangeBpmnSheet, exportBpmnSheet, importBpmnSheet, projectBpmnXml, type BpmnExchangeOptions, type BpmnSheetExportInput } from "./bpmn-profile/index.js";
import type { NativeSemanticDocument, NativeSemanticDocument0xy } from "./ontology-guardian/diagram-native-types.js";

export { MAX_ROWS_PER_TAB, MAX_PARTS_PER_KEY, SHEET_DIAGNOSTIC_CODES } from "./sheet-ontology/types.js";
export { EXPORT_MAX_CELL_CHARS, EXPORT_MAX_CELL_LFS, parseYamlCell, canonicalJsonBytes, splitCellParts, joinCellParts } from "./sheet-ontology/yaml-cell.js";
export { stringifyYamlCell } from "./sheet-ontology/yaml-emit.js";
export { deriveMajor, NATIVE_DIAGRAM_PROFILE_PINS, expandMatrixEncoding } from "./sheet-ontology/metamodel-pins.js";
export { FORMAT, isRecord, asArray, contentPreimage, parseMetamodelRows, checkValue } from "./sheet-ontology/metamodel-rows.js";
export { diffMetamodelCore } from "./sheet-ontology/metamodel-diff-core.js";
export { diffMetamodelAgainstNative, diffMetamodelAgainstNative0xy } from "./sheet-ontology/metamodel-diff.js";
export { exportBaselineTab, ordered, toPointer, sortDiagnostics } from "./sheet-ontology/diagram-export.js";
export { stringifyHostRows } from "./sheet-ontology/diagram-import.js";
export { METAMODELS_TAB, INDEX_FORMAT, isDiagramTab } from "./sheet-ontology/workbook-validate.js";
export { importSharedSemanticTab, flattenSharedSemanticTab } from "./sheet-ontology/shared-semantics.js";
export type { SheetCryptoPort, SheetTab, PortableDiagramBundle, MetamodelResolver, NativeProfilePin, SheetDiagnostic } from "./sheet-ontology/types.js";
export { SemanticSheetRefusal } from "./bpmn-profile/semantic-sheet.js";
export { BpmnExchangeRefusal } from "./bpmn-profile/index.js";
export type { SemanticSheetRefusalDetail } from "./bpmn-profile/semantic-sheet.js";
export { LinkedRefusal } from "./retrieval/linked/refusal.js";
/** The BPMN semantic-sheet options a browser caller may set: the bound port replaces any `crypto`. */
export type BrowserSemanticSheetOptions = Omit<SemanticSheetOptions, "crypto">;
export type BrowserBpmnExchangeOptions = Omit<BpmnExchangeOptions, "crypto">;

/** The API `createSheetOntologyBrowser` binds to one host port. */
export interface SheetOntologyBrowser {
  validateSheetTabsV2(tabs: readonly SheetTab[]): ReturnType<typeof validateSheetTabsV2>;
  importSheetTabsV2(tabs: readonly SheetTab[]): ImportSheetTabsV2Result;
  exportSheetTabsV2(tabs: readonly SheetTab[]): ExportSheetTabsV2Result;
  importSheetTabs0xy(tabs: readonly SheetTab[]): ImportSheetTabs0xyResult;
  exportSheetTabs0xy(tabs: readonly SheetTab[]): ExportSheetTabsV2Result;
  readonly crypto: SheetCryptoPort;
  readonly nativeProfilePins: readonly NativeProfilePin[];
  resolveNativeExactPin0xy(claim: NativePinClaim & { readonly namespace: string }, bytes?: NativePinBytes): NativeExactPinResolution;
  createMetamodelResolver(rows: readonly (readonly string[])[], pins?: readonly NativeProfilePin[]): CreateMetamodelResolverResult;
  importSheetRowsToDiagram(rawRows: readonly (readonly unknown[])[], resolver: MetamodelResolver, options?: ImportDiagramOptions): ImportDiagramResult;
  validateWorkbookTabs(tabs: readonly SheetTab[], resolver: MetamodelResolver, options?: ValidateWorkbookOptions): WorkbookValidationResult;
  exportDiagramToSheetRows(bundle: PortableDiagramBundle, resolver: MetamodelResolver, options?: ExportDiagramOptions): ExportDiagramResult;
  exportMetamodelRows(declarations: readonly SheetMetamodelDeclaration[], options?: ExportMetamodelOptions): ExportMetamodelResult;
  buildNativeMetamodelRows0xy(options?: ExportMetamodelOptions): ExportMetamodelResult;
  buildNativeMetamodelRows(options?: ExportMetamodelOptions): ExportMetamodelResult;
  importSemanticSheet(bytes: Uint8Array, options?: BrowserSemanticSheetOptions): ReturnType<typeof importSemanticSheet>;
  exportSemanticSheet(document: NativeSemanticDocument | NativeSemanticDocument0xy, options?: BrowserSemanticSheetOptions): ReturnType<typeof exportSemanticSheet>;
  projectBpmnXml(bytes: Uint8Array, options?: Pick<BrowserBpmnExchangeOptions, "completeDefaults">): ReturnType<typeof projectBpmnXml>;
  importBpmnSheet(bytes: Uint8Array, options?: BrowserBpmnExchangeOptions): ReturnType<typeof importBpmnSheet>;
  exportBpmnSheet(input: BpmnSheetExportInput, options?: BrowserBpmnExchangeOptions): ReturnType<typeof exportBpmnSheet>;
  exchangeBpmnSheet(input: Uint8Array | BpmnSheetExportInput, options?: BrowserBpmnExchangeOptions): ReturnType<typeof exchangeBpmnSheet>;
}

/** SHA-256 of the empty string: the vector that decides whether a port hashes at all (m1). */
const EMPTY_SHA256 = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
/** SHA-256 of `abc`: one ASCII vector, so 64 hex-looking characters are not accepted as a digest (m1). */
const ASCII_SHA256 = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";

/**
 * H2: the port must be synchronous and total. It is proved once, against two published vectors — the
 * empty string and `abc` — before a whole workbook is pushed through it: a promise, an async function,
 * a non-hex answer or a port that merely looks like a digest refuses instead of corrupting every digest.
 */
export function requireSheetCryptoPort(crypto: SheetCryptoPort): SheetCryptoPort {
  if (crypto === null || typeof crypto !== "object" || typeof crypto.sha256Hex !== "function") {
    throw new Error("sheet-crypto-port-missing: createSheetOntologyBrowser requires a synchronous sha256Hex(text: string): string port (H2)");
  }
  for (const [text, expected] of [["", EMPTY_SHA256], ["abc", ASCII_SHA256]] as const) {
    let probe: unknown;
    try {
      probe = crypto.sha256Hex(text);
    } catch (error) {
      throw new Error(`sheet-crypto-port-invalid: sha256Hex("${text}") threw: ${(error as Error).message}`);
    }
    if (typeof probe !== "string" || !/^[0-9a-f]{64}$/.test(probe)) {
      throw new Error(`sheet-crypto-port-invalid: sha256Hex("${text}") must return 64 lowercase hex digits, synchronously (H2)`);
    }
    if (probe !== expected) {
      throw new Error(`sheet-crypto-port-invalid: sha256Hex("${text}") is not SHA-256: expected ${expected}, got ${probe} (m1)`);
    }
  }
  return crypto;
}

/**
 * Review r1 MAJOR-1: spreading caller options runs their getters and Proxy traps, so it happens inside a catch.
 * X1: refusals pass through with their `path`, `message` and `rule`; the guard adds a fixed message and never
 * reads the thrown value, so no caller stack or text crosses the boundary.
 */
function semantic<T>(run: () => T): T | SemanticSheetRefusal {
  try { return run(); } catch { return new SemanticSheetRefusal("internal-error", { message: "unexpected failure while reading the BPMN semantic sheet options" }); }
}
function exchange<T>(run: () => T): T | BpmnExchangeRefusal {
  try { return run(); } catch { return new BpmnExchangeRefusal("internal-error"); }
}

/** Browser entry: one required host port, everything the sheet codec hashes goes through it. */
export function createSheetOntologyBrowser(crypto: SheetCryptoPort): SheetOntologyBrowser {
  const port = requireSheetCryptoPort(crypto);
  return Object.freeze({
    validateSheetTabsV2: (tabs: readonly SheetTab[]) => validateSheetTabsV2(tabs, port),
    importSheetTabsV2: (tabs: readonly SheetTab[]) => importSheetTabsV2(tabs, port),
    exportSheetTabsV2: (tabs: readonly SheetTab[]) => exportSheetTabsV2(tabs, port),
    importSheetTabs0xy: (tabs: readonly SheetTab[]) => importSheetTabs0xy(tabs, port),
    exportSheetTabs0xy: (tabs: readonly SheetTab[]) => exportSheetTabs0xy(tabs, port),
    crypto: port,
    nativeProfilePins: NATIVE_DIAGRAM_PROFILE_PINS,
    resolveNativeExactPin0xy: (claim: NativePinClaim & { readonly namespace: string }, bytes?: NativePinBytes) =>
      resolveNativeExactPin0xy(claim, port, bytes),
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
    buildNativeMetamodelRows0xy: (options?: ExportMetamodelOptions) => buildNativeMetamodelRows0xy({ ...options, crypto: port }),
    buildNativeMetamodelRows: (options?: ExportMetamodelOptions) => buildNativeMetamodelRows({ ...options, crypto: port }),
    importSemanticSheet: (bytes: Uint8Array, options?: BrowserSemanticSheetOptions) => semantic(() => importSemanticSheet(bytes, { ...options, crypto: port })),
    exportSemanticSheet: (document: NativeSemanticDocument | NativeSemanticDocument0xy, options?: BrowserSemanticSheetOptions) =>
      semantic(() => exportSemanticSheet(document, { ...options, crypto: port })),
    projectBpmnXml: (bytes: Uint8Array, options?: Pick<BrowserBpmnExchangeOptions, "completeDefaults">) => projectBpmnXml(bytes, options),
    importBpmnSheet: (bytes: Uint8Array, options?: BrowserBpmnExchangeOptions) => exchange(() => importBpmnSheet(bytes, { ...options, crypto: port })),
    exportBpmnSheet: (input: BpmnSheetExportInput, options?: BrowserBpmnExchangeOptions) => exchange(() => exportBpmnSheet(input, { ...options, crypto: port })),
    exchangeBpmnSheet: (input: Uint8Array | BpmnSheetExportInput, options?: BrowserBpmnExchangeOptions) => exchange(() => exchangeBpmnSheet(input, { ...options, crypto: port })),
  });
}
