// L15 EM-J5a (SPEC_EVAL_JUDGE_EXT_V1_1.r3 §2.2-§2.4, §3.2-§3.3, §4.1-§4.2, §5.1, §7.3-§7.7, §11): J-CLASS adapter.
// buildClassUnits turns registered class-unit occurrences into canonical ClassPayload bytes and the closed ClassKeyUnit the
// shared v1.1 run path (judge-ext-run-adapter) consumes; no new dispatch, budget or custody code lives here. Occurrences carry
// only {unitId, item, sourceExcerpt}: provenance, arm and confidence members are refused, so gold and prediction records with
// the same content yield identical payload bytes and keys. The card excerpt is the canonical JSON of the registered class
// rubric excerpt and the task domainEligibility digest, so that digest enters cardExcerptDigest. Occurrences listed in the
// U_det^CLASS registry are excluded before any item read: zero payload, zero key, zero cache consultation (§7.7).
// parseClassOutput accepts only a complete closed CLASS row; CLASS_UNDECIDABLE is the abstain category; anything else is the
// malformed_output disposition (§5.1), never a repaired or invented abstention. Both entries return closed refusals.
import { canonicalBytes, digestOfPreimage, sha256Hex } from "../ontology-guardian/canonical.js";
import { isDigest } from "../ontology-guardian/types.js";
import { LinkedRefusal } from "../retrieval/linked/refusal.js";
import type { ActionVote } from "./judge-action.js";
import { closedArray, closedRecord, validatePayload, type FrozenField } from "./judge-ext-input-payload.js";
import type { ClassPayload } from "./judge-ext-payload-types.js";
import { CLASS_REASON_ROWS, type ClassAction, type ClassReason } from "./judge-ext-reasons.js";
import { isCompatibleDeterministicUnresolvedRow, type UnresolvedClass, type UnresolvedClassCode } from "./judge-ext-registry-types.js";
import type { ClassKeyUnit, Digest } from "./judge-ext-types.js";
import { isTrimmed, isWellFormed } from "./judge-text.js";

export const JUDGE_CLASS_CODES = Object.freeze(["INVALID_JUDGE_EXT_SCHEMA", "INVALID_JUDGE_EXT_UNIT", "INVALID_JUDGE_EXT_ORDER",
  "INVALID_JUDGE_EXT_VERDICT", "INVALID_DETERMINISTIC_UNRESOLVED", "JUDGE_EXT_REGISTERED_INPUT_MISMATCH"] as const);
export type JudgeClassCode = (typeof JUDGE_CLASS_CODES)[number];

export class JudgeClassRefusal extends LinkedRefusal {
  readonly ok = false;
  declare readonly code: "invalid_input";
  constructor(readonly reason: JudgeClassCode, readonly detail: string, readonly unitId = "", readonly subCause = "") {
    super("invalid_input");
  }
}

export interface ClassVerdict { readonly acceptable: boolean; readonly reasonCode: ClassReason; readonly actionCategory: ClassAction }
export interface ClassUnit { readonly unitId: string; readonly payload: ClassPayload; readonly payloadBytes: string; readonly unit: ClassKeyUnit }
export interface ClassExcluded { readonly unitId: string; readonly code: UnresolvedClassCode }
export type ClassBuildResult = { readonly ok: true; readonly units: readonly ClassUnit[]; readonly excluded: readonly ClassExcluded[] }
  | { readonly ok: false; readonly refusal: JudgeClassRefusal };
export type ClassOutputResult = { readonly ok: true; readonly verdict: ClassVerdict; readonly vote: ActionVote }
  | { readonly ok: false; readonly refusal: JudgeClassRefusal };

interface Ctx {
  readonly sourceSha256: Digest; readonly cardDigest: Digest; readonly domainEligibilityDigest: Digest; readonly source: string;
  readonly excerpts: ReadonlyMap<string, string>; readonly roles: ReadonlySet<string>;
}

const IN_KEYS = ["sourceSha256", "cardDigest", "domainEligibilityDigest", "source", "classExcerpts", "mentionRoles", "occurrences", "unresolved"];
const NO_TOKENS = Object.freeze({ absenceTokens: new Set<string>() });
// §1.3 closed JSON: every registered string is well-formed UTF-16 (judge-text.ts), and identifiers are also trimmed text.

