import { expect, it } from "vitest";
import { deepFreeze } from "../../src/ontology-profile.js";
import { computeCostRollup } from "../../src/manufactured/cost.js";
import { checkCostBasis, checkOffers } from "../../src/manufactured/offers.js";
import { basis, item, offer, op, plan } from "./cost-fixtures.js";
import { line } from "./rollup-fixtures.js";

it("validates Offer uniqueness, preferred uniqueness, currency, decimals, and ranges", () => {
  const dup = checkOffers([
    offer("o1", "p1", { supplier: "s", packQuantity: "10", asOfDate: "2026-12-01", isPreferred: true }),
    offer("o2", "p1", { supplier: "s", packQuantity: "10.0", asOfDate: "2026-12-01", isPreferred: false }),
  ]);
  expect(dup).toEqual([expect.objectContaining({ severity: "error", code: "mfg-identity-duplicate" })]);

  const twoPref = checkOffers([
    offer("o1", "p1", { supplier: "s1", isPreferred: true }),
    offer("o2", "p1", { supplier: "s2", isPreferred: true }),
  ]);
  expect(twoPref).toEqual([expect.objectContaining({ severity: "error", code: "mfg-identity-duplicate" })]);

  const bad = checkOffers([
    offer("o1", "p1", { currency: "usd", packQuantity: "0", price: "12", priceMax: "10", status: "known" }),
    offer("o2", "p2", { price: null, status: "known" }),
    offer("o3", "p3", { packQuantity: "1e2" }),
    offer("o4", "p4", { asOfDate: "2026-02-30" }),
  ], [item("p1"), item("p2"), item("p3")]);
  const codes = bad.map(d => d.code);
  expect(codes).not.toContain("mfg-currency-mismatch");
  expect(codes).toContain("mfg-range-invalid");
  expect(codes).toContain("mfg-decimal-invalid");
  expect(codes).toContain("mfg-trace-unresolved");
});

it("validates CostBasis FX entries strictly and refuses inverse-only or unsourced rates", () => {
  const bad = checkCostBasis(basis({
    currency: "US", laborRatePerHour: "-1",
    fxRatesJson: {
      "USD->EUR": { rate: "0.9", asOfDate: "2026-12-01", sourceRef: "fx/ecb.json" },
      "bad": { rate: "1", asOfDate: "2026-12-01", sourceRef: "fx" },
      "CAD->USD": { rate: "0.75", asOfDate: "2026-12-01", sourceRef: " " },
      "GBP->USD": { rate: "0", asOfDate: "2026-12-01", sourceRef: "fx" },
      "CHF->USD": { rate: "1.1x", asOfDate: "2026-12-01", sourceRef: "fx" },
    },
  }));
  const codes = bad.diagnostics.map(d => d.code);
  expect(codes).toContain("mfg-currency-mismatch");
  expect(codes).toContain("mfg-range-invalid");
  expect(codes).toContain("mfg-decimal-invalid");

  const items = [item("asm", { itemKind: "assembly", makeOrBuy: "make" }), item("p1")];
  const lines = [line("l1", { parentItemId: "asm", componentItemId: "p1", quantity: "1" })];
  const inv = computeCostRollup({
    rootItemId: "asm", items, lines,
    offers: [offer("o1", "p1", { price: "10", currency: "EUR" })],
    costBasis: basis({
      currency: "USD",
      fxRatesJson: { "USD->EUR": { rate: "0.9", asOfDate: "2026-12-01", sourceRef: "fx/ecb.json" } },
    }),
  });
  expect(inv.total).toBeNull();
  expect(inv.diagnostics).toEqual([expect.objectContaining({ severity: "error", code: "mfg-currency-mismatch" })]);
});

