// EM-J2b (SPEC s5.1, s5.4): the shared judge-run engine behind the legacy core and runJudge.
// Primary pass first, then planned tie-breaks (judge-run-plan.ts) over pinned seat dispatch
// (judge-run-dispatch.ts). Split by responsibility under the per-file ceiling ruling.
import { judgeKeyOf } from "./judge-key.js";
import type { UnresolvedLedgerEntry } from "./judge-manifest.js";
import type { PrimaryKeyLedgerEntry, TieBreakKeyLedgerEntry } from "./judge-manifest-ledger.js";
import {
  assertJudgeRunCoreInput,
  byString,
  type Dispatch,
  type JudgeRunCoreInput,
  type JudgeRunUnit,
} from "./judge-run-closed.js";
import { primaryOutcomeOf, reasonCodeOf, verdictOf, type CacheLookup, type PrimaryOutcome } from "./judge-run-dispatch.js";
import {
  primaryCacheEntry,
  primaryEntry,
  primaryLedgerOf,
  tieBreakLedgerOf,
  tieCacheEntry,
  tieEntry,
  type JudgeRunKeyLedger,
} from "./judge-run-ledger.js";
import { planTieBreaks, type TiePlan } from "./judge-run-plan.js";
import { draftOf, resolutionOf, unresolvedLedgerOf, type JudgeUnitOutcome, type UnresolvedDraft } from "./judge-run-unresolved.js";
import type { Sha256Hex } from "./judge-types.js";

export type { CacheLookup, CacheVerdict } from "./judge-run-dispatch.js";
export interface JudgeRunEngineOptions {
  readonly tieBreakEnabled: boolean;
  readonly kMax: number;
  readonly primaryCacheLookup: CacheLookup | null;
  readonly tieCacheLookup: CacheLookup | null;
}
export interface JudgeRunEngineResult {
  readonly judgeableUnitCount: number;
  readonly residualJudgeUnitCount: number;
  readonly auditJudgeUnitCount: number;
  readonly primaryCompletedUnits: number;
  readonly disagreementUnits: number;
  readonly primaryDisagreementRate: number | null;
  readonly uniqueTieBreakKeys: number;
  readonly attemptedLiveTieBreakCalls: number;
  readonly K_max: number;
  readonly cachedTieBreakHits: number;
  readonly uncalledDisagreements: number;
  readonly tieBreakCapStopped: boolean;
  readonly sourceManifestDigests: readonly Sha256Hex[];
  readonly units: readonly JudgeUnitOutcome[];
  readonly keyLedger: JudgeRunKeyLedger;
  readonly unresolvedLedger: Readonly<Record<string, UnresolvedLedgerEntry>>;
}
const LIVE_DISPOSITIONS: readonly string[] = ["live_resolved", "live_abstained", "live_failed"];
const UNCALLED_DISPOSITIONS: readonly string[] = ["unavailable", "budget_cap_stopped", "third_seat_disabled_partition"];

function primaryEntryFor(
  seat: "primaryA" | "primaryB",
  judgeKey: Sha256Hex,
  isAudit: boolean,
  outcome: PrimaryOutcome,
): PrimaryKeyLedgerEntry {
  if (outcome.sourceManifestDigest !== null) {
    return primaryCacheEntry(seat, judgeKey, isAudit, outcome.sourceManifestDigest);
  }
  return primaryEntry(seat, judgeKey, isAudit, outcome.dispatch);
}

function tieEntryFor(key: Sha256Hex, dispatch: Dispatch, source: Sha256Hex | undefined): TieBreakKeyLedgerEntry {
  if (source !== undefined) {
    return tieCacheEntry(key, source);
  }
  return tieEntry(key, dispatch);
}

