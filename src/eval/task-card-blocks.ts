// EM-M1a1 (SPEC §2, §8; AMEND R53-2 §8.1-8.2, §4.5): closed parser for engram.eval.task-card/v1.
// Split by responsibility: types/helpers/seats/classes/metrics live in sibling modules; this
// file owns custody, toleranceSeed, obligationEnumerator and the top-level parse. The L02 stub
// parser in task-card.ts is untouched, so stub runs stay byte-compatible.
import { isDigest } from "../ontology-guardian/types.js";
import { validateJudgeTrio } from "./judge-trio.js";
import type { Sha256Hex } from "./judge-types.js";
import type { TrioValidator } from "./seat-registry.js";
import { closed, trimmed } from "./task-card.js";
import type { CardCustody, ObligationEnumerator, ToleranceSeed } from "./task-card-catalog-types.js";
import { cardDigestOf, type TaskCard, type TaskCardParse } from "./task-card-card-types.js";
import { parseClasses, parseSources, parseTask } from "./task-card-classes.js";
import { intAtLeast, placeholderProblem, stringArray } from "./task-card-helpers.js";
import { parseMetrics } from "./task-card-metrics.js";
import { parseRuleIds, ruleObject } from "./task-card-rules.js";
import { parseJudgeConfigs } from "./task-card-seats.js";
import { ALL_PARTITIONS, TASK_CARD_SCHEMA, type CardPartition } from "./task-card-types.js";

export { ALL_PARTITIONS, ARTICLE_FAILURE_OR_UNREAD_RATE, QUORUM_CONTRACT_REF, TASK_CARD_SCHEMA } from "./task-card-types.js";
export { cardDigestOf, domainEligibilityDigest, forbiddenPartitionsOf } from "./task-card-card-types.js";
export { cardRuleRows, renderRubricRuleBlock } from "./task-card-rules.js";
export type { CardPartition, FieldEquivalence, FullJudgeConfig, FullSeat, FullSeatIdentity,
  PromptPin } from "./task-card-types.js";
export type { BoundaryRuleRow, CardCustody, ClassEntry, ClassFieldEntry, ObligationEnumerator, TaskCardSources,
  TaskCardTask, ToleranceSeed } from "./task-card-catalog-types.js";
export type { AccessoryFieldPolicy, CardMetrics, DiagnosticFieldBudget, GateEstimatorMap,
  GateEstimatorValue } from "./task-card-metrics-types.js";
export type { TaskCard, TaskCardParse } from "./task-card-card-types.js";

function parseCustody(value: unknown): CardCustody | string {
  if (!closed(value, ["prohibitedPartitions", "testPolicy", "evalOpenSize"]))
    return "custody must be a closed object {prohibitedPartitions, testPolicy, evalOpenSize}";
  if (!Array.isArray(value.prohibitedPartitions)) return "custody.prohibitedPartitions must be an array of partitions";
  const kept: CardPartition[] = [];
  for (const entry of value.prohibitedPartitions as readonly unknown[]) {
    if (typeof entry !== "string" || !ALL_PARTITIONS.includes(entry as CardPartition))
      return "custody.prohibitedPartitions entries must be partition names";
    if (kept.includes(entry as CardPartition)) return "custody.prohibitedPartitions must hold distinct partitions";
    if (!kept.every((previous) => previous < entry)) return "custody.prohibitedPartitions must be sorted in lexicographic order";
    kept.push(entry as CardPartition);
  }
  if (!trimmed(value.testPolicy)) return "custody.testPolicy must be a trimmed non-empty string";
  const evalOpenSize = intAtLeast(value.evalOpenSize, 0, "custody.evalOpenSize");
  if (typeof evalOpenSize === "string") return evalOpenSize;
  return Object.freeze({
    prohibitedPartitions: Object.freeze(kept),
    testPolicy: value.testPolicy,
    evalOpenSize,
  });
}
function parseToleranceSeed(value: unknown): ToleranceSeed | string {
  const keys = ["whatMatters_MustReject", "tolerableFuzziness_MustAccept", "boundaryRuleIds"];
  const seed = ruleObject(value, keys, [], "toleranceSeed");
  if (typeof seed === "string") {
    return seed;
  }
  const mustReject = stringArray(seed.whatMatters_MustReject, "toleranceSeed.whatMatters_MustReject");
  if (typeof mustReject === "string") {
    return mustReject;
  }
  const mustAccept = stringArray(seed.tolerableFuzziness_MustAccept, "toleranceSeed.tolerableFuzziness_MustAccept");
  if (typeof mustAccept === "string") {
    return mustAccept;
  }
  const boundaryRuleIds = parseRuleIds(seed.boundaryRuleIds, "toleranceSeed.boundaryRuleIds");
  if (typeof boundaryRuleIds === "string") {
    return boundaryRuleIds;
  }
  return Object.freeze({
    whatMatters_MustReject: mustReject,
    tolerableFuzziness_MustAccept: mustAccept,
    boundaryRuleIds,
  });
}
function parseObligationEnumerator(value: unknown): ObligationEnumerator | string {
  if (!closed(value, ["id", "version", "codeDigest"]))
    return "obligationEnumerator must be a closed object {id, version, codeDigest}";
  if (!trimmed(value.id)) return "obligationEnumerator.id must be a trimmed non-empty string";
  if (!trimmed(value.version)) return "obligationEnumerator.version must be a trimmed non-empty string";
  if (!isDigest(value.codeDigest)) return "obligationEnumerator.codeDigest must be 64-hex";
  return Object.freeze({
    id: value.id,
    version: value.version,
    codeDigest: value.codeDigest,
  });
}

