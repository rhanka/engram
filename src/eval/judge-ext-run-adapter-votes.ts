// L14bf (SPEC §9.2, §9.4, §9.5, §13.4): vote parsing, disagreement classification,
// third-seat evidence selection and operational unresolved-ledger projection helpers.
import { strictRecord } from "./judge-budget.js";
import type { ActionVote } from "./judge-action.js";
import { classifyDisagreement } from "./judge-disagree.js";
import { REASON_ROWS_BY_KIND } from "./judge-ext-reasons.js";
import { ADAPTER_CODES, type ExtAdaptedUnit, type ExtRunAdapterPlan } from "./judge-ext-run-adapter-plan.js";
import type { ExtDisagreementKind, ExtTieBreakPolicyPlan } from "./judge-ext-tiebreak-policy.js";
import type { Digest, ExtKeyUnit, ExtUnitKind } from "./judge-ext-types.js";
import type { UnresolvedLedgerEntry } from "./judge-manifest.js";

export interface ParsedPrimaryRow {
  readonly adapted: ExtAdaptedUnit;
  readonly kind: ExtUnitKind;
  readonly primaryA: ActionVote | undefined;
  readonly primaryB: ActionVote | undefined;
  readonly operational: UnresolvedLedgerEntry | undefined;
  readonly disagreement: ExtDisagreementKind;
}

export function coded(code: string, message: string): never {
  throw Object.assign(new Error(message), { code });
}

export function plainDataMap(value: unknown, what: string): Map<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value) || Object.getPrototypeOf(value) !== Object.prototype) {
    coded(ADAPTER_CODES.schema, `${what} must be plain`);
  }
  const map = new Map<string, unknown>();
  for (const key of Reflect.ownKeys(value as object)) {
    if (typeof key !== "string") {
      coded(ADAPTER_CODES.schema, `${what} forbids symbols`);
    }
    const desc = Object.getOwnPropertyDescriptor(value, key);
    if (desc === undefined || !Object.hasOwn(desc, "value")) {
      coded(ADAPTER_CODES.schema, `${what} forbids accessors`);
    }
    map.set(key, desc.value);
  }
  return map;
}

export function parseVote(value: unknown, kind: ExtUnitKind): ActionVote {
  const rec = strictRecord(value, ["acceptable", "actionCategory"], [], "extension vote");
  const row = REASON_ROWS_BY_KIND[kind].find((r) =>
    r.acceptable === rec.acceptable && r.actionCategory === rec.actionCategory);
  if (row === undefined) {
    coded(ADAPTER_CODES.verdict, `invalid vote for ${kind}`);
  }
  return Object.freeze({ acceptable: row.acceptable, actionCategory: row.actionCategory });
}

export function disagreementOf(a: ActionVote | undefined, b: ActionVote | undefined): ExtDisagreementKind {
  if (a === undefined || b === undefined) {
    return "incomplete";
  }
  const kind = classifyDisagreement(a, b);
  return kind === "category-only" ? "category_only" : kind;
}

export function parsePrimaryRows(
  plan: ExtRunAdapterPlan, rawUnits: readonly { readonly unit: ExtKeyUnit }[], rawPrimaryVotes: unknown,
): ParsedPrimaryRow[] {
  const votesMap = plainDataMap(rawPrimaryVotes, "primaryVotes");
  const known = new Set(plan.units.map((u) => u.unitId));
  for (const id of votesMap.keys()) {
    if (!known.has(id)) {
      coded(ADAPTER_CODES.schema, `unknown primaryVotes unitId ${id}`);
    }
  }
  return plan.units.map((u, i) => {
    const kind = rawUnits[i]!.unit.kind;
    const e = votesMap.has(u.unitId)
      ? strictRecord(votesMap.get(u.unitId), [], ["primaryA", "primaryB", "operational"], "primary vote entry")
      : {};
    const primaryA = e.primaryA === undefined ? undefined : parseVote(e.primaryA, kind);
    const primaryB = e.primaryB === undefined ? undefined : parseVote(e.primaryB, kind);
    const operational = e.operational === undefined
      ? undefined
      : strictRecord(e.operational, ["stage", "status"], ["subCause"], "operational") as unknown as UnresolvedLedgerEntry;
    return { adapted: u, kind, primaryA, primaryB, operational, disagreement: disagreementOf(primaryA, primaryB) };
  });
}

export function parseSuppliedThird(
  plan: ExtRunAdapterPlan, rec: Record<string, unknown>, byId: Map<string, ParsedPrimaryRow>,
): Map<string, ActionVote> {
  const supplied = new Map<string, ActionVote>();
  if (!Object.hasOwn(rec, "suppliedThird")) {
    return supplied;
  }
  for (const [id, rawVote] of plainDataMap(rec.suppliedThird, "suppliedThird")) {
    const row = byId.get(id);
    const bad = !plan.tieBreakEnabled || row === undefined || row.adapted.judgeKeys.tieBreaker === null
      || (row.disagreement !== "boolean" && row.disagreement !== "category_only");
    if (bad) {
      coded(ADAPTER_CODES.unauth, `unauthorized third evidence supplied for ${id}`);
    }
    supplied.set(id, parseVote(rawVote, row.kind));
  }
  return supplied;
}

export function pickThird(
  enabled: boolean, kind: ExtDisagreementKind, tk: Digest | null, id: string,
  cacheMap: Map<Digest, ActionVote | null>, liveMap: Map<Digest, ActionVote | null>, supplied: Map<string, ActionVote>,
): readonly [ActionVote | undefined, "none" | "cache" | "live" | "supplied"] {
  if (!enabled || tk === null || (kind !== "boolean" && kind !== "category_only")) {
    return [undefined, "none"];
  }
  const cached = cacheMap.get(tk) ?? null;
  if (cached !== null) {
    return [cached, "cache"];
  }
  const live = liveMap.get(tk) ?? null;
  if (live !== null) {
    return [live, "live"];
  }
  return supplied.has(id) ? [supplied.get(id), "supplied"] : [undefined, "none"];
}

export function operationalOf(
  existing: UnresolvedLedgerEntry | undefined, kind: ExtDisagreementKind, third: ActionVote | undefined,
  plan: ExtRunAdapterPlan, tk: Digest | null, policy: ExtTieBreakPolicyPlan, liveMap: Map<Digest, ActionVote | null>,
): UnresolvedLedgerEntry | undefined {
  if (existing !== undefined) {
    return existing;
  }
  if (kind === "incomplete") {
    return { stage: "primary", status: "primary_missing_record" };
  }
  if (kind !== "boolean" || third !== undefined) {
    return undefined;
  }
  if (plan.sealed) {
    return { stage: "tiebreak", status: "sealed_custody_excluded" };
  }
  if (!plan.tieBreakEnabled) {
    return { stage: "tiebreak", status: "third_seat_disabled_partition" };
  }
  if (tk !== null && policy.liveCandidateKeys.includes(tk) && !policy.liveDispatchKeys.includes(tk)) {
    return { stage: "tiebreak", status: "budget_cap_stopped" };
  }
  if (tk !== null && liveMap.has(tk) && liveMap.get(tk) === null) {
    return { stage: "tiebreak", status: "third_judge_failed" };
  }
  return undefined;
}