/** The shared S3 engine: primary pass, planned tie-breaks, ledgers and budget telemetry. */
export function executeJudgeRun(input: JudgeRunCoreInput, opts: JudgeRunEngineOptions): JudgeRunEngineResult {
  assertJudgeRunCoreInput(input);
  const { partition, trio, port, units } = input;
  const sealed = partition === "eval-sealed";
  const live = (input.primaryDispatch ?? "live") === "live";
  const rows = units.map((unit) => {
    const keyA = judgeKeyOf(unit.citation, trio.primaryA.identity);
    const keyB = judgeKeyOf(unit.citation, trio.primaryB.identity);
    const outA = primaryOutcomeOf(opts.primaryCacheLookup, keyA, live, port, trio.primaryA, unit);
    const outB = primaryOutcomeOf(opts.primaryCacheLookup, keyB, live, port, trio.primaryB, unit);
    const split = outA.dispatch.kind === "verdict" && outB.dispatch.kind === "verdict" && outA.dispatch.acceptable !== outB.dispatch.acceptable;
    const keyT = split ? judgeKeyOf(unit.citation, trio.tieBreaker.identity) : null;
    return { unit, keyA, keyB, outA, outB, keyT };
  });
  const unitByKey = new Map<Sha256Hex, JudgeRunUnit>();
  for (const row of rows) {
    if (row.keyT !== null && !unitByKey.has(row.keyT)) {
      unitByKey.set(row.keyT, row.unit);
    }
  }
  const keyTs = [...unitByKey.keys()];
  const plan: TiePlan = sealed
    ? { byKey: new Map(), sourceByKey: new Map(), capStopped: false }
    : planTieBreaks(input, opts, keyTs, unitByKey);
  const outcomes = rows.map((row): JudgeUnitOutcome => {
    const tie = row.keyT === null ? null : plan.byKey.get(row.keyT) ?? null;
    const codeA = reasonCodeOf(row.outA.dispatch);
    const codeB = reasonCodeOf(row.outB.dispatch);
    const codeT = reasonCodeOf(tie);
    return {
      unitId: row.unit.unitId,
      isAudit: row.unit.isAudit,
      primaryA: verdictOf(row.outA.dispatch),
      primaryB: verdictOf(row.outB.dispatch),
      tieBreaker: tie === null ? null : verdictOf(tie),
      ...(codeA === undefined ? {} : { primaryAReasonCode: codeA }),
      ...(codeB === undefined ? {} : { primaryBReasonCode: codeB }),
      ...(codeT === undefined ? {} : { tieBreakerReasonCode: codeT }),
      resolution: resolutionOf(row.outA.dispatch, row.outB.dispatch, tie, sealed),
    };
  });
  const primaryLedger = primaryLedgerOf(rows.flatMap((row): PrimaryKeyLedgerEntry[] => [
    primaryEntryFor("primaryA", row.keyA, row.unit.isAudit, row.outA),
    primaryEntryFor("primaryB", row.keyB, row.unit.isAudit, row.outB),
  ]));
  const tieLedger = tieBreakLedgerOf([...plan.byKey].map(([judgeKey, call]) => tieEntryFor(judgeKey, call, plan.sourceByKey.get(judgeKey))));
  const drafts = outcomes.map(draftOf).filter((draft): draft is UnresolvedDraft => draft !== null);
  const completed = outcomes.filter((outcome) => outcome.primaryA !== null && outcome.primaryB !== null);
  const disagreements = completed.filter((outcome) => outcome.primaryA !== outcome.primaryB);
  const residual = outcomes.filter((outcome) => !outcome.isAudit).length;
  const sources = new Set<Sha256Hex>();
  for (const entry of primaryLedger) {
    if (entry.sourceManifestDigest !== undefined) {
      sources.add(entry.sourceManifestDigest);
    }
  }
  for (const entry of tieLedger) {
    if (entry.sourceManifestDigest !== undefined) {
      sources.add(entry.sourceManifestDigest);
    }
  }
  return {
    judgeableUnitCount: outcomes.length,
    residualJudgeUnitCount: residual,
    auditJudgeUnitCount: outcomes.length - residual,
    primaryCompletedUnits: completed.length,
    disagreementUnits: disagreements.length,
    primaryDisagreementRate: completed.length === 0 ? null : disagreements.length / completed.length,
    uniqueTieBreakKeys: tieLedger.length,
    attemptedLiveTieBreakCalls: tieLedger.filter((entry) => LIVE_DISPOSITIONS.includes(entry.disposition)).length,
    K_max: opts.kMax,
    cachedTieBreakHits: tieLedger.filter((entry) => entry.disposition === "cache_hit").length,
    uncalledDisagreements: tieLedger.filter((entry) => UNCALLED_DISPOSITIONS.includes(entry.disposition)).length,
    tieBreakCapStopped: plan.capStopped,
    sourceManifestDigests: Object.freeze([...sources].sort(byString)),
    units: outcomes,
    keyLedger: Object.freeze({ primary: primaryLedger, tieBreak: tieLedger }),
    unresolvedLedger: unresolvedLedgerOf(drafts),
  };
}
