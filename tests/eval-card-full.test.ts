// EM-M1a1 (L10a, SPEC §2, §8; AMEND R53-2 §8.1-8.2, §4.5): full engram.eval.task-card/v1.
// Fixtures build their own parser with createTaskCardParser + createTrioValidator (L02 style):
// the production parseTaskCard binds the frozen production validateJudgeTrio and takes one
// argument, so no test seam can weaken the production rows (production seats are still unpinned).
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { nMinFromHalfWidth, SR1_RULE } from "../src/eval/field-support.js";
import { createTrioValidator, type SeatRow } from "../src/eval/seat-registry.js";
import { JUDGE_TYPES, type JudgeType } from "../src/eval/judge-types.js";
import { createCardStubParser, parseCardStub, stubDigestOf } from "../src/eval/task-card.js";
import { createTaskCardParser, forbiddenPartitionsOf, parseTaskCard, cardDigestOf } from "../src/eval/task-card-blocks.js";

const dig = (ch: string): string => ch.repeat(64);
const row = (seatId: string, maker: string, model: string, modelVersion: string): SeatRow =>
  ({ provider: "mesh", seatId, maker, model, modelVersion });
const ROWS: readonly SeatRow[] = [
  row("atlas-seat-1", "atlas", "model-a", "va"), row("boreal-seat-1", "boreal", "model-b", "vb"),
  row("cobalt-seat-1", "cobalt", "model-c", "vc"),
];
// SPEC §2: the active rubric reference is `promptId` + `promptDigest` per judge type *and across
// all three seats*, so every seat pins the full JUDGE_TYPES domain (none is optional).
const TYPES: readonly JudgeType[] = JUDGE_TYPES.map((entry) => entry.type);
const prompts = (): Record<string, unknown> => Object.fromEntries(TYPES.map((type, i) =>
  [type, { promptId: `prompt-${type}`, promptDigest: dig("abcde"[i] ?? "a"), rubricVersion: "r1" }]));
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
  boundaryRules: [{ ruleId: "no-control", ruleText: "Require affirmed non-control evidence." }],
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
    tolerableFuzziness_MustAccept: ["Operating brand versus legal name for the same entity"],
    boundaryRuleIds: ["no-control"],
  },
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
const seatOf = (card: Record<string, unknown>, seatKey: string): Record<string, unknown> =>
  configOf(card)[seatKey] as Record<string, unknown>;
const promptsOf = (card: Record<string, unknown>, seatKey: string): Record<string, Record<string, unknown>> =>
  (seatOf(card, seatKey).identity as { prompts: Record<string, Record<string, unknown>> }).prompts;
const classOf = (card: Record<string, unknown>): Record<string, unknown> =>
  (card.classes as Record<string, unknown>[])[0] as Record<string, unknown>;
const fieldOf = (card: Record<string, unknown>, index: number): Record<string, unknown> =>
  (classOf(card).fields as Record<string, unknown>[])[index] as Record<string, unknown>;
