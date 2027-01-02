// S9: public subpath `@sentropic/engram/sheet-ontology` (ESM+CJS via tsup).
// Re-exports the public API of the merged S1-S8b sheet-ontology modules.
// Zero `node:*` imports here; the Node crypto port lives in node-crypto.ts.
export { MAX_ROWS_PER_TAB, MAX_PARTS_PER_KEY, SHEET_DIAGNOSTIC_CODES } from "./types.js";
export type { SheetRowType, SheetCryptoPort, SheetTab, DiagramTabMeta, PortableDiagramBundle, ExportStats, MetamodelLifecycle,
  NativeProfilePin, MetamodelNativeStatus, SheetColumn, ResolvedMetamodel, MetamodelPolicy, MetamodelResolver, ProfileMap,
  ProfileValidatorPort, ValuePolicyContext, ValuePolicyHook, SheetDiagnosticCode, SheetDiagnostic } from "./types.js";
export { EXPORT_MAX_CELL_CHARS, EXPORT_MAX_CELL_LFS, parseYamlCell, canonicalJsonBytes, splitCellParts, joinCellParts } from "./yaml-cell.js";
export type { YamlCellResult, SplitCellResult, SplitOptions } from "./yaml-cell.js";
export { stringifyYamlCell } from "./yaml-emit.js";
export { NODE_SHEET_CRYPTO_PORT } from "./node-crypto.js";
export { deriveMajor, NATIVE_DIAGRAM_PROFILE_PINS, expandMatrixEncoding } from "./metamodel-pins.js";
export type { MatrixEncodingInput, MatrixTuple } from "./metamodel-pins.js";
export { resolveNativeExactPin0xy } from "./native-exact-pins.js";
export type { NativePinClaim, NativePinBytes, NativeExactPinResolution } from "./native-exact-pins.js";
export { FORMAT, isRecord, asArray, contentPreimage, parseMetamodelRows, checkValue, classifyMetamodelRow, createMetamodelResolver } from "./metamodel-rows.js";
export type { ParsedMetamodelRow, ParseMetamodelResult, ClassifyMetamodelResult, CreateMetamodelResolverResult } from "./metamodel-rows.js";
export { exportMetamodelRows, buildNativeMetamodelRows, buildNativeMetamodelRows0xy } from "./metamodel-export.js";
export type { SheetMetamodelDeclaration, ExportMetamodelOptions, ExportMetamodelResult } from "./metamodel-export.js";
export { diffMetamodelCore } from "./metamodel-diff-core.js";
export type { GapKind as CoreGapKind, GapEntry as CoreGapEntry } from "./metamodel-diff-core.js";
export { diffMetamodelAgainstNative, diffMetamodelAgainstNative0xy } from "./metamodel-diff.js";
export type { GapKind, GapEntry, RenameSuggestion, MetamodelGapReport, MetamodelGapReport0xy, DiffOptions } from "./metamodel-diff.js";
export { attributeSchemasOf, roleSchemasOf, forbiddenNumericSpelling, decodeAttributes, encodeAttributes, decodeEndpoints,
  encodeEndpoints } from "./value-codec.js";
export type { RoleSchema, StructResolver, CodecResult } from "./value-codec.js";
export { exportDiagramToSheetRows, ordered, toPointer, sortDiagnostics } from "./diagram-export.js";
export type { ExportDiagramOptions, ExportDiagramResult, PreparedRow } from "./diagram-export.js";
export { importSheetRowsToDiagram, stringifyHostRows } from "./diagram-import.js";
export type { ImportDiagramOptions, ImportDiagramResult, MetamodelPolicyRefusal, HostHeaderSpec, StringifyHostResult } from "./diagram-import.js";
export { METAMODELS_TAB, INDEX_FORMAT, isDiagramTab, validateWorkbookTabs } from "./workbook-validate.js";
export type { WorkbookTabKind, WorkbookDiagramTab, WorkbookTabOutcome, WorkbookValidationResult, ValidateWorkbookOptions } from "./workbook-validate.js";
export { importSharedSemanticTab, flattenSharedSemanticTab } from "./shared-semantics.js";
export type { FlattenSharedOptions } from "./shared-semantics.js";
export { KIND_TO_CODEC_KEY, buildProfileDocs } from "./profile-docs.js";
export type { ProfileDocsExample, ProfileDocsOverlay, ValueCodecKey } from "./profile-docs.js";
export { ARCHIMATE_V2_DOCS_OVERLAY, buildArchimateDocs } from "./archimate-docs-overlay.js";
export { MARKER_FORMAT, MARKER_DOCUMENT_ID, markerSchema, markerCell } from "./docs-marker.js";
export type { MarkerPin, MarkerSchema } from "./docs-marker.js";
export { validateSheetTabsV2, type ValidateSheetTabsV2Result } from "./sheet-validate-v2.js";
export { exportBaselineTab } from "./diagram-export.js";
export { importSheetTabsV2, exportSheetTabsV2, importSheetTabs0xy, exportSheetTabs0xy } from "./sheet-export-v2.js";
export type { ImportSheetTabsV2Result, ExportSheetTabsV2Result, ImportSheetTabs0xyResult, SheetImport0xyBundle } from "./sheet-export-v2.js";
export type { SheetImportV2Bundle, SheetImportV2View, SheetImportV2Layout } from "./sheet-import-v2.js";
