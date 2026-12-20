import { checkProcessOperationId } from "./release.js";
import { isIsoCurrency, unitsCompatible } from "./units.js";

export type ValueKind = "quantity" | "text" | "enum" | "money";
export type RollupRule = "sum" | "max" | "min" | "custom" | "none";
export type RollupBasis = "installed" | "procured" | "per-item" | "none";
export type CharBasis = "designed" | "supplier-declared";
export type ValueStatus = "known" | "unverified" | "unknown" | "N-A";
export type SubjectType = "Item" | "BomLine" | "Occurrence" | "Feature" | "Interface" | "Operation";

export interface SubjectRef {
  readonly type: SubjectType;
  readonly id: string;
}

export interface CharacteristicDefRow {
  readonly id: string;
  readonly label: string;
  readonly valueKind: ValueKind;
  readonly dimension: string | null;
  readonly canonicalUnit: string | null;
  readonly rollupRule: RollupRule;
  readonly rollupBasis: RollupBasis;
  readonly customRuleId: string | null;
}

export interface CharacteristicRow {
  readonly id: string;
  readonly defId: string;
  readonly basis: CharBasis;
  readonly itemId: string | null;
  readonly bomLineId: string | null;
  readonly occurrenceId: string | null;
  readonly featureId: string | null;
  readonly interfaceId: string | null;
  readonly operationId: string | null;
  readonly value: string | null;
  readonly valueMax: string | null;
  readonly unit: string | null;
  readonly valueText: string | null;
  readonly status: ValueStatus;
  readonly asOfDate: string | null;
}

export const SUBJECT_FKS = [
  ["itemId", "Item"],
  ["bomLineId", "BomLine"],
  ["occurrenceId", "Occurrence"],
  ["featureId", "Feature"],
  ["interfaceId", "Interface"],
  ["operationId", "Operation"],
] as const;

/** Extract the unique subject FK from a Requirement or Characteristic row, or null if arity != 1. */
export function resolveSubject(
  nodeType: "Requirement" | "Characteristic",
  row: Readonly<Record<string, unknown>>,
): SubjectRef | null {
  if (checkProcessOperationId(nodeType, row).length > 0) return null;
  for (const [fk, type] of SUBJECT_FKS) {
    const id = row[fk];
    if (typeof id === "string") return { type, id };
  }
  return null;
}

export const subjectKey = (subject: SubjectRef): string => JSON.stringify([subject.type, subject.id]);
export const charTupleKey = (subject: SubjectRef, defId: string): string =>
  JSON.stringify([subject.type, subject.id, defId]);

/** Validate whether `unit` satisfies the CharacteristicDef valueKind and canonicalUnit. */
export function isUnitValidForDef(def: CharacteristicDefRow, unit: string | null): boolean {
  if (def.valueKind === "quantity") {
    return unit !== null && def.canonicalUnit !== null && unitsCompatible(unit, def.canonicalUnit);
  }
  if (def.valueKind === "money") {
    return unit !== null && isIsoCurrency(unit) && (def.canonicalUnit === null || unit === def.canonicalUnit);
  }
  return unit === null;
}
