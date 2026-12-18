export const REFUSAL_CODES = Object.freeze([
  "invalid_input", "unsupported_version", "integrity_failure", "unavailable_data", "stale_snapshot",
  "permission_loss", "cancellation", "deadline", "closed_session",
] as const);
export type RefusalCode = typeof REFUSAL_CODES[number];
export class LinkedRefusal extends Error {
  readonly code: RefusalCode;
  constructor(code: RefusalCode) { super(code); this.code = code; }
}