function must(cond: unknown, reason: JudgeClassCode, detail: string, unitId = ""): asserts cond {
  if (!cond) {
    throw new JudgeClassRefusal(reason, `eval-judge-class: ${detail}`, unitId);
  }
}

// Shape readers from judge-ext-input-payload throw on non-closed data; re-code them for the owning check.
function closed<T>(read: () => T, reason: JudgeClassCode, detail: string, unitId = ""): T {
  try {
    return read();
  } catch {
    throw new JudgeClassRefusal(reason, `eval-judge-class: ${detail}`, unitId);
  }
}

function classRegistry(raw: unknown, sourceSha256: Digest, cardDigest: Digest): ReadonlyMap<string, UnresolvedClassCode> {
  const U = "INVALID_DETERMINISTIC_UNRESOLVED";
  const rows = closed(() => closedArray(raw, "unresolved"), U, "unresolved must be a dense array of registry rows");
  const byUnit = new Map<string, UnresolvedClassCode>();
  let previous = "";
  for (const candidate of rows) {
    must(isCompatibleDeterministicUnresolvedRow(candidate) && isTrimmed((candidate as UnresolvedClass).unitId), U, "unresolved row is not a closed registry row");
    const row = candidate as UnresolvedClass;
    must(row.kind === "class", U, "the J-CLASS adapter consumes U_det^CLASS rows only", row.unitId);
    must(row.cardDigest === cardDigest && row.sourceSha256 === sourceSha256, U, "registry row from another card/source context", row.unitId);
    must(byUnit.size === 0 || previous < row.unitId, U, "registry rows must be strictly ascending by unitId", row.unitId);
    previous = row.unitId;
    byUnit.set(row.unitId, row.code);
  }
  return byUnit;
}

// Names and source spans are compared with frozen inputs (registries, frozen source): the comparison decides, so a value that
// cannot equal its frozen counterpart stays a registered-input mismatch. The shared validator checks their shape only; this
// adapter compares by bounds then equality against the well-formed frozen source (never slicing caller text); a caller span's
// width is read only once it is unequal and shown well-formed. Spans are guarded before any digest (a frozen slice may split a pair).
const FROZEN: ReadonlySet<FrozenField> = new Set(["eventType", "mentionRole", "sourceExcerpt", "evidence"]);
function classUnit(unitId: string, item: unknown, sourceExcerpt: unknown, ctx: Ctx): ClassUnit {
  const X = "INVALID_JUDGE_EXT_UNIT", M = "JUDGE_EXT_REGISTERED_INPUT_MISMATCH";
  const probe = { kind: "class", item, sourceExcerpt, cardExcerpt: "registered card excerpt attached below" };
  const checked = closed(() => validatePayload("class", probe, NO_TOKENS, FROZEN), X, "item or excerpt is not closed", unitId);
  const { item: event, sourceExcerpt: excerpt } = checked as ClassPayload;
  const atSource = (sp: { start: number; end: number }, t: string) => sp.end <= ctx.source.length && ctx.source.slice(sp.start, sp.end) === t;
  const width = (sp: { start: number; end: number }, t: string) => atSource(sp, t) || !isWellFormed(t) || t.length === sp.end - sp.start;
  must(width(excerpt, excerpt.text) && event.evidence.every((q) => width(q, q.quote)), X, "item or excerpt is not closed", unitId);
  must(atSource(excerpt, excerpt.text), M, "source excerpt differs from the frozen source", unitId);
  must(event.evidence.every((q) => atSource(q, q.quote)), X, "item or excerpt is not closed", unitId);
  const classExcerpt = ctx.excerpts.get(event.eventType);
  must(classExcerpt !== undefined, M, "eventType is not a registered card class", unitId);
  must(ctx.roles.has(event.mentionRole), M, "mentionRole is not a registered mention role", unitId);
  must(isWellFormed(excerpt.text) && event.evidence.every((q) => isWellFormed(q.quote)), X, "item or excerpt contains invalid Unicode", unitId);
  const cardExcerpt = canonicalBytes({ classExcerpt, domainEligibilityDigest: ctx.domainEligibilityDigest });
  const payload: ClassPayload = Object.freeze({ kind: "class", item: event, sourceExcerpt: excerpt, cardExcerpt });
  const jcs = { itemDigest: digestOfPreimage(event), excerptDigest: digestOfPreimage(excerpt), payloadBytes: canonicalBytes(payload) };
  const unit: ClassKeyUnit = Object.freeze({
    sourceSha256: ctx.sourceSha256, cardDigest: ctx.cardDigest, kind: "class", tx_locus_id: event.tx_locus_id, eventType: event.eventType,
    itemDigest: jcs.itemDigest, excerptDigest: jcs.excerptDigest, cardExcerptDigest: digestOfPreimage(cardExcerpt),
  });
  return Object.freeze({ unitId, payload, payloadBytes: jcs.payloadBytes, unit });
}

