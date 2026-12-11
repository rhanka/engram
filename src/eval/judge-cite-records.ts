// EM-J3a (SPEC s5.2): v1 evidence-file construction shared by the J-CITE
// adapter. Records are byte-exact v0.3.5 `JudgeVerdictRecord`s; each assembled
// file round-trips its closed parser here so an invalid file never reaches disk.
import { parseJudgeVerdicts } from "../citation-validator/schemas.js";
import type { JudgeVerdictsFile as WireJudgeVerdictsFile } from "../citation-validator/types.js";
import { canonicalBytes } from "../ontology-guardian/canonical.js";
import { failCite } from "./judge-bundle-write.js";
import { judgeFileDigest, judgeKeyOf, judgeOrder } from "./judge-key.js";
import { judgeTieBreakDigest, parseJudgeTieBreak, type JudgeTieBreakFile } from "./judge-tiebreak.js";
import type { JudgeTrio } from "./judge-trio.js";
import type { CiteJudgeUnit } from "./judge-bundle.js";
import type {
  JudgeIdentity, JudgeReasonCode, JudgeVerdictRecord,
} from "./judge-types.js";

export interface CiteFiles {
  readonly primaryFile: WireJudgeVerdictsFile;
  readonly auditFile: WireJudgeVerdictsFile | null;
  readonly tieFile: JudgeTieBreakFile;
}
export interface TaggedRecord {
  readonly record: JudgeVerdictRecord;
  readonly isAudit: boolean;
}

/** The v1 filed pair order: `(model, promptDigest, modelVersion ?? "", promptId ?? "")`. */
export function sortedJudgePair(trio: JudgeTrio): readonly [JudgeIdentity, JudgeIdentity] {
  const a = trio.primaryA.identity;
  const b = trio.primaryB.identity;
  if (judgeOrder(a, b) < 0) {
    return [a, b];
  }
  return [b, a];
}

export function byJudgeKey(x: JudgeVerdictRecord, y: JudgeVerdictRecord): number {
  if (x.judgeKey < y.judgeKey) {
    return -1;
  }
  if (x.judgeKey > y.judgeKey) {
    return 1;
  }
  return 0;
}

export function baseRecord(
  unit: CiteJudgeUnit,
  judge: JudgeIdentity,
  runRef: string,
  acceptable: boolean,
  reasonCode: JudgeReasonCode | undefined,
): JudgeVerdictRecord {
  const core: JudgeVerdictRecord = {
    judgeKey: judgeKeyOf(unit.citation, judge),
    entityId: unit.entityId,
    slotKey: unit.slotKey,
    citationId: unit.citation.citationId,
    value: unit.citation.value,
    sourceSha256: unit.citation.sourceSha256,
    judge,
    runRef,
    acceptable,
  };
  if (reasonCode === undefined) {
    return core;
  }
  return { ...core, reasonCode };
}

export function sameRecord(a: JudgeVerdictRecord, b: JudgeVerdictRecord): boolean {
  return canonicalBytes(a) === canonicalBytes(b);
}

export function addTagged(
  pool: Map<string, TaggedRecord>,
  record: JudgeVerdictRecord,
  isAudit: boolean,
): void {
  const seen = pool.get(record.judgeKey);
  if (seen === undefined) {
    pool.set(record.judgeKey, { record, isAudit });
    return;
  }
  if (seen.isAudit !== isAudit) {
    failCite("record_conflict", `judgeKey ${record.judgeKey} carries both audit and residual verdicts`);
  }
  if (!sameRecord(seen.record, record)) {
    failCite("record_conflict", `judgeKey ${record.judgeKey} carries conflicting verdict records`);
  }
}

export function primaryFileOf(
  judges: readonly [JudgeIdentity, JudgeIdentity],
  records: readonly JudgeVerdictRecord[],
): WireJudgeVerdictsFile {
  const file: WireJudgeVerdictsFile = {
    schema: "engram.citation-validator.judge-verdicts/v1",
    judges,
    records,
    judgeDigest: judgeFileDigest(judges, records),
  };
  try {
    return parseJudgeVerdicts(file);
  } catch (error) {
    failCite("primary_file_invalid", (error as Error).message);
  }
}

export function tieFileOf(
  judges: readonly [JudgeIdentity, JudgeIdentity],
  tieBreaker: JudgeIdentity,
  records: readonly JudgeVerdictRecord[],
): JudgeTieBreakFile {
  const file: JudgeTieBreakFile = {
    schema: "engram.eval.judge-tiebreak/v1",
    primaryJudges: judges,
    tieBreaker,
    records,
    judgeDigest: judgeTieBreakDigest(judges, tieBreaker, records),
  };
  try {
    return parseJudgeTieBreak(file);
  } catch (error) {
    failCite("tiebreak_file_invalid", (error as Error).message);
  }
}
