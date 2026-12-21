/** Pure TypeScript types for `sentropic.ontology-view/v1` (zero presentation fields). */

import type {
  ArtifactRefV1,
  DependencyRefV1,
  LifecycleFieldsV1,
} from "./catalogue-types.js";

/**
 * Projection vocabulary v1 for `relationTypes[].kind`:
 * - `"foreign-key"`: `engram.data-model/0.1.0` relation bound via `node_types.<src>.references[]`.
 * - `"join-table"`: `engram.data-model/0.1.0` relation declaring `attributes`, `key`, and `endpoints`.
 * - `"profile-relation"`: `engram.profile/v0` (or metamodel without FK/join-table fields) `relation_types` entry.
 */
export type ViewRelationKindV1 = "foreign-key" | "join-table" | "profile-relation";

export interface ViewDigestsV1 {
  readonly contentDigest: string;
  readonly manifestSha256?: string;
  readonly bundleDigest?: string;
}

export interface ViewClassHierarchyClassV1 {
  readonly parent?: string | null;
  readonly label?: string | null;
  readonly member_node_types?: readonly string[];
  readonly member_hierarchies?: readonly string[];
}

export interface ViewClassHierarchyV1 {
  readonly id: string;
  readonly relation_type?: string;
  readonly membership_relation_type?: string;
  readonly classes?: Readonly<Record<string, ViewClassHierarchyClassV1>>;
}

export interface ViewPartitionV1 {
  readonly id: string;
  readonly nodeTypeIds: readonly string[];
}

export interface ViewAttributeV1 {
  readonly name: string;
  readonly logicalType: string;
  readonly required: boolean;
  readonly unique?: boolean;
  readonly enumRef?: string;
}

export interface ViewNodeTypeV1 {
  readonly id: string;
  readonly label?: string;
  readonly aliases?: readonly string[];
  readonly domainOrPartition?: string;
  readonly primaryKey: readonly string[];
  readonly attributes: readonly ViewAttributeV1[];
}

export interface ViewFkColumnV1 {
  readonly sourceAttr: string;
  readonly targetAttr: string;
}

export interface ViewCardinalityBoundV1 {
  readonly min: number;
  readonly max: number | "many";
}

export interface ViewCardinalityV1 {
  readonly out?: ViewCardinalityBoundV1;
  readonly in?: ViewCardinalityBoundV1;
}

export interface ViewRelationTypeV1 {
  readonly id: string;
  readonly name?: string;
  readonly kind: ViewRelationKindV1;
  readonly sourceNodeTypeIds: readonly string[];
  readonly targetNodeTypeIds: readonly string[];
  readonly fkColumns?: readonly ViewFkColumnV1[];
  readonly cardinality?: ViewCardinalityV1;
  readonly required?: boolean;
  readonly manyToMany?: boolean;
}

export interface ViewEnumV1 {
  readonly id: string;
  readonly values: readonly string[];
}

/** Static schema-inspector projection; excludes counts, entryVersion, availableEditions, and presentation tokens. */
export type OntologyDetailViewV1 = LifecycleFieldsV1 & {
  readonly format: "sentropic.ontology-view/v1";
  readonly id: string;
  readonly pinId: string;
  readonly canonicalRef: string;
  readonly title: string;
  readonly description: string;
  readonly ontologyVersion: string;
  readonly rawProfileVersion: string;
  readonly defaultLanguage?: string;
  readonly licence: "MIT";
  readonly grammarFormat: string;
  readonly digests: ViewDigestsV1;
  readonly provenanceRef: ArtifactRefV1;
  readonly dependencies: readonly DependencyRefV1[];
  readonly classHierarchies: readonly ViewClassHierarchyV1[];
  readonly partitions: readonly ViewPartitionV1[];
  readonly nodeTypes: readonly ViewNodeTypeV1[];
  readonly relationTypes: readonly ViewRelationTypeV1[];
  readonly enums: readonly ViewEnumV1[];
  readonly discoveryProfile: Readonly<Record<string, unknown>> | null;
};
