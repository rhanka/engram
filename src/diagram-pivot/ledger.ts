// engram.codec-port/0.1 — the binding ledger (r5 §2.6).
// One entry per foreign object or connector, sorted by foreign id; the key is
// recomputed from the tuple, never trusted. Live entries pair foreign ids and
// keys one to one, else `codec-binding-conflict` and `unverified`; a retired
// entry stays and is never rebound. The ledger is sealed in the codec's
// `CodecState` and repeated in the carrier of a `full` codec. Rank 0 only
// (owner decision 12/12): an entry at n > 0 is `codec-occurrence-repeated`.
import type { CodecDiagnostic, Diags, Refused } from "./port.js";
import { compareCodePoints, sortDiagnostics } from "./order.js";
import { invalid, isRecord, refuse } from "./check-internal.js";
import { verifyOccurrenceKey } from "./keys.js";

export interface LedgerEntry {
  readonly foreignId: string;
  readonly key: string;
  readonly viewId: string;
  readonly recordRef: string;
  readonly n: number;
  readonly retired: boolean;
}

export type LedgerCheck =
  | { readonly status: "ok"; readonly entries: readonly LedgerEntry[] }
  | { readonly status: "unverified"; readonly diagnostics: Diags }
  | Refused;

const FIELDS = Object.freeze(["foreignId", "key", "n", "recordRef", "retired", "viewId"] as const);

function nonEmpty(value: unknown, path: string, diagnostics: CodecDiagnostic[]): value is string {
  if (typeof value !== "string" || value.trim().length === 0) {
    diagnostics.push(invalid(path, `${path} is a non-empty string`));
    return false;
  }
  return true;
}

function readEntry(value: unknown, path: string, diagnostics: CodecDiagnostic[], allowRanks: boolean): LedgerEntry | undefined {
  if (!isRecord(value)) {
    diagnostics.push(invalid(path, "a ledger entry is an object"));
    return undefined;
  }
  for (const field of Object.keys(value)) {
    if (!FIELDS.includes(field as (typeof FIELDS)[number])) {
      diagnostics.push(invalid(`${path}.${field}`, `unknown field: ${field}`));
    }
  }
  const before = diagnostics.length;
  const foreignId = nonEmpty(value.foreignId, `${path}.foreignId`, diagnostics) ? value.foreignId : "";
  const viewId = nonEmpty(value.viewId, `${path}.viewId`, diagnostics) ? value.viewId : "";
  const recordRef = nonEmpty(value.recordRef, `${path}.recordRef`, diagnostics) ? value.recordRef : "";
  if (typeof value.key !== "string") diagnostics.push(invalid(`${path}.key`, "key is a k1 occurrence key"));
  if (typeof value.retired !== "boolean") diagnostics.push(invalid(`${path}.retired`, "retired is a boolean"));
  const n = value.n;
  if (!Number.isInteger(n) || (n as number) < 0) {
    diagnostics.push(invalid(`${path}.n`, "n is an integer from 0"));
  } else if ((n as number) > 0 && !allowRanks) {
    diagnostics.push({
      kind: "refused",
      code: "codec-occurrence-repeated",
      message: "a rank above 0 is designed, not built: n is 0 in engram.codec-port/0.1",
      path: `${path}.n`,
    });
  }
  if (diagnostics.length > before) return undefined;
  const verdict = verifyOccurrenceKey(value.key as string, { viewId, recordRef, n: n as number }, allowRanks);
  if (verdict.status === "refused") {
    for (const diagnostic of verdict.diagnostics) {
      diagnostics.push({ ...diagnostic, path: `${path}.${diagnostic.path ?? "key"}` });
    }
    return undefined;
  }
  return Object.freeze({
    foreignId,
    key: value.key as string,
    viewId,
    recordRef,
    n: n as number,
    retired: value.retired as boolean,
  });
}

/**
 * The structural read checks shape, order and key recomputation. The pairing
 * verdict below checks whether the entries can establish a binding.
 */
export function readLedger(
  value: unknown,
  path: string,
  allowRanks = false,
): { readonly status: "ok"; readonly entries: readonly LedgerEntry[] } | Refused {
  if (!Array.isArray(value)) return refuse([invalid(path, "the ledger is an array of entries")]);
  const diagnostics: CodecDiagnostic[] = [];
  const entries: LedgerEntry[] = [];
  value.forEach((candidate, index) => {
    const entry = readEntry(candidate, `${path}[${index}]`, diagnostics, allowRanks);
    if (!entry) return;
    const previous = entries[entries.length - 1];
    if (previous && compareCodePoints(previous.foreignId, entry.foreignId) > 0) {
      diagnostics.push(invalid(`${path}[${index}].foreignId`, "entries are ordered by foreignId"));
      return;
    }
    entries.push(entry);
  });
  return diagnostics.length === 0 ? { status: "ok", entries: Object.freeze(entries) } : refuse(diagnostics);
}

function conflict(message: string, key: string): CodecDiagnostic {
  return { kind: "unverified", code: "codec-binding-conflict", message, key };
}

function pairingDiagnostics(entries: readonly LedgerEntry[]): CodecDiagnostic[] {
  const diagnostics: CodecDiagnostic[] = [];
  const foreignIds = new Set<string>();
  const keys = new Map<string, LedgerEntry>();
  for (const entry of entries) {
    if (foreignIds.has(entry.foreignId)) {
      diagnostics.push(conflict(`foreign id appears more than once: ${entry.foreignId}`, entry.key));
    }
    foreignIds.add(entry.foreignId);
    const previous = keys.get(entry.key);
    if (!previous) {
      keys.set(entry.key, entry);
    } else if (previous.foreignId !== entry.foreignId) {
      const message = previous.retired || entry.retired ? "a retired key is never rebound" : "the live key is already bound";
      diagnostics.push(conflict(`${message}: ${entry.key}`, entry.key));
    }
  }
  return sortDiagnostics(diagnostics);
}

/** The ledger verdict: structural faults refuse; a pairing fault is `unverified`. */
export function checkLedger(value: unknown, path = "bindings", allowRanks = false): LedgerCheck {
  const read = readLedger(value, path, allowRanks);
  if (read.status !== "ok") return read;
  const diagnostics = pairingDiagnostics(read.entries);
  if (diagnostics.length > 0) return { status: "unverified", diagnostics };
  return { status: "ok", entries: read.entries };
}
