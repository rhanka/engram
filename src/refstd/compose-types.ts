// Closed types for reference-standard@1 mapping composition (lot N4).
import type { EngramDiagnostic } from "../ontology-guardian/diagnostics.js";
import type { RefstdDiagnosticCode } from "./codes.js";
import type { DerivedMatch } from "./compose-table.js";
import type { MappingBasis, MappingRow } from "./mapping-types.js";

export type RefstdComposeCode =
  | RefstdDiagnosticCode
  | "refstd-compose-conflict"
  | "refstd-mapping-contradiction";

export interface OrgToCoreMappingInput {
  readonly coreDigest: string;
  readonly rows: readonly MappingRow[];
}

export interface BridgeReleasePin {
  readonly standard: string;
  readonly version: string;
}

export interface BridgeMappingInput {
  readonly coreDigest: string;
  readonly registryDigest: string;
  readonly rows: readonly MappingRow[];
  readonly pinnedReleases?: readonly BridgeReleasePin[];
}

export interface ComposeOptions {
  readonly direct?: readonly MappingRow[];
  readonly expectedCoreDigest?: string;
  readonly expectedRegistryDigest?: string;
}

export type ComposedRowOrigin = "derived" | "direct" | "specific-override";

export interface ComposedMappingRow {
  readonly id: string;
  readonly org_ref: string;
  readonly reference_ref: string;
  readonly reference_standard: string;
  readonly reference_version: string;
  readonly match: DerivedMatch;
  readonly origin: ComposedRowOrigin;
  readonly coreIds: readonly string[];
  readonly basis?: MappingBasis;
  readonly note: string;
}

export interface ComposeSummary {
  readonly total: number;
  readonly covered: number;
  readonly absent: number;
  readonly undetermined: number;
}

export interface ComposeMappingsResult {
  readonly ok: boolean;
  readonly coreDigest: string;
  readonly registryDigest: string;
  readonly rows: readonly ComposedMappingRow[];
  readonly summary: ComposeSummary;
  readonly diagnostics: readonly EngramDiagnostic[];
}
