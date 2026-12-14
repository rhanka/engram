// Closed types and contracts for reference-standard@1 gap output (lot R6).
import type { EngramDiagnostic } from "../ontology-guardian/diagnostics.js";
import type { Pin } from "../ontology-guardian/types.js";
import type { ReferenceReceipt, RefstdCheckInput } from "./check.js";
import type { Multiplicity } from "./row-types.js";

export const GAP_SCHEMA_V1 = "engram.refstd-gap/1" as const;
export const REF_GAP_STATUSES = ["covered", "partial", "absent", "unmapped", "not-assessable"] as const;
export const ORG_GAP_STATUSES = ["aligned", "partial", "specific", "unmapped"] as const;
export const GAP_FINDING_CODES = ["F1", "F2", "F3", "F4", "F5", "F6"] as const;

export type RefGapStatus = (typeof REF_GAP_STATUSES)[number];
export type OrgGapStatus = (typeof ORG_GAP_STATUSES)[number];
export type GapFindingCode = (typeof GAP_FINDING_CODES)[number];

export interface GapReferenceInput extends RefstdCheckInput {
  readonly receipt?: ReferenceReceipt;
}

export interface GapOrganisationNode {
  readonly id: string;
  readonly label?: string;
  readonly type?: string;
  readonly node_type?: string;
  readonly layer?: string;
  readonly layerKind?: string;
  readonly definition?: string;
}

export interface GapOrganisationEdge {
  readonly id?: string;
  readonly type?: string;
  readonly relation?: string;
  readonly source: string;
  readonly target: string;
  readonly source_multiplicity?: Multiplicity | string;
  readonly target_multiplicity?: Multiplicity | string;
}

export interface GapOrganisationInput {
  readonly profile?: { readonly id?: string; readonly version?: string; readonly profile_hash?: string };
  readonly profileId?: string;
  readonly profileVersion?: string;
  readonly digest?: string;
  readonly nodes: readonly GapOrganisationNode[];
  readonly edges?: readonly GapOrganisationEdge[];
  readonly relations?: readonly GapOrganisationEdge[];
}

export interface GapOptions {
  readonly receipt?: ReferenceReceipt;
  readonly reviewedAbsentRefIds?: readonly string[];
  readonly reviewedRefIds?: readonly string[];
  readonly reviewedRefLayerIds?: readonly string[];
}

export interface GapHeader {
  readonly schema: typeof GAP_SCHEMA_V1;
  readonly reference: {
    readonly standards: readonly { readonly id: string; readonly version: string }[];
    readonly digest: string;
  };
  readonly organisation: { readonly profileId: string; readonly version: string; readonly digest: string };
  readonly mappings: { readonly count: number; readonly digest: string };
  readonly rules: Pin;
}

export interface GapReferenceNodeEntry {
  readonly id: string;
  readonly label: string;
  readonly type: string;
  readonly standard: string;
  readonly version: string;
  readonly layer: string;
  readonly layerKind: string;
  readonly status: RefGapStatus;
  readonly mappedOrgRefs: readonly string[];
}

export interface GapOrganisationNodeEntry {
  readonly id: string;
  readonly label: string;
  readonly type: string;
  readonly status: OrgGapStatus;
  readonly mappedRefRefs: readonly string[];
}

export interface GapLayerCounts {
  readonly layerId: string;
  readonly layerLabel: string;
  readonly kind: string;
  readonly standard: string;
  readonly total: number;
  readonly covered: number;
  readonly partial: number;
  readonly absent: number;
  readonly unmapped: number;
  readonly notAssessable: number;
  readonly assessable: number;
  readonly coverageRatio: number | null;
}

export interface GapSummary {
  readonly reference: {
    readonly total: number;
    readonly covered: number;
    readonly partial: number;
    readonly absent: number;
    readonly unmapped: number;
    readonly notAssessable: number;
    readonly assessable: number;
  };
  readonly organisation: {
    readonly total: number;
    readonly aligned: number;
    readonly partial: number;
    readonly specific: number;
    readonly unmapped: number;
  };
}

export interface GapFinding {
  readonly code: GapFindingCode;
  readonly kind: string;
  readonly subjectRef: string;
  readonly relatedRefs: readonly string[];
  readonly message: string;
}

export interface RefstdGapReport {
  readonly header: GapHeader;
  readonly summary: GapSummary;
  readonly layers: readonly GapLayerCounts[];
  readonly referenceNodes: readonly GapReferenceNodeEntry[];
  readonly organisationNodes: readonly GapOrganisationNodeEntry[];
  readonly findings: readonly GapFinding[];
}

export type GapResult =
  | { readonly ok: true; readonly gap: RefstdGapReport; readonly canonicalBytes: string }
  | { readonly ok: false; readonly diagnostics: readonly EngramDiagnostic[] };
