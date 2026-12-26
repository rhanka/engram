import { findImmutableRecord } from "../storage/immutable-record.js";
import type { LineageId, OntologyTemplateEnvelopeRef, Sha256Digest } from "../metamodel-contracts.js";
import { isExactSemVer, isSha256Digest, TEMPLATE_ID_RE, VALID_LINEAGES } from "../metamodel/validate-common.js";
import { digestOfPreimage } from "../ontology-guardian/canonical.js";
import type { LineageRegistryClock } from "./ports.js";

/**
 * Closed diagnostic catalog for the control-verdict and pre-merge replay ledger.
 * Note: the five `VL_*` codes extend lot 0.2's catalog because S0 §3.2 defines no verdict-ledger codes.
 */
export const VERDICT_LEDGER_DIAGNOSTIC_CODES = [
  "MM_SYNTAX_NON_PLAIN_OBJECT",
  "MM_SYNTAX_FORBIDDEN_PROTO_KEY",
  "MM_IDENTITY_MISSING_REQUIRED",
  "MM_VERSION_NOT_EXACT_SEMVER",
  "MM_DIGEST_MISMATCH",
  "VL_AUTHORITY_SCOPE_MISMATCH",
  "VL_INVALID_VERDICT_DISPOSITION_PAIR",
  "VL_TRACK_VERDICT_IMMUTABLE",
  "VL_DUPLICATE_VERDICT_ID_CONFLICT",
  "VL_CLOCK_INVALID",
] as const;

export type VerdictLedgerDiagnosticCode = (typeof VERDICT_LEDGER_DIAGNOSTIC_CODES)[number];

export interface VerdictLedgerDiagnostic {
  readonly code: VerdictLedgerDiagnosticCode;
  readonly severity: "error";
  readonly path: string;
  readonly lineage: LineageId | null;
  readonly subject: string;
  readonly message: string;
}

export type TrackReviewStatus =
  | "proposed"
  | "recorded-bounded-type"
  | "promotion-draft-awaiting-third-party"
  | "approved"
  | "rejected";
export type TrackControlVerdictKind = "allow" | "flag-for-borne-review" | "block";
export type ProposalDisposition = "accepted" | "stays-proposed" | "refused";

export interface TrackBijectionEntry {
  readonly verdict: TrackControlVerdictKind | null;
  readonly proposalDisposition: ProposalDisposition;
  readonly reviewStatus: TrackReviewStatus;
  readonly acceptedForProjection: boolean;
}

/** Bijective `(verdict, proposalDisposition) <-> reviewStatus` table (`engram-track.md:175-183`). */
export const TRACK_VERDICT_REVIEW_STATUS_BIJECTION: readonly TrackBijectionEntry[] = Object.freeze([
  Object.freeze({
    verdict: null, proposalDisposition: "stays-proposed", reviewStatus: "proposed", acceptedForProjection: false,
  }),
  Object.freeze({
    verdict: "allow", proposalDisposition: "accepted",
    reviewStatus: "recorded-bounded-type", acceptedForProjection: true,
  }),
  Object.freeze({
    verdict: "flag-for-borne-review", proposalDisposition: "stays-proposed",
    reviewStatus: "promotion-draft-awaiting-third-party", acceptedForProjection: false,
  }),
  Object.freeze({
    verdict: "flag-for-borne-review", proposalDisposition: "accepted",
    reviewStatus: "approved", acceptedForProjection: true,
  }),
  Object.freeze({
    verdict: "block", proposalDisposition: "refused", reviewStatus: "rejected", acceptedForProjection: false,
  }),
]);

// --- Single in-lot entry kit (unified bounds matching store.ts:126-130; imported by projection.ts) ---

declare const ENTRY_ADMITTED: unique symbol;
export type Admitted<Kind extends string, Shape> = Shape & { readonly [ENTRY_ADMITTED]: Kind };
export type Plain = null | undefined | boolean | number | string | readonly Plain[] | PlainRecord;
export interface PlainRecord { readonly [key: string]: Plain }
export type ReadData = Admitted<"read", PlainRecord>;

export const MAX_DEPTH = 256;
export const MAX_SIZE = 2 ** 23;
export const MAX_TEXT = 2 ** 16;

type Code = VerdictLedgerDiagnosticCode;
const SYNTAX: Code = "MM_SYNTAX_NON_PLAIN_OBJECT";
const PROTO_KEY: Code = "MM_SYNTAX_FORBIDDEN_PROTO_KEY";
const INVALID_PAIR: Code = "VL_INVALID_VERDICT_DISPOSITION_PAIR";
const AUTH_SCOPE: Code = "VL_AUTHORITY_SCOPE_MISMATCH";
const IMMUTABLE: Code = "VL_TRACK_VERDICT_IMMUTABLE";
const DUP_CONFLICT: Code = "VL_DUPLICATE_VERDICT_ID_CONFLICT";
const CLOCK_INVALID: Code = "VL_CLOCK_INVALID";

export interface Site<C extends string = Code> {
  readonly code: C;
  readonly path: string;
  readonly expected: string;
}

export class Refused<C extends string = string> {
  constructor(readonly sites: readonly Site<C>[]) {}
}

