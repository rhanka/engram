// engram.codec-port/0.1 — the loss and drift verdicts (r3 §3 guarantee 4, r5 §7.1).
// A missing, repeated or stray key refuses the export: the bytes a read returns
// must hold every expected occurrence exactly once. The same counts, read on a
// remote run, are `codec-remote-drift` — a blocked diagnostic, not a refusal —
// and strict refuses any expected occurrence the codec approximated.
//
// The three verdicts have a `refused` code each, ratified by the conductor
// (RULINGS-conductor-pivot.md, E2 port): r3 §2 names no loss code and r4 §7.1
// names the verdicts, not their codes, so `codes.ts` gained one row each and
// `LOSS_CODES` is the single map from verdict to that code. No code is invented
// here.
import type { CodecDiagnostic } from "./port.js";
import type { CodecDiagnosticCode } from "./codes.js";
import { countsOf, idOf } from "./report-keys.js";
import type { ExpectedKey, FoundKey } from "./report-keys.js";

/** The one closed code each verdict is refused under: r4 §7.1 names the three
 * verdicts, and the ratified table names the code that carries each of them. */
export const LOSS_CODES = Object.freeze({
  missing: "codec-loss-missing",
  repeated: "codec-loss-repeated",
  stray: "codec-loss-stray",
} as const satisfies Record<string, CodecDiagnosticCode>);

export type LossVerdict = keyof typeof LOSS_CODES;

export interface LossFault {
  readonly verdict: LossVerdict;
  readonly sectionId: string;
  readonly key: string;
  readonly count: number;
}

/** The loss verdicts of one written read, in plan order then read order. */
export function lossVerdicts(expected: readonly ExpectedKey[], found: readonly FoundKey[]): LossFault[] {
  const counts = countsOf(found);
  const faults: LossFault[] = [];
  for (const entry of expected) {
    const count = counts.get(idOf(entry.sectionId, entry.key)) ?? 0;
    const verdict: LossVerdict | undefined = count === 0 ? "missing" : count > 1 ? "repeated" : undefined;
    if (verdict) faults.push(Object.freeze({ verdict, sectionId: entry.sectionId, key: entry.key, count }));
  }
  const planned = new Map(expected.map((entry) => [idOf(entry.sectionId, entry.key), true]));
  for (const entry of found) {
    if (planned.has(idOf(entry.sectionId, entry.key))) continue;
    faults.push(Object.freeze({ verdict: "stray", sectionId: entry.sectionId, key: entry.key, count: 1 }));
  }
  return faults;
}

function lossMessage(fault: LossFault): string {
  if (fault.verdict === "repeated") return `one key was written ${fault.count} times: ${fault.key}`;
  if (fault.verdict === "missing") return `expected key was not written: ${fault.key}`;
  return `no expected occurrence holds this key: ${fault.key}`;
}

/** One refusal per fault: the verdict, its key and its count, under the closed
 * code `LOSS_CODES` gives it — rebuilt from the literal so the pair holds. */
function lossDiagnostic(fault: LossFault): CodecDiagnostic {
  const message = `${fault.verdict}: ${lossMessage(fault)}`;
  const path = "found";
  if (fault.verdict === "missing") {
    return { kind: "refused", code: LOSS_CODES.missing, message, path, key: fault.key };
  }
  if (fault.verdict === "repeated") {
    return { kind: "refused", code: LOSS_CODES.repeated, message, path, key: fault.key };
  }
  return { kind: "refused", code: LOSS_CODES.stray, message, path, key: fault.key };
}

/** Refuses the export: one diagnostic per fault, naming its verdict. */
export function lossDiagnostics(expected: readonly ExpectedKey[], found: readonly FoundKey[]): CodecDiagnostic[] {
  return lossVerdicts(expected, found).map(lossDiagnostic);
}

export function driftDiagnostics(expected: readonly ExpectedKey[], found: readonly FoundKey[]): CodecDiagnostic[] {
  const counts = countsOf(found);
  const expectedIds = new Set(expected.map((entry) => idOf(entry.sectionId, entry.key)));
  const diagnostics: CodecDiagnostic[] = [];
  const reported = new Set<string>();
  for (const entry of found) {
    const id = idOf(entry.sectionId, entry.key);
    const stray = !expectedIds.has(id);
    const repeated = (counts.get(id) ?? 0) > 1;
    if ((!stray && !repeated) || reported.has(id)) continue;
    reported.add(id);
    diagnostics.push({
      kind: "blocked",
      code: "codec-remote-drift",
      message: stray ? `the read holds a stray key: ${entry.key}` : `the read holds a repeated key: ${entry.key}`,
      path: "found",
      key: entry.key,
    });
  }
  return diagnostics;
}

export function strictDiagnostics(expected: readonly ExpectedKey[], found: readonly FoundKey[]): CodecDiagnostic[] {
  const approximations = new Map(
    found.map((entry) => [idOf(entry.sectionId, entry.key), entry.approximations ?? []]),
  );
  const diagnostics: CodecDiagnostic[] = [];
  for (const entry of expected) {
    const names = approximations.get(idOf(entry.sectionId, entry.key)) ?? [];
    if (names.length === 0) continue;
    diagnostics.push({
      kind: "refused",
      code: "codec-strict",
      message: `strict refuses an approximated object: ${names.join(", ")}`,
      path: "expected",
      key: entry.key,
    });
  }
  return diagnostics;
}
