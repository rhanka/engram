/** Pure TypeScript types for `sentropic.ontology-catalogue/v1`. */

export type {
  CodeAuditV1,
  HeuristicExceptionV1,
  ProvenanceRecordV1,
  SourceBasisV1,
} from "./provenance-types.js";

export type G0LifecycleV1 = "draft" | "published" | "deprecated" | "superseded";
export type DependencyRelationV1 = "derives-from" | "composes" | "bridges";

export type FileRoleV1 =
  | "profile-manifest"
  | "profile-data"
  | "semantics"
  | "discovery"
  | "readme"
  | "context-jsonld"
  | "archimate"
  | "provenance"
  | "view"
  | "supersedes"
  | "asset";

export interface SupersededRefV1 {
  readonly id: string;
  readonly ontologyVersion: string;
}

export type LifecycleFieldsV1 =
  | {
      readonly lifecycle: "draft" | "published";
      readonly deprecatedReason?: never;
      readonly deprecatedAt?: never;
      readonly supersededBy?: never;
    }
  | {
      readonly lifecycle: "deprecated";
      readonly deprecatedReason: string;
      readonly deprecatedAt: string;
      readonly supersededBy?: SupersededRefV1;
    }
  | {
      readonly lifecycle: "superseded";
      readonly supersededBy: SupersededRefV1;
      readonly deprecatedReason?: never;
      readonly deprecatedAt?: never;
    };

export interface ArtifactRefV1 {
  readonly path: string;
  readonly sha256: string;
}

export interface FileRefV1 {
  readonly path: string;
  readonly role: FileRoleV1;
  readonly sha256: string;
}

export interface DependencyRefV1 {
  readonly relation: DependencyRelationV1;
  readonly targetId: string;
  readonly targetVersion: string;
  readonly targetContentDigest: string;
}

export interface OptionalPackRefV1 {
  readonly id: string;
  readonly ontologyVersion: string;
  readonly availability: "private";
  readonly locator: { readonly repository: string; readonly path: string };
  readonly base: DependencyRefV1 & { readonly relation: "derives-from" };
  readonly baseBundleDigest: string;
  readonly bundleDigest: string;
}

export interface RegistryEntryLinkV1 {
  readonly kind: "ontology";
  readonly id: string;
  readonly entryVersion: string;
}

export interface EditionCountsV1 {
  readonly nodeTypes: number;
  readonly relationTypes: number;
  readonly expandedRelationPairs: number;
  readonly enums: number;
  readonly partitions: number;
}

export type OntologyEditionV1 = LifecycleFieldsV1 & {
  readonly id: string;
  readonly legacyIds: readonly string[];
  readonly canonicalRef: string;
  readonly title: string;
  readonly description: string;
  readonly ontologyVersion: string;
  readonly rawProfileVersion?: string;
  readonly profileDir: string;
  readonly licence: "MIT";
  readonly contentDigest: string;
  readonly manifestSha256: string;
  readonly bundleDigest?: string;
  readonly files: readonly FileRefV1[];
  readonly dependencies: readonly DependencyRefV1[];
  readonly optionalPack?: OptionalPackRefV1;
  readonly optionalPacks?: readonly OptionalPackRefV1[];
  readonly registryEntry: RegistryEntryLinkV1;
  readonly provenanceRef: ArtifactRefV1;
  readonly viewRef: ArtifactRefV1;
  readonly counts: EditionCountsV1;
};

export interface RetiredEditionV1 {
  readonly ontologyVersion: string;
  readonly rawProfileVersion?: string;
  readonly contentDigest: string;
  readonly retiredInCatalogueVersion: string;
  readonly reason: string;
  readonly supersededBy?: SupersededRefV1;
}

export interface OntologyRecordV1 {
  readonly id: string;
  readonly pinId: string;
  readonly title: string;
  readonly description: string;
  readonly latestVersion: string;
  readonly editions: readonly OntologyEditionV1[];
  readonly retiredVersions: readonly RetiredEditionV1[];
}

export interface OntologyCatalogueV1 {
  readonly format: "sentropic.ontology-catalogue/v1";
  readonly catalogueVersion: string;
  readonly packageName: "@sentropic/engram-ontologies";
  readonly licence: "MIT";
  readonly corePeerRange: string;
  readonly registryManifestPath: "registry/entries.v1.json";
  readonly registryManifestSha256: string;
  readonly ontologies: readonly OntologyRecordV1[];
}
