// EM-M1a1 (L10a, SPEC §2, §8; AMEND R53-2 §8.1-8.2, §4.5): full engram.eval.task-card/v1.
// Fixtures build their own parser with createTaskCardParser + createTrioValidator (L02 style):
// the production parseTaskCard binds the frozen production validateJudgeTrio and takes one
// argument, so no test seam can weaken the production rows (production seats are still unpinned).
import { describe, expect, it } from "vitest";
import { SR1_RULE } from "../src/eval/field-support.js";
import { createTrioValidator, type SeatRow } from "../src/eval/seat-registry.js";
import type { JudgeType } from "../src/eval/judge-types.js";
import { createCardStubParser, parseCardStub, stubDigestOf } from "../src/eval/task-card.js";
import { createTaskCardParser, forbiddenPartitionsOf, parseTaskCard, cardDigestOf } from "../src/eval/task-card-blocks.js";

const dig = (ch: string): string => ch.repeat(64);
const row = (seatId: string, maker: string, model: string, modelVersion: string): SeatRow =>
  ({ provider: "mesh", seatId, maker, model, modelVersion });
const ROWS: readonly SeatRow[] = [
  row("atlas-seat-1", "atlas", "model-a", "va"), row("boreal-seat-1", "boreal", "model-b", "vb"),
  row("cobalt-seat-1", "cobalt", "model-c", "vc"),
];
const TYPES: readonly JudgeType[] = ["J-CITE", "J-CLASS", "J-EQUIV", "J-ABSENCE"];
const prompts = (): Record<string, unknown> => Object.fromEntries(TYPES.map((type, i) =>
  [type, { promptId: `prompt-${type}`, promptDigest: dig("abcd"[i] ?? "a"), rubricVersion: "r1" }]));
const seat = (seatId: string, model: string, modelVersion: unknown): Record<string, unknown> =>
  ({ provider: "mesh", seatId, identity: { model, modelVersion, prompts: prompts() } });