export function refuse<C extends string>(code: C, path: string, expected: string): never {
  throw new Refused<C>([{ code, path, expected }]);
}

export type Entered<Value, Diag = VerdictLedgerDiagnostic> =
  | { readonly ok: true; readonly value: Value }
  | { readonly ok: false; readonly diagnostics: readonly Diag[] };

export function enterWith<Value, C extends string, Diag>(
  root: string,
  read: () => Value,
  syntaxCode: C,
  buildDiag: (site: Site<C>) => Diag,
): Entered<Value, Diag> {
  try {
    return { ok: true, value: read() };
  } catch (thrown) {
    const sites: readonly Site<C>[] =
      thrown instanceof Refused
        ? (thrown.sites as readonly Site<C>[])
        : [{ code: syntaxCode, path: root, expected: "be readable as plain data" }];
    return { ok: false, diagnostics: Object.freeze(sites.map(buildDiag)) };
  }
}

function enterLedger<Value>(
  root: string,
  read: () => Value,
  lineage: LineageId | null = null,
): Entered<Value, VerdictLedgerDiagnostic> {
  return enterWith(root, read, SYNTAX, (site) => Object.freeze({
    code: site.code, severity: "error" as const, path: site.path,
    lineage, subject: root, message: `${site.path} must ${site.expected}`,
  }));
}

