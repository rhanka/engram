import { expect, it } from "vitest";
import { computeCostRollup } from "../../src/manufactured/cost.js";
import {
  checkCostBasis, checkOffers, parseFxRates, selectOfferForItem,
  type OfferPolicy, type QuantityBasis,
} from "../../src/manufactured/offers.js";
import { validateOperationEffort } from "../../src/manufactured/process.js";
import { lineQty } from "../../src/manufactured/rollup-helpers.js";
import { RATIONAL_ONE } from "../../src/manufactured/units.js";
import { basis, item, offer, op, plan } from "./cost-fixtures.js";
import { line } from "./rollup-fixtures.js";

it("refuses out-of-enum quantityBasis and never prices at quantity 1", () => {
  const items = [item("asm", { itemKind: "assembly", makeOrBuy: "make" }), item("p1")];
  const lines = [line("l1", { parentItemId: "asm", componentItemId: "p1", quantity: "2", procuredQuantity: "3" })];
  const offers = [offer("o1", "p1", { price: "10.00" })];
  for (const bad of ["bogus", "per-item", "none"] as unknown as QuantityBasis[]) {
    const res = computeCostRollup({ rootItemId: "asm", items, lines, offers, costBasis: basis({ quantityBasis: bad }) });
    expect(res.parts).toBeNull();
    expect(res.total).toBeNull();
    expect(res.diagnostics).toEqual([expect.objectContaining({ severity: "error", code: "mfg-range-invalid" })]);
    expect(checkCostBasis(basis({ quantityBasis: bad })).diagnostics)
      .toEqual([expect.objectContaining({ severity: "error", code: "mfg-range-invalid" })]);
  }
  expect(lineQty(lines[0]!, "bogus" as never)).toBeNull();
  expect(lineQty(lines[0]!, "per-item")).toEqual(RATIONAL_ONE);
  expect(lineQty(lines[0]!, "none")).toEqual(RATIONAL_ONE);
});

it("refuses out-of-enum offerPolicy without falling through to envelope", () => {
  const items = [item("asm", { itemKind: "assembly", makeOrBuy: "make" }), item("p1")];
  const lines = [line("l1", { parentItemId: "asm", componentItemId: "p1", quantity: "1" })];
  const offers = [
    offer("o1", "p1", { supplier: "s1", price: "10.00", isPreferred: true }),
    offer("o2", "p1", { supplier: "s2", price: "20.00", isPreferred: false }),
  ];
  const badPolicy = "bogus" as unknown as OfferPolicy;
  const res = computeCostRollup({ rootItemId: "asm", items, lines, offers, costBasis: basis({ offerPolicy: badPolicy }) });
  expect(res.parts).toBeNull();
  expect(res.total).toBeNull();
  expect(res.diagnostics).toEqual([expect.objectContaining({ severity: "error", code: "mfg-range-invalid" })]);
  expect(checkCostBasis(basis({ offerPolicy: badPolicy })).diagnostics)
    .toEqual([expect.objectContaining({ severity: "error", code: "mfg-range-invalid" })]);

  const directWithOffers = selectOfferForItem("p1", offers, basis({ offerPolicy: badPolicy }), new Map());
  expect(directWithOffers.selected).toBeNull();
  expect(directWithOffers.diagnostics).toEqual([expect.objectContaining({ severity: "error", code: "mfg-range-invalid" })]);

  const directEmpty = selectOfferForItem("p1", [], basis({ offerPolicy: badPolicy }), new Map());
  expect(directEmpty.selected).toBeNull();
  expect(directEmpty.diagnostics).toEqual([expect.objectContaining({ severity: "error", code: "mfg-range-invalid" })]);
});