const sA = (): Record<string, unknown> => seat("atlas-seat-1", "model-a", "va");
const sB = (): Record<string, unknown> => seat("boreal-seat-1", "model-b", "vb");
const sC = (): Record<string, unknown> => seat("cobalt-seat-1", "model-c", "vc");
const parse = createTaskCardParser(createTrioValidator(ROWS));
const CONFIG: Record<string, unknown> = {
  primaryA: sA(), primaryB: sB(), tieBreaker: sC(),
  sealedMakerAllowlist: [], testMakerAllowlist: ["atlas", "boreal"],
  tieBreakBudget: { maxTieBreakRate: 0.25, maxTieBreakCalls: 8 },
  tieBreakPartitions: ["dev"], quorumContractRef: "engram.eval.quorum-amendment/v1.1",
};
const CLASS: Record<string, unknown> = {
  id: "fundraising", definition: "Newly announced primary financing round into an eligible startup.",
  inclusionRule: "Frozen text reports a newly announced round with primary capital entering the startup.",
  exclusionRule: "Exclude fund LP closings and controlling buyouts.",
  nearestNeighbour: "acquisition, discriminated by transfer of corporate control.",
  positiveExample: "Startup X raises a Series A led by fund Y.",
  negativeExample: "Fund Y closes its LP fund.",
  boundaryCases: ["Exact 50 percent primary subscription with affirmed non-control evidence."],
  allowedValues: ["fundraising"], absenceRule: "Complete snapshot with no announced round is confirmed absent.",
  fields: [
    { field: "raised_amount", requiredWhenCited: true,
      fieldEquivalence: { normaliserId: "amount-eur-v1", transactionBindingCheck: "tx-locus-v1", jEquivOnResidue: true } },
    { field: "buyer", requiredWhenCited: false },
  ],
};
const BASE: Record<string, unknown> = {
  schema: "engram.eval.task-card/v1", cardVersion: "1.0.0",
  task: { taskId: "task-office", purpose: "Extract announced startup transactions from frozen articles.",
    taskKind: "extraction", unitOfScoring: "article_announced_event", ownerRepo: "tkm",
    domainEligibility: "Subject entity is presented in frozen text as an operating startup." },
  classes: [CLASS],
  sources: { allowed: ["Frozen article snapshot verified by sourceSha256"],
    citationRequirement: "Every event carries a verbatim quote at valid offsets in the snapshot.",
    forbidden: ["Live web", "Human verdicts during judging"] },
  judges: { judgeConfigs: { "cfg-1": CONFIG } },
  custody: { prohibitedPartitions: ["eval-open", "eval-sealed"], testPolicy: "ONE_SHOT_HOLDOUT", evalOpenSize: 0 },
  metrics: { primary: "EventRecall_adj",
    gateEstimator: { dev: "majority_2of3", "eval-open": "both", "eval-sealed": "unanimous_2of2",
      test: "unanimous_2of2", openVsSealed: "unanimous_2of2" },
    denominators: ["full"],
    supportFloors: { recallResolvedPositives: 30, precisionEligiblePredictions: 30 },
    qualityCeilings: { maxPrimaryDisagreementRate: 0.1, maxArticleFailureOrUnreadRate: 0.01 },
    accessoryFieldPolicy: { fieldSufficiencyRule: { ...SR1_RULE } },
    diagnosticFieldBudget: { maxUnits: 1000 },
    coPublished: ["EventPrecision_adj", "ArticleFailureOrUnreadRate_art"] },
  toleranceSeed: { whatMatters_MustReject: ["Wrong event type"],
    tolerableFuzziness_MustAccept: ["Operating brand versus legal name for the same entity"] },
  obligationEnumerator: { id: "tkm-lota-obligations", version: "1.0.0", codeDigest: dig("e") },
};
const clone = (value: unknown): Record<string, unknown> => JSON.parse(JSON.stringify(value)) as Record<string, unknown>;
const value = (mutate?: (card: Record<string, unknown>) => void): Record<string, unknown> => {
  const card = clone(BASE);
  if (mutate) mutate(card);
  return card;
};
const configOf = (card: Record<string, unknown>): Record<string, unknown> =>
  (card.judges as { judgeConfigs: Record<string, Record<string, unknown>> }).judgeConfigs["cfg-1"] as Record<string, unknown>;
const reasonOf = (input: unknown, parser: typeof parse = parse): string => {
  const parsed = parser(input);
  if (parsed.ok) throw new Error("fixture accepted a card it must refuse");
  return parsed.reason;
};
const accepted = (input: unknown): ReturnType<typeof parse> & { ok: true } => {
  const parsed = parse(input);
  if (!parsed.ok) throw new Error(`fixture refused a valid card: ${parsed.reason}`);
  return parsed;
};

