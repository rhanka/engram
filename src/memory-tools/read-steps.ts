/**
 * SJ-5b: the search step runner. A step is a terminal result, a deferred
 * synchronous continuation, or a deferred port with both continuations. Only
 * the runner starts ports. A step past the precedence gates carries `stop`,
 * checked before the step starts and, for a port, again after it settles and
 * before either continuation; the runner always waits for settlement. A
 * throwing continuation goes through the step's rejection mapping; a throwing
 * rejection mapping (a protocol refusal) leaves the runner.
 */
import type { PublicMemoryErrorCode } from '../mcp/memory/contracts.js';
import { isValidInstant } from '../mcp/memory/schemas.js';

export type Stop<R> = () => R | undefined;
export type Step<R> =
  | { readonly done: R; readonly stop?: Stop<R> }
  | { readonly then: () => Step<R>; readonly fail?: (error: unknown) => Step<R>; readonly stop?: Stop<R> }
  | { readonly port: () => Promise<unknown>; readonly ok: (value: any) => Step<R>; readonly fail: (error: unknown) => Step<R>; readonly stop?: Stop<R> };

export async function runSteps<R>(first: Step<R>): Promise<R> {
  for (let step = first; ;) {
    const halted = step.stop?.();
    if (halted !== undefined) return halted;
    if ('done' in step) return step.done;
    const current = step;
    if ('then' in current) {
      try { step = current.then(); } catch (error) { if (!current.fail) throw error; step = current.fail(error); }
      continue;
    }
    let settled: unknown, failed = false;
    try { settled = await current.port(); } catch (error) { settled = error; failed = true; }
    const stopped = current.stop?.();
    if (stopped !== undefined) return stopped;
    try { step = failed ? current.fail(settled) : current.ok(settled); } catch (error) { if (failed) throw error; step = current.fail(error); }
  }
}

/** Abort, then an invalid or throwing clock, then `now >= deadline` (`''` or an unparseable deadline: none here). Abort is re-read after the clock. */
export function stopCode(signal: AbortSignal | undefined, now: () => string, deadline: string): PublicMemoryErrorCode | undefined {
  if (signal?.aborted) return 'CANCELLED';
  let instant: string | undefined;
  try { instant = now(); } catch { /* reported below, after abort */ }
  if (signal?.aborted) return 'CANCELLED';
  if (instant === undefined || !isValidInstant(instant)) return 'STORE_UNAVAILABLE';
  return isValidInstant(deadline) && Date.parse(instant) >= Date.parse(deadline) ? 'DEADLINE_EXCEEDED' : undefined;
}
