// engram.diagram-pivot/0.1.0 — the closed reading rules of a projection (P2).
// Field checks the pivot contract states (P1) plus the closure rule of r4 §3:
// a record is addressed by its key, so a view ref resolves in the semantic block.
import type { CodecDiagnostic } from "./port.js";
import { invalid, isRecord, join } from "./check-internal.js";
import { compareCodePoints } from "./order.js";
import type { TraceLog } from "./project-trace.js";
import type { TraceSegment } from "./project-leaves.js";

/** A map's keys, by Unicode code point, so a repeat run is byte-equal (r5 §5.1). */
export function sortedKeys(value: Readonly<Record<string, unknown>>): string[] {
  return Object.keys(value).sort(compareCodePoints);
}

export function nonBlankField(value: unknown, path: string, diagnostics: CodecDiagnostic[]): value is string {
  if (typeof value !== "string" || value.trim().length === 0) {
    diagnostics.push(invalid(path, `${path} is a non-blank string`));
    return false;
  }
  return true;
}

export function stringField(value: unknown, path: string, diagnostics: CodecDiagnostic[]): value is string {
  if (typeof value !== "string") {
    diagnostics.push(invalid(path, `${path} is a string`));
    return false;
  }
  return true;
}

/** r4 §3 closure: a record's id is the key its occurrences address. */
export function checkKey(
  key: string,
  record: Record<string, unknown>,
  path: string,
  diagnostics: CodecDiagnostic[],
): boolean {
  const idPath = join(path, "id");
  if (!nonBlankField(key, idPath, diagnostics)) return false;
  if (record.id === key) return true;
  diagnostics.push({
    kind: "refused",
    code: "codec-projection-incomplete",
    message: "a record is addressed by its key, so id and key must be equal",
    path: idPath,
  });
  return false;
}

export function resolvedRef(
  value: unknown,
  records: Readonly<Record<string, unknown>>,
  path: string,
  diagnostics: CodecDiagnostic[],
): value is string {
  if (!nonBlankField(value, path, diagnostics)) return false;
  if (Object.hasOwn(records, value) && isRecord(records[value])) return true;
  diagnostics.push({
    kind: "refused",
    code: "codec-occurrence-unresolved",
    message: `no record resolves reference ${value}`,
    path,
  });
  return false;
}

/** The value of a `text` attribute, the only kind a label is read from. */
export function textOf(attributes: Readonly<Record<string, unknown>>, key: string): string | undefined {
  const value = attributes[key];
  const raw = isRecord(value) && value.kind === "text" ? value.value : undefined;
  return typeof raw === "string" ? raw : undefined;
}

/** The label attributes of a record, in the closed order the profiles engram writes. */
export const LABEL_ATTRIBUTES = Object.freeze(["name", "label"] as const);

export function labelOf(
  attributes: Readonly<Record<string, unknown>>,
): { readonly value: string; readonly key: string } | undefined {
  for (const key of LABEL_ATTRIBUTES) {
    const value = textOf(attributes, key);
    if (value !== undefined) return { value, key };
  }
  return undefined;
}

/** An attribute map, copied leaf by leaf; absent stays absent, never invented. */
export function attributesOf(
  record: Record<string, unknown>,
  at: readonly TraceSegment[],
  from: readonly TraceSegment[],
  path: string,
  log: TraceLog,
  diagnostics: CodecDiagnostic[],
): Readonly<Record<string, unknown>> {
  const raw = record.attributes;
  if (isRecord(raw)) return log.deepCopy(at, from, raw) as Readonly<Record<string, unknown>>;
  if (raw !== undefined) diagnostics.push(invalid(path, `${path} is an object`));
  return log.absent(at, from, {}) as Readonly<Record<string, unknown>>;
}
