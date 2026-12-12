// EM-J2a (SPEC §5.1, §5.4, §10): the closed shapes that cross the judge-run boundary — the S3 input,
// the encapsulated execution-port contract and every dispatch an outcome may denote — plus the runtime
// closure that refuses anything else before a probe or a call. Egress-free and the lowest layer of the
// lot: it only validates values the port already returned and never reaches the port itself.
import { isDigest } from "../ontology-guardian/types.js";
import { validateJudgePair } from "./judge-key.js";
import { JUDGE_PARTITIONS, type JudgePartition } from "./judge-manifest.js";
import { JUDGE_SUB_CAUSES, type JudgeSubCause } from "./judge-manifest-ledger.js";
import type { JudgeTrio } from "./judge-trio.js";
import type { JudgeCiteUnit, JudgeIdentity, JudgeReasonCode, JudgeSeat, Sha256Hex } from "./judge-types.js";

/**
 * One unit of `N_judge`: a verified `J-CITE` citation flagged residual or
 * diagnostic audit, plus the source-context excerpt the bundle snapshot supplies.
 */
export interface JudgeRunUnit {
  readonly unitId: string;
  readonly citation: JudgeCiteUnit;
  /** Source-context excerpt from the verified snapshot identified by `citation.sourceSha256` (§5.1). */
  readonly excerpt: string;
  readonly isAudit: boolean;
}
/** Fixed `J-CITE` v1 inputs (§5.1): the four inputs plus the judge's own rubric identity, nothing else. */
export interface JudgePromptPayload {
  readonly judgeType: "J-CITE";
  readonly judge: JudgeIdentity;
  readonly value: string;
  readonly fieldPath: string;
  readonly quote: string;
  readonly sourceSha256: Sha256Hex;
  readonly excerpt: string;
}
export interface SeatRequest {
  readonly seat: JudgeSeat;
  readonly payload: JudgePromptPayload;
  readonly credential: string | null;
}
export type SeatCallOutcome =
  | { readonly kind: "verdict"; readonly acceptable: boolean; readonly reasonCode?: JudgeReasonCode }
  | { readonly kind: "abstained" }
  | { readonly kind: "failed"; readonly subCause: JudgeSubCause };
/** Encapsulated egress (§10): the only eval component that talks to a provider. */
export interface ExecutionPort {
  /** Pre-dispatch probe (§5.4): reporting `unavailable` means no request is emitted for that unit. */
  availability(request: SeatRequest): "available" | "unavailable" | Promise<"available" | "unavailable">;
  call(request: SeatRequest): SeatCallOutcome | Promise<SeatCallOutcome>;
}
/** `primaryDispatch: "prestage"` emits no primary call, so S3 finalisation records `primary_missing_record` (§5.1). */
export interface JudgeRunCoreInput {
  readonly partition: JudgePartition;
  readonly trio: JudgeTrio;
  readonly units: readonly JudgeRunUnit[];
  readonly port: ExecutionPort;
  readonly primaryDispatch?: "live" | "prestage";
}
/** Normalised per-seat result: a validated port outcome plus the two S3-finalisation-only kinds. */
export type Dispatch =
  | { readonly kind: "verdict"; readonly acceptable: boolean; readonly reasonCode?: JudgeReasonCode }
  | { readonly kind: "abstained" }
  | { readonly kind: "failed"; readonly subCause: JudgeSubCause }
  | { readonly kind: "unavailable" }
  | { readonly kind: "missing" }
  | { readonly kind: "budget_cap_stopped" }
  | { readonly kind: "disabled_partition" };

type Rec = Record<string, unknown>;
const SUPPORT_CODES: readonly JudgeReasonCode[] = ["verbatim-support", "paraphrase-support", "normalized-support"];
const REFUTE_CODES: readonly JudgeReasonCode[] = ["no-support", "contradicted", "wrong-source", "insufficient-context"];
/** The lot's single error channel: every refusal carries the same `eval-judge-run` prefix. */
export function fail(message: string): never {
  throw new Error(`eval-judge-run: ${message}`);
}
const isObj = (value: unknown): value is Rec => typeof value === "object" && value !== null && !Array.isArray(value);
const txt = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0 && value === value.trim();
const nonBlank = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0;
const one = (value: unknown, set: readonly string[]): boolean => typeof value === "string" && set.includes(value);
/** The lot's only ordering: code-unit ascending, so every ledger reads the same on every runtime. */
export const byString = (x: string, y: string): number => (x < y ? -1 : x > y ? 1 : 0);

/** Closed record: every key allowed, every required key present, no other key. */
function closed(value: unknown, required: readonly string[], optional: readonly string[], what: string): Rec {
  if (!isObj(value)) return fail(`${what} must be an object`);
  const allowed = [...required, ...optional];
  if (!Object.keys(value).every((key) => allowed.includes(key))) fail(`${what} must be closed`);
  if (!required.every((key) => Object.hasOwn(value, key))) fail(`${what} is missing a required key`);
  return value;
}