function isWellFormed(text: string): boolean {
  for (let i = 0; i < text.length; i += 1) {
    const unit = text.charCodeAt(i);
    if (unit >= 0xdc00 && unit <= 0xdfff) return false;
    if (unit >= 0xd800 && unit <= 0xdbff) {
      const next = text.charCodeAt(i + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return false;
      i += 1;
    }
  }
  return true;
}

interface Reading {
  readonly root: string;
  size: number;
  readonly inside: Set<object>;
}

export const reading = (root: string): Reading => ({ root, size: 0, inside: new Set() });

function charge(state: Reading, cost: number): void {
  state.size += cost;
  if (state.size > MAX_SIZE) refuse(SYNTAX, state.root, `not exceed size ${MAX_SIZE}`);
}

function readMembers(raw: object, path: string, state: Reading): ReadonlyArray<readonly [string, unknown]> {
  const proto = Reflect.getPrototypeOf(raw);
  if (proto !== Object.prototype && proto !== null) refuse(SYNTAX, path, "be a plain object");
  const names: string[] = [];
  for (const key of Reflect.ownKeys(raw)) {
    if (typeof key !== "string") return refuse(SYNTAX, path, "hold no symbol key");
    names.push(key);
  }
  if (state.size + names.length * 8 > MAX_SIZE) {
    refuse(SYNTAX, state.root, `not exceed size ${MAX_SIZE}`);
  }
  return names.sort().map((name) => {
    if (name.length > MAX_TEXT) refuse(SYNTAX, path, `hold member names of at most ${MAX_TEXT} chars`);
    if (name === "__proto__") refuse(PROTO_KEY, `${path}.__proto__`, "not be stated: __proto__ is forbidden");
    if (!isWellFormed(name)) refuse(SYNTAX, path, "name members in well-formed Unicode");
    charge(state, name.length);
    const desc = Reflect.getOwnPropertyDescriptor(raw, name);
    if (desc === undefined || !("value" in desc) || desc.enumerable !== true) {
      refuse(SYNTAX, `${path}.${name}`, "be an enumerable data property");
    }
    return [name, desc.value] as const;
  });
}

function readElements(raw: object, path: string, state: Reading): readonly unknown[] {
  if (Reflect.getPrototypeOf(raw) !== Array.prototype) refuse(SYNTAX, path, "be a plain array");
  const keys = Reflect.ownKeys(raw);
  if (keys.includes("__proto__")) refuse(PROTO_KEY, `${path}.__proto__`, "not be stated: __proto__ is forbidden");
  const count = keys.length - 1;
  const len = Reflect.getOwnPropertyDescriptor(raw, "length");
  if (len === undefined || len.value !== count || keys[count] !== "length") {
    refuse(SYNTAX, path, "be a dense array holding its elements alone");
  }
  if (state.size + count * 8 > MAX_SIZE) refuse(SYNTAX, state.root, `not exceed size ${MAX_SIZE}`);
  const elements: unknown[] = [];
  for (let i = 0; i < count; i += 1) {
    const desc = keys[i] === String(i) ? Reflect.getOwnPropertyDescriptor(raw, String(i)) : undefined;
    if (desc === undefined || !("value" in desc) || desc.enumerable !== true) {
      refuse(SYNTAX, `${path}[${i}]`, "be an enumerable data element");
    }
    elements.push(desc.value);
  }
  return elements;
}

function readScalar(raw: unknown, path: string, state: Reading): Plain {
  charge(state, 8);
  if (raw === null || raw === undefined || typeof raw === "boolean") return raw;
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : refuse(SYNTAX, path, "be a finite number");
  if (typeof raw === "string") {
    if (raw.length > MAX_TEXT) refuse(SYNTAX, path, `not exceed ${MAX_TEXT} characters`);
    if (!isWellFormed(raw)) refuse(SYNTAX, path, "be well-formed Unicode");
    charge(state, raw.length);
    return raw;
  }
  return refuse(SYNTAX, path, "be plain scalar data");
}

export const stated = (holder: PlainRecord, name: string): boolean =>
  Object.hasOwn(holder, name) && holder[name] !== undefined;
export const isPlainRecord = (value: Plain): value is PlainRecord =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function readPlain(raw: unknown, path: string, state: Reading): Plain {
  if (typeof raw !== "object" || raw === null) return readScalar(raw, path, state);
  charge(state, 8);
  if (state.inside.has(raw)) refuse(SYNTAX, path, "not contain a cycle");
  if (state.inside.size === MAX_DEPTH) refuse(SYNTAX, path, `not nest deeper than ${MAX_DEPTH} levels`);
  state.inside.add(raw);
  let out: Plain;
  if (Array.isArray(raw)) {
    out = Object.freeze(
      readElements(raw, path, state).map((item, idx) => {
        if (item === undefined) refuse(SYNTAX, `${path}[${idx}]`, "be stated");
        return readPlain(item, `${path}[${idx}]`, state);
      }),
    );
  } else {
    const rec: Record<string, Plain> = {};
    for (const [name, member] of readMembers(raw, path, state)) {
      rec[name] = readPlain(member, `${path}.${name}`, state);
    }
    out = Object.freeze(rec);
  }
  state.inside.delete(raw);
  return out;
}

export function readRecord(
  raw: unknown,
  root: string,
  apart: readonly string[],
  state: Reading,
): { readonly data: ReadData; readonly apart: ReadonlyMap<string, unknown> } {
  charge(state, 8);
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return refuse(SYNTAX, root, "be a plain object");
  state.inside.add(raw);
  const data: Record<string, Plain> = {};
  const unread = new Map<string, unknown>();
  for (const [name, member] of readMembers(raw, root, state)) {
    if (apart.includes(name)) unread.set(name, member);
    else data[name] = readPlain(member, `${root}.${name}`, state);
  }
  state.inside.delete(raw);
  return { data: Object.freeze(data) as ReadData, apart: unread };
}

export interface Field<C extends string = string> {
  readonly spec: Spec<C>;
  readonly required?: true;
  readonly code?: C;
}
export interface RecordSpec<C extends string = string> {
  readonly is: "record";
  readonly fields: Readonly<Record<string, Field<C>>>;
}
export type Spec<C extends string = string> =
  | { readonly is: "check"; readonly holds: (value: Plain) => boolean; readonly expected: string }
  | { readonly is: "list"; readonly of: Spec<C>; readonly nonEmpty?: true; readonly distinct?: true | string }
  | { readonly is: "map"; readonly of: Spec<C> }
  | RecordSpec<C>
  | { readonly is: "tagged"; readonly tag: string; readonly cases: Readonly<Record<string, RecordSpec<C>>> }
  | { readonly is: "orNull"; readonly of: Spec<C> }
  | { readonly is: "stringOrRecord"; readonly str: Spec<C>; readonly rec: RecordSpec<C>; readonly expected: string }
  | { readonly is: "lazy"; readonly of: () => Spec<C> };

export const checkSpec = <C extends string = never>(holds: (v: Plain) => boolean, expected: string): Spec<C> => ({
  is: "check", holds, expected,
});
export const textSpec = <C extends string = never>(holds: (v: string) => boolean, expected: string): Spec<C> =>
  checkSpec((v) => typeof v === "string" && holds(v), expected);
export const oneOf = <C extends string = never>(...values: readonly string[]): Spec<C> =>
  textSpec((v) => values.includes(v), `be one of: ${values.join(", ")}`);
export const FLAG_SPEC: Spec<never> = checkSpec((v) => typeof v === "boolean", "be a boolean");
export const NUM_SPEC: Spec<never> = checkSpec((v) => typeof v === "number", "be a finite number");
export const INT_SPEC: Spec<never> = checkSpec(
  (v) => typeof v === "number" && Number.isSafeInteger(v),
  "be a safe integer",
);
export const NON_NEG_INT_SPEC: Spec<never> = checkSpec(
  (v) => typeof v === "number" && Number.isSafeInteger(v) && v >= 0,
  "be an integer >= 0",
);
export const POS_INT_SPEC: Spec<never> = checkSpec(
  (v) => typeof v === "number" && Number.isSafeInteger(v) && v >= 1,
  "be an integer >= 1",
);
export const JSON_RECORD_SPEC: Spec<never> = checkSpec(isPlainRecord, "be a plain JSON object");
export const recSpec = <C extends string>(fields: Readonly<Record<string, Field<C>>>): RecordSpec<C> => ({
  is: "record", fields,
});
export const listOf = <C extends string>(
  of: Spec<C>,
  opts?: { readonly nonEmpty?: true; readonly distinct?: true | string },
): Spec<C> => ({ is: "list", of, ...opts });
export const req = <C extends string>(spec: Spec<C>, code?: C): Field<C> => ({ spec, required: true, code });
export const opt = <C extends string>(spec: Spec<C>, code?: C): Field<C> => ({ spec, code });

function settle<C extends string>(spec: Spec<C>, value: Plain, path: string, code: C, sites: Site<C>[]): Plain {
  const fail = (expected: string): Plain => (sites.push({ code, path, expected }), value);
  switch (spec.is) {
    case "check":
      return spec.holds(value) ? value : fail(spec.expected);
    case "orNull":
      return value === null ? null : settle(spec.of, value, path, code, sites);
    case "lazy":
      return settle(spec.of(), value, path, code, sites);
    case "stringOrRecord":
      if (typeof value === "string") return settle(spec.str, value, path, code, sites);
      return isPlainRecord(value) ? settle(spec.rec, value, path, code, sites) : fail(spec.expected);
    case "map": {
      if (!isPlainRecord(value)) return fail("be a plain object");
      const out: Record<string, Plain> = {};
      for (const key of Object.keys(value)) {
        if (stated(value, key)) out[key] = settle(spec.of, value[key], `${path}.${key}`, code, sites);
      }
      return Object.freeze(out);
    }
    case "list": {
      if (!Array.isArray(value)) return fail("be an array");
      if (spec.nonEmpty === true && value.length === 0) return fail("hold at least one entry");
      const seen = new Set<Plain>();
      return Object.freeze(value.map((entry, idx) => {
        const at = `${path}[${idx}]`;
        const before = sites.length;
        const settled = settle(spec.of, entry, at, code, sites);
        if (spec.distinct === undefined || sites.length !== before) return settled;
        const key = spec.distinct === true ? settled : (settled as PlainRecord)[spec.distinct];
        if (seen.has(key)) sites.push({ code, path: at, expected: `not repeat an entry of ${path}` });
        seen.add(key);
        return settled;
      }));
    }
    case "tagged": {
      const tag = isPlainRecord(value) ? value[spec.tag] : undefined;
      const chosen = typeof tag === "string" && Object.hasOwn(spec.cases, tag) ? spec.cases[tag] : undefined;
      if (chosen !== undefined) return settle(chosen, value, path, code, sites);
      if (!isPlainRecord(value)) return fail("be a plain object");
      sites.push({ code, path: `${path}.${spec.tag}`, expected: `be one of: ${Object.keys(spec.cases).join(", ")}` });
      return value;
    }
    case "record": {
      if (!isPlainRecord(value)) return fail("be a plain object");
      for (const key of Object.keys(value)) {
        if (!Object.hasOwn(spec.fields, key)) {
          sites.push({ code, path: `${path}.${key}`, expected: "not be stated: closed schema" });
        }
      }
      const out: Record<string, Plain> = {};
      for (const [key, field] of Object.entries(spec.fields)) {
        const at = `${path}.${key}`;
        if (stated(value, key)) out[key] = settle(field.spec, value[key], at, field.code ?? code, sites);
        else if (field.required === true) sites.push({ code: field.code ?? code, path: at, expected: "be stated" });
      }
      return Object.freeze(out);
    }
  }
}

export function admitData<Shape, C extends string>(spec: RecordSpec<C>, data: ReadData, root: string, code: C): Shape {
  const sites: Site<C>[] = [];
  const settled = settle(spec, data, root, code, sites);
  if (sites.length > 0) throw new Refused<C>(sites);
  return settled as unknown as Shape;
}

export function capturePort<Method extends string, C extends string>(
  raw: unknown,
  methods: readonly Method[],
  path: string,
  code: C,
): Readonly<Record<Method, (...args: unknown[]) => unknown>> {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return refuse(code, path, `be an object exposing ${methods.join(", ")}`);
  }
  const out = {} as Record<Method, (...args: unknown[]) => unknown>;
  for (const name of methods) {
    const fn: unknown = Reflect.get(raw, name);
    if (typeof fn !== "function") return refuse(code, `${path}.${name}`, "be a function");
    out[name] = (...args) => Reflect.apply(fn, raw, args);
  }
  return Object.freeze(out);
}

