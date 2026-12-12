// Shared diagnostics of the port checks (internal: not re-exported by the
// entry). Every diagnostic is sorted once, so a repeat call is byte-equal.
import type { CodecDiagnostic, Refused } from "./port.js";
import { sortDiagnostics } from "./order.js";

export function refuse(diagnostics: readonly CodecDiagnostic[]): Refused {
  return { status: "refused", diagnostics: sortDiagnostics(diagnostics) };
}

export function invalid(path: string, message: string): CodecDiagnostic {
  return { kind: "refused", code: "codec-input-invalid", message, path };
}

export function planInvalid(path: string, message: string): CodecDiagnostic {
  return { kind: "refused", code: "codec-plan-invalid", message, path };
}
