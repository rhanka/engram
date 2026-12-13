import type { CodecDiagnostic } from "./port.js";

/** A body fault: the state's own closed code, at the faulting path. */
export function stateInvalid(path: string, message: string): CodecDiagnostic {
  return { kind: "refused", code: "codec-state-invalid", message, path };
}

export function nonEmpty(value: unknown, path: string, diagnostics: CodecDiagnostic[]): value is string {
  if (typeof value !== "string" || value.trim().length === 0) {
    diagnostics.push(stateInvalid(path, `${path} is a non-empty string`));
    return false;
  }
  return true;
}

/** A closed level of the body: a field its table does not name is refused. */
export function unknownFields(
  value: Record<string, unknown>,
  fields: readonly string[],
  base: string,
  diagnostics: CodecDiagnostic[],
): void {
  for (const field of Object.keys(value)) {
    if (!fields.includes(field)) diagnostics.push(stateInvalid(`${base}.${field}`, `unknown field: ${field}`));
  }
}