const INSTANT_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const INSTANT_FORM = "an ISO 8601 UTC instant of the form YYYY-MM-DDTHH:mm:ss.sssZ";
type Instant = Admitted<"instant", { readonly iso: string; readonly ms: number }>;
type ClockPort = Admitted<"clock", { readonly now: () => unknown }>;

function instantOf(statedIso: string): Instant | null {
  if (!INSTANT_RE.test(statedIso)) return null;
  const ms = Date.parse(statedIso);
  if (Number.isNaN(ms) || new Date(ms).toISOString() !== statedIso) return null;
  return { iso: statedIso, ms } as Instant;
}

export const INSTANT_SPEC: Spec<never> = textSpec((v) => instantOf(v) !== null, `be ${INSTANT_FORM}`);
export const SHA256_SPEC: Spec<never> = textSpec(isSha256Digest, "be sha256:<64 lowercase hex digits>");
export const NON_EMPTY: Spec<never> = textSpec((v) => v.trim().length > 0, "be a non-empty string");
export const reqStrs = <C extends string = never>(...keys: readonly string[]): Readonly<Record<string, Field<C>>> =>
  Object.fromEntries(keys.map((k) => [k, req<C>(NON_EMPTY)]));
export const optStrs = <C extends string = never>(...keys: readonly string[]): Readonly<Record<string, Field<C>>> =>
  Object.fromEntries(keys.map((k) => [k, opt<C>(NON_EMPTY)]));
