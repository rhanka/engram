import type { EngramDiagnostic } from "../ontology-guardian/diagnostics.js";

export type RefstdRowCode = "refstd-column-invalid" | "refstd-input-invalid";
export type RegistryTableKind = "node" | "standard" | "layer" | "relation";

export interface Multiplicity {
  readonly raw: string;
  readonly min: number;
  readonly max: number | null;
}

export interface CustodyRow {
  readonly id: string;
  readonly label: string;
  readonly version: string;
  readonly source_access: string;
  readonly license_status: string;
  readonly evidence: string;
  readonly source_ref: string;
  readonly definition: string;
}

export interface NodeRow extends CustodyRow {
  readonly type: string;
  readonly layer: string;
  readonly standard: string;
}

export interface StandardRow extends CustodyRow {
  readonly kind: string;
  readonly sector: string;
}

export interface LayerRow extends CustodyRow {
  readonly standard: string;
  readonly kind: string;
  readonly license_ref: string;
}

export interface RelationRow {
  readonly id: string;
  readonly type: string;
  readonly source: string;
  readonly target: string;
  readonly version: string;
  readonly evidence: string;
  readonly source_ref: string;
  readonly source_multiplicity?: Multiplicity;
  readonly target_multiplicity?: Multiplicity;
}

export interface ParseRowsResult<T> {
  readonly ok: boolean;
  readonly columns: readonly string[];
  readonly rows: readonly T[];
  readonly diagnostics: readonly EngramDiagnostic[];
}

const CUSTODY_COLS = ["version", "source_access", "license_status", "evidence", "source_ref", "definition"] as const;

export const CLOSED_TABLE_COLUMNS: Readonly<Record<RegistryTableKind, readonly string[]>> = Object.freeze({
  node: Object.freeze(["id", "label", "type", "layer", "standard", ...CUSTODY_COLS]),
  standard: Object.freeze(["id", "label", "kind", "sector", ...CUSTODY_COLS]),
  layer: Object.freeze(["id", "label", "standard", "kind", "license_ref", ...CUSTODY_COLS]),
  relation: Object.freeze(["id", "type", "source", "target", "version", "evidence", "source_ref", "source_multiplicity", "target_multiplicity"]),
});

export const REQUIRED_COLUMNS: Readonly<Record<RegistryTableKind, readonly string[]>> = Object.freeze({
  node: Object.freeze(["id"]),
  standard: Object.freeze(["id"]),
  layer: Object.freeze(["id"]),
  relation: Object.freeze(["id", "type", "source", "target"]),
});
