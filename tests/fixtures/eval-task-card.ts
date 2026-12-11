import { JUDGE_TYPES } from "../../src/eval/judge-types.js";

export const ROWS = ["atlas", "boreal", "cobalt"].map((maker) => ({
  provider: "mesh", seatId: `${maker}-seat-1`, maker, model: `${maker}-model`, modelVersion: "v1",
}));
export const digest = "a".repeat(64);
export const rule = (ruleId = "A1", ruleText = "Keep it.") => ({ ruleId, ruleText });
export const classEntry = (id: string, boundaryRules: unknown) => ({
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

export function rawCard(boundaryRules: unknown = [rule()], boundaryRuleIds: unknown = ["A1"]) {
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
