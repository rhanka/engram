import { expect, it } from "vitest";
import * as taskCard from "../src/eval/task-card-blocks.js";
import { JUDGE_TYPES } from "../src/eval/judge-types.js";
import { createTrioValidator } from "../src/eval/seat-registry.js";

const ROWS = ["atlas", "boreal", "cobalt"].map((maker) => ({
  provider: "mesh", seatId: `${maker}-seat-1`, maker, model: `${maker}-model`, modelVersion: "v1",
}));
const parse = taskCard.createTaskCardParser(createTrioValidator(ROWS));
const digest = "a".repeat(64);
const rule = (ruleId = "A1", ruleText = "Keep it.") => ({ ruleId, ruleText });
const classEntry = (id: string, boundaryRules: unknown) => ({
  id, boundaryRules,
  definition: "Definition",
  inclusionRule: "Include",
  exclusionRule: "Exclude",
  nearestNeighbour: "Neighbour",
  positiveExample: "Positive",
  negativeExample: "Negative",
  boundaryCases: ["Boundary"],
  allowedValues: ["Value"],
  absenceRule: "Absent",
});

function rawCard(boundaryRules: unknown = [rule()], boundaryRuleIds: unknown = ["A1"]) {
  const pin = { promptId: "rubric", promptDigest: digest, rubricVersion: "r1" };
  const prompts = Object.fromEntries(JUDGE_TYPES.map(({ type }) => [type, pin]));
  const [primaryA, primaryB, tieBreaker] = ROWS.map(({ provider, seatId, model, modelVersion }) => ({
    provider,
    seatId,
    identity: { model, modelVersion, prompts },
  }));
  const judgeConfig = {
    primaryA,
    primaryB,
    tieBreaker,
    sealedMakerAllowlist: [],
    testMakerAllowlist: ["atlas", "boreal"],
    tieBreakBudget: { maxTieBreakRate: 0.25 },
    tieBreakPartitions: ["dev"],
    quorumContractRef: "engram.eval.quorum-amendment/v1.1",
  };
  return {
    schema: "engram.eval.task-card/v1",
    cardVersion: "1.0.0",
    task: {
      taskId: "task", purpose: "Purpose", taskKind: "classification",
      unitOfScoring: "article", ownerRepo: "repo", domainEligibility: "Eligible",
    },
    classes: [classEntry("alpha", boundaryRules)],
    sources: { allowed: ["Snapshot"], citationRequirement: "Quote", forbidden: ["Live web"] },
    judges: { judgeConfigs: { config: judgeConfig } },
    custody: { prohibitedPartitions: ["eval-sealed"], testPolicy: "Holdout", evalOpenSize: 0 },
    metrics: {
      primary: "EventRecall_adj",
      gateEstimator: { dev: "majority_2of3", "eval-open": "both", "eval-sealed": "unanimous_2of2",
        test: "unanimous_2of2", openVsSealed: "unanimous_2of2" },
      denominators: ["full"],
      supportFloors: { recallResolvedPositives: 30, precisionEligiblePredictions: 30 },
      qualityCeilings: { maxPrimaryDisagreementRate: 0.1, maxArticleFailureOrUnreadRate: 0.01 },
      coPublished: ["ArticleFailureOrUnreadRate_art"],
    },
    toleranceSeed: { whatMatters_MustReject: ["Wrong type"], tolerableFuzziness_MustAccept: ["Alias"], boundaryRuleIds },
    obligationEnumerator: { id: "enumerator", version: "1", codeDigest: digest },
  };
}

function accepted(raw: unknown) {
  const result = parse(raw);
  if (!result.ok) {
    throw new Error(result.reason);
  }
  return result;
}

const rowPath = "classes[0].boundaryRules";
const seedPath = "toleranceSeed.boundaryRuleIds";
const rowShape = `${rowPath}[0] must be a closed object {ruleId, ruleText}`;
const validId = "must be a kebab-case rule id of at most 64 ASCII characters";