describe("eval full task card (EM-M1a1, SPEC §2, §8)", () => {
  it("card_refuses_unpinned_seat_model_or_prompt_digest", () => {
    const withSeat = (seatValue: unknown) => value((card) => { configOf(card)["primaryA"] = seatValue; });
    expect(reasonOf(withSeat(seat("atlas-seat-1", "model-a", null)))).toMatch(/modelVersion/);
    expect(reasonOf(withSeat(seat("atlas-seat-1", "<MODEL_PINNED_PRE_S0>", "va")))).toMatch(/placeholder/);
    const badDigest = seat("atlas-seat-1", "model-a", "va");
    const badPrompts = (badDigest.identity as { prompts: Record<string, Record<string, unknown>> }).prompts;
    badPrompts["J-CITE"] = { promptId: "p", promptDigest: "not-64-hex", rubricVersion: "r1" };
    expect(reasonOf(withSeat(badDigest))).toMatch(/promptDigest/);
    const placeholderDigest = seat("atlas-seat-1", "model-a", "va");
    const phPrompts = (placeholderDigest.identity as { prompts: Record<string, Record<string, unknown>> }).prompts;
    phPrompts["J-CLASS"] = { promptId: "p", promptDigest: "<64_HEX_PINNED_PRE_S0>", rubricVersion: "r1" };
    expect(reasonOf(withSeat(placeholderDigest))).toMatch(/placeholder/);
    const noRubric = seat("atlas-seat-1", "model-a", "va");
    const nrPrompts = (noRubric.identity as { prompts: Record<string, Record<string, unknown>> }).prompts;
    nrPrompts["J-EQUIV"] = { promptId: "p", promptDigest: dig("a") };
    expect(reasonOf(withSeat(noRubric))).toMatch(/rubricVersion/);
    expect(parseTaskCard.length).toBe(1);
    expect(reasonOf(value(), parseTaskCard)).toMatch(/unpinned seat row/);
    expect(reasonOf(value((card) => { delete (card.classes as Record<string, unknown>[])[0]?.positiveExample; }))).toMatch(/positiveExample/);
    expect(reasonOf(value((card) => {
      const classes = card.classes as unknown[];
      card.classes = [classes[0], classes[0]];
    }))).toMatch(/distinct|duplicate/);
    expect(reasonOf(value((card) => {
      (card.obligationEnumerator as Record<string, unknown>)["codeDigest"] = "short";
    }))).toMatch(/codeDigest/);
  });

  it("card_gate_estimator_preregistered_and_unanimous_on_sealed", () => {
    const card = accepted(value()).card;
    expect(card.metrics.gateEstimator).toEqual({ dev: "majority_2of3", "eval-open": "both",
      "eval-sealed": "unanimous_2of2", test: "unanimous_2of2", openVsSealed: "unanimous_2of2" });
    const withGate = (gate: Record<string, unknown>) => value((c) => {
      (c.metrics as Record<string, unknown>)["gateEstimator"] = gate;
    });
    const gateOf = (): Record<string, unknown> => clone(BASE).metrics as Record<string, unknown>;
    const sealedMajority = { ...(gateOf()["gateEstimator"] as Record<string, unknown>), "eval-sealed": "majority_2of3" };
    expect(reasonOf(withGate(sealedMajority))).toMatch(/unanimous_2of2/);
    const sealedBoth = { ...(gateOf()["gateEstimator"] as Record<string, unknown>), "eval-sealed": "both" };
    expect(reasonOf(withGate(sealedBoth))).toMatch(/unanimous_2of2/);
    const crossMajority = { ...(gateOf()["gateEstimator"] as Record<string, unknown>), openVsSealed: "majority_2of3" };
    expect(reasonOf(withGate(crossMajority))).toMatch(/unanimous_2of2/);
    const badValue = { ...(gateOf()["gateEstimator"] as Record<string, unknown>), dev: "plurality" };
    expect(reasonOf(withGate(badValue))).toMatch(/dev/);
    expect(reasonOf(value((c) => { delete (c.metrics as Record<string, unknown>)["gateEstimator"]; }))).toMatch(/gateEstimator/);
    expect(reasonOf(value((c) => {
      const gate = (c.metrics as { gateEstimator: Record<string, unknown> }).gateEstimator;
      delete gate["dev"];
    }))).toMatch(/gateEstimator/);
  });

  it("card_accessory_field_policy_uses_shared_sufficiency_check", () => {
    const card = accepted(value()).card;
    expect(card.metrics.accessoryFieldPolicy?.fieldSufficiencyRule).toEqual(SR1_RULE);
    const withRule = (rule: Record<string, unknown>) => value((c) => {
      (c.metrics as { accessoryFieldPolicy: { fieldSufficiencyRule: Record<string, unknown> } })
        .accessoryFieldPolicy.fieldSufficiencyRule = rule;
    });
    expect(reasonOf(withRule({ ...SR1_RULE, minCitedSupport: 92 }))).toMatch(/minCitedSupport/);
    expect(reasonOf(withRule({ ...SR1_RULE, planningRate: 0.49 }))).toMatch(/planningRate/);
    expect(reasonOf(withRule({ ...SR1_RULE, z: 1.96 }))).toMatch(/z must be WILSON_Z_95/);
    expect(reasonOf(withRule({ ...SR1_RULE, halfWidthTarget: 0.125 }))).toMatch(/minCitedSupport/);
    expect(reasonOf(value((c) => { delete (c.metrics as Record<string, unknown>)["accessoryFieldPolicy"]; })))
      .toMatch(/accessoryFieldPolicy/);
    expect(reasonOf(value((c) => { delete (c.metrics as Record<string, unknown>)["diagnosticFieldBudget"]; })))
      .toMatch(/diagnosticFieldBudget/);
    expect(reasonOf(value((c) => {
      (c.metrics as Record<string, unknown>)["diagnosticFieldBudget"] = { maxUnits: -1 };
    }))).toMatch(/maxUnits/);
    expect(reasonOf(value((c) => {
      const fields = (c.classes as { fields: Record<string, unknown>[] }[])[0]?.fields ?? [];
      for (const field of fields) field["requiredWhenCited"] = false;
    }))).toMatch(/accessoryFieldPolicy/);
  });

  it("card_requires_tolerance_seed_and_tiebreak_partitions", () => {
    expect(reasonOf(value((c) => { delete c["toleranceSeed"]; }))).toMatch(/toleranceSeed/);
    expect(reasonOf(value((c) => {
      (c.toleranceSeed as Record<string, unknown>)["whatMatters_MustReject"] = [];
    }))).toMatch(/whatMatters_MustReject/);
    expect(reasonOf(value((c) => { delete configOf(c)["tieBreakPartitions"]; }))).toMatch(/tieBreakPartitions is required/);
    expect(reasonOf(value((c) => { configOf(c)["tieBreakPartitions"] = []; }))).toMatch(/non-empty/);
    expect(reasonOf(value((c) => { configOf(c)["tieBreakPartitions"] = ["eval-sealed"]; }))).toMatch(/sealed/);
    expect(reasonOf(value((c) => { configOf(c)["tieBreakPartitions"] = ["test", "dev"]; }))).toMatch(/sorted/);
    const acceptedCard = accepted(value()).card;
    expect(acceptedCard.toleranceSeed.whatMatters_MustReject).toEqual(["Wrong event type"]);
    expect(configOf(value()).tieBreakPartitions).toEqual(["dev"]);
  });

  it("card_v6_mapping_forbidden_partitions_consistency", () => {
    expect(forbiddenPartitionsOf(["dev"])).toEqual(["eval-open", "eval-sealed", "test"]);
    expect(forbiddenPartitionsOf(["dev", "eval-open", "test"])).toEqual(["eval-sealed"]);
    expect(reasonOf(value((c) => { configOf(c)["forbiddenPartitions"] = ["eval-open", "eval-sealed", "test"]; })))
      .toMatch(/closed object/);
    expect(accepted(value((c) => { configOf(c)["tieBreakPartitions"] = ["dev", "test"]; })).card
      .judges.judgeConfigs["cfg-1"]?.tieBreakPartitions).toEqual(["dev", "test"]);
    expect(reasonOf(value((c) => {
      configOf(c)["tieBreakPartitions"] = ["dev", "test"];
      (c.custody as Record<string, unknown>)["prohibitedPartitions"] = ["eval-sealed", "test"];
    }))).toMatch(/prohibitedPartitions/);
    expect(reasonOf(value((c) => { configOf(c)["quorumContractRef"] = "engram.eval.quorum-amendment/v1"; })))
      .toMatch(/quorumContractRef/);
    expect(reasonOf(value((c) => { configOf(c)["testMakerAllowlist"] = ["atlas"]; }))).toMatch(/testMakerAllowlist/);
    expect(reasonOf(value((c) => { configOf(c)["testMakerAllowlist"] = ["atlas", "cobalt"]; }))).toMatch(/testMakerAllowlist/);
    expect(reasonOf(value((c) => { configOf(c)["sealedMakerAllowlist"] = ["atlas", "cobalt"]; })))
      .toMatch(/sealedMakerAllowlist/);
    expect(accepted(value()).card.custody.prohibitedPartitions).toEqual(["eval-open", "eval-sealed"]);
  });

  it("card_copublished_includes_article_failure_or_unread_rate", () => {
    expect(accepted(value()).card.metrics.coPublished).toContain("ArticleFailureOrUnreadRate_art");
    expect(reasonOf(value((c) => {
      (c.metrics as Record<string, unknown>)["coPublished"] = ["EventPrecision_adj"];
    }))).toMatch(/ArticleFailureOrUnreadRate_art/);
    expect(reasonOf(value((c) => {
      (c.metrics as Record<string, unknown>)["coPublished"] = ["ArticleFailureOrUnreadRate_art", "ArticleFailureOrUnreadRate_art"];
    }))).toMatch(/distinct/);
    expect(reasonOf(value((c) => {
      (c.metrics as Record<string, unknown>)["coPublished"] = ["ArticleFailureOrUnreadRate_art", " "];
    }))).toMatch(/trimmed/);
  });

  it("card_digest_changes_on_any_edit", () => {
    const first = accepted(value());
    expect(first.cardDigest).toMatch(/^[0-9a-f]{64}$/);
    expect(cardDigestOf(first.card)).toBe(first.cardDigest);
    expect(accepted(value()).cardDigest).toBe(first.cardDigest);
    const edits: Array<(card: Record<string, unknown>) => void> = [
      (c) => { (c.task as Record<string, unknown>)["purpose"] = "A different purpose."; },
      (c) => { (c.task as Record<string, unknown>)["domainEligibility"] = "A different eligibility text."; },
      (c) => { ((c.classes as Record<string, unknown>[])[0] as Record<string, unknown>)["definition"] = "Changed."; },
      (c) => { (c.toleranceSeed as Record<string, unknown>)["whatMatters_MustReject"] = ["Changed line"]; },
      (c) => { ((c.metrics as { gateEstimator: Record<string, unknown> }).gateEstimator)["dev"] = "unanimous_2of2"; },
      (c) => { (c.metrics as Record<string, unknown>)["coPublished"] = ["ArticleFailureOrUnreadRate_art", "EventPrecision_adj"]; },
      (c) => { configOf(c)["tieBreakBudget"] = { maxTieBreakRate: 0.5, maxTieBreakCalls: 8 }; },
    ];
    for (const edit of edits) expect(accepted(value(edit)).cardDigest).not.toBe(first.cardDigest);
    expect(Object.isFrozen(first.card)).toBe(true);
    expect(Object.isFrozen(first.card.classes)).toBe(true);
    expect(Object.isFrozen(first.card.judges.judgeConfigs)).toBe(true);
  });

  it("stub_runs_unchanged_after_full_card", () => {
    const stubParse = createCardStubParser(createTrioValidator(ROWS));
    const stubInput = {
      schema: "engram.eval.card-stub/v1", taskId: "task-office", cardVersion: "1.0.0",
      missionDigest: dig("c"), fieldSchemaDigest: dig("d"),
      judgeConfig: { judgeConfigId: "cfg-1",
        primaryA: { provider: "mesh", seatId: "atlas-seat-1", identity: { model: "model-a", modelVersion: "va", promptDigest: dig("a") } },
        primaryB: { provider: "mesh", seatId: "boreal-seat-1", identity: { model: "model-b", modelVersion: "vb", promptDigest: dig("a") } },
        tieBreaker: { provider: "mesh", seatId: "cobalt-seat-1", identity: { model: "model-c", modelVersion: "vc", promptDigest: dig("a") } },
        tieBreakBudget: { maxTieBreakRate: 0.25 }, tieBreakPartitions: ["dev"], sealedMakerAllowlist: ["atlas", "boreal"] },
      claimLevel: "discovery",
    };
    const parsedStub = stubParse(stubInput);
    if (!parsedStub.ok) throw new Error(`stub refused after full card: ${parsedStub.reason}`);
    expect(parsedStub.stubDigest).toBe(stubDigestOf(parsedStub.stub));
    expect(parseCardStub.length).toBe(1);
    expect(reasonOf(value((c) => { c["schema"] = "engram.eval.card-stub/v1"; }))).toMatch(/engram\.eval\.task-card\/v1/);
    expect(reasonOf(value((c) => { (c.custody as Record<string, unknown>)["prohibitedPartitions"] = ["eval-sealed", "eval-open"]; })))
      .toMatch(/sorted/);
  });
});
