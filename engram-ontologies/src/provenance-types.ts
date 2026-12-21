/** Pure TypeScript types for `sentropic.ontology-provenance/v1`. */

export type SourceBasisV1 =
  | "free-regime/engram-authored"
  | "public-legislation-or-regulator-open-text/engram-structured"
  | "public-architecture-framework/engram-clean-room-modeling";

export interface HeuristicExceptionV1 {
  readonly heuristic: string;
  readonly ontologyId: string;
  readonly reason: string;
  readonly approvedBy: string;
}

export interface CodeAuditV1 {
  readonly auditedPaths: readonly string[];
  readonly moduleCount: number;
  readonly auditor: string;
  readonly auditedAt: string;
  readonly finding: string;
}

export interface ProvenanceRecordV1 {
  readonly format: "sentropic.ontology-provenance/v1";
  readonly ontologyId: string;
  readonly ontologyVersion: string;
  readonly rawProfileVersion?: string;
  readonly author: string;
  readonly attester: string;
  readonly attestedAt: string;
  readonly lineage: string;
  readonly licence: "MIT";
  readonly sourceBasis: SourceBasisV1;
  readonly licensedStandardContent: "none";
  readonly cleanRoomAttestation: {
    readonly noVerbatimStandardDefinitions: boolean;
    readonly noLicensedCodeLists: boolean;
    readonly noLicensedMessageSchemas: boolean;
    readonly emptyMetamodelOrCleanRoomDomain: boolean;
  };
  readonly codeAudit?: CodeAuditV1;
  readonly publicRegimeReferences: readonly string[];
  readonly heuristicExceptions: readonly HeuristicExceptionV1[];
}