function assertSeats(trio: Rec): void {
  const seats = [trio.primaryA, trio.primaryB, trio.tieBreaker].map((raw) => closed(raw, ["provider", "seatId", "identity"], [], "trio seat"));
  if (!seats.every((entry) => txt(entry.provider) && txt(entry.seatId))) fail("trio seat provider and seatId must be trimmed non-empty");
  if (!seats.every((entry) => isObj(entry.identity))) fail("trio seat identity must be an object");
  const identities = seats.map((entry) => entry.identity as JudgeIdentity);
  for (const [x, y] of [[0, 1], [0, 2], [1, 2]] as const) {
    const check = validateJudgePair([identities[x]!, identities[y]!]);
    if (!check.ok) fail(`trio seats ${x}/${y}: ${check.reason ?? "malformed judge identity"}`);
  }
}

function assertUnits(value: unknown): void {
  if (!Array.isArray(value)) fail("units must be an array");
  const ids = new Set<string>();
  for (const raw of value) {
    const entry = closed(raw, ["unitId", "citation", "excerpt", "isAudit"], [], "judge unit");
    if (!txt(entry.unitId)) fail("judge unit unitId must be trimmed non-empty");
    if (!nonBlank(entry.excerpt)) fail("judge unit excerpt must be non-blank source-context text");
    if (typeof entry.isAudit !== "boolean") fail("judge unit isAudit must be boolean");
    if (ids.has(entry.unitId)) fail("judge unit unitIds must be distinct");
    ids.add(entry.unitId);
    const citation = closed(entry.citation, ["citationId", "quote", "sourceSha256", "value", "fieldPath"], [], "judge unit citation");
    if (!txt(citation.citationId) || !txt(citation.value) || !txt(citation.fieldPath)) fail("citation needs trimmed citationId, value and fieldPath");
    if (!nonBlank(citation.quote)) fail("citation quote must be non-blank");
    if (!isDigest(citation.sourceSha256)) fail("citation sourceSha256 must be 64-hex");
  }
}

/** M1: the whole input record is closed before any port probe or call. */
export function assertJudgeRunCoreInput(value: unknown): void {
  const input = closed(value, ["partition", "trio", "units", "port"], ["primaryDispatch"], "judge-run input");
  if (!one(input.partition, JUDGE_PARTITIONS)) fail("partition must be a closed judge partition");
  assertSeats(closed(input.trio, ["primaryA", "primaryB", "tieBreaker"], [], "trio"));
  assertUnits(input.units);
  // A port may carry its own fixtures/state, so only its two functions are required.
  if (!isObj(input.port)) fail("port must be an execution-port object");
  if (typeof input.port.availability !== "function" || typeof input.port.call !== "function") fail("port must expose availability() and call()");
  if (input.primaryDispatch !== undefined && !one(input.primaryDispatch, ["live", "prestage"])) fail("primaryDispatch must be live or prestage");
}

/** §5.4 pre-dispatch probe: only the two closed answers are accepted, nothing is coerced. */
export function availabilityOf(value: unknown): "available" | "unavailable" {
  return one(value, ["available", "unavailable"]) ? value as "available" | "unavailable" : fail("availability must be available or unavailable");
}

function assertReasonCode(value: unknown, acceptable: boolean): void {
  if (!one(value, acceptable ? SUPPORT_CODES : REFUTE_CODES)) fail("reasonCode must be closed and consistent with the verdict");
}

/** B1: exact runtime shape of one port outcome, then the closed dispatch it denotes. */
export function dispatchOfOutcome(value: unknown): Dispatch {
  if (!isObj(value)) fail("seat outcome must be an object");
  if (value.kind === "verdict") {
    closed(value, ["kind", "acceptable"], ["reasonCode"], "verdict outcome");
    if (typeof value.acceptable !== "boolean") fail("verdict acceptable must be boolean");
    if (value.reasonCode !== undefined) assertReasonCode(value.reasonCode, value.acceptable);
    if (value.reasonCode === undefined) return { kind: "verdict", acceptable: value.acceptable };
    return { kind: "verdict", acceptable: value.acceptable, reasonCode: value.reasonCode as JudgeReasonCode };
  }
  if (value.kind === "abstained") {
    closed(value, ["kind"], [], "abstained outcome");
    return { kind: "abstained" };
  }
  if (value.kind === "failed") {
    closed(value, ["kind", "subCause"], [], "failed outcome");
    if (!one(value.subCause, JUDGE_SUB_CAUSES)) fail("failed subCause must be a closed judge sub-cause");
    return { kind: "failed", subCause: value.subCause as JudgeSubCause };
  }
  return fail("seat outcome kind must be verdict, abstained or failed");
}
