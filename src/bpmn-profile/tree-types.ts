import {
  SCALAR_TYPES, type BpmnDescriptor, type ExcludedSlotsTable, type FlattenedSlot, type TiersTable,
} from "./descriptor.js";
import type { BpmnProfileIdentity } from "./pins-constants.js";

export const BPMN_ID_PATTERN = /^[A-Za-z][A-Za-z0-9_.-]{0,255}$/;
export const MAX_ARRAY_ITEMS = 10_000;
export const MAX_CONTAINMENT_DEPTH = 64;
export const MAX_DOCUMENT_NODES = 100_000;

export type BpmnStructuralRuleCode =
  | "S-1" | "S-2" | "S-3" | "S-4" | "S-5" | "S-6" | "S-7" | "S-8" | "S-9" | "S-10" | "S-11";
export type BpmnNormalFormRuleCode = "N-1" | "N-2" | "N-3" | "N-4" | "N-5" | "N-6" | "N-7";
export type BpmnTreeRuleCode = BpmnStructuralRuleCode | BpmnNormalFormRuleCode;

export interface TreeFinding {
  readonly code: BpmnTreeRuleCode;
  readonly level: "error";
  readonly path: string;
  readonly message: string;
}

export interface TreeValidationResult {
  readonly valid: boolean;
  readonly findings: readonly TreeFinding[];
}

export interface ExclusiveGroupDef {
  readonly declaringType: string;
  readonly branches: readonly (readonly string[])[];
}

export interface TreeRequiredSlotsTable {
  readonly requiredSlots: readonly { readonly slotId: string; readonly minOccurs: number; readonly usable: boolean }[];
  readonly exclusiveGroups: readonly ExclusiveGroupDef[];
}

export interface TreeSchemaInputs {
  readonly descriptor: BpmnDescriptor;
  readonly tiers: TiersTable;
  readonly excluded: ExcludedSlotsTable;
  readonly requiredSlots: TreeRequiredSlotsTable;
}

export interface TreeValidationOptions {
  readonly profileId?: BpmnProfileIdentity;
  readonly inputs?: TreeSchemaInputs;
  readonly index?: BpmnTreeIndex;
}

export interface TreeTypeInfo {
  readonly name: string;
  readonly slots: ReadonlyMap<string, FlattenedSlot>;
  readonly excluded: ReadonlySet<string>;
  readonly idSlot: FlattenedSlot | undefined;
  readonly required: readonly { readonly slot: FlattenedSlot; readonly minOccurs: number }[];
  readonly defaults: readonly FlattenedSlot[];
  readonly groups: readonly ExclusiveGroupDef[];
}

export interface BpmnTreeIndex {
  readonly prefix: string;
  readonly isSubtype: (sub: string, sup: string) => boolean;
  readonly enums: ReadonlyMap<string, ReadonlySet<string>>;
  readonly allTypes: ReadonlySet<string>;
  readonly abstractTypes: ReadonlySet<string>;
  readonly outTypes: ReadonlySet<string>;
  readonly typeMap: ReadonlyMap<string, TreeTypeInfo>;
}

export interface CollectedTreeId {
  readonly id: string;
  readonly path: string;
  readonly type: string;
}

/** Returns true when `value` is a non-null, non-array object. */
export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** Returns true when `slot` holds contained BPMN child elements rather than scalars or references. */
export function isContainmentSlot(
  slot: FlattenedSlot,
  enums: ReadonlySet<string> | ReadonlyMap<string, unknown>,
): boolean {
  return !slot.isId && !slot.isReference && !SCALAR_TYPES.has(slot.type) && !enums.has(slot.type);
}
