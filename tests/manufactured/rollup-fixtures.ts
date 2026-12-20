import type { BomLineRow } from "../../src/manufactured/structure-rules.js";
import type { CharacteristicDefRow, CharacteristicRow } from "../../src/manufactured/characteristics.js";
import type { RequirementRow } from "../../src/manufactured/requirements.js";

export const line = (id: string, over: Partial<BomLineRow> = {}): BomLineRow => ({
  id, parentItemId: "stp-mp8", componentItemId: "part-x", findNumber: id,
  quantity: "1", unit: "{each}", procuredQuantity: null, selection: "required",
  alternativeGroup: null, isDefaultChoice: false, lineScope: "design",
  effectiveFrom: null, effectiveTo: null, ...over,
});

export const massDef: CharacteristicDefRow = {
  id: "def-mass", label: "Mass", valueKind: "quantity", dimension: "mass",
  canonicalUnit: "g", rollupRule: "sum", rollupBasis: "installed", customRuleId: null,
};
export const tempDef: CharacteristicDefRow = {
  id: "def-temp", label: "Temperature", valueKind: "quantity", dimension: "temperature",
  canonicalUnit: "Cel", rollupRule: "max", rollupBasis: "per-item", customRuleId: null,
};
export const costDef: CharacteristicDefRow = {
  id: "def-cost", label: "Parts Cost", valueKind: "money", dimension: "money",
  canonicalUnit: "USD", rollupRule: "none", rollupBasis: "none", customRuleId: null,
};
export const enumDef: CharacteristicDefRow = {
  id: "def-visual", label: "Visual Check", valueKind: "enum", dimension: null,
  canonicalUnit: null, rollupRule: "none", rollupBasis: "none", customRuleId: null,
};

export const char = (id: string, defId: string, over: Partial<CharacteristicRow> = {}): CharacteristicRow => ({
  id, defId, basis: "designed", itemId: null, bomLineId: null, occurrenceId: null,
  featureId: null, interfaceId: null, operationId: null, value: null, valueMax: null,
  unit: null, valueText: null, status: "known", asOfDate: null, ...over,
});

export const req = (id: string, defId: string, over: Partial<RequirementRow> = {}): RequirementRow => ({
  id, defId, nominal: null, lowerLimit: null, upperLimit: null, unit: null,
  criticality: "major", verificationMethod: "control-plan", authority: "eng",
  sourceRef: "spec/example.md", itemId: null, bomLineId: null, occurrenceId: null,
  featureId: null, interfaceId: null, operationId: null, ...over,
});

// Worked §6.5 fixture: 101.5 + 8 * 13.4 + 4 * 1.0 + 101.0 = 313.7 g
export const quadLines: BomLineRow[] = [
  line("l-core", { componentItemId: "core-e", quantity: "1", procuredQuantity: "1" }),
  line("l-servo", { componentItemId: "mg90s-180", quantity: "8", procuredQuantity: "10" }),
  line("l-spring", { componentItemId: "spring-04", quantity: "4", procuredQuantity: "4" }),
  line("l-struct", { componentItemId: "structure", quantity: "1", procuredQuantity: "1" }),
];
export const quadChars: CharacteristicRow[] = [
  char("c-core", "def-mass", { itemId: "core-e", value: "101.5", unit: "g" }),
  char("c-servo", "def-mass", { itemId: "mg90s-180", value: "13.4", unit: "g" }),
  char("c-spring", "def-mass", { itemId: "spring-04", value: "1.0", unit: "g" }),
  char("c-struct", "def-mass", { itemId: "structure", value: "101.0", unit: "g" }),
];
