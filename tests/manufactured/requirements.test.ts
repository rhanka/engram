import { expect, it } from "vitest";
import { checkRequirements, evaluateRequirements } from "../../src/manufactured/requirements.js";
import { char, costDef, massDef, req, tempDef } from "./rollup-fixtures.js";

it("flags a declared value outside the requirement limits", () => {
  const r = req("r-temp", "def-temp", { upperLimit: "50", unit: "Cel", bomLineId: "l-servo" });
  const hot = char("c-hot", "def-temp", { bomLineId: "l-servo", value: "54", unit: "Cel" });
  const fail = evaluateRequirements([r], [tempDef], [hot]);
  expect(fail.diagnostics).toEqual([
    expect.objectContaining({ severity: "error", code: "mfg-design-out-of-limits", subjectRef: "Requirement[0]" }),
  ]);
  expect(fail.evaluations[0]).toMatchObject({ status: "out-of-limits", margin: "-4", unit: "Cel" });

  const cool = char("c-cool", "def-temp", { bomLineId: "l-servo", value: "48", unit: "Cel" });
  const pass = evaluateRequirements([r], [tempDef], [cool]);
  expect(pass.diagnostics).toEqual([]);
  expect(pass.evaluations[0]).toMatchObject({ status: "within-limits", margin: "2", unit: "Cel" });

  const rMass = req("r-mass", "def-mass", { upperLimit: "1000", unit: "g", itemId: "part-x" });
  const heavyKg = char("c-kg", "def-mass", { itemId: "part-x", value: "1.2", unit: "kg" });
  expect(evaluateRequirements([rMass], [massDef], [heavyKg]).diagnostics).toEqual([
    expect.objectContaining({ severity: "error", code: "mfg-design-out-of-limits" }),
  ]);

  const missing = evaluateRequirements([r], [tempDef], []);
  expect(missing.diagnostics).toEqual([
    expect.objectContaining({ severity: "info", code: "mfg-requirement-without-value", subjectRef: "Requirement[0]" }),
  ]);
});

it("accepts a requirement on a line or an occurrence", () => {
  const onLine = req("r-line", "def-temp", { upperLimit: "50", unit: "Cel", bomLineId: "l-servo" });
  const onOcc = req("r-occ", "def-mass", { upperLimit: "20", unit: "g", occurrenceId: "occ-1" });
  expect(checkRequirements([onLine, onOcc], [tempDef, massDef])).toEqual([]);

  const lineVal = char("c-line", "def-temp", { bomLineId: "l-servo", value: "45", unit: "Cel" });
  const evals = evaluateRequirements([onLine, onOcc], [tempDef, massDef], [lineVal]);
  expect(evals.evaluations.map(e => [e.requirementId, e.status])).toEqual([
    ["r-line", "within-limits"],
    ["r-occ", "missing-value"],
  ]);

  const both = req("r-both", "def-mass", { upperLimit: "20", unit: "g", bomLineId: "l-1", occurrenceId: "occ-1" });
  const none = req("r-none", "def-mass", { upperLimit: "20", unit: "g" });
  expect(checkRequirements([both, none], [massDef]).map(d => d.code)).toEqual([
    "mfg-subject-arity", "mfg-subject-arity",
  ]);
});

it("refuses a requirement whose unit mismatches its definition", () => {
  const badDim = req("r-bad", "def-mass", { upperLimit: "10", unit: "mm", itemId: "p-1" });
  const missingUnit = req("r-no-unit", "def-mass", { upperLimit: "10", unit: null, itemId: "p-2" });
  const okKg = req("r-ok", "def-mass", { upperLimit: "1", unit: "kg", itemId: "p-3" });
  const badMoney = req("r-eur", "def-cost", { upperLimit: "100", unit: "EUR", itemId: "p-4" });
  const badMoneyCode = req("r-g", "def-cost", { upperLimit: "100", unit: "g", itemId: "p-5" });
  const okMoney = req("r-usd", "def-cost", { upperLimit: "100", unit: "USD", itemId: "p-6" });

  expect(checkRequirements([badDim, missingUnit, okKg, badMoney, badMoneyCode, okMoney], [massDef, costDef])).toEqual([
    expect.objectContaining({ severity: "error", code: "mfg-unit-mismatch", subjectRef: "Requirement[0]" }),
    expect.objectContaining({ severity: "error", code: "mfg-unit-mismatch", subjectRef: "Requirement[1]" }),
    expect.objectContaining({ severity: "error", code: "mfg-unit-mismatch", subjectRef: "Requirement[3]" }),
    expect.objectContaining({ severity: "error", code: "mfg-unit-mismatch", subjectRef: "Requirement[4]" }),
  ]);
});