export const TEMPLATE_ID_SPEC: Spec<never> = textSpec((v) => TEMPLATE_ID_RE.test(v), "be a valid template identifier");
export const SEMVER_SPEC: Spec<never> = textSpec(isExactSemVer, "be exact SemVer MAJOR.MINOR.PATCH");
export const LINEAGE_SPEC: Spec<never> = textSpec(
  (v) => VALID_LINEAGES.has(v),
  "be one of: archi, h2a, track, engram",
);
export const TRACK_REF_SPEC = recSpec<
  "MM_IDENTITY_MISSING_REQUIRED" | "MM_VERSION_NOT_EXACT_SEMVER" | "MM_DIGEST_MISMATCH"
>({
  lineage: req(oneOf("track"), "MM_IDENTITY_MISSING_REQUIRED"),
  templateId: req(TEMPLATE_ID_SPEC, "MM_IDENTITY_MISSING_REQUIRED"),
  templateVersion: req(SEMVER_SPEC, "MM_VERSION_NOT_EXACT_SEMVER"),
  templateDigestSha256: req(SHA256_SPEC, "MM_DIGEST_MISMATCH"),
});

// --- Verdict ledger contract and implementation ---

function readNow(clock: ClockPort): Instant {
  let answered: unknown;
  try {
    answered = clock.now();
  } catch {
    return refuse(CLOCK_INVALID, "options.clock.now", "return without throwing");
  }
  const instant = typeof answered === "string" ? instantOf(answered) : null;
  return instant ?? refuse(CLOCK_INVALID, "options.clock.now", `answer ${INSTANT_FORM}`);
}

export type TrackTemplateRef = OntologyTemplateEnvelopeRef & { readonly lineage: "track" };
export type ControlGateOrigin = "engram-front" | "track-analyst";
export type ControlEngineKind = "rules-decision-engine" | "fast-llm" | "control-agent";
export type GateScope = "project-domain" | "metamodel-and-privacy";
export type VerdictAuthority = "track" | "engram";
export interface VerdictLedgerOptions { readonly clock: LineageRegistryClock }

export interface RecordControlVerdictInput {
  readonly verdictId: string;
  readonly targetRecordId: string;
  readonly gateScope: GateScope;
  readonly verdictAuthority: VerdictAuthority;
  readonly origin: ControlGateOrigin;
  readonly engineKind: ControlEngineKind;
  readonly verdict: TrackControlVerdictKind;
  readonly proposalDisposition: ProposalDisposition;
  readonly appliedRuleIds: readonly string[];
  readonly rationale: string;
  readonly templateRef?: TrackTemplateRef;
  readonly metamodelVersion?: "engram.metamodel/v1";
}
export interface RecordedControlVerdict extends RecordControlVerdictInput {
  readonly reviewStatus: TrackReviewStatus;
  readonly acceptedForProjection: boolean;
  readonly recordedAtIso: string;
  readonly verdictDigest: Sha256Digest;
}
export type RecordControlVerdictResult =
  | { readonly ok: true; readonly status: "recorded" | "idempotent"; readonly record: RecordedControlVerdict }
  | { readonly ok: false; readonly diagnostics: readonly VerdictLedgerDiagnostic[] };

export type EffectiveTrackStatusResult =
  | {
      readonly ok: true;
      readonly targetRecordId: string;
      readonly reviewStatus: TrackReviewStatus;
      readonly engramBlocked: boolean;
      readonly acceptedForProjection: boolean;
      readonly authoritativeTrackVerdict: RecordedControlVerdict | null;
      readonly engramVerdict: RecordedControlVerdict | null;
      readonly history: readonly RecordedControlVerdict[];
    }
  | { readonly ok: false; readonly diagnostics: readonly VerdictLedgerDiagnostic[] };

export interface RecordReplayVerdictInput {
  readonly prBranchName: string;
  readonly linkFingerprint: Sha256Digest;
  readonly verdictAuthority: "track";
  readonly templateConformant: boolean;
  readonly verdict: "match" | "mismatch";
  readonly acceptance: "accepted" | "refused";
  readonly mismatches: readonly string[];
}
export interface RecordedReplayVerdict extends RecordReplayVerdictInput {
  readonly recordedAtIso: string;
  readonly replayDigest: Sha256Digest;
}
export type RecordReplayVerdictResult =
  | { readonly ok: true; readonly status: "recorded" | "idempotent"; readonly record: RecordedReplayVerdict }
  | { readonly ok: false; readonly diagnostics: readonly VerdictLedgerDiagnostic[] };
export interface ReplayVerdictQuery {
  readonly prBranchName: string;
  readonly linkFingerprint: Sha256Digest;
}
export type GetReplayVerdictResult =
  | { readonly ok: true; readonly record: RecordedReplayVerdict | null }
  | { readonly ok: false; readonly diagnostics: readonly VerdictLedgerDiagnostic[] };

