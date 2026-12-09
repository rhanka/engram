// S1: sheet-ontology shared types — §1.1 row kinds, §1.4 frozen limits,
// §3.1 pure API surface, §3.4 closed diagnostic codes. Zero runtime imports:
// type-only guardian edges (erased at emit), zero `node:*`.
import type { NativeSemanticDocument, NativeViewDocument } from "../ontology-guardian/diagram-native-types.js";
import type { DiagramProfileProjection } from "../ontology-guardian/digests.js";
import type { MappingEntry, Pin } from "../ontology-guardian/types.js";

export const MAX_ROWS_PER_TAB = 200_000;
export const MAX_PARTS_PER_KEY = 1_000;

export type SheetRowType = "meta" | "entity" | "relation" | "constraint" | "view";

export interface SheetCryptoPort {
  readonly sha256Hex: (utf8Text: string) => string;
}

export interface SheetTab {
  readonly name: string;
  readonly rows: readonly (readonly string[])[];
}

export interface DiagramTabMeta {
  readonly format: "engram.sheet-diagram/1";
  readonly documentId: string;
  readonly revision: number;
  readonly schemaVersion: { readonly major: number; readonly minor: number };
  readonly metamodel: string;
  readonly ref: string;
  readonly contentDigest?: string;
  readonly profileRefs?: readonly string[];
  readonly extraMetamodels?: readonly { readonly metamodel: string; readonly ref: string; readonly contentDigest?: string }[];
  readonly viewKind?: "component" | "logical" | "deployment";
  readonly subjectRepos?: readonly string[];
  readonly language?: "fr" | "en";
  readonly ruleSheetPin?: Pin;
  readonly semanticSourceTab?: string;
  readonly viewSchemaVersion?: "1" | "2";
  readonly title?: string;
  readonly shortTitle?: string;
  readonly description?: string;
}

export interface PortableDiagramBundle {
  readonly document: NativeSemanticDocument;
  readonly view?: NativeViewDocument;
  readonly viewSchemaVersion?: "1" | "2";
  readonly layoutHints?: unknown;
  readonly folds?: unknown;
  readonly meta?: DiagramTabMeta;
}

export interface ExportStats {
  readonly rowCount: number;
  readonly splitKeyCount: number;
  readonly maxCellChars: number;
  readonly maxCellLineFeeds: number;
  readonly partColumnEmitted: boolean;
}

export type MetamodelLifecycle = "published" | "draft" | "deprecated" | "superseded";

export interface NativeProfilePin {
  readonly metamodel: string;
  readonly ref: string;
  readonly profileId: string;
  readonly lifecycle: MetamodelLifecycle;
  readonly contentDigest: string;
  readonly artifactDigest: string;
  readonly engramPackageVersion: string;
}

export type MetamodelNativeStatus = "native" | "native-draft" | "native-superseded" | "modified" | "custom-derived" | "custom-unlinked" | "invalid";

export interface SheetColumn {
  readonly header: string;
  readonly appliesTo: readonly SheetRowType[];
  readonly yamlPath: string;
  readonly mode: "derived" | "promoted";
}

export interface ResolvedMetamodel {
  readonly metamodel: string;
  readonly ref: string;
  readonly profileId: string;
  readonly contentDigest: string;
  readonly projection: DiagramProfileProjection | null;
  readonly sheetColumns: readonly SheetColumn[];
  readonly mapping: readonly MappingEntry[];
  readonly baseRef: { readonly metamodel: string; readonly ref: string; readonly contentDigest: string } | null;
  readonly nativeStatus: MetamodelNativeStatus;
  readonly pin: NativeProfilePin | null;
}

export type MetamodelPolicy = "allow" | "refuse-modified" | "refuse-non-native";

export interface MetamodelResolver {
  resolve(metamodel: string, ref: string): ResolvedMetamodel | null;
  resolveByProfileId(profileId: string): readonly ResolvedMetamodel[];
  listPins(): readonly NativeProfilePin[];
}

/** §1.2: the metamodels a tab resolves to — the primary plus every pinned or uniquely named secondary. */
export type ProfileMap = ReadonlyMap<string, ResolvedMetamodel>;

export type ProfileValidatorPort = (b: {
  readonly document: NativeSemanticDocument;
  readonly view?: NativeViewDocument;
  readonly meta: DiagramTabMeta;
}) => readonly SheetDiagnostic[];

export interface ValuePolicyContext {
  readonly direction: "import" | "export";
  readonly tabName?: string;
  readonly row?: number;
  readonly rowType: SheetRowType | "metamodel";
  readonly key: string;
  readonly profile?: string;
  readonly recordType?: string;
  readonly path: string;
  readonly value: unknown;
}

export type ValuePolicyHook = (ctx: ValuePolicyContext) => readonly SheetDiagnostic[];

export const SHEET_DIAGNOSTIC_CODES = Object.freeze([
  "sheet-header-invalid", "sheet-marker-missing", "sheet-format-unsupported",
  "sheet-unknown-row-type", "sheet-invalid-key", "sheet-duplicate-key",
  "sheet-part-sequence-invalid", "sheet-cell-limit-exceeded", "sheet-cell-type-invalid",
  "sheet-unicode-invalid", "sheet-yaml-syntax", "sheet-yaml-not-mapping",
  "sheet-yaml-duplicate-key", "sheet-yaml-alias-forbidden", "sheet-yaml-tag-forbidden",
  "sheet-yaml-multi-doc", "sheet-column-value-conflict", "sheet-meta-field-invalid",
  "sheet-metamodel-unresolved", "sheet-metamodel-invalid", "sheet-metamodel-digest-mismatch",
  "sheet-attribute-codec-error", "sheet-dangling-reference", "sheet-duplicate-document-id",
  "sheet-semantic-shape-invalid", "sheet-policy-hook-error",
  "sheet-index-stale", "sheet-marker-misplaced",
] as const);

export type SheetDiagnosticCode = (typeof SHEET_DIAGNOSTIC_CODES)[number];

export interface SheetDiagnostic {
  readonly origin: "engram";
  readonly severity: "error" | "info";
  readonly code: SheetDiagnosticCode;
  readonly nativeCode: string;
  readonly path: string;
  readonly subjectRef: string;
  readonly message: string;
  readonly tab?: string;
  readonly row?: number;
  readonly column?: number;
}
