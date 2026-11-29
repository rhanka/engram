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
