// EM-M1a1 (SPEC §2, §8; AMEND R53-2 §8.1-8.2): judge-side types and constants for
// engram.eval.task-card/v1. v6 mapping (A-M2): forbiddenPartitions is not stored; it is the
// complement of the enabled tieBreakPartitions over all four partitions, derived by
// forbiddenPartitionsOf in ./task-card-card-types.js.
import type { JudgeType, Sha256Hex } from "./judge-types.js";
import type { OpenPartition, TieBreakBudget } from "./task-card.js";

export const TASK_CARD_SCHEMA = "engram.eval.task-card/v1";
export const QUORUM_CONTRACT_REF = "engram.eval.quorum-amendment/v1.1";
export const ARTICLE_FAILURE_OR_UNREAD_RATE = "ArticleFailureOrUnreadRate_art";
export const ALL_PARTITIONS = Object.freeze(["dev", "eval-open", "eval-sealed", "test"] as const);
export type CardPartition = (typeof ALL_PARTITIONS)[number];
export interface PromptPin {
  readonly promptId: string;
  readonly promptDigest: Sha256Hex;
  readonly rubricVersion: string;
}
export interface FullSeatIdentity {
  readonly model: string;
  readonly modelVersion: string;
  readonly prompts: Readonly<Partial<Record<JudgeType, PromptPin>>>;
}
export interface FullSeat {
  readonly provider: string;
  readonly seatId: string;
  readonly identity: FullSeatIdentity;
}
export interface FieldEquivalence {
  readonly normaliserId: string;
  readonly transactionBindingCheck: string;
  readonly jEquivOnResidue: boolean;
}
export interface FullJudgeConfig {
  readonly primaryA: FullSeat;
  readonly primaryB: FullSeat;
  readonly tieBreaker: FullSeat;
  readonly sealedMakerAllowlist: readonly string[];
  readonly testMakerAllowlist: readonly string[];
  readonly tieBreakBudget: TieBreakBudget;
  readonly tieBreakPartitions: readonly OpenPartition[];
  readonly quorumContractRef: typeof QUORUM_CONTRACT_REF;
}