export interface VerdictLedger {
  recordVerdict(input: unknown): RecordControlVerdictResult;
  getEffectiveTrackStatus(targetRecordId: unknown): EffectiveTrackStatusResult;
  recordReplayVerdict(input: unknown): RecordReplayVerdictResult;
  getReplayVerdict(query: unknown): GetReplayVerdictResult;
}

const VERDICT_INPUT_SPEC = recSpec<Code>({
  verdictId: req(NON_EMPTY),
  targetRecordId: req(NON_EMPTY),
  gateScope: req(oneOf("project-domain", "metamodel-and-privacy"), AUTH_SCOPE),
  verdictAuthority: req(oneOf("track", "engram"), AUTH_SCOPE),
  origin: req(oneOf("engram-front", "track-analyst")),
  engineKind: req(oneOf("rules-decision-engine", "fast-llm", "control-agent")),
  verdict: req(oneOf("allow", "flag-for-borne-review", "block"), INVALID_PAIR),
  proposalDisposition: req(oneOf("accepted", "stays-proposed", "refused"), INVALID_PAIR),
  appliedRuleIds: req({ is: "list", of: NON_EMPTY, nonEmpty: true, distinct: true }),
  rationale: req(NON_EMPTY),
  templateRef: opt(TRACK_REF_SPEC),
  metamodelVersion: opt(oneOf("engram.metamodel/v1"), AUTH_SCOPE),
});

const REPLAY_INPUT_SPEC = recSpec<Code>({
  prBranchName: req(NON_EMPTY),
  linkFingerprint: req(SHA256_SPEC, "MM_DIGEST_MISMATCH"),
  verdictAuthority: req(oneOf("track"), AUTH_SCOPE),
  templateConformant: req(FLAG_SPEC),
  verdict: req(oneOf("match", "mismatch"), INVALID_PAIR),
  acceptance: req(oneOf("accepted", "refused"), INVALID_PAIR),
  mismatches: req({ is: "list", of: NON_EMPTY }),
});

const REPLAY_QUERY_SPEC = recSpec<Code>({
  prBranchName: req(NON_EMPTY),
  linkFingerprint: req(SHA256_SPEC, "MM_DIGEST_MISMATCH"),
});

const canonicalVerdictDigest = (payload: unknown): Sha256Digest => `sha256:${digestOfPreimage(payload)}`;
const admit = <S>(spec: RecordSpec<Code>, data: ReadData, root: string): S =>
  admitData<S, Code>(spec, data, root, SYNTAX);

type SettledControlVerdict = RecordControlVerdictInput & {
  readonly reviewStatus: TrackReviewStatus;
  readonly acceptedForProjection: boolean;
  readonly verdictDigest: Sha256Digest;
};
type AdmittedVerdict = Admitted<"control-verdict", SettledControlVerdict>;
type SettledReplay = RecordReplayVerdictInput & { readonly replayDigest: Sha256Digest };
type AdmittedReplay = Admitted<"replay-verdict", SettledReplay>;
type AdmittedReplayQuery = Admitted<"replay-query", ReplayVerdictQuery>;
type AdmittedTargetId = Admitted<"target-id", string>;

function admitControlVerdict(raw: unknown): AdmittedVerdict {
  const { data } = readRecord(raw, "verdict", [], reading("verdict"));
  const v = admit<RecordControlVerdictInput>(VERDICT_INPUT_SPEC, data, "verdict");
  if (v.gateScope === "project-domain" && v.verdictAuthority !== "track") {
    refuse(AUTH_SCOPE, "verdict.verdictAuthority", "be 'track' when gateScope is 'project-domain'");
  }
  if (v.gateScope === "metamodel-and-privacy" && v.verdictAuthority !== "engram") {
    refuse(AUTH_SCOPE, "verdict.verdictAuthority", "be 'engram' when gateScope is 'metamodel-and-privacy'");
  }
  let reviewStatus: TrackReviewStatus;
  let acceptedForProjection: boolean;
  if (v.verdictAuthority === "track") {
    if (v.templateRef === undefined) refuse(AUTH_SCOPE, "verdict.templateRef", "be stated for project-domain verdicts");
    if (v.metamodelVersion !== undefined) {
      refuse(AUTH_SCOPE, "verdict.metamodelVersion", "not be stated for project-domain verdicts");
    }
    const row = TRACK_VERDICT_REVIEW_STATUS_BIJECTION.find(
      (entry) => entry.verdict === v.verdict && entry.proposalDisposition === v.proposalDisposition,
    );
    if (row === undefined) refuse(INVALID_PAIR, "verdict", "match a valid Track (verdict, proposalDisposition) pair");
    reviewStatus = row.reviewStatus;
    acceptedForProjection = row.acceptedForProjection;
  } else {
    if (v.metamodelVersion !== "engram.metamodel/v1") {
      refuse(AUTH_SCOPE, "verdict.metamodelVersion", "be 'engram.metamodel/v1' for metamodel-and-privacy verdicts");
    }
    if (v.templateRef !== undefined) refuse(AUTH_SCOPE, "verdict.templateRef", "not be stated for engram verdicts");
    if (v.verdict === "allow" && v.proposalDisposition === "stays-proposed") {
      reviewStatus = "proposed";
      acceptedForProjection = false;
    } else if (v.verdict === "block" && v.proposalDisposition === "refused") {
      reviewStatus = "rejected";
      acceptedForProjection = false;
    } else {
      refuse(INVALID_PAIR, "verdict", "be ('allow','stays-proposed') or ('block','refused') for engram authority");
    }
  }
  return Object.freeze({
    ...v, reviewStatus, acceptedForProjection, verdictDigest: canonicalVerdictDigest(v),
  }) as AdmittedVerdict;
}

