// EM-J2a (SPEC §5.1, §5.4): the canonical key ledgers — one primary entry per `(judgeKey, seat)`, one
// third-judge entry per unique key, both ascending and frozen — plus the dispatch classification each
// entry records. Internal to `judge-run.ts` and egress-free: it only classifies values already returned.
import type {
  PrimaryDisposition,
  PrimaryKeyLedgerEntry,
  TieBreakDisposition,
  TieBreakKeyLedgerEntry,
} from "./judge-manifest-ledger.js";
import { byString, fail, type Dispatch } from "./judge-run-closed.js";
import type { Sha256Hex } from "./judge-types.js";

export interface JudgeRunKeyLedger {
  readonly primary: readonly PrimaryKeyLedgerEntry[];
  readonly tieBreak: readonly TieBreakKeyLedgerEntry[];
}

/** The one place a dispatch becomes a recorded disposition, for the primary and the third-judge keys. */
export function dispositionsOf(dispatch: Dispatch): { readonly primary: PrimaryDisposition; readonly tieBreak: TieBreakDisposition } {
  if (dispatch.kind === "verdict") return { primary: "live_resolved", tieBreak: "live_resolved" };
  if (dispatch.kind === "abstained") return { primary: "abstained", tieBreak: "live_abstained" };
  if (dispatch.kind === "failed") return { primary: "failed", tieBreak: "live_failed" };
  if (dispatch.kind === "unavailable") return { primary: "unavailable", tieBreak: "unavailable" };
  return { primary: "missing_record", tieBreak: "unavailable" };
}

export function primaryEntry(seat: "primaryA" | "primaryB", judgeKey: Sha256Hex, isAudit: boolean, call: Dispatch): PrimaryKeyLedgerEntry {
  const base = { seat, judgeKey, isAudit, disposition: dispositionsOf(call).primary };
  const entry = call.kind === "failed" ? { ...base, subCause: call.subCause } : base;
  return Object.freeze(entry);
}

export function tieEntry(judgeKey: Sha256Hex, call: Dispatch): TieBreakKeyLedgerEntry {
  const base = { judgeKey, disposition: dispositionsOf(call).tieBreak };
  const entry = call.kind === "failed" ? { ...base, subCause: call.subCause } : base;
  return Object.freeze(entry);
}

function assertSameDisposition(seen: PrimaryKeyLedgerEntry, next: PrimaryKeyLedgerEntry): void {
  const same = seen.disposition === next.disposition && seen.isAudit === next.isAudit && seen.subCause === next.subCause;
  if (!same) fail("one primary judge key carries conflicting dispositions");
}

/** M2: one entry per `(judgeKey, seat)`, ascending, with one consistent disposition per key. */
export function primaryLedgerOf(entries: readonly PrimaryKeyLedgerEntry[]): readonly PrimaryKeyLedgerEntry[] {
  const unique = new Map<string, PrimaryKeyLedgerEntry>();
  for (const entry of entries) {
    const id = `${entry.judgeKey}|${entry.seat}`;
    const seen = unique.get(id);
    if (seen === undefined) unique.set(id, entry);
    else assertSameDisposition(seen, entry);
  }
  const sorted = [...unique.values()].sort((x, y) => byString(x.judgeKey, y.judgeKey) || byString(x.seat, y.seat));
  return Object.freeze(sorted);
}

/** §5.4 `U_tb`: one entry per unique third-judge key, ascending, no key dispatched twice. */
export function tieBreakLedgerOf(entries: readonly TieBreakKeyLedgerEntry[]): readonly TieBreakKeyLedgerEntry[] {
  const unique = new Map<string, TieBreakKeyLedgerEntry>();
  for (const entry of entries) {
    if (unique.has(entry.judgeKey)) fail("one third-judge key carries two dispositions");
    unique.set(entry.judgeKey, entry);
  }
  const sorted = [...unique.values()].sort((x, y) => byString(x.judgeKey, y.judgeKey));
  return Object.freeze(sorted);
}
