// EM-J1b1 (SPEC s5.2): closed companion tie-break file `engram.eval.judge-tiebreak/v1`.
// Records are v1 `JudgeVerdictRecord`s keyed in the exact v1 domain (`judgeKeyOf`); record shape and
// reason polarity are delegated to the v0.3.5 `parseJudgeVerdicts` parser (no second v1 parser).
import { parseJudgeVerdicts } from "../citation-validator/schemas.js"; import { digestOfPreimage } from "../ontology-guardian/canonical.js";
import { judgeKeyOf, judgeOrder, validateJudgePair } from "./judge-key.js"; import type { JudgeCiteUnit, JudgeIdentity, JudgeVerdictRecord, Sha256Hex } from "./judge-types.js";
export type JudgeTieBreakFile = { readonly schema: "engram.eval.judge-tiebreak/v1"; readonly primaryJudges: readonly [JudgeIdentity, JudgeIdentity]; readonly tieBreaker: JudgeIdentity; readonly records: readonly JudgeVerdictRecord[]; readonly judgeDigest: Sha256Hex; };
/** Third-judge key in the shared v1 domain: delegating to `judgeKeyOf` keeps one preimage for all seats. */
export function tieBreakKeyOf(unit: JudgeCiteUnit, tieBreaker: JudgeIdentity): Sha256Hex { return judgeKeyOf(unit, tieBreaker); }
export function judgeTieBreakDigest(primaryJudges: readonly [JudgeIdentity, JudgeIdentity], tieBreaker: JudgeIdentity, records: readonly JudgeVerdictRecord[]): Sha256Hex { return digestOfPreimage({ primaryJudges: [...primaryJudges], tieBreaker, records: [...records] }); }
type Rec = Record<string, unknown>;
const fail = (msg: string): never => { throw new Error(`eval-judge-tiebreak: ${msg}`); };
const exact = (v: unknown, keys: readonly string[], what: string): Rec => {
  if (typeof v !== "object" || v === null || Array.isArray(v)) fail(`${what} must be an object`);
  const got = Object.keys(v as object).sort(), want = [...keys].sort();
  if (got.length !== want.length || got.some((k, i) => k !== want[i])) fail(`${what} must be closed`); return v as Rec;
};
const sameJudgeTriple = (a: JudgeIdentity, b: JudgeIdentity): boolean => a.model === b.model && a.modelVersion === b.modelVersion && a.promptDigest === b.promptDigest;
export function parseJudgeTieBreak(value: unknown): JudgeTieBreakFile {
  const f = exact(value, ["schema", "primaryJudges", "tieBreaker", "records", "judgeDigest"], "tiebreak file");
  if (f.schema !== "engram.eval.judge-tiebreak/v1") fail("schema must be engram.eval.judge-tiebreak/v1");
  if (!Array.isArray(f.primaryJudges) || f.primaryJudges.length !== 2) fail("primaryJudges must hold exactly two judges");
  const primaries = f.primaryJudges as JudgeIdentity[], pair = validateJudgePair(primaries);
  if (!pair.ok) fail(pair.reason ?? "primaryJudges malformed"); // distinct models (pair check) also gives triple-distinct primaries
  const [p0, p1] = primaries as [JudgeIdentity, JudgeIdentity];
  if (judgeOrder(p0, p1) >= 0) fail("primaryJudges must be sorted by (model, promptDigest, modelVersion, promptId)");
  const tie = f.tieBreaker as JudgeIdentity;
  if (typeof tie !== "object" || tie === null || Array.isArray(tie)) fail("tieBreaker must be an object");
  if (tie.model === p0.model || tie.model === p1.model) fail("tieBreaker model must differ from both primary models");
  if (!Array.isArray(f.records)) fail("records must be an array");
  const records = f.records as JudgeVerdictRecord[], pairJudges: [JudgeIdentity, JudgeIdentity] = judgeOrder(tie, p0) < 0 ? [tie, p0] : [p0, tie];
  try { parseJudgeVerdicts({ schema: "engram.citation-validator.judge-verdicts/v1", judges: pairJudges, records, judgeDigest: digestOfPreimage({ judges: pairJudges, records }) }); }
  catch (error) { fail((error as Error).message); }
  for (const r of records) if (!sameJudgeTriple(r.judge, tie)) fail("record judge must match tieBreaker on (model, modelVersion, promptDigest)");
  if (f.judgeDigest !== judgeTieBreakDigest([p0, p1], tie, records)) fail("judgeDigest mismatch");
  return value as JudgeTieBreakFile;
}
