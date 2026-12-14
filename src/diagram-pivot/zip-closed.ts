// Closed results at a public boundary: a value a port returns is checked, never forwarded.
import { codecKindOf } from "./codes.js";
import type { CodecDiagnosticCode, DiagnosticKind } from "./codes.js";
import type { CodecDiagnostic, Refused } from "./port.js";

function isDiagnostic(value: unknown): value is CodecDiagnostic {
  if (typeof value !== "object" || value === null) return false;
  const entry = value as { readonly kind?: unknown; readonly code?: unknown; readonly message?: unknown };
  if (typeof entry.kind !== "string" || typeof entry.code !== "string" || typeof entry.message !== "string") {
    return false;
  }
  try {
    return codecKindOf(entry.code as CodecDiagnosticCode) === (entry.kind as DiagnosticKind);
  } catch {
    return false;
  }
}

/** Each index must carry its own element: a sparse list leaves a slot unvalidated. */
function isDenseDiagnostics(list: readonly unknown[]): boolean {
  for (let index = 0; index < list.length; index += 1) {
    if (!Object.hasOwn(list, index) || !isDiagnostic(list[index])) return false;
  }
  return true;
}

/** A value is a closed refusal only when its diagnostics are listed and each kind matches. */
export function isRefused(value: unknown): value is Refused {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as { readonly status?: unknown; readonly diagnostics?: unknown };
  if (candidate.status !== "refused" || !Array.isArray(candidate.diagnostics)) return false;
  if (candidate.diagnostics.length === 0) return false;
  return isDenseDiagnostics(candidate.diagnostics);
}
