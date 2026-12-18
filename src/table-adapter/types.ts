import type { NativeSemanticDocument } from "../ontology-guardian/diagram-native-types.js";

/** Cached scalar values only. null is blank, undefined is unavailable. */
export interface TableRow {
  readonly row: number;
  readonly values: readonly (string | number | boolean | null | undefined)[];
}
export interface TableTab {
  readonly name: string;
  readonly headers: readonly string[];
  readonly rows: readonly TableRow[];
}
export interface WorkbookSnapshot {
  readonly revision: string;
  /** Lowercase SHA-256 of the original artifact, supplied by the host. */
  readonly digest: string;
  readonly tabs: readonly TableTab[];
}

export interface EndMapping {
  readonly column: string;
  readonly role: string;
  readonly domain: string;
  readonly type: string;
}
export type TableRule = {
  readonly domain: string;
  readonly type: string;
  readonly key: string;
  readonly attributes?: Readonly<Record<string, { readonly column: string; readonly kind: "text" | "boolean" }>>;
  readonly score?: string;
  /** Additional literal null tokens, beyond null and the empty string. */
  readonly nulls?: readonly string[];
} & ({ readonly kind: "entity" } | {
  readonly kind: "relation";
  readonly source: EndMapping;
  readonly target: EndMapping;
});

export interface TableMapping {
  readonly version: 1;
  /** Use a distinct namespace per independent workbook partition. */
  readonly namespace: string;
  readonly profile: string;
  readonly tabs: Readonly<Record<string, TableRule | "excluded">>;
}

export type TableDiagnostic = { tab: string } & (
  | { code: "missing-tab" }
  | { code: "skipped-tab"; reason: "unmapped" | "excluded" }
  | { code: "changed-header"; column: string }
  | { code: "missing-cache" | "missing-key" | "lossy-key" | "invalid-field"; cell: string }
  | { code: "duplicate-key"; cell: string; nativeId: string }
  | { code: "reversed-ends"; cells: [string, string]; nativeId: string }
  | { code: "ambiguous-end" | "dangling-end" | "wrong-end-type"; cell: string; nativeId: string; reference: string }
);

export interface TableObservation {
  revision: string;
  digest: string;
  tab: string;
  row: number;
  nativeId: string;
  rawScore: number | null;
  cells: { key: string; source?: string; target?: string; score?: string; attributes: Record<string, string> };
}

export interface TabSummary {
  state: "mapped" | "missing" | "excluded" | "unresolved";
  rows: number;
  accepted: number;
}

export interface TableResult extends Pick<NativeSemanticDocument, "entities" | "relations"> {
  /** One source row per native assertion, keyed by its Engram ID. */
  observations: Record<string, TableObservation>;
  inventory: Record<string, TabSummary>;
  diagnostics: TableDiagnostic[];
}
