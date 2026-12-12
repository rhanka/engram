// Closed inventory of the engram diagram codec port (lot E1).
// Contract: engram.codec-port/0.1 (NOTE-diagram-pivot.r5.md §4, r4 §4).
// Owner rule 12/12: every contract id stays 0.x until stabilised; additive
// changes bump the minor. A whole-number version is never published.
// Code table: r3 §2 verbatim, plus the r4/r5/erratum names each lot raises.

export const CODEC_PORT_CONTRACT = "engram.codec-port/0.1" as const;
export const CODEC_REQUEST_FORMAT = "engram.codec-request/0.1" as const;
export const CHANGE_LIST_FORMAT = "engram.diagram-change-list/0.1" as const;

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

const REFUSED_CODES = [
  "codec-unknown",
  "codec-duplicate",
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
  "codec-occurrence-repeated",
  "codec-occurrence-unresolved",
  "codec-key-collision",
  "codec-run-reused",
  "codec-result-foreign",
  "codec-plan-invalid",
  "codec-read-too-large",
  "codec-read-too-deep",
  "codec-read-too-many",
  "codec-read-ratio",
  "codec-read-forbidden",
  "codec-read-malformed",
] as const;

const UNVERIFIED_CODES = [
  "codec-carrier-missing",
  "codec-carrier-mismatch",
  "codec-binding-missing",
  "codec-binding-conflict",
  "codec-instance-indistinct",
] as const;

const CHANGED_CODES = ["codec-carrier-conflict"] as const;

const BLOCKED_CODES = [
  "codec-result-unknown-op",
  "codec-result-conflict",
  "codec-adoption-ambiguous",
  "codec-remote-drift",
  "codec-outcome-unresolved",
  "codec-pull-loop",
] as const;

function kinded<K extends DiagnosticKind, C extends string>(
  kind: K,
  codes: readonly C[],
): readonly { readonly kind: K; readonly code: C }[] {
  return codes.map((code) => ({ kind, code }));
}

/** Closed code inventory: one entry per code, each with its single kind. */
export const CODEC_DIAGNOSTICS = Object.freeze([
  ...kinded("refused", REFUSED_CODES),
  ...kinded("unverified", UNVERIFIED_CODES),
  ...kinded("changed", CHANGED_CODES),
  ...kinded("blocked", BLOCKED_CODES),
]);
export type CodecDiagnosticCode = (typeof CODEC_DIAGNOSTICS)[number]["code"];

const KIND_BY_CODE = new Map<string, DiagnosticKind>(
  CODEC_DIAGNOSTICS.map((entry) => [entry.code, entry.kind]),
);

/** The single kind of a closed code; an unlisted code is a programmer error. */
export function codecKindOf(code: CodecDiagnosticCode): DiagnosticKind {
  const kind = KIND_BY_CODE.get(code);
  if (!kind) throw new Error(`unlisted codec diagnostic code: ${code}`);
  return kind;
}