function admitReplayVerdict(raw: unknown): AdmittedReplay {
  const { data } = readRecord(raw, "replay", [], reading("replay"));
  const r = admit<RecordReplayVerdictInput>(REPLAY_INPUT_SPEC, data, "replay");
  if (r.verdict === "match") {
    if (r.acceptance !== "accepted") {
      refuse(INVALID_PAIR, "replay.acceptance", "be 'accepted' when replay.verdict is 'match'");
    }
    if (!r.templateConformant) {
      refuse(INVALID_PAIR, "replay.templateConformant", "be true when replay.verdict is 'match'");
    }
    if (r.mismatches.length > 0) {
      refuse(INVALID_PAIR, "replay.mismatches", "be empty when replay.verdict is 'match'");
    }
  } else {
    if (r.acceptance !== "refused") {
      refuse(INVALID_PAIR, "replay.acceptance", "be 'refused' when replay.verdict is 'mismatch'");
    }
    if (r.templateConformant && r.mismatches.length === 0) {
      refuse(INVALID_PAIR, "replay.mismatches", "state at least one mismatch or non-conformance on 'mismatch'");
    }
  }
  return Object.freeze({ ...r, replayDigest: canonicalVerdictDigest(r) }) as AdmittedReplay;
}

function admitReplayQuery(raw: unknown): AdmittedReplayQuery {
  const { data } = readRecord(raw, "query", [], reading("query"));
  return admit<ReplayVerdictQuery>(REPLAY_QUERY_SPEC, data, "query") as AdmittedReplayQuery;
}

function admitTargetId(raw: unknown): AdmittedTargetId {
  const val = readScalar(raw, "targetRecordId", reading("targetRecordId"));
  if (typeof val !== "string" || val.trim().length === 0) {
    refuse(SYNTAX, "targetRecordId", "be a non-empty string");
  }
  return val as AdmittedTargetId;
}

function admitLedgerOptions(raw: unknown): Entered<ClockPort, VerdictLedgerDiagnostic> {
  return enterLedger("options", () => {
    const { data, apart } = readRecord(raw, "options", ["clock"], reading("options"));
    admit(recSpec<Code>({}), data, "options");
    return capturePort(apart.get("clock"), ["now"], "options.clock", CLOCK_INVALID) as ClockPort;
  });
}

interface LedgerState {
  readonly byVerdictId: Map<string, RecordedControlVerdict>;
  readonly byTarget: Map<string, RecordedControlVerdict[]>;
  readonly byReplayKey: Map<string, RecordedReplayVerdict>;
}

const findLast = <T>(items: readonly T[], pred: (item: T) => boolean): T | undefined => {
  for (let i = items.length - 1; i >= 0; i -= 1) if (pred(items[i]!)) return items[i];
  return undefined;
};

function storeControlVerdict(
  state: LedgerState,
  verdict: AdmittedVerdict,
  now: Instant,
): Extract<RecordControlVerdictResult, { readonly ok: true }> {
  const sameId = state.byVerdictId.get(verdict.verdictId);
  if (sameId !== undefined) {
    if (sameId.verdictDigest === verdict.verdictDigest) {
      return Object.freeze({ ok: true, status: "idempotent", record: sameId });
    }
    refuse(DUP_CONFLICT, "verdict.verdictId", "not reuse an existing verdictId with different payload");
  }
  const history = state.byTarget.get(verdict.targetRecordId) ?? [];
  const recorded: RecordedControlVerdict = Object.freeze({ ...verdict, recordedAtIso: now.iso });
  state.byVerdictId.set(recorded.verdictId, recorded);
  state.byTarget.set(recorded.targetRecordId, [...history, recorded]);
  return Object.freeze({ ok: true, status: "recorded", record: recorded });
}

function resolveEffectiveStatus(
  state: LedgerState,
  targetRecordId: AdmittedTargetId,
): Extract<EffectiveTrackStatusResult, { readonly ok: true }> {
  const history = state.byTarget.get(targetRecordId) ?? [];
  const track = findLast(history, (entry) => entry.verdictAuthority === "track") ?? null;
  const engram = findLast(history, (entry) => entry.verdictAuthority === "engram") ?? null;
  const reviewStatus: TrackReviewStatus = track !== null ? track.reviewStatus : "proposed";
  const engramBlocked = engram?.verdict === "block";
  const acceptedForProjection = track !== null && track.acceptedForProjection && !engramBlocked;
  return Object.freeze({
    ok: true,
    targetRecordId,
    reviewStatus,
    engramBlocked,
    acceptedForProjection,
    authoritativeTrackVerdict: track,
    engramVerdict: engram,
    history: Object.freeze([...history]),
  });
}

