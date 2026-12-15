// Closed types and column constants for reference-standard@1 mappings (lot R5).
import type { EngramDiagnostic } from "../ontology-guardian/diagnostics.js";
import type { NodeRow, StandardRow } from "./rows.js";

export const MAPPING_MATCH_VALUES = Object.freeze(["same", "org-broader", "org-narrower", "partial", "no-counterpart"] as const);
export type MappingMatch = (typeof MAPPING_MATCH_VALUES)[number];

export const MAPPING_BASIS_VALUES = Object.freeze(["label", "definition", "structure", "expert"] as const);
export type MappingBasis = (typeof MAPPING_BASIS_VALUES)[number];

export const MAPPING_COLUMNS = Object.freeze([
  "id",
  "org_ref",
  "reference_ref",
  "reference_standard",
  "reference_version",
  "match",
  "basis",
  "note",
] as const);

export interface MappingRow {
  readonly id: string;
  readonly org_ref: string;
  readonly reference_ref: string;
  readonly reference_standard: string;
  readonly reference_version: string;
  readonly match: MappingMatch;
  readonly basis: MappingBasis;
  readonly note: string;
}

export type MappingReferenceInput =
  | readonly NodeRow[]
  | {
      readonly nodes: readonly NodeRow[];
      readonly standards?: readonly StandardRow[];
      readonly standardVersions?: Readonly<Record<string, string>>;
    };

export interface CheckMappingsResult {
  readonly ok: boolean;
  readonly rows: readonly MappingRow[];
  readonly diagnostics: readonly EngramDiagnostic[];
}
