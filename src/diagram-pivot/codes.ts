// Closed inventory of the engram diagram codec port (lot E1).
// Contract: engram.codec-port/0.1 (NOTE-diagram-pivot.r5.md §4, r4 §4).
// Owner rule 12/12: every contract id stays 0.x until stabilised; additive
// changes bump the minor. A whole-number version is never published.
// Code table: r3 §2 verbatim (kind and code closed), plus every code r4 §3,
// r5 §2.2, §2.6, §5.1, §5.2 and ERRATUM-r5.1 B3/M1 name, plus the two codes E1
// raises that no note names, plus the three loss codes E2 raises, each ratified
// refused by the conductor (RULINGS-conductor-pivot.md, E1 r1 and E2 port).
// `CODEC_DIAGNOSTICS` holds exactly those 41 codes plus the four typed-nesting
// codes of nesting-codes.ts (r1 §5), codec-pivot-downgrade-loss, and the
// twelve metadata codes of metadata-codes.ts (NOTE §6, erratum E5), 58 in all.
import { NESTING_CODES } from "./nesting-codes.js";
import { METADATA_REFUSED_CODES, METADATA_UNVERIFIED_CODES } from "./metadata-codes.js";
export { NESTING_CODES, NESTING_ELIGIBLE_TYPES, NESTING_PROFILE_ID, NESTING_RELATION_RULES, nestingRuleFor } from "./nesting-codes.js";
export type { NestingCode, NestingRelationRule } from "./nesting-codes.js";
export { METADATA_CODES, METADATA_REFUSED_CODES, METADATA_UNVERIFIED_CODES } from "./metadata-codes.js";
export type { MetadataCode, MetadataRefusedCode } from "./metadata-codes.js";
export const CODEC_PORT_CONTRACT = "engram.codec-port/0.1" as const;
export const CODEC_REQUEST_FORMAT = "engram.codec-request/0.1" as const;
export const CHANGE_LIST_FORMAT = "engram.diagram-change-list/0.2.0" as const;
/** The sealed payload of a `CodecState` (r3 §2 owning modules, r5 §4, M5).
 * Published as its own id: `CODEC_CONTRACTS` stays the three E1 ids. */
export const CODEC_STATE_FORMAT = "engram.codec-state/0.1" as const;

/** The contract ids this lot introduces, frozen. */
export const CODEC_CONTRACTS = Object.freeze({
  port: CODEC_PORT_CONTRACT,
  request: CODEC_REQUEST_FORMAT,
  changeList: CHANGE_LIST_FORMAT,
} as const);

/** Closed built-in codec ids (r5 §4.1); a host extension is not listed here. */
export const CODEC_IDS = Object.freeze([
  "carrier-json",
  "office-svg",
  "drawio",
  "pptx",
  "mural",
  "mural-import",
  "oef",
  "xmi",
] as const);
export type CodecId = (typeof CODEC_IDS)[number];

/** The four diagnostic kinds of r3 §2; a code has exactly one kind. */
export const CODEC_DIAGNOSTIC_KINDS = Object.freeze(["refused", "unverified", "changed", "blocked"] as const);
export type DiagnosticKind = (typeof CODEC_DIAGNOSTIC_KINDS)[number];

// r3 §2: the `refused` row of a request.
const REFUSED_REQUEST_CODES = [
  "codec-unknown",
  "codec-contract-unsupported",
  "codec-kind-mismatch",
  "codec-frame-unsupported",
  "codec-input-missing",
  "codec-input-invalid",
  "graph-codec-out-of-scope",
  "codec-strict",
  "codec-content-unfit",
  "codec-state-invalid",
  "codec-state-version",
] as const;

// r3 §2: the `refused` row of a read.
const REFUSED_READ_CODES = [
  "codec-read-too-large",
  "codec-read-too-deep",
  "codec-read-too-many",
  "codec-read-ratio",
  "codec-read-forbidden",
  "codec-read-malformed",
] as const;

// r4 §3 closure, r5 §2.2, §2.6, §5.1 and ERRATUM-r5.1 B3: refused.
const REFUSED_LATER_CODES = [
  "codec-projection-incomplete",
  "codec-occurrence-repeated",
  "codec-occurrence-unresolved",
  "codec-key-collision",
  "codec-run-reused",
  "codec-result-foreign",
] as const;