const replayKey = (prBranchName: string, linkFingerprint: Sha256Digest): string =>
  `${prBranchName}\0${linkFingerprint}`;

function storeReplayVerdict(
  state: LedgerState,
  replay: AdmittedReplay,
  now: Instant,
): Extract<RecordReplayVerdictResult, { readonly ok: true }> {
  const key = replayKey(replay.prBranchName, replay.linkFingerprint);
  const existing = findImmutableRecord(state.byReplayKey.get(key), replay.replayDigest,
    (record) => record.replayDigest,
    () => refuse(IMMUTABLE, "replay.linkFingerprint", "not overwrite or repair a recorded Track replay verdict"));
  if (existing !== undefined) return Object.freeze({ ok: true, status: "idempotent", record: existing });
  const recorded: RecordedReplayVerdict = Object.freeze({ ...replay, recordedAtIso: now.iso });
  state.byReplayKey.set(key, recorded);
  return Object.freeze({ ok: true, status: "recorded", record: recorded });
}

function lookupReplayVerdict(state: LedgerState, query: AdmittedReplayQuery): RecordedReplayVerdict | null {
  return state.byReplayKey.get(replayKey(query.prBranchName, query.linkFingerprint)) ?? null;
}

function runLedgerEntry<T>(
  clockResult: Entered<ClockPort, VerdictLedgerDiagnostic>,
  root: string,
  fn: (clock: ClockPort) => T,
): T | { readonly ok: false; readonly diagnostics: readonly VerdictLedgerDiagnostic[] } {
  if (!clockResult.ok) return Object.freeze({ ok: false as const, diagnostics: clockResult.diagnostics });
  const res = enterLedger(root, () => fn(clockResult.value), "track");
  return res.ok ? res.value : Object.freeze({ ok: false, diagnostics: res.diagnostics });
}

/** Creates an isolated, immutable control-verdict and pre-merge replay ledger using the injected clock alone. */
export function createVerdictLedger(options: unknown): VerdictLedger {
  const clockResult = admitLedgerOptions(options);
  const state: LedgerState = { byVerdictId: new Map(), byTarget: new Map(), byReplayKey: new Map() };
  return Object.freeze({
    recordVerdict: (input: unknown): RecordControlVerdictResult =>
      runLedgerEntry(clockResult, "verdict", (c) => storeControlVerdict(state, admitControlVerdict(input), readNow(c))),
    getEffectiveTrackStatus: (targetRecordId: unknown): EffectiveTrackStatusResult =>
      runLedgerEntry(clockResult, "targetRecordId", () => resolveEffectiveStatus(state, admitTargetId(targetRecordId))),
    recordReplayVerdict: (input: unknown): RecordReplayVerdictResult =>
      runLedgerEntry(clockResult, "replay", (c) => storeReplayVerdict(state, admitReplayVerdict(input), readNow(c))),
    getReplayVerdict: (query: unknown): GetReplayVerdictResult =>
      runLedgerEntry(clockResult, "query", () =>
        Object.freeze({ ok: true as const, record: lookupReplayVerdict(state, admitReplayQuery(query)) }),
      ),
  });
}

/** Compile-time proof that no internal ledger function accepts an unbranded caller value. Never called. */
function brandsAreRequired(
  state: LedgerState,
  raw: {
    readonly verdict: SettledControlVerdict;
    readonly replay: SettledReplay;
    readonly query: ReplayVerdictQuery;
    readonly targetId: string;
    readonly data: PlainRecord;
    readonly clock: LineageRegistryClock;
    readonly instant: { readonly iso: string; readonly ms: number };
  },
  admitted: {
    readonly verdict: AdmittedVerdict;
    readonly replay: AdmittedReplay;
    readonly instant: Instant;
  },
): void {
  // @ts-expect-error unbranded control verdict cannot be stored
  storeControlVerdict(state, raw.verdict, admitted.instant);
  // @ts-expect-error unbranded instant cannot timestamp a control verdict
  storeControlVerdict(state, admitted.verdict, raw.instant);
  // @ts-expect-error unbranded target id cannot resolve effective Track status
  resolveEffectiveStatus(state, raw.targetId);
  // @ts-expect-error unbranded replay verdict cannot be stored
  storeReplayVerdict(state, raw.replay, admitted.instant);
  // @ts-expect-error unbranded instant cannot timestamp a replay verdict
  storeReplayVerdict(state, admitted.replay, raw.instant);
  // @ts-expect-error unbranded replay query cannot look up a replay verdict
  lookupReplayVerdict(state, raw.query);
  // @ts-expect-error unbranded clock cannot be read via readNow
  readNow(raw.clock);
  // @ts-expect-error unbranded plain record cannot enter admitData
  admitData(REPLAY_QUERY_SPEC, raw.data, "query", SYNTAX);
  // @ts-expect-error Instant brand cannot be forged from a plain object
  const forgedInstant: Instant = raw.instant;
  void forgedInstant;
}