it("emits mfg-range-invalid for currency format and FX shape errors, not mfg-currency-mismatch", () => {
  expect(checkOffers([offer("o1", "p1", { currency: "usd" })]))
    .toEqual([expect.objectContaining({ severity: "error", code: "mfg-range-invalid", subjectRef: "Offer[0]" })]);
  expect(checkCostBasis(basis({ currency: "US" })).diagnostics)
    .toEqual([expect.objectContaining({ severity: "error", code: "mfg-range-invalid", subjectRef: "CostBasis[0]" })]);
  for (const fx of [
    ["bad"],
    { bad: { rate: "1", asOfDate: "2026-12-01", sourceRef: "fx" } },
    { "USD->USD": { rate: "1", asOfDate: "2026-12-01", sourceRef: "fx" } },
    { "EUR->USD": "1.1" },
  ]) {
    expect(parseFxRates(fx).diagnostics).toEqual([expect.objectContaining({ severity: "error", code: "mfg-range-invalid" })]);
  }
  const items = [item("asm", { itemKind: "assembly", makeOrBuy: "make" }), item("p1")];
  const lines = [line("l1", { parentItemId: "asm", componentItemId: "p1" })];
  const eurOffer = [offer("o1", "p1", { price: "10", currency: "EUR" })];
  expect(computeCostRollup({ rootItemId: "asm", items, lines, offers: eurOffer, costBasis: basis({ currency: "USD" }) }).diagnostics)
    .toEqual([expect.objectContaining({ severity: "error", code: "mfg-currency-mismatch" })]);
  expect(computeCostRollup({
    rootItemId: "asm", items, lines, offers: eurOffer,
    costBasis: basis({ currency: "USD", fxRatesJson: { "EUR->USD": { rate: "1.1", sourceRef: "fx" } } }),
  }).diagnostics).toEqual([expect.objectContaining({ severity: "error", code: "mfg-currency-mismatch" })]);
  expect(computeCostRollup({
    rootItemId: "asm", items, lines, offers: eurOffer,
    costBasis: basis({ currency: "USD", fxRatesJson: { "EUR->USD": { rate: "1.1", asOfDate: "2026-12-01", sourceRef: " " } } }),
  }).diagnostics).toEqual([expect.objectContaining({ severity: "error", code: "mfg-currency-mismatch" })]);
});

it("reuses validateOperationEffort for operators and durationMinutes checks", () => {
  expect(validateOperationEffort({ operators: 0, durationMinutes: "10" })).toMatchObject({ operatorsValid: false, durationStatus: "ok" });
  expect(validateOperationEffort({ operators: 1, durationMinutes: null })).toMatchObject({ operatorsValid: true, duration: null, durationStatus: "missing" });
  expect(validateOperationEffort({ operators: 1, durationMinutes: "1e3" })).toMatchObject({ operatorsValid: true, duration: null, durationStatus: "invalid-decimal" });
  expect(validateOperationEffort({ operators: 1, durationMinutes: "-5" })).toMatchObject({ operatorsValid: true, durationStatus: "negative" });
  expect(validateOperationEffort({ operators: 2, durationMinutes: "12.5" })).toMatchObject({ operatorsValid: true, durationStatus: "ok" });
});

it("propagates nested unknown durations across unresolved one-of envelope branches without under-reporting", () => {
  const items = [
    item("root", { itemKind: "assembly", makeOrBuy: "make" }),
    item("sub-a", { itemKind: "assembly", makeOrBuy: "make" }),
    item("sub-b", { itemKind: "assembly", makeOrBuy: "make" }),
    item("pa"), item("pb"),
  ];
  const lines = [
    line("la", { parentItemId: "root", componentItemId: "sub-a", selection: "one-of", alternativeGroup: "g" }),
    line("lb", { parentItemId: "root", componentItemId: "sub-b", selection: "one-of", alternativeGroup: "g" }),
    line("lpa", { parentItemId: "sub-a", componentItemId: "pa" }),
    line("lpb", { parentItemId: "sub-b", componentItemId: "pb" }),
  ];
  const offers = [offer("oa", "pa", { price: "10" }), offer("ob", "pb", { price: "20" })];
  const plans = [plan("pla", "sub-a"), plan("plb", "sub-b")];

  const oneUnknown = computeCostRollup({
    rootItemId: "root", items, lines, offers, plans,
    operations: [op("op-a", "pla", 1, { durationMinutes: null }), op("op-b", "plb", 1, { durationMinutes: "20" })],
    costBasis: basis({ laborRatePerHour: "30" }),
  });
  expect(oneUnknown.diagnostics).toEqual([]);
  expect(oneUnknown.labour).toMatchObject({
    personMinutes: "0", personMinutesMax: "20", coverage: "partial",
    knownDurationCount: 1, unknownDurationCount: 1, totalOperationCount: 2,
  });

  const bothUnknown = computeCostRollup({
    rootItemId: "root", items, lines, offers, plans,
    operations: [op("op-a", "pla", 1, { durationMinutes: null }), op("op-b", "plb", 1, { durationMinutes: null })],
    costBasis: basis({ laborRatePerHour: "30" }),
  });
  expect(bothUnknown.diagnostics).toEqual([]);
  expect(bothUnknown.labour).toMatchObject({
    coverage: "partial", knownDurationCount: 0, unknownDurationCount: 2, totalOperationCount: 2,
  });
});
