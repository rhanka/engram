// engram.codec-port/0.1 — the expected and found key shapes (r4 §7.1).
// A key is one expected occurrence `(sectionId, key)`; the codec's own `extract`
// reports the keys it found, with the approximations it used. Both lists are
// walked by code point: the found list may hold a duplicate (it is a read), the
// expected list may not (it is a plan).
import type { ApproximationKind, CodecDiagnostic } from "./port.js";
import { invalid, isRecord } from "./check-internal.js";

export interface ExpectedKey {
  readonly sectionId: string;
  readonly key: string;
}

export interface FoundKey extends ExpectedKey {
  readonly approximations?: readonly ApproximationKind[];
}

/** The `\0` join: one id per occurrence, unambiguous for any two strings. */
export function idOf(sectionId: string, key: string): string {
  return `${sectionId}\u0000${key}`;
}

/** Shape faults of a key list; `unique` is the plan's one-entry-per-occurrence. */
export function shapeDiagnostics(list: readonly unknown[], path: string, unique = true): CodecDiagnostic[] {
  const diagnostics: CodecDiagnostic[] = [];
  if (!Array.isArray(list)) return [invalid(path, `${path} is an array of keys`)];
  const seen = new Set<string>();
  list.forEach((candidate, index) => {
    const at = `${path}[${index}]`;
    if (!isRecord(candidate)) {
      diagnostics.push(invalid(at, "a key entry is an object"));
      return;
    }
    const sectionId = candidate.sectionId;
    const key = candidate.key;
    if (typeof sectionId !== "string" || sectionId.trim().length === 0) {
      diagnostics.push(invalid(`${at}.sectionId`, "sectionId is a non-empty string"));
      return;
    }
    if (typeof key !== "string" || key.trim().length === 0) {
      diagnostics.push(invalid(`${at}.key`, "key is a non-empty string"));
      return;
    }
    const id = idOf(sectionId, key);
    if (unique && seen.has(id)) {
      diagnostics.push(invalid(`${at}.key`, `one entry per occurrence: ${key}`));
      return;
    }
    seen.add(id);
  });
  return diagnostics;
}

/** How many times the found list holds each occurrence. */
export function countsOf(found: readonly FoundKey[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const entry of found) {
    const id = idOf(entry.sectionId, entry.key);
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return counts;
}
