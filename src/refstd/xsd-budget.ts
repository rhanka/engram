// Expansion budget of lot N5b: a cycle is ended by the stack, but an acyclic
// chain of references, a fan-out inside one group, or a flood of emitted
// records is ended only by a shared count. Every refusal carries a code, so a
// caller never sees a stack overflow or an out-of-memory abort.
import { xsdFail, type XsdFailure } from "./xsd-result.js";

export interface Budget {
  work: number;
}

export const MAX_DEPTH = 64;
export const MAX_WORK = 20_000;
export const MAX_RECORDS = 20_000;

export function beginBudget(): Budget {
  return { work: 0 };
}

/** One node of the expansion, charged against the reference depth and the total. */
export function spend(budget: Budget, stack: readonly string[], at: string): XsdFailure | null {
  if (stack.length > MAX_DEPTH) return xsdFail("refstd-xsd-too-deep", `expansion deeper than ${MAX_DEPTH}`, at);
  budget.work += 1;
  if (budget.work > MAX_WORK) return xsdFail("refstd-xsd-budget", `expansion over ${MAX_WORK} nodes`, at);
  return null;
}

/** One emitted record, charged against the record ceiling. */
export function spendRecord(emitted: number, at: string): XsdFailure | null {
  if (emitted <= MAX_RECORDS) return null;
  return xsdFail("refstd-xsd-budget", `record set over ${MAX_RECORDS} records`, at);
}
