// The closed result of lot N5b: one failure type and its codes, shared by every
// module of the lot. A public entry returns one of these and never throws, so a
// caller never needs a try of its own.
import type { RefstdErrorCode } from "./record-types.js";

export type XsdErrorCode =
  | RefstdErrorCode
  | "refstd-xsd-invalid"
  | "refstd-xsd-duplicate"
  | "refstd-xsd-unresolved"
  | "refstd-xsd-unresolved-ref"
  | "refstd-xsd-unpinned"
  | "refstd-xsd-pin-mismatch"
  | "refstd-xsd-unsupported"
  | "refstd-xsd-cycle"
  | "refstd-xsd-too-deep"
  | "refstd-xsd-budget"
  | "refstd-datatype-unsupported";

export interface XsdFailure {
  readonly ok: false;
  readonly code: XsdErrorCode;
  readonly message: string;
  readonly path?: string;
}

export type XsdResult<T> = { readonly ok: true; readonly value: T } | XsdFailure;

export function xsdFail(code: XsdErrorCode, message: string, path?: string): XsdFailure {
  return path === undefined ? { ok: false, code, message } : { ok: false, code, message, path };
}