it("rounds half-up without double rounding and scales sub-assembly labour by line quantity", () => {
  const items = [
    item("root", { itemKind: "assembly", makeOrBuy: "make" }),
    item("leg", { itemKind: "assembly", makeOrBuy: "make" }),
    item("bolt"),
  ];
  const lines = [
    line("l-leg", { parentItemId: "root", componentItemId: "leg", quantity: "2" }),
    line("l-bolt", { parentItemId: "leg", componentItemId: "bolt", quantity: "1" }),
  ];
  const offers = [offer("o-bolt", "bolt", { price: "1.0025" })];
  const plans = [plan("p-root", "root"), plan("p-leg", "leg")];
  const ops = [op("o-r", "p-root", 1, { durationMinutes: "6", operators: 1 }), op("o-l", "p-leg", 1, { durationMinutes: "15", operators: 2 })];
  const res = computeCostRollup({
    rootItemId: "root", items, lines, offers, plans, operations: ops,
    costBasis: basis({ laborRatePerHour: "0.01" }),
  });
  // bolt = 2 * 1.0025 = 2.005 (rounds half-up to 2.01); labour = 6 + 2 * 30 = 66 min
  expect(res.parts).toMatchObject({ value: "2.005", roundedValue: "2.01" });
  expect(res.labour).toMatchObject({ personMinutes: "66", cost: "0.011", roundedCost: "0.01" });
  expect(res.total).toMatchObject({ value: "2.016", roundedValue: "2.02" });

  // No double-rounding check: 1.004 + 1.004 = 2.008 -> 2.01 (not 1 + 1 = 2)
  const noDbl = computeCostRollup({
    rootItemId: "root",
    items: [item("root", { itemKind: "assembly", makeOrBuy: "make" }), item("p")],
    lines: [line("l", { parentItemId: "root", componentItemId: "p", quantity: "1" })],
    offers: [offer("o", "p", { price: "1.004" })],
    plans: [plan("p-r", "root")],
    operations: [op("o-1", "p-r", 1, { durationMinutes: "60", operators: 1 })],
    costBasis: basis({ laborRatePerHour: "1.004" }),
  });
  expect(noDbl.parts?.roundedValue).toBe("1");
  expect(noDbl.labour?.roundedCost).toBe("1");
  expect(noDbl.total).toMatchObject({ value: "2.008", roundedValue: "2.01" });
});

it("handles unknown-only parts, unknown durations, unresolved one-of envelopes, and immutability", () => {
  const items = deepFreeze([
    item("asm", { itemKind: "assembly", makeOrBuy: "make" }),
    item("a"), item("b"),
  ]);
  const lines = deepFreeze([
    line("la", { parentItemId: "asm", componentItemId: "a", selection: "one-of", alternativeGroup: "g" }),
    line("lb", { parentItemId: "asm", componentItemId: "b", selection: "one-of", alternativeGroup: "g" }),
  ]);
  const offers = deepFreeze([offer("oa", "a", { price: "10" }), offer("ob", "b", { price: "25" })]);
  const env = computeCostRollup({
    rootItemId: "asm", items, lines, offers,
    plans: [plan("pl", "asm")],
    operations: [op("op-u", "pl", 1, { durationMinutes: null, operators: 1 })],
    costBasis: basis({ laborRatePerHour: "30" }),
  });
  expect(env.parts).toMatchObject({ value: "10", valueMax: "25", isEnvelope: true, coverage: "partial" });
  expect(env.labour).toMatchObject({ unknownDurationCount: 1, totalOperationCount: 1, coverage: "partial" });
  expect(env.total).toMatchObject({ value: "10", valueMax: "25" });
  expect(env.coverage).toBe("partial");
  expect(Object.isFrozen(env)).toBe(true);

  const allUnknown = computeCostRollup({
    rootItemId: "asm", items: [item("asm", { itemKind: "assembly", makeOrBuy: "make" }), item("a")],
    lines: [line("la", { parentItemId: "asm", componentItemId: "a" })],
    offers: [], costBasis: basis({ laborRatePerHour: "30" }),
  });
  expect(allUnknown.parts).toMatchObject({ value: null, coverage: "unknown", unknownCount: 1, totalCount: 1 });
  expect(allUnknown.total).toBeNull();
  expect(allUnknown.coverage).toBe("unknown");
});

it("refuses mixed currencies in lowest-unit-price and ambiguous multi-plan matching", () => {
  const items = [item("asm", { itemKind: "assembly", makeOrBuy: "make" }), item("p")];
  const lines = [line("l", { parentItemId: "asm", componentItemId: "p" })];
  const mixed = computeCostRollup({
    rootItemId: "asm", items, lines,
    offers: [offer("o1", "p", { price: "10", currency: "USD" }), offer("o2", "p", { supplier: "s2", price: "8", currency: "EUR", isPreferred: false })],
    costBasis: basis({ currency: "USD", offerPolicy: "lowest-unit-price" }),
  });
  expect(mixed.diagnostics).toEqual([expect.objectContaining({ severity: "error", code: "mfg-currency-mismatch" })]);

  const ambig = computeCostRollup({
    rootItemId: "asm", items, lines, offers: [offer("o1", "p")],
    plans: [plan("p1", "asm", { label: "Asm" }), plan("p2", "asm", { label: "Repair" })],
    operations: [op("op1", "p1", 1), op("op2", "p2", 1)],
    costBasis: basis(),
  });
  expect(ambig.diagnostics).toEqual([expect.objectContaining({ severity: "error", code: "mfg-plan-invalid" })]);
});
