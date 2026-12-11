// EM-M1a1 (SPEC §2, §8) card assembly types: the task card itself, its parse result, and the
// three digest/derivation helpers the parser and its consumers share. Block types live in
// ./task-card-types.js, ./task-card-catalog-types.js and ./task-card-metrics-types.js.
import { digestOfPreimage } from "../ontology-guardian/canonical.js";
import type { Sha256Hex } from "./judge-types.js";
import type { OpenPartition } from "./task-card.js";
import type { CardCustody, ClassEntry, ObligationEnumerator, TaskCardSources, TaskCardTask,
  ToleranceSeed } from "./task-card-catalog-types.js";
import type { CardMetrics } from "./task-card-metrics-types.js";
import { ALL_PARTITIONS, TASK_CARD_SCHEMA, type CardPartition, type FullJudgeConfig } from "./task-card-types.js";

export interface TaskCard {
  readonly schema: typeof TASK_CARD_SCHEMA;
  readonly cardVersion: string;
  readonly predecessorCardDigest?: Sha256Hex | null;
  readonly task: TaskCardTask;
  readonly classes: readonly ClassEntry[];
  readonly sources: TaskCardSources;
  readonly judges: {
    readonly judgeConfigs: Readonly<Record<string, FullJudgeConfig>>;
  };
  readonly custody: CardCustody;
  readonly metrics: CardMetrics;
  readonly toleranceSeed: ToleranceSeed;
  readonly obligationEnumerator: ObligationEnumerator;
}
export type TaskCardParse =
  | {
    readonly ok: true;
    readonly card: TaskCard;
    readonly cardDigest: Sha256Hex;
  }
  | {
    readonly ok: false;
    readonly reason: string;
  };

export const forbiddenPartitionsOf = (partitions: readonly OpenPartition[]): readonly CardPartition[] =>
  Object.freeze(ALL_PARTITIONS.filter((partition) => !partitions.includes(partition as OpenPartition)));
export const cardDigestOf = (card: TaskCard): Sha256Hex => digestOfPreimage(card);
export const domainEligibilityDigest = (card: TaskCard): Sha256Hex =>
  digestOfPreimage({ domainEligibility: card.task.domainEligibility });
