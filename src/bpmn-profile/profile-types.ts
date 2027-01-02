import type { ExcludedSlotsTable, TiersTable, TypeClass } from "./descriptor-core.js";
import { BPMN_PROFILE_ID, BPMN_PROFILE_ID_0_3_0, BPMN_PROFILE_VERSION_0_3_0 } from "./pins-constants.js";
import { isEngram0xyVersion } from "../sheet-ontology/format-version.js";

/** `<name>@<major>` profile identity matching diagram-core ProfileId. */
export type ProfileId = `${string}@${number}`;
export type PortDirection = "in" | "out" | "inout";
export type EndpointTargetKind = "entity" | "port" | "relation";

export type ScalarAttributeSchema =
  | { readonly kind: "text" | "boolean" | "date" }
  | {
    readonly kind: "quantity";
    readonly units: readonly string[];
    readonly integer?: boolean;
    readonly min?: number;
  }
  | { readonly kind: "enum"; readonly values: readonly string[] }
  | {
    readonly kind: "reference";
    readonly refKind: EndpointTargetKind;
    readonly targetTypes?: readonly string[];
  };

export type AttributeSchema = { readonly name: string; readonly required?: boolean } & (
  | ScalarAttributeSchema
  | { readonly kind: "collection"; readonly item: ScalarAttributeSchema; readonly maxItems: number }
);

export interface EntityTypeDeclaration {
  readonly id: string;
  readonly label: string;
  readonly attributes: readonly AttributeSchema[];
  readonly abstract?: boolean;
  readonly container?: boolean;
  readonly foldable?: boolean;
  readonly supertypes?: readonly string[];
}

export interface PortTypeDeclaration {
  readonly id: string;
  readonly label: string;
  readonly directions: readonly PortDirection[];
  readonly attributes?: readonly AttributeSchema[];
}

export interface RelationRoleDeclaration {
  readonly role: string;
  readonly cardinality: { readonly min: number; readonly max: number };
  readonly targets: readonly EndpointTargetKind[];
  readonly entityTypes?: readonly string[];
}

export interface HierarchyDeclaration {
  readonly id: string;
  readonly shape: "tree" | "dag";
  readonly parentRole: string;
  readonly childRole: string;
}

export interface RelationTypeDeclaration {
  readonly id: string;
  readonly label: string;
  readonly direction: "directed" | "undirected";
  readonly roles: readonly RelationRoleDeclaration[];
  readonly attributes?: readonly AttributeSchema[];
  readonly hierarchy?: HierarchyDeclaration;
}

export type ProfileConstraint = { readonly kind: "acyclic-hierarchy"; readonly hierarchyId: string };
export interface ProfileLimits { readonly maxEndpointsPerRelation?: number; }

export interface Profile<Id extends string = ProfileId, Version extends string | number = number> {
  readonly id: Id;
  readonly name: string;
  readonly version: Version;
  readonly completeness: "complete" | "skeleton";
  readonly entityTypes: readonly EntityTypeDeclaration[];
  readonly portTypes: readonly PortTypeDeclaration[];
  readonly relationTypes: readonly RelationTypeDeclaration[];
  readonly constraints: readonly ProfileConstraint[];
  readonly limits: ProfileLimits;
  readonly notes: readonly string[];
}

export type Profile0xy = Profile<typeof BPMN_PROFILE_ID_0_3_0, typeof BPMN_PROFILE_VERSION_0_3_0>;

export type ClassesTable = { readonly classes: Readonly<Record<TypeClass, readonly string[]>> };
export type RequiredSlotsTable = {
  readonly requiredSlots: readonly { readonly slotId: string; readonly usable: boolean }[];
};
export type BpmnProfileTables = {
  readonly tiers: TiersTable;
  readonly excluded: ExcludedSlotsTable;
  readonly classes: ClassesTable;
  readonly requiredSlots: RequiredSlotsTable;
};

export type BpmnProfileErrorCode =
  | "INVALID_PROFILE_ID"
  | "INVALID_DESCRIPTOR"
  | "DUPLICATE_TYPE"
  | "DUPLICATE_ENUMERATION"
  | "UNKNOWN_SUPERTYPE"
  | "INVALID_SUPERTYPE_CLASS"
  | "SUPERTYPE_CYCLE"
  | "UNKNOWN_SLOT_TYPE"
  | "UNSUPPORTED_SCALAR_TYPE"
  | "UNKNOWN_PORT_DIRECTION"
  | "MISSING_K3_ENDPOINT"
  | "INVALID_TABLES"
  | "TIER_PARTITION_MISMATCH"
  | "CLASS_PARTITION_MISMATCH"
  | "UNKNOWN_REQUIRED_SLOT"
  | "UNKNOWN_EXCLUDED_SLOT";

/** Typed generation refusal carrying a stable BpmnProfileErrorCode. */
export class BpmnProfileGenerationError extends Error {
  constructor(readonly code: BpmnProfileErrorCode, message: string) {
    super(`${code}: ${message}`);
    this.name = "BpmnProfileGenerationError";
  }
}

/** Throws a BpmnProfileGenerationError with the given code and detail message. */
export const failProfile = (code: BpmnProfileErrorCode, msg: string): never => {
  throw new BpmnProfileGenerationError(code, msg);
};

/** Parses and validates a `<name>@<major>` ProfileId, defaulting to BPMN_PROFILE_ID. */
export function parseProfileId(
  profileId?: ProfileId,
): { readonly id: ProfileId; readonly name: string; readonly version: number } {
  const raw = profileId === undefined ? BPMN_PROFILE_ID : profileId;
  const match = typeof raw === "string"
    ? /^([A-Za-z][A-Za-z0-9._-]*)@([1-9][0-9]*)$/.exec(raw)
    : null;
  if (!match) failProfile("INVALID_PROFILE_ID", `invalid profile id: ${String(raw)}`);
  return { id: raw as ProfileId, name: match![1]!, version: Number(match![2]!) };
}

export function parseProfileId0xy(raw: unknown): Pick<Profile0xy, "id" | "name" | "version"> {
  if (typeof raw === "string") {
    const [name, version] = raw.split("@");
    if (name === "bpmn" && isEngram0xyVersion(version) && raw === BPMN_PROFILE_ID_0_3_0) {
      return { id: raw, name, version: BPMN_PROFILE_VERSION_0_3_0 };
    }
  }
  return failProfile("INVALID_PROFILE_ID", "expected bpmn@0.3.0");
}
