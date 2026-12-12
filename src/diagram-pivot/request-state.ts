// request-state — the request's optional prior state (r5 §4, §2.6).
// Shape and digest form only: opening the seal, checking the digest against the
// payload and refusing another codec's state is E2's `state`.
import type { CodecDiagnostic } from "./port.js";
import { STATE_FIELDS } from "./request-schema.js";
import { invalid, isRecord, missing, unknownFields } from "./check-internal.js";

const DIGEST_FORM = /^[0-9a-f]{64}$/;

export function readState(value: unknown, diagnostics: CodecDiagnostic[]): void {
  if (!isRecord(value)) {
    diagnostics.push(invalid("state", "a prior state is an object"));
    return;
  }
  unknownFields(value, STATE_FIELDS, "state", diagnostics);
  for (const field of STATE_FIELDS) {
    if (!Object.hasOwn(value, field) || value[field] === undefined) {
      diagnostics.push(missing(`state.${field}`, `state.${field} is required`));
    }
  }
  for (const field of ["codec", "version"] as const) {
    if (value[field] === undefined) continue;
    if (typeof value[field] !== "string" || (value[field] as string).length === 0) {
      diagnostics.push(invalid(`state.${field}`, `state.${field} is a non-empty string`));
    }
  }
  if (value.payload !== undefined && typeof value.payload !== "string") {
    diagnostics.push(invalid("state.payload", "state.payload is a string"));
  }
  if (value.digest !== undefined && (typeof value.digest !== "string" || !DIGEST_FORM.test(value.digest))) {
    diagnostics.push(invalid("state.digest", "state.digest is 64 lower-case hex characters"));
  }
}
