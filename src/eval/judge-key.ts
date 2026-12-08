// EM-J1: r2 §5.1 pair validation (persisted pair + runner seats via ./maker-map.js) and §5.2 key/digest fns.
// Pure: no model call, no network, no credentials; deterministic bytes only.
import { digestOfPreimage } from "../ontology-guardian/canonical.js";
import { isDigest } from "../ontology-guardian/types.js";
import { makerOfSeat } from "./maker-map.js";
import { JUDGE_TYPES, type JudgeCiteUnit, type JudgeIdentity, type JudgeSeat, type JudgeType, type JudgeVerdictRecord, type Sha256Hex } from "./judge-types.js";
const trimmed = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0 && v === v.trim();
const nonBlank = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0; // quote only: v0.3.5 keys the verbatim bundle quote
const TYPE_SET: ReadonlySet<string> = new Set(JUDGE_TYPES.map((t) => t.type));
export const isJudgeType = (v: unknown): v is JudgeType => typeof v === "string" && TYPE_SET.has(v); // extension meta only; v1 keys carry no judgeType
const byStr = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
export const judgeOrder = (a: JudgeIdentity, b: JudgeIdentity): number => byStr(a.model, b.model) || byStr(a.promptDigest, b.promptDigest) || byStr(a.modelVersion ?? "", b.modelVersion ?? "") || byStr(a.promptId ?? "", b.promptId ?? ""); // v0.3.5 filed sort: (model, promptDigest, modelVersion ?? "", promptId ?? "")
const keyOfJudge = (j: JudgeIdentity): string => JSON.stringify([j.model, j.modelVersion, j.promptDigest]); // merge sameness: keyed components only; promptId filed verbatim in judgeDigest, ignored here
function identityProblem(j: JudgeIdentity): string | null {
  if (!Object.keys(j).every((k) => k === "model" || k === "modelVersion" || k === "promptDigest" || k === "promptId")) return "judge identity must be closed";
  if (!trimmed(j.model)) return "model must be trimmed non-empty";
  if (!Object.hasOwn(j, "modelVersion") || (j.modelVersion !== null && !trimmed(j.modelVersion))) return "modelVersion must be own null or trimmed non-empty";
  if (!isDigest(j.promptDigest)) return "promptDigest must be 64-hex";
  if (j.promptId !== undefined && !trimmed(j.promptId)) return "promptId must be trimmed non-empty when present";
  return null; }
export function validateJudgePair(pair: readonly JudgeIdentity[]): { readonly ok: boolean; readonly reason?: string } {
  if (pair.length !== 2) return { ok: false, reason: "pair must hold exactly two judges" };
  const [a, b] = [pair[0]!, pair[1]!], bad = identityProblem(a) ?? identityProblem(b);
  if (bad) return { ok: false, reason: bad };
  if (a.model === b.model) return { ok: false, reason: "judges must have distinct models" };
  return { ok: true }; }
export function validateJudgeSeats(seats: readonly JudgeSeat[]): { readonly ok: boolean; readonly reason?: string } {
  if (seats.length !== 2) return { ok: false, reason: "seats must hold exactly two judges" };
  const [a, b] = [seats[0]!, seats[1]!], bad = identityProblem(a.identity) ?? identityProblem(b.identity);
  if (bad) return { ok: false, reason: bad };
  if (a.identity.model === b.identity.model) return { ok: false, reason: "judges must have distinct models" };
  const ma = makerOfSeat(a); if (!ma) return { ok: false, reason: "unmapped seat" };
  const mb = makerOfSeat(b); if (!mb) return { ok: false, reason: "unmapped seat" };
  if (ma.maker === mb.maker) return { ok: false, reason: "judges must come from two different makers" };
  return { ok: true }; }
export function sameJudgePair(a: readonly JudgeIdentity[], b: readonly JudgeIdentity[]): boolean {
  if (a.length !== 2 || b.length !== 2) return false;
  const norm = (p: readonly JudgeIdentity[]): string[] => [...p].map(keyOfJudge).sort();
  const [na, nb] = [norm(a), norm(b)];
  return na[0] === nb[0] && na[1] === nb[1]; }
export function judgeKeyOf(unit: JudgeCiteUnit, judge: JudgeIdentity): Sha256Hex {
  if (!trimmed(unit.citationId) || !nonBlank(unit.quote) || !trimmed(unit.value) || !trimmed(unit.fieldPath)) throw new Error("eval-judge: unit needs citationId, quote, value and fieldPath");
  if (!isDigest(unit.sourceSha256)) throw new Error("eval-judge: unit needs resolved 64-hex sourceSha256");
  const bad = identityProblem(judge); if (bad) throw new Error(`eval-judge: ${bad}`);
  return digestOfPreimage({ kind: "citation-validator-judge/v1", citationId: unit.citationId, quote: unit.quote, sourceSha256: unit.sourceSha256, value: unit.value, fieldPath: unit.fieldPath, judge: { model: judge.model, modelVersion: judge.modelVersion, promptDigest: judge.promptDigest } }); }
export function judgeFileDigest(judges: readonly [JudgeIdentity, JudgeIdentity], records: readonly JudgeVerdictRecord[]): Sha256Hex {
  return digestOfPreimage({ judges: [...judges], records: [...records] }); } // filed order is significant: pass E7c-sorted arrays (judges per r2 §5.2, records by judgeKey)