const TOP_REQUIRED = ["schema", "cardVersion", "task", "classes", "sources", "judges",
  "custody", "metrics", "toleranceSeed", "obligationEnumerator"] as const;
export function createTaskCardParser(validate: TrioValidator): (value: unknown) => TaskCardParse {
  return (value) => {
    const placeholder = placeholderProblem(value);
    if (placeholder) return { ok: false, reason: placeholder };
    const rec = ruleObject(value, TOP_REQUIRED, ["predecessorCardDigest"], "task card");
    if (typeof rec === "string") {
      return { ok: false, reason: rec };
    }
    if (rec.schema !== TASK_CARD_SCHEMA) return { ok: false, reason: `card schema must be ${TASK_CARD_SCHEMA}` };
    if (!trimmed(rec.cardVersion)) return { ok: false, reason: "cardVersion must be a trimmed non-empty string" };
    const hasPredecessor = Object.hasOwn(rec, "predecessorCardDigest");
    const predecessor = rec.predecessorCardDigest;
    if (hasPredecessor && predecessor !== null && !isDigest(predecessor))
      return { ok: false, reason: "predecessorCardDigest must be null or 64-hex" };
    const task = parseTask(rec.task);
    if (typeof task === "string") return { ok: false, reason: task };
    const classes = parseClasses(rec.classes);
    if (typeof classes === "string") return { ok: false, reason: classes };
    const sources = parseSources(rec.sources);
    if (typeof sources === "string") return { ok: false, reason: sources };
    const judges = ruleObject(rec.judges, ["judgeConfigs"], [], "judges");
    if (typeof judges === "string") {
      return { ok: false, reason: judges };
    }
    const judgeConfigs = parseJudgeConfigs(judges.judgeConfigs, validate);
    if (typeof judgeConfigs === "string") return { ok: false, reason: judgeConfigs };
    const custody = parseCustody(rec.custody);
    if (typeof custody === "string") return { ok: false, reason: custody };
    for (const [id, config] of Object.entries(judgeConfigs)) {
      if (config.tieBreakPartitions.some((p) => custody.prohibitedPartitions.includes(p)))
        return { ok: false, reason: `judges.judgeConfigs[${id}].tieBreakPartitions must not intersect custody.prohibitedPartitions` };
    }
    const hasRequiredField = classes.some((entry) => entry.fields?.some((field) => field.requiredWhenCited));
    const metrics = parseMetrics(rec.metrics, hasRequiredField);
    if (typeof metrics === "string") return { ok: false, reason: metrics };
    const toleranceSeed = parseToleranceSeed(rec.toleranceSeed);
    if (typeof toleranceSeed === "string") return { ok: false, reason: toleranceSeed };
    const obligationEnumerator = parseObligationEnumerator(rec.obligationEnumerator);
    if (typeof obligationEnumerator === "string") return { ok: false, reason: obligationEnumerator };
    const card: TaskCard = Object.freeze({
      schema: TASK_CARD_SCHEMA,
      cardVersion: rec.cardVersion,
      ...(hasPredecessor ? { predecessorCardDigest: predecessor as Sha256Hex | null } : {}),
      task,
      classes,
      sources,
      judges: Object.freeze({ judgeConfigs }),
      custody,
      metrics,
      toleranceSeed,
      obligationEnumerator,
    });
    return { ok: true, card, cardDigest: cardDigestOf(card) };
  };
}
export const parseTaskCard: (value: unknown) => TaskCardParse = createTaskCardParser(validateJudgeTrio);
