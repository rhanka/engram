import { expect, it } from "vitest";
import { computeCostRollup } from "../../src/manufactured/cost.js";
import { basis, item, offer, op, plan, quadCostLines, quadItems, quadOffers, quadOps, quadPlans } from "./cost-fixtures.js";
import { line } from "./rollup-fixtures.js";

it("total cost equals parts plus labour under one cost basis", () => {
  const procured = computeCostRollup({
    rootItemId: "stp-mp8", items: quadItems, lines: quadCostLines, offers: quadOffers,
    costBasis: basis({ quantityBasis: "procured", laborRatePerHour: "30.00" }),
    plans: quadPlans, operations: quadOps,
  });
  expect(procured.diagnostics).toEqual([]);
  expect(procured.parts).toMatchObject({
    value: "94.47", roundedValue: "94.47", currency: "USD",
    coverage: "partial", knownCount: 2, unverifiedCount: 2, unknownCount: 0, totalCount: 4,
  });
  expect(procured.labour).toMatchObject({ personMinutes: "150", cost: "75", roundedCost: "75", currency: "USD", coverage: "complete" });
  expect(procured.total).toMatchObject({ value: "169.47", roundedValue: "169.47", currency: "USD" });

  const timeOnly = computeCostRollup({
    rootItemId: "stp-mp8", items: quadItems, lines: quadCostLines, offers: quadOffers,
    costBasis: basis({ quantityBasis: "procured", laborRatePerHour: null }),
    plans: quadPlans, operations: quadOps,
  });
  expect(timeOnly.parts?.value).toBe("94.47");
  expect(timeOnly.labour).toMatchObject({ personMinutes: "150", cost: null, roundedCost: null });
  expect(timeOnly.total).toBeNull();
});

it("divides a pack price by its pack quantity", () => {
  const installed = computeCostRollup({
    rootItemId: "stp-mp8", items: quadItems, lines: quadCostLines, offers: quadOffers,
    costBasis: basis({ quantityBasis: "installed", laborRatePerHour: "0" }),
    plans: quadPlans, operations: quadOps,
  });
  expect(installed.diagnostics).toEqual([]);
  expect(installed.parts).toMatchObject({
    value: "90.422", valueMax: null, roundedValue: "90.42", roundedValueMax: null,
    currency: "USD", coverage: "partial", knownCount: 2, unverifiedCount: 2,
  });
  expect(installed.total).toMatchObject({ value: "90.422", roundedValue: "90.42" });

  const unitOnly = computeCostRollup({
    rootItemId: "mg90s-180", items: quadItems, lines: [], offers: quadOffers,
    costBasis: basis({ laborRatePerHour: "0" }),
  });
  expect(unitOnly.parts).toMatchObject({ value: "2.024", roundedValue: "2.02", coverage: "complete" });
});

it("selects the offer by the declared policy", () => {
  const items = [item("asm", { itemKind: "assembly", makeOrBuy: "make" }), item("p1")];
  const lines = [line("l1", { parentItemId: "asm", componentItemId: "p1", quantity: "1" })];
  const offers = [
    offer("o-pref", "p1", { supplier: "s1", price: "30.00", packQuantity: "10", isPreferred: true }),
    offer("o-low", "p1", { supplier: "s2", price: "20.00", packQuantity: "10", isPreferred: false }),
    offer("o-high", "p1", { supplier: "s3", price: "5.00", packQuantity: "1", isPreferred: false }),
  ];
  const run = (offerPolicy: "preferred" | "lowest-unit-price" | "envelope") =>
    computeCostRollup({ rootItemId: "asm", items, lines, offers, costBasis: basis({ offerPolicy, laborRatePerHour: "0" }) });
  expect(run("preferred").parts).toMatchObject({ value: "3", valueMax: null, coverage: "complete" });
  expect(run("lowest-unit-price").parts).toMatchObject({ value: "2", valueMax: null, coverage: "complete" });
  expect(run("envelope").parts).toMatchObject({ value: "2", valueMax: "5", isEnvelope: true, coverage: "partial" });
});

