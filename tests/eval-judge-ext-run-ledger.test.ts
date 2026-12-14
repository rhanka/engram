// L14bb (SPEC §9.4.5, §6.3-§6.5, §12.1, §13.4): the exact extension unresolved ledger. Applicable
// existing operational statuses are retained first, a consulted abstention outranks an unresolved
// category, a category-only occurrence never inherits a live tie-break disposition, and strict-only
// unresolved units are recomputed from the primary categories instead of read out of ledger absence.
import { expect, it } from "vitest";
import { ABSTAIN_ACTION } from "../src/eval/judge-ext-reasons.js";
import { EXT_SEMANTIC_UNRESOLVED_STATUSES, projectExtUnresolvedLedger, strictUnresolvedUnitIds,
  type ExtPrimaryCategories, type ExtUnitUnresolvedFacts } from "../src/eval/judge-ext-run-ledger.js";
import { PRIMARY_UNRESOLVED_STATUSES, TIE_BREAK_UNRESOLVED_STATUSES, type UnresolvedLedgerEntry } from "../src/eval/judge-manifest.js";
const missing: UnresolvedLedgerEntry = { stage: "primary", status: "primary_missing_record", subCause: "timeout" };
const caps: UnresolvedLedgerEntry = { stage: "tiebreak", status: "budget_cap_stopped" };
const keys = (ledger: Readonly<Record<string, unknown>>): readonly string[] => Object.keys(ledger);
const single = (flags: Omit<ExtUnitUnresolvedFacts, "unitId" | "population">): Readonly<Record<string, unknown>> =>
  projectExtUnresolvedLedger([{ unitId: "u", population: "category-only", ...flags }]);

it("extension_ledger_semantic_statuses_exact", () => {
  expect([...EXT_SEMANTIC_UNRESOLVED_STATUSES]).toEqual(["action_abstained", "action_category_unresolved"]);
  expect(Object.isFrozen(EXT_SEMANTIC_UNRESOLVED_STATUSES)).toBe(true);
  for (const status of EXT_SEMANTIC_UNRESOLVED_STATUSES) { expect([...PRIMARY_UNRESOLVED_STATUSES, ...TIE_BREAK_UNRESOLVED_STATUSES]).not.toContain(status); }
  expect(single({ consultedAbstention: true, categoryUnresolved: true }).u).toEqual({ stage: "tiebreak", status: "action_abstained" });
  expect(single({ categoryUnresolved: true }).u).toEqual({ stage: "tiebreak", status: "action_category_unresolved" });
  expect(keys(single({}))).toEqual([]);
  expect(() => projectExtUnresolvedLedger([{ unitId: " u", population: "boolean" }])).toThrow();
  expect(Object.hasOwn(projectExtUnresolvedLedger([{ unitId: "__proto__", population: "boolean", categoryUnresolved: true }]), "__proto__")).toBe(true);
});

it("extension_ledger_operational_first", () => {
  const ledger = projectExtUnresolvedLedger([
    { unitId: "u2", population: "category-only", consultedAbstention: true },
    { unitId: "u1", population: "boolean", operational: missing, consultedAbstention: true },
  ]);
  expect(keys(ledger)).toEqual(["u1", "u2"]);
  expect(ledger.u1).toEqual(missing);
  expect(ledger.u2).toEqual({ stage: "tiebreak", status: "action_abstained" });
});

it("extension_ledger_category_only_no_inheritance", () => {
  expect(single({ operational: { stage: "primary", status: "primary_abstained" } }).u).toEqual({ stage: "primary", status: "primary_abstained" });
  expect(projectExtUnresolvedLedger([{ unitId: "u", population: "boolean", operational: caps }]).u).toEqual(caps);
  expect(() => projectExtUnresolvedLedger([{ unitId: "u", population: "category-only", operational: caps }])).toThrow(/category-only/);
  const fact: ExtUnitUnresolvedFacts = { unitId: "u", population: "boolean", categoryUnresolved: true };
  expect(() => projectExtUnresolvedLedger([fact, fact])).toThrow(/duplicate/);
});

it("extension_ledger_strict_only_recomputed", () => {
  const [retype, rerole] = ["ACTION_CLASS_RETYPE", "ACTION_CLASS_REROLE"] as const;
  const shared = { unitId: "u-shared", primaryA: retype, primaryB: rerole };
  expect(keys(projectExtUnresolvedLedger([{ unitId: "u-shared", population: "boolean" }]))).toEqual([]);
  expect(strictUnresolvedUnitIds([shared])).toEqual(["u-shared"]);
  const units: readonly ExtPrimaryCategories[] = [shared, shared, { unitId: "u-agree", primaryA: retype, primaryB: retype },
    { unitId: "u-abstain", primaryA: ABSTAIN_ACTION, primaryB: ABSTAIN_ACTION }, { unitId: "u-missing", primaryA: retype }];
  expect(strictUnresolvedUnitIds(units)).toEqual(["u-abstain", "u-missing", "u-shared"]);
});
