// EM-J3a (SPEC s5.2): completed verdicts become the three v1 evidence files.
// Primary verdicts split strictly by `isAudit` into the audit-free primary
// file and the separate diagnostic audit file; resolved tie verdicts form the
// companion file. Cache hits keep the originating bundle's `runRef`.
import type { CiteJudgeUnit } from "./judge-bundle.js";
import { failCite } from "./judge-bundle-write.js";
import { recordRunRef, type CacheLedgerEntry } from "./judge-cite-cache.js";
import type { OpenCacheStore } from "./judge-custody-cache.js";
import { judgeKeyOf } from "./judge-key.js";
import {
  addTagged, baseRecord, byJudgeKey, primaryFileOf, sameRecord, sortedJudgePair, tieFileOf,
  type CiteFiles, type TaggedRecord,
} from "./judge-cite-records.js";
import type { JudgeRunResult } from "./judge-run-input.js";
import type { JudgeTrio } from "./judge-trio.js";
import type { JudgeReasonCode, JudgeVerdictRecord } from "./judge-types.js";

type PrimarySeatName = "primaryA" | "primaryB";

function addPrimaryRecord(args: {
  readonly pool: Map<string, TaggedRecord>;
  readonly primaryBySlot: ReadonlyMap<string, CacheLedgerEntry>;
  readonly unit: CiteJudgeUnit;
  readonly trio: JudgeTrio;
  readonly seatName: PrimarySeatName;
  readonly acceptable: boolean;
  readonly reasonCode: JudgeReasonCode | undefined;
  readonly cacheStore: OpenCacheStore;
  readonly runRef: string;
}): void {
  const judge = args.trio[args.seatName].identity;
  const key = judgeKeyOf(args.unit.citation, judge);
  const ledger = args.primaryBySlot.get(`${key}|${args.seatName}`);
  if (ledger === undefined) {
    failCite("record_ledger_missing", `primary ledger has no entry for key ${key} seat ${args.seatName}`);
  }
  const runRef = recordRunRef({
    key,
    ledger,
    acceptable: args.acceptable,
    reasonCode: args.reasonCode,
    cacheStore: args.cacheStore,
    liveRunRef: args.runRef,
  });
  const record = baseRecord(args.unit, judge, runRef, args.acceptable, args.reasonCode);
  addTagged(args.pool, record, args.unit.isAudit);
}

function addTieRecord(args: {
  readonly pool: Map<string, JudgeVerdictRecord>;
  readonly tieByKey: ReadonlyMap<string, CacheLedgerEntry>;
  readonly unit: CiteJudgeUnit;
  readonly trio: JudgeTrio;
  readonly acceptable: boolean;
  readonly reasonCode: JudgeReasonCode | undefined;
  readonly cacheStore: OpenCacheStore;
  readonly runRef: string;
}): void {
  const judge = args.trio.tieBreaker.identity;
  const key = judgeKeyOf(args.unit.citation, judge);
  const ledger = args.tieByKey.get(key);
  if (ledger === undefined) {
    failCite("record_ledger_missing", `tie-break ledger has no entry for key ${key}`);
  }
  const runRef = recordRunRef({
    key,
    ledger,
    acceptable: args.acceptable,
    reasonCode: args.reasonCode,
    cacheStore: args.cacheStore,
    liveRunRef: args.runRef,
  });
  const record = baseRecord(args.unit, judge, runRef, args.acceptable, args.reasonCode);
  const seen = args.pool.get(key);
  if (seen === undefined) {
    args.pool.set(key, record);
    return;
  }
  if (!sameRecord(seen, record)) {
    failCite("record_conflict", `tie-break key ${key} carries conflicting verdict records`);
  }
}

/** Build and round-trip-validate the three v1 evidence files from one run. */
export function buildCiteFiles(args: {
  readonly units: readonly CiteJudgeUnit[];
  readonly trio: JudgeTrio;
  readonly result: JudgeRunResult;
  readonly runRef: string;
  readonly cacheStore: OpenCacheStore;
}): CiteFiles {
  const unitById = new Map(args.units.map((unit) => [unit.unitId, unit]));
  const primaryBySlot = new Map(
    args.result.keyLedger.primary.map((entry) => [`${entry.judgeKey}|${entry.seat}`, entry]),
  );
  const tieByKey = new Map(args.result.keyLedger.tieBreak.map((entry) => [entry.judgeKey, entry]));
  const primaryPool = new Map<string, TaggedRecord>();
  const tiePool = new Map<string, JudgeVerdictRecord>();
  for (const outcome of args.result.units) {
    const unit = unitById.get(outcome.unitId);
    if (unit === undefined) {
      failCite("record_unit_missing", `run outcome ${outcome.unitId} has no enumerated unit`);
    }
    if (outcome.isAudit !== unit.isAudit) {
      failCite("record_conflict", `run outcome ${outcome.unitId} audit tag differs from enumeration`);
    }
    if (outcome.primaryA !== null) {
      addPrimaryRecord({
        pool: primaryPool, primaryBySlot, unit, trio: args.trio, seatName: "primaryA",
        acceptable: outcome.primaryA, reasonCode: outcome.primaryAReasonCode,
        cacheStore: args.cacheStore, runRef: args.runRef,
      });
    }
    if (outcome.primaryB !== null) {
      addPrimaryRecord({
        pool: primaryPool, primaryBySlot, unit, trio: args.trio, seatName: "primaryB",
        acceptable: outcome.primaryB, reasonCode: outcome.primaryBReasonCode,
        cacheStore: args.cacheStore, runRef: args.runRef,
      });
    }
    if (outcome.tieBreaker !== null) {
      addTieRecord({
        pool: tiePool, tieByKey, unit, trio: args.trio,
        acceptable: outcome.tieBreaker, reasonCode: outcome.tieBreakerReasonCode,
        cacheStore: args.cacheStore, runRef: args.runRef,
      });
    }
  }
  const judges = sortedJudgePair(args.trio);
  const tagged = [...primaryPool.values()];
  const residual = tagged.filter((entry) => !entry.isAudit).map((entry) => entry.record).sort(byJudgeKey);
  const audit = tagged.filter((entry) => entry.isAudit).map((entry) => entry.record).sort(byJudgeKey);
  const primaryFile = primaryFileOf(judges, residual);
  let auditFile = null as ReturnType<typeof primaryFileOf> | null;
  if (args.result.auditJudgeUnitCount > 0) {
    auditFile = primaryFileOf(judges, audit);
  }
  const tieRecords = [...tiePool.values()].sort(byJudgeKey);
  const tieFile = tieFileOf(judges, args.trio.tieBreaker.identity, tieRecords);
  return { primaryFile, auditFile, tieFile };
}