// E1 raises both and no note names them; the conductor ratified each as its own
// `refused` code, since a duplicate registration and a plan breaking a closed
// rule are failure classes a caller acts on differently from malformed input.
const REFUSED_RATIFIED_CODES = [
  "codec-duplicate",
  "codec-plan-invalid",
] as const;

// r4 §7.1 names three loss verdicts and no code; r3 §2 has no loss row at all.
// The conductor ratified one `refused` code each (E2 port): a missing, a
// repeated and a stray key are failure classes a caller acts on differently
// from an incomplete projection or unfit content, so none of them is folded in.
const REFUSED_LOSS_CODES = [
  "codec-loss-missing",
  "codec-loss-repeated",
  "codec-loss-stray",
] as const;

// IP2.1 ratifies one refused code for a downgrade that would lose formal
// nesting, zones, collapse or authored placement data.
const REFUSED_PIVOT_CODES = ["codec-pivot-downgrade-loss"] as const;

// r3 §2 plus r5 §2.4 and §2.6: an import that cannot tell instances apart.
const UNVERIFIED_CODES = [
  "codec-carrier-missing",
  "codec-carrier-mismatch",
  "codec-binding-missing",
  "codec-instance-indistinct",
  "codec-binding-conflict",
] as const;

const CHANGED_CODES = ["codec-carrier-conflict"] as const;

// r3 §2 plus r4 §5, §6 and r5 §5.2; ERRATUM-r5.1 M1 rule 6.
const BLOCKED_CODES = [
  "codec-result-unknown-op",
  "codec-adoption-ambiguous",
  "codec-remote-drift",
  "codec-result-conflict",
  "codec-outcome-unresolved",
  "codec-pull-loop",
  // r4 §6 names `needs-human` and the code, never a kind: a draft that stops
  // pending a human is `blocked` (REPORT-fixr1-E1 §B2, kind not stated).
  "codec-change-contradiction",
] as const;

type Entry<K extends DiagnosticKind, C extends string> = { readonly kind: K; readonly code: C };
type Entries<K extends DiagnosticKind, C extends readonly string[]> = {
  readonly [I in keyof C]: Entry<K, C[I] & string>;
};

/** One frozen entry per code, so `NORMATIVE` is a union keyed by code. */
function kinded<K extends DiagnosticKind, C extends readonly string[]>(kind: K, codes: C): Entries<K, C> {
  return codes.map((code) => Object.freeze({ kind, code })) as unknown as Entries<K, C>;
}

const NORMATIVE = [
  ...kinded("refused", REFUSED_REQUEST_CODES),
  ...kinded("refused", REFUSED_READ_CODES),
  ...kinded("refused", REFUSED_LATER_CODES),
  ...kinded("refused", REFUSED_RATIFIED_CODES),
  ...kinded("refused", REFUSED_LOSS_CODES),
  ...kinded("refused", REFUSED_PIVOT_CODES),
  ...kinded("refused", NESTING_CODES),
  ...kinded("refused", METADATA_REFUSED_CODES),
  ...kinded("unverified", UNVERIFIED_CODES),
  ...kinded("unverified", METADATA_UNVERIFIED_CODES),
  ...kinded("changed", CHANGED_CODES),
  ...kinded("blocked", BLOCKED_CODES),
] as const;

/** One code of the closed inventory with its single kind. */
export type CodecDiagnosticEntry = (typeof NORMATIVE)[number];

/** Closed code inventory: every ratified code, in table order, each frozen. */
export const CODEC_DIAGNOSTICS: readonly CodecDiagnosticEntry[] = Object.freeze([...NORMATIVE]);

export type CodecDiagnosticCode = CodecDiagnosticEntry["code"];
export type DiagnosticKindOf<C extends CodecDiagnosticCode> = Extract<CodecDiagnosticEntry, { readonly code: C }>["kind"];

// Derived from the same frozen entries: a published code cannot disagree with
// `codecKindOf`, because there is no second table.
const KIND_BY_CODE = new Map<CodecDiagnosticCode, DiagnosticKind>(
  NORMATIVE.map((entry) => [entry.code, entry.kind] as const),
);

/** The single kind of a closed code; an unlisted code is a programmer error. */
export function codecKindOf<C extends CodecDiagnosticCode>(code: C): DiagnosticKindOf<C> {
  const kind = KIND_BY_CODE.get(code);
  if (!kind) throw new Error(`unlisted codec diagnostic code: ${String(code)}`);
  return kind as DiagnosticKindOf<C>;
}
