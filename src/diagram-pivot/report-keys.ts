import { APPROXIMATION_KINDS, FIT_CLASSES, PIVOT_CLASSES } from "./port.js";
import type { ApproximationKind, CodecDiagnostic } from "./port.js";
import { invalid, isRecord, unknownFields } from "./check-internal.js";

export interface ExpectedKey {
  readonly sectionId: string;
  readonly key: string;
}

export interface FoundKey extends ExpectedKey {
  readonly approximations?: readonly ApproximationKind[];
}

/** Encode the components independently, including embedded NULs. */
export function idOf(sectionId: string, key: string): string {
  return JSON.stringify([sectionId, key]);
}

const KEY_FIELDS = ["sectionId", "key"] as const;
const FOUND_FIELDS = [...KEY_FIELDS, "approximations"] as const;
const REMOTE_FIELDS = [...FOUND_FIELDS, "foreignId"] as const;
const OUTCOME_FIELDS = [...KEY_FIELDS, "outcome"] as const;
export const OCCURRENCE_OUTCOMES = ["done", "failed", "abandoned"] as const;

function nonEmpty(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function readApproximations(value: unknown, path: string, diagnostics: CodecDiagnostic[]): void {
  if (value === undefined) return;
  if (!Array.isArray(value)) {
    diagnostics.push(invalid(path, "approximations is an array of approximation names"));
    return;
  }
  for (const [index, name] of value.entries()) {
    if (!(APPROXIMATION_KINDS as readonly unknown[]).includes(name)) {
      diagnostics.push(invalid(`${path}[${index}]`, "unknown approximation name"));
    }
  }
}

function readKeys(
  list: unknown, path: string, fields: readonly string[], diagnostics: CodecDiagnostic[],
): void {
  if (!Array.isArray(list)) {
    diagnostics.push(invalid(path, `${path} is an array of keys`));
    return;
  }
  const seen = new Set<string>();
  for (const [index, candidate] of list.entries()) {
    const at = `${path}[${index}]`;
    if (!isRecord(candidate)) {
      diagnostics.push(invalid(at, "a key entry is an object"));
      continue;
    }
    unknownFields(candidate, fields, at, diagnostics);
    if (!nonEmpty(candidate.sectionId) || !nonEmpty(candidate.key)) {
      const field = nonEmpty(candidate.sectionId) ? "key" : "sectionId";
      diagnostics.push(invalid(`${at}.${field}`, `${field} is a non-empty string`));
      continue;
    }
    if (path === "found") {
      readApproximations(candidate.approximations, `${at}.approximations`, diagnostics);
      if (fields === REMOTE_FIELDS && !nonEmpty(candidate.foreignId)) {
        diagnostics.push(invalid(`${at}.foreignId`, "foreignId is a non-empty string"));
      }
      continue;
    }
    if (fields === OUTCOME_FIELDS && !(OCCURRENCE_OUTCOMES as readonly unknown[]).includes(candidate.outcome)) {
      diagnostics.push(invalid(`${at}.outcome`, "outcome must be done, failed or abandoned"));
    }
    const id = idOf(candidate.sectionId, candidate.key);
    if (seen.has(id)) diagnostics.push(invalid(`${at}.key`, `one entry per occurrence: ${candidate.key}`));
    seen.add(id);
  }
}

const REPORT_FIELDS = {
  file: ["expected", "found", "pivot", "fit", "strict"],
  plan: ["keys", "pivot", "fit"],
  remote: ["expected", "found", "pivot", "fit", "bindings", "outcomes"],
} as const;

export function reportDiagnostics(input: unknown, mode: keyof typeof REPORT_FIELDS): CodecDiagnostic[] {
  if (!isRecord(input)) return [invalid("report", "report input is an object")];
  const diagnostics: CodecDiagnostic[] = [];
  unknownFields(input, REPORT_FIELDS[mode], "", diagnostics);
  if (!(PIVOT_CLASSES as readonly unknown[]).includes(input.pivot)) {
    diagnostics.push(invalid("pivot", "unknown pivot class"));
  }
  if (input.fit !== undefined && !(FIT_CLASSES as readonly unknown[]).includes(input.fit)) {
    diagnostics.push(invalid("fit", "unknown fit class"));
  }
  if (mode === "file" && input.strict !== undefined && typeof input.strict !== "boolean") {
    diagnostics.push(invalid("strict", "strict is a boolean"));
  }
  const expected = mode === "plan" ? "keys" : "expected";
  readKeys(input[expected], expected, KEY_FIELDS, diagnostics);
  if (mode !== "plan") readKeys(input.found, "found", mode === "file" ? FOUND_FIELDS : REMOTE_FIELDS, diagnostics);
  if (mode === "remote") readKeys(input.outcomes, "outcomes", OUTCOME_FIELDS, diagnostics);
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