it("adds sub-assembly labour once and never double counts a bought item", () => {
  const items = [
    item("root", { itemKind: "assembly", makeOrBuy: "make" }),
    item("sub-make", { itemKind: "assembly", makeOrBuy: "make" }),
    item("sub-buy", { itemKind: "assembly", makeOrBuy: "buy" }),
    item("leaf-a"), item("leaf-hidden"),
  ];
  const lines = [
    line("l-sub", { parentItemId: "root", componentItemId: "sub-make", quantity: "1" }),
    line("l-buy", { parentItemId: "root", componentItemId: "sub-buy", quantity: "1" }),
    line("l-a", { parentItemId: "sub-make", componentItemId: "leaf-a", quantity: "1" }),
    line("l-hidden", { parentItemId: "sub-buy", componentItemId: "leaf-hidden", quantity: "2" }),
  ];
  const offers = [
    offer("o-root", "root", { price: "999.00" }), offer("o-sub-make", "sub-make", { price: "500.00" }),
    offer("o-leaf-a", "leaf-a", { price: "10.00" }), offer("o-sub-buy", "sub-buy", { price: "25.00" }),
    offer("o-hidden", "leaf-hidden", { price: "40.00" }),
  ];
  const plans = [plan("p-root", "root"), plan("p-sub", "sub-make"), plan("p-buy", "sub-buy")];
  const ops = [
    op("o-r", "p-root", 1, { durationMinutes: "60", operators: 1 }),
    op("o-s", "p-sub", 1, { durationMinutes: "30", operators: 1 }),
    op("o-b", "p-buy", 1, { durationMinutes: "120", operators: 2 }),
  ];
  const res = computeCostRollup({
    rootItemId: "root", items, lines, offers, plans, operations: ops,
    costBasis: basis({ laborRatePerHour: "30.00" }),
  });
  expect(res.diagnostics).toEqual([]);
  expect(res.parts).toMatchObject({ value: "35", coverage: "complete" });
  expect(res.labour).toMatchObject({ personMinutes: "90", cost: "45", coverage: "complete" });
  expect(res.total).toMatchObject({ value: "80", roundedValue: "80" });
});

it("refuses mixed currencies without a dated rate", () => {
  const items = [item("asm", { itemKind: "assembly", makeOrBuy: "make" }), item("p-usd"), item("p-eur")];
  const lines = [
    line("l1", { parentItemId: "asm", componentItemId: "p-usd", quantity: "1" }),
    line("l2", { parentItemId: "asm", componentItemId: "p-eur", quantity: "1" }),
  ];
  const offers = [offer("o1", "p-usd", { price: "10", currency: "USD" }), offer("o2", "p-eur", { price: "10", currency: "EUR" })];
  const missing = computeCostRollup({ rootItemId: "asm", items, lines, offers, costBasis: basis({ currency: "USD" }) });
  expect(missing.total).toBeNull();
  expect(missing.diagnostics).toEqual([expect.objectContaining({ severity: "error", code: "mfg-currency-mismatch" })]);

  const undated = computeCostRollup({
    rootItemId: "asm", items, lines, offers,
    costBasis: basis({ currency: "USD", fxRatesJson: { "EUR->USD": { rate: "1.10", sourceRef: "fx/ecb.json" } } }),
  });
  expect(undated.total).toBeNull();
  expect(undated.diagnostics).toEqual([expect.objectContaining({ severity: "error", code: "mfg-currency-mismatch" })]);

  const dated = computeCostRollup({
    rootItemId: "asm", items, lines, offers,
    costBasis: basis({
      currency: "USD", laborRatePerHour: "0",
      fxRatesJson: { "EUR->USD": { rate: "1.10", asOfDate: "2026-12-01", sourceRef: "fx/ecb.json" } },
    }),
  });
  expect(dated.diagnostics).toEqual([]);
  expect(dated.parts).toMatchObject({ value: "21", currency: "USD", coverage: "complete" });
});

it("unknown price yields a partial total with counts", () => {
  const items = [item("asm", { itemKind: "assembly", makeOrBuy: "make" }), item("p1"), item("p2"), item("p3")];
  const lines = [
    line("l1", { parentItemId: "asm", componentItemId: "p1", quantity: "1" }),
    line("l2", { parentItemId: "asm", componentItemId: "p2", quantity: "1" }),
    line("l3", { parentItemId: "asm", componentItemId: "p3", quantity: "1" }),
  ];
  const offers = [
    offer("o1", "p1", { price: "12.50", status: "known" }),
    offer("o2", "p2", { price: "7.50", status: "unverified" }),
    offer("o3", "p3", { price: null, status: "unknown" }),
  ];
  const res = computeCostRollup({
    rootItemId: "asm", items, lines, offers, costBasis: basis({ laborRatePerHour: "0" }),
  });
  expect(res.diagnostics).toEqual([]);
  expect(res.parts).toMatchObject({
    value: "20", coverage: "partial", knownCount: 1, unverifiedCount: 1, unknownCount: 1, totalCount: 3,
  });
  expect(res.total).toMatchObject({ value: "20", roundedValue: "20" });
  expect(res.coverage).toBe("partial");
});
