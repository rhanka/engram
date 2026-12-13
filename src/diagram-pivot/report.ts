// engram.codec-port/0.1 — the disposition ledger (r3 §3 guarantee 4, r4 §7.1).
// Expected keys come from the request alone; the codec's own `extract` re-reads
// the written bytes, and every expected key is found exactly once or the export
// refuses. A disposition is `planned` before a byte is written, `verified` when
// the bytes were found, `missing` when the operation failed or the read lacks it.
// A report never exceeds its codec's `pivot`; a remote run reports above `none`
// only when every key is verified and its read holds no stray or repeated key.
import type { CodecReport, Diags, Disposition, DispositionState, FitClass, PivotClass, Refused } from "./port.js";
import { PIVOT_CLASSES } from "./port.js";
import { compareCodePoints, sortDiagnostics } from "./order.js";
import { refuse } from "./check-internal.js";
import { idOf, reportDiagnostics } from "./report-keys.js";
import type { ExpectedKey, FoundKey } from "./report-keys.js";
import { driftDiagnostics, lossDiagnostics, strictDiagnostics } from "./report-loss.js";
import { verifiedRemoteKeys } from "./report-remote.js";
import type { RemoteEvidence } from "./report-remote.js";

export type { ExpectedKey, FoundKey } from "./report-keys.js";
export type { OccurrenceOutcome, RemoteFoundKey } from "./report-remote.js";
/** The report's verdict vocabulary: what a loss is called, and the ratified
 * `refused` code that names it. */
export { LOSS_CODES, lossVerdicts } from "./report-loss.js";
export type { LossFault, LossVerdict } from "./report-loss.js";

export type ReportResult = { readonly status: "ok"; readonly report: CodecReport } | Refused;
export type VerifyReport =
  | { readonly status: "ok"; readonly report: CodecReport; readonly diagnostics: Diags }
  | Refused;

export interface VerifiedReportInput {
  readonly expected: readonly ExpectedKey[];
  readonly found: readonly FoundKey[];
  /** The descriptor's ceiling: a report never exceeds it. */
  readonly pivot: PivotClass;
  readonly fit?: FitClass;
  readonly strict?: boolean;
}

export interface MissingReportInput extends RemoteEvidence {
  readonly expected: readonly ExpectedKey[];
  readonly pivot: PivotClass;
  readonly fit?: FitClass;
}

export interface PlannedReportInput {
  readonly keys: readonly ExpectedKey[];
  readonly pivot: PivotClass;
  readonly fit?: FitClass;
}

/** Ascending, from the published descending table: no second pivot vocabulary. */
const PIVOTS: readonly PivotClass[] = Object.freeze([...PIVOT_CLASSES].reverse());

/** The lesser of the proved class and the codec's ceiling. */
export function clampPivot(proved: PivotClass, ceiling: PivotClass): PivotClass {
  return PIVOTS.indexOf(proved) <= PIVOTS.indexOf(ceiling) ? proved : ceiling;
}

function dispositionsOf(
  expected: readonly ExpectedKey[],
  found: readonly FoundKey[],
  state: DispositionState,
  verified?: ReadonlySet<string>,
): Disposition[] {
  const approximations = new Map<string, FoundKey["approximations"]>();
  for (const entry of found) {
    const id = idOf(entry.sectionId, entry.key);
    // Repeated observations cannot attest to which approximations were used.
    approximations.set(id, approximations.has(id) ? undefined : entry.approximations);
  }
  return [...expected]
    .sort((left, right) => compareCodePoints(left.sectionId, right.sectionId) || compareCodePoints(left.key, right.key))
    .map((entry) => {
      const id = idOf(entry.sectionId, entry.key);
      return Object.freeze({
        sectionId: entry.sectionId,
        key: entry.key,
        approximations: Object.freeze([...(approximations.get(id) ?? [])]),
        state: verified?.has(id) ? "verified" : state,
      });
    });
}

function fitOf(fit: FitClass | undefined): FitClass {
  return fit ?? "not-applicable";
}

/** The export gate: every expected key is verified, or the export refuses. */
export function verifiedReport(input: VerifiedReportInput): ReportResult {
  const diagnostics = reportDiagnostics(input, "file");
  if (diagnostics.length > 0) return refuse(diagnostics);
  const loss = lossDiagnostics(input.expected, input.found);
  if (loss.length > 0) return refuse(loss);
  const strict = input.strict === true ? strictDiagnostics(input.expected, input.found) : [];
  if (strict.length > 0) return refuse(strict);
  return {
    status: "ok",
    report: {
      formalPivot: input.pivot,
      fit: fitOf(input.fit),
      dispositions: dispositionsOf(input.expected, input.found, "verified"),
    },
  };
}

/** The plan's ledger: one create or update per key, nothing higher than planned. */
export function plannedReport(input: PlannedReportInput): ReportResult {
  const diagnostics = reportDiagnostics(input, "plan");
  if (diagnostics.length > 0) return refuse(diagnostics);
  return {
    status: "ok",
    report: {
      formalPivot: "none",
      fit: fitOf(input.fit),
      dispositions: dispositionsOf(input.keys, [], "planned"),
    },
  };
}

/** A verify read needs a unique, live binding and a completed operation. */
export function missingReport(input: MissingReportInput): VerifyReport {
  const diagnostics = reportDiagnostics(input, "remote");
  if (diagnostics.length > 0) return refuse(diagnostics);
  const evidence = verifiedRemoteKeys(input, input.expected);
  if (evidence.status !== "ok") return evidence;
  const drift = sortDiagnostics([...driftDiagnostics(input.expected, input.found), ...evidence.diagnostics]);
  const verified = dispositionsOf(input.expected, input.found, "missing", evidence.verified);
  const everyKeyVerified = verified.every((entry) => entry.state === "verified");
  return {
    status: "ok",
    report: {
      formalPivot: everyKeyVerified && drift.length === 0 ? input.pivot : "none",
      fit: fitOf(input.fit),
      dispositions: verified,
    },
    diagnostics: drift,
  };
}