function build(input: unknown): ClassBuildResult {
  const S = "INVALID_JUDGE_EXT_SCHEMA";
  const r = closedRecord(input, IN_KEYS, [], "input");
  const { sourceSha256, cardDigest, domainEligibilityDigest, source } = r;
  must(isDigest(sourceSha256) && isDigest(cardDigest) && isDigest(domainEligibilityDigest), S, "digests must be 64 lowercase hex");
  must(isWellFormed(source), S, "source must be a well-formed UTF-16 string");
  must(sha256Hex(source) === sourceSha256, "JUDGE_EXT_REGISTERED_INPUT_MISMATCH", "source does not hash to sourceSha256");
  const classIds = typeof r.classExcerpts === "object" && r.classExcerpts !== null ? Object.keys(r.classExcerpts) : [];
  const excerpts = closedRecord(r.classExcerpts, [], classIds, "classExcerpts");
  must(classIds.length > 0 && classIds.every((id) => isTrimmed(id) && isTrimmed(excerpts[id])), S, "classExcerpts must map trimmed class ids to trimmed excerpts");
  const roles = closedArray(r.mentionRoles, "mentionRoles");
  must(roles.length > 0 && roles.every(isTrimmed) && new Set(roles).size === roles.length, S, "mentionRoles must be distinct trimmed strings");
  const ctx: Ctx = { sourceSha256, cardDigest, domainEligibilityDigest, source,
    excerpts: new Map(classIds.map((id) => [id, excerpts[id] as string])), roles: new Set(roles as string[]) };
  const registry = classRegistry(r.unresolved, sourceSha256, cardDigest);
  const units: ClassUnit[] = [];
  let previous: string | undefined;
  for (const raw of closedArray(r.occurrences, "occurrences")) {
    const o = closedRecord(raw, ["unitId", "item", "sourceExcerpt"], [], "occurrence");
    const unitId = o.unitId;
    must(isTrimmed(unitId), S, "occurrence unitId must be a trimmed non-empty well-formed string");
    must(previous === undefined || previous < unitId, "INVALID_JUDGE_EXT_ORDER", "occurrences must be strictly ascending by unitId", unitId);
    previous = unitId;
    if (!registry.has(unitId)) {
      units.push(classUnit(unitId, o.item, o.sourceExcerpt, ctx));
    }
  }
  const excluded = [...registry].map(([unitId, code]) => Object.freeze({ unitId, code }));
  return { ok: true, units: Object.freeze(units), excluded: Object.freeze(excluded) };
}

export function buildClassUnits(input: unknown): ClassBuildResult {
  try {
    return build(input);
  } catch (error) {
    const refusal = error instanceof JudgeClassRefusal ? error
      : new JudgeClassRefusal("INVALID_JUDGE_EXT_SCHEMA", "eval-judge-class: input is not closed readable data");
    return { ok: false, refusal };
  }
}

const refuseOutput = (detail: string): ClassOutputResult =>
  ({ ok: false, refusal: new JudgeClassRefusal("INVALID_JUDGE_EXT_VERDICT", `eval-judge-class: ${detail}`, "", "malformed_output") });

export function parseClassOutput(raw: unknown): ClassOutputResult {
  try {
    const o = closedRecord(raw, ["acceptable", "reasonCode", "actionCategory"], [], "output");
    const row = CLASS_REASON_ROWS.find((c) => c.reasonCode === o.reasonCode && c.acceptable === o.acceptable && c.actionCategory === o.actionCategory);
    if (row === undefined) {
      return refuseOutput("output is not a complete closed J-CLASS row");
    }
    const verdict: ClassVerdict = Object.freeze({ acceptable: row.acceptable, reasonCode: row.reasonCode, actionCategory: row.actionCategory });
    return { ok: true, verdict, vote: Object.freeze({ acceptable: verdict.acceptable, actionCategory: verdict.actionCategory }) };
  } catch {
    return refuseOutput("J-CLASS output is not closed readable data");
  }
}
