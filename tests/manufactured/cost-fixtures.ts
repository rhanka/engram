import type { CostBasisRow, OfferRow } from "../../src/manufactured/offers.js";
import type { AssemblyPlanRow, ItemRow, OperationRow } from "../../src/manufactured/plan-types.js";
import type { BomLineRow } from "../../src/manufactured/structure-rules.js";
import { line } from "./rollup-fixtures.js";

export const item = (id: string, over: Partial<ItemRow> = {}): ItemRow => ({
  id, label: id, partNumber: id, revision: "A", itemKind: "part", makeOrBuy: "buy", ...over,
});

export const offer = (id: string, itemId: string, over: Partial<OfferRow> = {}): OfferRow => ({
  id, itemId, supplier: "sup-a", price: "10.00", priceMax: null, currency: "USD",
  packQuantity: "1", asOfDate: "2026-12-01", sourceRef: "quotes/synth.json",
  status: "known", isPreferred: true, ...over,
});

export const basis = (over: Partial<CostBasisRow> = {}): CostBasisRow => ({
  id: "cb-usd", configurationId: null, currency: "USD", asOfDate: "2026-12-01",
  laborRatePerHour: "30.00", quantityBasis: "procured", offerPolicy: "preferred",
  fxSourceRef: null, fxRatesJson: null, ...over,
});

export const plan = (id: string, assemblyItemId: string, over: Partial<AssemblyPlanRow> = {}): AssemblyPlanRow => ({
  id, assemblyItemId, configurationId: null, label: "Assembly", ...over,
});

export const op = (id: string, planId: string, sequence: number, over: Partial<OperationRow> = {}): OperationRow => ({
  id, planId, sequence, operationKind: "install", label: id, instruction: "Assemble.",
  durationMinutes: "10", operators: 1, skill: null, workCentreId: null, yieldsItemId: null, ...over,
});

// Worked §6.5 synthetic fixture: core-e (9 lines = 63.73), mg90s-180 (20.24 / 10),
// spring-04 (2.50 / 4 unverified), structure (8.00 unverified).
const CORE_PRICES = ["15.89", "9.99", "3.00", "7.95", "2.41", "2.50", "6.50", "12.99", "2.50"];
export const quadItems: ItemRow[] = [
  item("stp-mp8", { itemKind: "assembly", makeOrBuy: "make" }),
  item("core-e", { itemKind: "assembly", makeOrBuy: "make" }),
  ...CORE_PRICES.map((_, i) => item(`core-p${i + 1}`)),
  item("mg90s-180"),
  item("spring-04"),
  item("structure", { itemKind: "assembly", makeOrBuy: "make" }),
];
export const quadCostLines: BomLineRow[] = [
  line("l-core", { parentItemId: "stp-mp8", componentItemId: "core-e", quantity: "1", procuredQuantity: "1" }),
  line("l-servo", { parentItemId: "stp-mp8", componentItemId: "mg90s-180", quantity: "8", procuredQuantity: "10" }),
  line("l-spring", { parentItemId: "stp-mp8", componentItemId: "spring-04", quantity: "4", procuredQuantity: "4" }),
  line("l-struct", { parentItemId: "stp-mp8", componentItemId: "structure", quantity: "1", procuredQuantity: "1" }),
  ...CORE_PRICES.map((_, i) =>
    line(`l-core-${i + 1}`, { parentItemId: "core-e", componentItemId: `core-p${i + 1}`, quantity: "1", procuredQuantity: "1" })),
];
export const quadOffers: OfferRow[] = [
  ...CORE_PRICES.map((price, i) => offer(`o-core-${i + 1}`, `core-p${i + 1}`, { price })),
  offer("o-servo", "mg90s-180", { price: "20.24", packQuantity: "10" }),
  offer("o-spring", "spring-04", { price: "2.50", packQuantity: "4", status: "unverified" }),
  offer("o-struct", "structure", { price: "8.00", packQuantity: "1", status: "unverified" }),
];
export const quadPlans: AssemblyPlanRow[] = [plan("pl-quad", "stp-mp8")];
export const quadOps: OperationRow[] = [
  op("op-1", "pl-quad", 1, { durationMinutes: "40", operators: 1 }),
  op("op-2", "pl-quad", 2, { durationMinutes: "80", operators: 1 }),
  op("op-3", "pl-quad", 3, { durationMinutes: "30", operators: 1 }),
];
