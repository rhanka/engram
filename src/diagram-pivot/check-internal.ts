// Shared diagnostics of the port checks (internal: not re-exported by the
// entry). Every diagnostic is sorted once, so a repeat call is byte-equal.
import type { CodecDiagnostic, Refused } from "./port.js";
import { sortDiagnostics } from "./order.js";

export function refuse(diagnostics: readonly CodecDiagnostic[]): Refused {
  return { status: "refused", diagnostics: sortDiagnostics(diagnostics) };
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Freezes a detached JSON tree from its leaves up. */
export function deepFreeze<T>(value: T): T {
  if (typeof value !== "object" || value === null) return value;
  for (const nested of Object.values(value)) deepFreeze(nested);
  return Object.freeze(value);
}

export function join(base: string, key: string): string {
  return base === "" ? key : `${base}.${key}`;
}

export function invalid(path: string, message: string): CodecDiagnostic {
  return { kind: "refused", code: "codec-input-invalid", message, path };
}

export function missing(path: string, message: string): CodecDiagnostic {
  return { kind: "refused", code: "codec-input-missing", message, path };
}

export function planInvalid(path: string, message: string): CodecDiagnostic {
  return { kind: "refused", code: "codec-plan-invalid", message, path };
}

/** A closed level: a field its table does not name is refused by name. */
export function unknownFields(
  value: Record<string, unknown>,
  fields: readonly string[],
  base: string,
  diagnostics: CodecDiagnostic[],
): void {
  for (const key of Object.keys(value)) {
    if (!fields.includes(key)) diagnostics.push(invalid(join(base, key), `unknown field: ${key}`));
  }
}