it.each([
  ["missing rules", (raw: ReturnType<typeof rawCard>) => Reflect.deleteProperty(raw.classes[0]!, "boundaryRules"),
    "classes[0] must include boundaryRules"],
  ["missing seed ids", (raw: ReturnType<typeof rawCard>) => Reflect.deleteProperty(raw.toleranceSeed, "boundaryRuleIds"),
    "toleranceSeed must include boundaryRuleIds"],
  ["class symbol", (raw: ReturnType<typeof rawCard>) => Reflect.set(raw.classes[0]!, Symbol("extra"), true),
    expect.stringMatching(/^classes\[0\] must be a closed object \{.*boundaryRules/)],
  ["seed symbol", (raw: ReturnType<typeof rawCard>) => Reflect.set(raw.toleranceSeed, Symbol("extra"), true),
    expect.stringMatching(/^toleranceSeed must be a closed object/)],
  ["seed null prototype", (raw: ReturnType<typeof rawCard>) => Object.setPrototypeOf(raw.toleranceSeed, null),
    expect.stringMatching(/^toleranceSeed must be a closed object/)],
] as const)("card_requires_boundary_rules_and_seed_rule_ids / %s", (_name, omit, reason) => {
  const raw = rawCard();
  omit(raw);
  expect(parse(raw)).toEqual({ ok: false, reason });
});
it("card_requires_boundary_rules_and_seed_rule_ids / zero rules", () => {
  expect(parse(rawCard([]))).toEqual({ ok: false, reason: "classes must define at least one boundary rule" });
});

it.each([
  ["non-array", null, `${rowPath} must be an array of rule rows`],
  ["unknown key", [{ ...rule(), ruleTextDigest: digest }], rowShape],
  ["symbol key", [{ ...rule(), [Symbol("extra")]: true }], rowShape],
  ["hidden key", [Object.defineProperty(rule(), "extra", { value: true })], rowShape],
  ["null prototype", [Object.assign(Object.create(null), rule())], rowShape],
  ["inherited id", [Object.assign(Object.create({ ruleId: "A1" }), { ruleText: "Keep it." })], rowShape],
  ["missing text", [{ ruleId: "A1" }], rowShape],
  ["non-string id", [{ ...rule(), ruleId: 1 }], `${rowPath}[0].ruleId ${validId}`],
  ...["a--1", "-a", "a-", "a_1", "a b", "a\n", "", "a".repeat(65)].map((id) =>
    [`id ${JSON.stringify(id)}`, [rule(id)], `${rowPath}[0].ruleId ${validId}`] as const),
  ...["", " Keep it.", "Keep it. ", "\uD800", "\uDC00"].map((value) =>
    [`text ${JSON.stringify(value)}`, [rule("A1", value)], `${rowPath}[0].ruleText must be trimmed, non-empty and well-formed Unicode`] as const),
  ["order", [rule("B4"), rule("A2")], `${rowPath} must be sorted by ruleId (A2)`],
  ["duplicate", [rule(), rule()], `${rowPath} must contain distinct rule ids (A1)`],
] as const)("card_rule_rows_closed_sorted_and_strict_prototype / %s", (_name, rows, reason) => {
  expect(parse(rawCard(rows))).toEqual({ ok: false, reason });
});

it.each([
  ["non-array", null, `${seedPath} must be a non-empty array of rule ids`],
  ["empty", [], `${seedPath} must be a non-empty array of rule ids`],
  ["invalid id", ["a b"], `${seedPath}[0] ${validId}`],
  ["non-string id", [1], `${seedPath}[0] ${validId}`],
  ["order", ["B4", "A2"], `${seedPath} must be sorted by ruleId (A2)`],
  ["duplicate", ["A1", "A1"], `${seedPath} must contain distinct rule ids (A1)`],
] as const)("card_seed_rule_ids_are_nonempty_sorted_and_distinct / %s", (_name, ids, reason) => {
  expect(parse(rawCard([rule()], ids))).toEqual({ ok: false, reason });
});

it.each([
  ["row id", rawCard([rule("B4")])],
  ["row text", rawCard([rule("A1", "Keep it!")])],
  ["seed id", rawCard([rule()], ["B4"])],
] as const)("card_digest_changes_on_any_rule_edit / %s", (_name, edited) => {
  expect(accepted(edited).cardDigest).not.toBe(accepted(rawCard()).cardDigest);
});

it("renders one canonical line per id in lexical order with LF endings", () => {
  const maxId = "z".repeat(64);
  const shared = rule(maxId, "Keep \"quotes\" and\nUnicode 🐈.");
  const raw = rawCard([], ["A1", maxId]);
  raw.classes.push(classEntry("beta", [shared]), classEntry("gamma", [rule(), shared]));
  const { card } = accepted(raw);
  expect(card.classes.map((entry) => entry.boundaryRules)).toEqual([[], [shared], [rule(), shared]]);
  expect(card.toleranceSeed.boundaryRuleIds).toEqual(["A1", maxId]);
  expect(taskCard.cardRuleRows(card)).toEqual([rule(), shared]);
  expect(taskCard.renderRubricRuleBlock(card)).toBe([
    "<<<engram.eval.rubric-rules/v1",
    '{"ruleId":"A1","ruleText":"Keep it."}',
    `{"ruleId":"${maxId}","ruleText":"Keep \\"quotes\\" and\\nUnicode 🐈."}`,
    ">>>engram.eval.rubric-rules/v1",
    "",
  ].join("\n"));
});

it("card_rule_ids_order_by_utf16_code_units / A10 before A2", () => {
  const { card } = accepted(rawCard([rule("A10"), rule("A2")], ["A10", "A2"]));
  expect(card.classes[0]!.boundaryRules.map((row) => row.ruleId)).toEqual(["A10", "A2"]);
  expect(parse(rawCard([rule("A2"), rule("A10")]))).toEqual({
    ok: false,
    reason: `${rowPath} must be sorted by ruleId (A10)`,
  });
});
