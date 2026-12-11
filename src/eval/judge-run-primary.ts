// L08a split (NOTE-D-L08 s1): the primary pass over pinned seat dispatch. Units run
// strictly in input order, seat A then seat B, each awaited before the next dispatch
// starts, so ledgers are unchanged when the execution port answers asynchronously.
import { judgeKeyOf } from "./judge-key.js";
import type { JudgeRunCoreInput, JudgeRunUnit } from "./judge-run-closed.js";
import { primaryOutcomeOf, type CacheLookup, type PrimaryOutcome } from "./judge-run-dispatch.js";
import type { Sha256Hex } from "./judge-types.js";

export interface PrimaryRow {
  readonly unit: JudgeRunUnit;
  readonly keyA: Sha256Hex;
  readonly keyB: Sha256Hex;
  readonly outA: PrimaryOutcome;
  readonly outB: PrimaryOutcome;
  readonly keyT: Sha256Hex | null;
}

/** The sequential primary pass: one unit at a time, both seats resolved before the next unit. */
export async function primaryRowsOf(input: JudgeRunCoreInput, lookup: CacheLookup | null): Promise<readonly PrimaryRow[]> {
  const { trio, port, units } = input;
  const live = (input.primaryDispatch ?? "live") === "live";
  const rows: PrimaryRow[] = [];
  for (const unit of units) {
    const keyA = judgeKeyOf(unit.citation, trio.primaryA.identity);
    const keyB = judgeKeyOf(unit.citation, trio.primaryB.identity);
    const outA = await primaryOutcomeOf(lookup, keyA, live, port, trio.primaryA, unit);
    const outB = await primaryOutcomeOf(lookup, keyB, live, port, trio.primaryB, unit);
    const split = outA.dispatch.kind === "verdict" && outB.dispatch.kind === "verdict" && outA.dispatch.acceptable !== outB.dispatch.acceptable;
    const keyT = split ? judgeKeyOf(unit.citation, trio.tieBreaker.identity) : null;
    rows.push({ unit, keyA, keyB, outA, outB, keyT });
  }
  return rows;
}
