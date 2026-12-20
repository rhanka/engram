import { expect, it } from "vitest";
import { computeCostRollup } from "../../src/manufactured/cost.js";
import { checkCostBasis, checkOffers, parseFxRates } from "../../src/manufactured/offers.js";
import { basis, item, offer, op, plan } from "./cost-fixtures.js";
import { line } from "./rollup-fixtures.js";

it("excludes optional lines unless selected and checks costBasis configurationId", () => {
  const items = [item("asm", { itemKind: "assembly", makeOrBuy: "make" }), item("base"), item("opt")];
  const lines = [
    line("l-base", { parentItemId: "asm", componentItemId: "base" }),
    line("l-opt", { parentItemId: "asm", componentItemId: "opt", selection: "optional" }),
  ];
  const offers = [offer("o-b", "base", { price: "10" }), offer("o-o", "opt", { price: "5" })];
  const withoutOpt = computeCostRollup({
    rootItemId: "asm", items, lines, offers, costBasis: basis({ laborRatePerHour: "0" }),
  });
  expect(withoutOpt.parts).toMatchObject({ value: "10", totalCount: 1, coverage: "complete" });

  const withOpt = computeCostRollup({
    rootItemId: "asm", items, lines, offers,
    configuration: { id: "cfg-1", rootItemId: "asm" }, selects: [{ src: "cfg-1", dst: "l-opt" }],
    costBasis: basis({ configurationId: "cfg-1", laborRatePerHour: "0" }),
  });
  expect(withOpt.parts).toMatchObject({ value: "15", totalCount: 2, coverage: "complete" });

  const mismatch = computeCostRollup({
    rootItemId: "asm", items, lines, offers,
    configuration: { id: "cfg-2", rootItemId: "asm" },
    costBasis: basis({ configurationId: "cfg-1", laborRatePerHour: "0" }),
  });
  expect(mismatch.diagnostics).toEqual([expect.objectContaining({ severity: "refusal", code: "mfg-trace-unresolved" })]);
});

it("disambiguates multiple plans via activePlanIds and validates roundingScale and operations", () => {
  const items = [item("asm", { itemKind: "assembly", makeOrBuy: "make" }), item("p")];
  const lines = [line("l", { parentItemId: "asm", componentItemId: "p" })];
  const offers = [offer("o", "p", { price: "10.6" })];
  const plans = [plan("p-asm", "asm", { label: "Assembly" }), plan("p-rep", "asm", { label: "Repair" })];
  const ops = [op("o1", "p-asm", 1, { durationMinutes: "60", operators: 1 }), op("o2", "p-rep", 1, { durationMinutes: "180", operators: 1 })];
  const res = computeCostRollup({
    rootItemId: "asm", items, lines, offers, plans, operations: ops, activePlanIds: ["p-asm"],
    roundingScale: 0, costBasis: basis({ laborRatePerHour: "10" }),
  });
  expect(res.diagnostics).toEqual([]);
  expect(res.labour).toMatchObject({ personMinutes: "60", cost: "10" });
  expect(res.total).toMatchObject({ value: "20.6", roundedValue: "21" });

  const badScale = computeCostRollup({
    rootItemId: "asm", items, lines, offers, roundingScale: 11, costBasis: basis(),
  });
  expect(badScale.diagnostics).toEqual([expect.objectContaining({ severity: "error", code: "mfg-range-invalid" })]);

  const badOp = computeCostRollup({
    rootItemId: "asm", items, lines, offers, plans: [plan("p-asm", "asm")],
    operations: [op("o1", "p-asm", 1, { durationMinutes: "-5", operators: 0 })],
    costBasis: basis(),
  });
  expect(badOp.diagnostics.map(d => d.code)).toContain("mfg-range-invalid");
});

it("propagates partial coverage from nested unknown child and handles preferred/N-A/priceMax offers", () => {
  const items = [
    item("root", { itemKind: "assembly", makeOrBuy: "make" }),
    item("sub", { itemKind: "assembly", makeOrBuy: "make" }),
    item("p-ok"), item("p-unk"),
  ];
  const lines = [
    line("l-sub", { parentItemId: "root", componentItemId: "sub" }),
    line("l-ok", { parentItemId: "sub", componentItemId: "p-ok" }),
    line("l-unk", { parentItemId: "sub", componentItemId: "p-unk" }),
  ];
  const offers = [
    offer("o-ok", "p-ok", { price: "10", priceMax: "12" }),
    offer("o-na", "p-unk", { price: null, status: "N-A", isPreferred: true }),
  ];
  const nested = computeCostRollup({
    rootItemId: "root", items, lines, offers, costBasis: basis({ laborRatePerHour: "0" }),
  });
  expect(nested.diagnostics).toEqual([]);
  expect(nested.parts).toMatchObject({ value: "10", valueMax: "12", coverage: "partial", isEnvelope: false });
  expect(nested.coverage).toBe("partial");

  const noPref = computeCostRollup({
    rootItemId: "root", items: [item("root", { itemKind: "assembly", makeOrBuy: "make" }), item("p-ok")],
    lines: [line("l", { parentItemId: "root", componentItemId: "p-ok" })],
    offers: [offer("o", "p-ok", { price: "10", isPreferred: false })],
    costBasis: basis({ offerPolicy: "preferred", laborRatePerHour: "0" }),
  });
  expect(noPref.parts).toMatchObject({ value: null, coverage: "unknown", unknownCount: 1 });
  expect(noPref.total).toBeNull();
});

it("rejects malformed fxRatesJson containers, self pairs, priceMax without price, and breaks lowest-price ties", () => {
  expect(parseFxRates(["bad"]).diagnostics).toEqual([expect.objectContaining({ code: "mfg-range-invalid" })]);
  expect(parseFxRates({ "USD->USD": { rate: "1", asOfDate: "2026-12-01", sourceRef: "fx" } }).diagnostics)
    .toEqual([expect.objectContaining({ code: "mfg-range-invalid" })]);
  expect(checkOffers([offer("o1", "p1", { price: null, priceMax: "5", status: "unknown" })]))
    .toEqual([expect.objectContaining({ severity: "error", code: "mfg-range-invalid" })]);
  expect(checkCostBasis(basis({ fxRatesJson: {}, configurationId: "cfg-missing" }), [{ id: "cfg-other", rootItemId: "r" }]).diagnostics)
    .toEqual([expect.objectContaining({ severity: "refusal", code: "mfg-trace-unresolved" })]);

  const tie = computeCostRollup({
    rootItemId: "asm", items: [item("asm", { itemKind: "assembly", makeOrBuy: "make" }), item("p")],
    lines: [line("l", { parentItemId: "asm", componentItemId: "p" })],
    offers: [
      offer("o-unv", "p", { supplier: "s1", price: "5", status: "unverified", isPreferred: false }),
      offer("o-kno", "p", { supplier: "s2", price: "10", packQuantity: "2", status: "known", isPreferred: false }),
    ],
    costBasis: basis({ offerPolicy: "lowest-unit-price", laborRatePerHour: "0" }),
  });
  expect(tie.parts).toMatchObject({ value: "5", coverage: "complete", knownCount: 1, unverifiedCount: 0 });
});
