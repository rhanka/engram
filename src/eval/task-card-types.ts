// EM-M1a1 (SPEC §2, §8; AMEND R53-2 §8.1-8.2): types and constants for engram.eval.task-card/v1.
// v6 mapping (A-M2): forbiddenPartitions is not stored; it is the complement of the enabled
// tieBreakPartitions over all four partitions, derived by forbiddenPartitionsOf below.
import { digestOfPreimage } from "../ontology-guardian/canonical.js";
import type { FieldSufficiencyRule } from "./field-support.js";
import type { JudgeType, Sha256Hex } from "./judge-types.js";
import type { OpenPartition, TieBreakBudget } from "./task-card.js";

export const TASK_CARD_SCHEMA = "engram.eval.task-card/v1";
export const QUORUM_CONTRACT_REF = "engram.eval.quorum-amendment/v1.1";
export const ARTICLE_FAILURE_OR_UNREAD_RATE = "ArticleFailureOrUnreadRate_art";
export const ALL_PARTITIONS = Object.freeze(["dev", "eval-open", "eval-sealed", "test"] as const);
export type CardPartition = (typeof ALL_PARTITIONS)[number];
export type GateEstimatorValue = "majority_2of3" | "unanimous_2of2" | "both";
export interface GateEstimatorMap {
  readonly dev: GateEstimatorValue; readonly "eval-open": GateEstimatorValue;
  readonly "eval-sealed": GateEstimatorValue; readonly test: GateEstimatorValue;
  readonly openVsSealed: GateEstimatorValue;
}
export interface PromptPin { readonly promptId: string; readonly promptDigest: Sha256Hex; readonly rubricVersion: string; }
export interface FullSeatIdentity {
  readonly model: string; readonly modelVersion: string;
  readonly prompts: Readonly<Partial<Record<JudgeType, PromptPin>>>;
}
export interface FullSeat { readonly provider: string; readonly seatId: string; readonly identity: FullSeatIdentity; }
export interface FieldEquivalence {
  readonly normaliserId: string; readonly transactionBindingCheck: string; readonly jEquivOnResidue: boolean;
}
export interface ClassFieldEntry {
  readonly field: string; readonly requiredWhenCited: boolean; readonly fieldEquivalence?: FieldEquivalence;
}
export interface ClassEntry {
  readonly id: string; readonly definition: string; readonly inclusionRule: string; readonly exclusionRule: string;
  readonly nearestNeighbour: string; readonly positiveExample: string; readonly negativeExample: string;
  readonly boundaryCases: readonly string[]; readonly allowedValues: readonly string[]; readonly absenceRule: string;
  readonly fields?: readonly ClassFieldEntry[];
}
export interface FullJudgeConfig {
  readonly primaryA: FullSeat; readonly primaryB: FullSeat; readonly tieBreaker: FullSeat;
  readonly sealedMakerAllowlist: readonly string[]; readonly testMakerAllowlist: readonly string[];
  readonly tieBreakBudget: TieBreakBudget; readonly tieBreakPartitions: readonly OpenPartition[];
  readonly quorumContractRef: typeof QUORUM_CONTRACT_REF;
}
export interface TaskCardTask {
  readonly taskId: string; readonly purpose: string; readonly taskKind: string;
  readonly unitOfScoring: string; readonly ownerRepo: string; readonly domainEligibility: string;
}
export interface TaskCardSources {
  readonly allowed: readonly string[]; readonly citationRequirement: string; readonly forbidden: readonly string[];
}
export interface CardCustody {
  readonly prohibitedPartitions: readonly CardPartition[]; readonly testPolicy: string; readonly evalOpenSize: number;
}
export interface ObligationEnumerator { readonly id: string; readonly version: string; readonly codeDigest: Sha256Hex; }
export interface DiagnosticFieldBudget { readonly maxUnits: number; readonly maxRate?: number; }
export interface AccessoryFieldPolicy { readonly fieldSufficiencyRule: FieldSufficiencyRule; }
export interface CardMetrics {
  readonly primary: string; readonly gateEstimator: GateEstimatorMap;
  readonly denominators: readonly ("full" | "strict")[];
  readonly supportFloors: { readonly recallResolvedPositives: number; readonly precisionEligiblePredictions: number };
  readonly qualityCeilings: { readonly maxPrimaryDisagreementRate: number; readonly maxArticleFailureOrUnreadRate: number };
  readonly accessoryFieldPolicy?: AccessoryFieldPolicy; readonly diagnosticFieldBudget?: DiagnosticFieldBudget;
  readonly coPublished: readonly string[];
}
export interface ToleranceSeed {
  readonly whatMatters_MustReject: readonly string[]; readonly tolerableFuzziness_MustAccept: readonly string[];
}
export interface TaskCard {
  readonly schema: typeof TASK_CARD_SCHEMA; readonly cardVersion: string;
  readonly predecessorCardDigest?: Sha256Hex | null;
  readonly task: TaskCardTask; readonly classes: readonly ClassEntry[]; readonly sources: TaskCardSources;
  readonly judges: { readonly judgeConfigs: Readonly<Record<string, FullJudgeConfig>> };
  readonly custody: CardCustody; readonly metrics: CardMetrics;
  readonly toleranceSeed: ToleranceSeed; readonly obligationEnumerator: ObligationEnumerator;
}
export type TaskCardParse = { readonly ok: true; readonly card: TaskCard; readonly cardDigest: Sha256Hex }
  | { readonly ok: false; readonly reason: string };

export const forbiddenPartitionsOf = (partitions: readonly OpenPartition[]): readonly CardPartition[] =>
  Object.freeze(ALL_PARTITIONS.filter((partition) => !partitions.includes(partition as OpenPartition)));
export const cardDigestOf = (card: TaskCard): Sha256Hex => digestOfPreimage(card);
export const domainEligibilityDigest = (card: TaskCard): Sha256Hex =>
  digestOfPreimage({ domainEligibility: card.task.domainEligibility });
