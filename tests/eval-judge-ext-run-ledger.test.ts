import { expect, expectTypeOf, it } from "vitest";
import { CLASS_REASON_ROWS } from "../src/eval/judge-ext-reasons.js";
import { EXT_SEMANTIC_UNRESOLVED_STATUSES as statuses, projectExtUnresolvedLedger as project,
  strictUnresolvedUnitIds as strict, type ExtUnresolvedEntry } from "../src/eval/judge-ext-run-ledger.js";
import { PRIMARY_UNRESOLVED_STATUSES as primary, TIE_BREAK_UNRESOLVED_STATUSES as tiebreak } from "../src/eval/judge-manifest.js";
import type { JudgeSubCause } from "../src/eval/judge-manifest.js";
const resolved = { unitId: "u", population: "boolean" } as const;
const unresolved = { ...resolved, categoryUnresolved: true };
const cat = { ...resolved, population: "category-only" } as const;
const missing = { stage: "primary", status: "primary_missing_record", subCause: "timeout" } as const;
const caps = { stage: "tiebreak", status: "budget_cap_stopped" } as const;
const fail = (code: string) => ({ ok: false, code });
const schema = fail("INVALID_JUDGE_EXT_SCHEMA");
it("r3_operational_snapshot", () => {
  let reads = 0;
  const operational = new Proxy(missing, { get: (target, key, receiver) =>
    key === "status" && reads++ > 0 ? "invalid" : Reflect.get(target, key, receiver) });
  expect(project([{ ...resolved, operational }])).toStrictEqual({ ok: true, value: { u: missing } });
});
it.for([
  { key: "population", value: "boolean", run: () => project([{ unitId: "u" }]), expected: schema },
  { key: "consultedAbstention", value: true, run: () => project([resolved]), expected: { ok: true, value: {} } },
  { key: "categoryUnresolved", value: true, run: () => project([resolved]), expected: { ok: true, value: {} } },
  { key: "stage", value: "primary", run: () => project([{ ...resolved, operational: { status: missing.status } }]), expected: schema },
  { key: "status", value: missing.status, run: () => project([{ ...resolved, operational: { stage: missing.stage } }]), expected: schema },
  { key: "subCause", value: "invalid", run: () => project([{ ...resolved, operational: caps }]), expected: { ok: true, value: { u: caps } } },
  { key: "actionCategory", value: CLASS_REASON_ROWS[2].actionCategory, run: () => strict([{ unitId: "u", primaryA: {} }]), expected: schema },
  { key: "primaryB", value: CLASS_REASON_ROWS[2], run: () => strict([{ unitId: "u", primaryA: CLASS_REASON_ROWS[2] }]),
    expected: { ok: true, value: ["u"] } },
])("r3_own_fields $key", ({ key, value, run, expected }) => {
  Object.defineProperty(Object.prototype, key, { configurable: true, value });
  let result: ReturnType<typeof run>;
  try {
    result = run();
  } finally {
    Reflect.deleteProperty(Object.prototype, key);
  }
  expect(result).toStrictEqual(expected);
});
it("closed refusal type", () => expectTypeOf<ReturnType<typeof project>>().toEqualTypeOf<
  { readonly ok: true; readonly value: Readonly<Record<string, ExtUnresolvedEntry>> } | { readonly ok: false; readonly code:
    "INVALID_JUDGE_EXT_SCHEMA" | "INVALID_JUDGE_EXT_IDENTITY" | "INVALID_DETERMINISTIC_UNRESOLVED" | "JUDGE_EXT_UNAUTHORIZED_TIEBREAK" }>());
it.each([["untrimmed", { ...resolved, unitId: " u" }, "INVALID_JUDGE_EXT_IDENTITY"], ["category cap", { ...cat, operational: caps },
  "JUDGE_EXT_UNAUTHORIZED_TIEBREAK"]])("value-free %s", (_, input, code) => expect(project([input])).toStrictEqual(fail(code)));