// Independent RFC 8785 fixture: sorted-key JSON + node sha256, no src/ canonical helper, so the
// card digest is checked against bytes this file builds itself.
const canonical = (value: unknown): string => {
  if (value === null) return "null";
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number") return JSON.stringify(value) as string;
  if (typeof value === "string") return JSON.stringify(value) as string;
  if (Array.isArray(value)) return `[${value.map((entry) => canonical(entry)).join(",")}]`;
  const record = value as Record<string, unknown>;
  const members = Object.keys(record).sort().map((key) => `${JSON.stringify(key)}:${canonical(record[key])}`);
  return `{${members.join(",")}}`;
};
const sha256Of = (text: string): string => createHash("sha256").update(text, "utf8").digest("hex");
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

  it("card_requires_every_judge_type_pin_on_all_three_seats", () => {
    const SEATS = ["primaryA", "primaryB", "tieBreaker"] as const;
    for (const seatKey of SEATS) {
      expect(Object.keys(promptsOf(clone(BASE), seatKey)).sort()).toEqual([...TYPES].sort());
    }
    for (const seatKey of SEATS) {
      for (const type of TYPES) {
        const reason = reasonOf(value((card) => {
          delete promptsOf(card, seatKey)[type];
        }));
        expect(`${seatKey}/${type}: ${reason}`).toContain(type);
        expect(reason).toMatch(/prompts/);
      }
    }
  });

  it("card_refuses_placeholder_keys_not_only_values", () => {
    const reason = reasonOf(value((card) => {
      const judges = card.judges as { judgeConfigs: Record<string, unknown> };
      judges.judgeConfigs = { "<JUDGE_CONFIG_ID>": judges.judgeConfigs["cfg-1"] };
    }));
    expect(reason).toMatch(/placeholder key refused/);
    expect(reason).toContain("<JUDGE_CONFIG_ID>");
    expect(reasonOf(value((card) => {
      (card.task as Record<string, unknown>)["purpose"] = "<PURPOSE_PRE_S0>";
    }))).toMatch(/placeholder value refused/);
  });

  it("card_refuses_unknown_keys_in_every_block", () => {
    const cases: ReadonlyArray<readonly [string, (card: Record<string, unknown>) => void, RegExp]> = [
      ["card", (card) => { card["unknownBlock"] = "x"; }, /task card must be a closed object/],
      ["task", (card) => { (card.task as Record<string, unknown>)["unknownTaskKey"] = "x"; }, /task must be a closed object/],
      ["classes", (card) => { classOf(card)["unknownClassKey"] = "x"; }, /classes\[0\] must be a closed object/],
      ["field", (card) => { fieldOf(card, 0)["unknownFieldKey"] = "x"; }, /fields\[0\] must be a closed object/],
      ["fieldEquivalence", (card) => {
        const entry = fieldOf(card, 0);
        (entry["fieldEquivalence"] as Record<string, unknown>)["unknownEquivKey"] = "x";
      }, /fieldEquivalence must be a closed object/],
      ["sources", (card) => { (card.sources as Record<string, unknown>)["unknownSourceKey"] = "x"; }, /sources must be a closed object/],
      ["judges", (card) => { (card.judges as Record<string, unknown>)["unknownJudgesKey"] = "x"; }, /judges must be a closed object/],
      ["judgeConfig", (card) => { configOf(card)["unknownConfigKey"] = "x"; }, /judgeConfigs\[cfg-1\] must be a closed object/],
      ["seat", (card) => { seatOf(card, "primaryA")["unknownSeatKey"] = "x"; }, /primaryA seat must be a closed object/],
      ["seatIdentity", (card) => {
        const identity = seatOf(card, "primaryB")["identity"] as Record<string, unknown>;
        identity["unknownIdentityKey"] = "x";
      }, /primaryB.identity must be a closed object/],
      ["promptPin", (card) => {
        promptsOf(card, "tieBreaker")["J-CITE"] = { promptId: "p", promptDigest: dig("a"), rubricVersion: "r1", unknownPinKey: "x" };
      }, /prompts\[J-CITE\] prompt pin must be a closed object/],
      ["custody", (card) => { (card.custody as Record<string, unknown>)["unknownCustodyKey"] = "x"; }, /custody must be a closed object/],
      ["metrics", (card) => { (card.metrics as Record<string, unknown>)["unknownMetricsKey"] = "x"; }, /metrics must be a closed object/],
      ["gateEstimator", (card) => {
        const metrics = card.metrics as Record<string, unknown>;
        (metrics["gateEstimator"] as Record<string, unknown>)["unknownGateKey"] = "unanimous_2of2";
      }, /gateEstimator must be a closed object/],
      ["accessoryFieldPolicy", (card) => {
        const metrics = card.metrics as Record<string, unknown>;
        (metrics["accessoryFieldPolicy"] as Record<string, unknown>)["unknownPolicyKey"] = "x";
      }, /accessoryFieldPolicy must be a closed object/],
      ["fieldSufficiencyRule", (card) => {
        const metrics = card.metrics as Record<string, unknown>;
        const policy = metrics["accessoryFieldPolicy"] as { fieldSufficiencyRule: Record<string, unknown> };
        policy.fieldSufficiencyRule["unknownRuleKey"] = "x";
      }, /fieldSufficiencyRule must be a closed object/],
      ["diagnosticFieldBudget", (card) => {
        const metrics = card.metrics as Record<string, unknown>;
        (metrics["diagnosticFieldBudget"] as Record<string, unknown>)["unknownBudgetKey"] = 1;
      }, /diagnosticFieldBudget must be a closed object/],
      ["toleranceSeed", (card) => { (card.toleranceSeed as Record<string, unknown>)["unknownSeedKey"] = "x"; }, /toleranceSeed must be a closed object/],
      ["obligationEnumerator", (card) => {
        (card.obligationEnumerator as Record<string, unknown>)["unknownEnumeratorKey"] = "x";
      }, /obligationEnumerator must be a closed object/],
      ["judgeType", (card) => {
        promptsOf(card, "primaryA")["J-UNKNOWN"] = { promptId: "p", promptDigest: dig("a"), rubricVersion: "r1" };
      }, /is not a judge type/],
      ["taskKind", (card) => { (card.task as Record<string, unknown>)["taskKind"] = "ranking"; }, /taskKind must be extraction/],
      ["custodyPartition", (card) => {
        (card.custody as Record<string, unknown>)["prohibitedPartitions"] = ["eval-open", "eval-sealed", "eval-train"];
      }, /partition names/],
    ];
    for (const [label, inject, pattern] of cases) {
      const reason = reasonOf(value(inject));
      expect(`${label}: ${reason}`).toMatch(pattern);
    }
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
    expect(sha256Of(canonical(BASE))).toBe(first.cardDigest);
    expect(sha256Of(canonical(first.card))).toBe(first.cardDigest);
    expect(cardDigestOf(first.card)).toBe(first.cardDigest);
    expect(accepted(value()).cardDigest).toBe(first.cardDigest);
    const edits: ReadonlyArray<readonly [string, (card: Record<string, unknown>) => void]> = [
      ["taskId", (c) => { (c.task as Record<string, unknown>)["taskId"] = "task-office-2"; }],
      ["purpose", (c) => { (c.task as Record<string, unknown>)["purpose"] = "A different purpose."; }],
      ["taskKind", (c) => { (c.task as Record<string, unknown>)["taskKind"] = "detection"; }],
      ["unitOfScoring", (c) => { (c.task as Record<string, unknown>)["unitOfScoring"] = "field_value"; }],
      ["ownerRepo", (c) => { (c.task as Record<string, unknown>)["ownerRepo"] = "tkm-b"; }],
      ["domainEligibility", (c) => { (c.task as Record<string, unknown>)["domainEligibility"] = "A different eligibility text."; }],
      ["classId", (c) => { classOf(c)["id"] = "fundraising-round"; }],
      ["classDefinition", (c) => { classOf(c)["definition"] = "Changed."; }],
      ["classNearestNeighbour", (c) => { classOf(c)["nearestNeighbour"] = "merger, discriminated by control."; }],
      ["classBoundaryCases", (c) => { classOf(c)["boundaryCases"] = ["Another boundary case."]; }],
      ["classAllowedValues", (c) => { classOf(c)["allowedValues"] = ["fundraising", "acquisition"]; }],
      ["fieldRequiredWhenCited", (c) => { fieldOf(c, 1)["requiredWhenCited"] = true; }],
      ["fieldEquivalenceNormaliser", (c) => {
        (fieldOf(c, 0)["fieldEquivalence"] as Record<string, unknown>)["normaliserId"] = "amount-usd-v1";
      }],
      ["sourcesAllowed", (c) => {
        (c.sources as Record<string, unknown>)["allowed"] = ["Frozen filing snapshot verified by sourceSha256"];
      }],
      ["sourcesForbidden", (c) => {
        (c.sources as Record<string, unknown>)["forbidden"] = ["Live web", "Human verdicts during judging", "Email recall"];
      }],
      ["citationRequirement", (c) => {
        (c.sources as Record<string, unknown>)["citationRequirement"] = "Every event carries a quote at valid offsets.";
      }],
      ["sealedMakerAllowlist", (c) => { configOf(c)["sealedMakerAllowlist"] = ["atlas", "boreal"]; }],
      ["tieBreakBudget", (c) => { configOf(c)["tieBreakBudget"] = { maxTieBreakRate: 0.5, maxTieBreakCalls: 8 }; }],
      ["primaryAPromptDigest", (c) => {
        (promptsOf(c, "primaryA")["J-EQUIV"] as Record<string, unknown>)["promptDigest"] = dig("f");
      }],
      ["primaryBPromptId", (c) => {
        (promptsOf(c, "primaryB")["J-CITE"] as Record<string, unknown>)["promptId"] = "prompt-cite-v2";
      }],
      ["tieBreakerRubricVersion", (c) => {
        (promptsOf(c, "tieBreaker")["J-STRUCT"] as Record<string, unknown>)["rubricVersion"] = "r2";
      }],
      ["custodyTestPolicy", (c) => { (c.custody as Record<string, unknown>)["testPolicy"] = "SEALED_ONE_SHOT"; }],
      ["custodyEvalOpenSize", (c) => { (c.custody as Record<string, unknown>)["evalOpenSize"] = 1; }],
      ["metricsPrimary", (c) => { (c.metrics as Record<string, unknown>)["primary"] = "FieldF1_pw"; }],
      ["gateEstimatorDev", (c) => {
        const metrics = c.metrics as Record<string, unknown>;
        (metrics["gateEstimator"] as Record<string, unknown>)["dev"] = "unanimous_2of2";
      }],
      ["denominators", (c) => { (c.metrics as Record<string, unknown>)["denominators"] = ["full", "strict"]; }],
      ["supportFloors", (c) => {
        (c.metrics as Record<string, unknown>)["supportFloors"] = { recallResolvedPositives: 40, precisionEligiblePredictions: 30 };
      }],
      ["qualityCeilings", (c) => {
        (c.metrics as Record<string, unknown>)["qualityCeilings"] = { maxPrimaryDisagreementRate: 0.1, maxArticleFailureOrUnreadRate: 0.02 };
      }],
      ["diagnosticFieldBudget", (c) => { (c.metrics as Record<string, unknown>)["diagnosticFieldBudget"] = { maxUnits: 2000 }; }],
      ["coPublishedOrder", (c) => {
        (c.metrics as Record<string, unknown>)["coPublished"] = ["ArticleFailureOrUnreadRate_art", "EventPrecision_adj"];
      }],
      ["toleranceSeedAccept", (c) => {
        (c.toleranceSeed as Record<string, unknown>)["tolerableFuzziness_MustAccept"] = ["Another tolerable case"];
      }],
      ["obligationEnumeratorId", (c) => {
        (c.obligationEnumerator as Record<string, unknown>)["id"] = "tkm-lota-obligations-b";
      }],
      ["obligationEnumeratorVersion", (c) => {
        (c.obligationEnumerator as Record<string, unknown>)["version"] = "1.0.1";
      }],
      ["cardVersion", (c) => { c["cardVersion"] = "1.0.1"; }],
    ];
    for (const [label, edit] of edits) {
      const digest = accepted(value(edit)).cardDigest;
      expect(`${label}: ${digest}`).not.toBe(`${label}: ${first.cardDigest}`);
    }
    expect(Object.isFrozen(first.card)).toBe(true);
    expect(Object.isFrozen(first.card.classes)).toBe(true);
    expect(Object.isFrozen(first.card.judges.judgeConfigs)).toBe(true);
  });

  it("card_matches_canonical_digest_fixture_and_mutates_across_all_blocks", () => {
    const first = accepted(value());
    expect(first.cardDigest).toMatch(/^[0-9a-f]{64}$/);
    expect(sha256Of(canonical(BASE))).toBe(first.cardDigest);
    expect(sha256Of(canonical(first.card))).toBe(first.cardDigest);
    expect(first.cardDigest).toBe("389b92595568a3ed1604d897138fc480ca1dcab1392a23eb7366ca157b8bea08");
    const edits: ReadonlyArray<readonly [string, (card: Record<string, unknown>) => void]> = [
      ["sourcesAllowed", (c) => { (c.sources as Record<string, unknown>)["allowed"] = ["Frozen filing snapshot verified by sourceSha256"]; }],
      ["sourcesCitationRequirement", (c) => { (c.sources as Record<string, unknown>)["citationRequirement"] = "Every event carries a quote at valid offsets."; }],
      ["sourcesForbidden", (c) => { (c.sources as Record<string, unknown>)["forbidden"] = ["Live web", "Human verdicts during judging", "Email recall"]; }],
      ["custodyProhibitedPartitions", (c) => { (c.custody as Record<string, unknown>)["prohibitedPartitions"] = ["eval-open", "eval-sealed", "test"]; }],
      ["custodyTestPolicy", (c) => { (c.custody as Record<string, unknown>)["testPolicy"] = "SEALED_ONE_SHOT"; }],
      ["custodyEvalOpenSize", (c) => { (c.custody as Record<string, unknown>)["evalOpenSize"] = 1; }],
      ["obligationEnumeratorId", (c) => { (c.obligationEnumerator as Record<string, unknown>)["id"] = "tkm-lota-obligations-b"; }],
      ["obligationEnumeratorVersion", (c) => { (c.obligationEnumerator as Record<string, unknown>)["version"] = "1.0.1"; }],
      ["obligationEnumeratorCodeDigest", (c) => { (c.obligationEnumerator as Record<string, unknown>)["codeDigest"] = dig("f"); }],
      ["fieldEquivalenceNormaliserId", (c) => { (fieldOf(c, 0)["fieldEquivalence"] as Record<string, unknown>)["normaliserId"] = "amount-usd-v1"; }],
      ["fieldEquivalenceTransactionBindingCheck", (c) => { (fieldOf(c, 0)["fieldEquivalence"] as Record<string, unknown>)["transactionBindingCheck"] = "tx-locus-v2"; }],
      ["fieldEquivalenceJEquivOnResidue", (c) => { (fieldOf(c, 0)["fieldEquivalence"] as Record<string, unknown>)["jEquivOnResidue"] = false; }],
      ["accessoryFieldPolicyHalfWidth", (c) => {
        const metrics = c.metrics as Record<string, unknown>;
        const policy = metrics["accessoryFieldPolicy"] as { fieldSufficiencyRule: Record<string, unknown> };
        const rule = policy.fieldSufficiencyRule;
        rule["halfWidthTarget"] = 0.125;
        rule["minCitedSupport"] = nMinFromHalfWidth(SR1_RULE.z, 0.125);
      }],
    ];
    for (const [label, edit] of edits) {
      const digest = accepted(value(edit)).cardDigest;
      expect(`${label}: ${digest}`).not.toBe(`${label}: ${first.cardDigest}`);
    }
    const SEAT_KEYS = ["primaryA", "primaryB", "tieBreaker"] as const;
    for (const seatKey of SEAT_KEYS) {
      for (const type of TYPES) {
        const digest = accepted(value((card) => {
          const pin = promptsOf(card, seatKey)[type] as Record<string, unknown>;
          pin["promptDigest"] = dig("f");
        })).cardDigest;
        expect(`${seatKey}/${type}: ${digest}`).not.toBe(`${seatKey}/${type}: ${first.cardDigest}`);
      }
      const idDigest = accepted(value((card) => {
        const pin = promptsOf(card, seatKey)[TYPES[0] as JudgeType] as Record<string, unknown>;
        pin["promptId"] = "prompt-v2";
      })).cardDigest;
      expect(`${seatKey}/promptId: ${idDigest}`).not.toBe(`${seatKey}/promptId: ${first.cardDigest}`);
      const rubricDigest = accepted(value((card) => {
        const pin = promptsOf(card, seatKey)[TYPES[0] as JudgeType] as Record<string, unknown>;
        pin["rubricVersion"] = "r2";
      })).cardDigest;
      expect(`${seatKey}/rubricVersion: ${rubricDigest}`).not.toBe(`${seatKey}/rubricVersion: ${first.cardDigest}`);
    }
  });

  it("card_refuses_nonplain_prompts_and_judge_configs_objects", () => {
    class PromptPins {
      [type: string]: unknown;
      constructor(source: Record<string, unknown>) {
        Object.assign(this, source);
      }
    }
    const classPins = new PromptPins(prompts());
    const classReason = reasonOf(value((card) => {
      (seatOf(card, "primaryA").identity as { prompts: unknown }).prompts = classPins;
    }));
    expect(classReason).toMatch(/prompts must be an object by judge type/);
    const inheritedPins = Object.assign(Object.create({ marker: "inherited" }), prompts());
    const inheritedReason = reasonOf(value((card) => {
      (seatOf(card, "primaryA").identity as { prompts: unknown }).prompts = inheritedPins;
    }));
    expect(inheritedReason).toMatch(/prompts must be an object by judge type/);
    const inheritedConfigs = Object.assign(Object.create({ marker: "inherited" }), { "cfg-1": configOf(clone(BASE)) });
    const configsReason = reasonOf(value((card) => {
      (card.judges as { judgeConfigs: unknown }).judgeConfigs = inheritedConfigs;
    }));
    expect(configsReason).toMatch(/judgeConfigs must be a non-empty object/);
    const hiddenPins = prompts();
    const hiddenType = TYPES[0] as JudgeType;
    const hiddenPin = hiddenPins[hiddenType];
    Object.defineProperty(hiddenPins, hiddenType, { value: hiddenPin, enumerable: false });
    const hiddenReason = reasonOf(value((card) => {
      (seatOf(card, "primaryA").identity as { prompts: unknown }).prompts = hiddenPins;
    }));
    expect(hiddenReason).toContain(hiddenType);
    expect(hiddenReason).toMatch(/prompts/);
  });

  it("card_pin_error_label_includes_identity_prompts_path", () => {
    const reason = reasonOf(value((card) => {
      const pin = promptsOf(card, "tieBreaker")["J-STRUCT"] as Record<string, unknown>;
      pin["rubricVersion"] = " r2";
    }));
    expect(reason).toContain("tieBreaker.identity.prompts[J-STRUCT].rubricVersion");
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