it("retrospective row", () => expect(project([{ ...resolved, operational: { schema: "engram.eval.deterministic-unresolved/v1", kind: "field-value",
  code: "SERIALIZATION_COLLISION" } }])).toStrictEqual(fail("INVALID_DETERMINISTIC_UNRESOLVED")));
it.for([[resolved, unresolved], [resolved, resolved], [unresolved, resolved], [unresolved, unresolved]])(
  "all duplicates %#", (pair) => expect(project(pair)).toStrictEqual(fail("INVALID_JUDGE_EXT_IDENTITY")));
it.for([null, [null], [{ ...cat, population: "other", operational: caps }], [{ ...resolved, consultedAbstention: "true" }], [{ ...resolved,
  categoryUnresolved: 0 }], ...[{ ...caps, stage: "primary" }, { ...caps, extra: true }, { ...missing, subCause: 0 }].map((operational) =>
    [{ ...resolved, operational }])])("closed runtime %#", (input) => expect(project(input)).toStrictEqual(fail("INVALID_JUDGE_EXT_SCHEMA")));
it.for([null, [null], [{ unitId: "u", primaryA: { actionCategory: "unknown" }, primaryB: { actionCategory: "unknown" } }]])(
  "closed primary records %#", (input) => expect(strict(input)).toStrictEqual(fail("INVALID_JUDGE_EXT_SCHEMA")));
it("copied frozen row", () => {
  const source = { ...missing };
  const result = project([{ ...resolved, operational: source }]);
  expect([Object.assign(source, { status: "primary_failed" }).status, result.ok && result.value.u,
    result.ok && Object.isFrozen(result.value.u), result.ok && Object.isFrozen(result.value)]).toEqual(["primary_failed", missing, true, true]);
});
it("semantic statuses exact", () => expect([[...statuses], Object.isFrozen(statuses),
  statuses.some((s) => [...primary, ...tiebreak].includes(s as never))]).toEqual([["action_abstained", "action_category_unresolved"], true, false]));
it("r3_narrowed_ledger_value preserves order and precedence", () => {
  const result = project([{ ...cat, unitId: "u2", consultedAbstention: true, categoryUnresolved: true },
    { ...resolved, unitId: "u1", operational: missing, consultedAbstention: true }, { ...cat, unitId: "u3", operational: { stage: "primary",
      status: "primary_abstained" } }, { ...unresolved, ...cat, unitId: "__proto__" }, { ...resolved, operational: caps }]);
  if (!result.ok) throw new Error(result.code);
  expectTypeOf(result.value).toEqualTypeOf<Readonly<Record<string,
    { readonly stage: "primary" | "tiebreak"; readonly status: (typeof primary | typeof tiebreak)[number]; readonly subCause?: JudgeSubCause } |
    { readonly stage: "tiebreak"; readonly status: "action_abstained" | "action_category_unresolved" }>>>();
  expect(Object.entries(result.value)).toEqual([["__proto__", { stage: "tiebreak", status: "action_category_unresolved" }], ["u", caps], ["u1", missing],
    ["u2", { stage: "tiebreak", status: "action_abstained" }], ["u3", { stage: "primary", status: "primary_abstained" }]]);
});
it("strict from records, including both missing", () => {
  const [a, b, third, abstain] = [CLASS_REASON_ROWS[2], CLASS_REASON_ROWS[3], { ...CLASS_REASON_ROWS[2] }, CLASS_REASON_ROWS[5]] as const;
  const shared = { unitId: cat.unitId, primaryA: a, primaryB: b };
  expect(project([{ ...cat, categoryUnresolved: ![a.actionCategory, b.actionCategory].includes(third.actionCategory) }])).toEqual({ ok: true, value: {} });
  expect(strict([shared, shared, { unitId: "u-agree", primaryA: a, primaryB: third }, { unitId: "u-abstain", primaryA: abstain, primaryB: abstain },
    { unitId: "u-missing", primaryA: a }, { unitId: "u-both" }])).toStrictEqual({ ok: true, value: ["u", "u-abstain", "u-both", "u-missing"] });
});
