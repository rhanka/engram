import type { DeclarationRecord } from "./record.js";

const errorCodes = [
  "refstd-record-duplicate", "refstd-record-invalid", "refstd-grammar-missing-type", "refstd-grammar-invalid",
  "refstd-xml-invalid", "refstd-codec-invalid", "refstd-element-unknown", "refstd-attribute-invalid",
  "refstd-content-invalid", "refstd-namespace-invalid", "refstd-match-limit", "refstd-datatype-unsupported",
  "refstd-datatype-invalid", "refstd-facet-unsupported", "refstd-lexical-invalid",
] as const;
type MessageError = typeof errorCodes[number];
const knownErrors: ReadonlySet<unknown> = new Set(errorCodes);

export type MessageFailure = { readonly ok: false; readonly code: MessageError; readonly message: string; readonly path?: string };
export type MessageResult<T> = { readonly ok: true; readonly value: T } | MessageFailure;

export interface CodecOptions {
  readonly records: readonly DeclarationRecord[];
  readonly rootPath: string;
  /** Registry order. Use explicit prefixes so unqualified names and QNames stay unqualified. */
  readonly namespaces: readonly { readonly uri: string; readonly prefix: string }[];
  /** Declaration paths whose reviewed disposition carries the subtree. */
  readonly carried?: readonly string[];
  /** Supply N5a's canonValue. */
  readonly canonValue: (datatype: string, value: string, options: {
    readonly typePath: string;
    readonly nsBindings: Readonly<Record<string, string>>;
    readonly enumValues?: readonly string[];
  }) => MessageResult<string>;
}

export interface QNameValue { readonly qname: string }
export type MessageValue = string | QNameValue;
export interface MessageAttribute {
  readonly name: string;
  readonly value: MessageValue;
}
export interface MessageElement {
  readonly path: string;
  /** Expanded name, including braces for the empty namespace. */
  readonly name: string;
  readonly carried: boolean;
  readonly attributes: readonly MessageAttribute[];
  readonly children: readonly (MessageElement | MessageValue)[];
}

export function reject(code: MessageError, message: string, path?: string): never {
  throwFailure(path === undefined ? { ok: false, code, message } : { ok: false, code, message, path });
}

const failures = new WeakMap<object, MessageFailure>();

function throwFailure(fields: Record<string, unknown>): never {
  const { ok, code, message, path } = fields;
  const error = {};
  if (ok === false && hasFields(fields, ["ok", "code", "message"], ["path"]) &&
      knownErrors.has(code) && typeof message === "string" &&
      (!Object.hasOwn(fields, "path") || typeof path === "string")) {
    const failure: MessageFailure = { ok: false, code: code as MessageError, message };
    failures.set(error, typeof path === "string" ? { ...failure, path } : failure);
  } else {
    failures.set(error, { ok: false, code: "refstd-codec-invalid", message: "Invalid canonical value result" });
  }
  throw error;
}

export function closed<T>(run: () => T): MessageResult<T> {
  try {
    return { ok: true, value: run() };
  } catch (error) {
    // Identity lookup does not invoke traps, even when the thrown object is a revoked proxy.
    return failures.get(error as object) ??
      { ok: false, code: "refstd-codec-invalid", message: "Invalid message or codec options" };
  }
}

export function unwrap<T>(result: MessageResult<T>): T {
  const fields = ownFields(result);
  if (fields.ok === true && hasFields(fields, ["ok", "value"])) return fields.value as T;
  return throwFailure(fields);
}

export function ownFields(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return reject("refstd-codec-invalid", "Expected an object");
  }
  const copy = Object.create(null) as Record<string, unknown>;
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key !== "string" || !Object.getOwnPropertyDescriptor(value, key)?.enumerable) {
      return reject("refstd-codec-invalid", "Unexpected object field");
    }
    copy[key] = Reflect.get(value, key);
  }
  return copy;
}

export function hasFields(
  fields: Record<string, unknown>, required: readonly string[], optional: readonly string[] = [],
): boolean {
  return required.every((key) => Object.hasOwn(fields, key)) &&
    Object.keys(fields).every((key) => required.includes(key) || optional.includes(key));
}

export function listLength(list: readonly unknown[]): number {
  if (!Array.isArray(list)) return reject("refstd-codec-invalid", "Expected an array");
  const length = list.length;
  if (!Number.isSafeInteger(length) || length < 0 || length > 0xffff_ffff) {
    return reject("refstd-codec-invalid", "Invalid array length");
  }
  return length;
}

export function copyList<T, U>(list: readonly T[], copy: (item: T) => U, length = listLength(list)): U[] {
  if (Reflect.ownKeys(list).length !== length + 1) return reject("refstd-codec-invalid", "Unexpected array fields");
  const result: U[] = [];
  for (let index = 0; index < length; index++) {
    if (!Object.getOwnPropertyDescriptor(list, index)?.enumerable) {
      return reject("refstd-codec-invalid", "Expected an enumerable array item");
    }
    result.push(copy(list[index]!));
  }
  return result;
}

export function callbackValue(result: unknown): string {
  const fields = ownFields(result);
  const { ok, value } = fields;
  if (ok === true && hasFields(fields, ["ok", "value"]) && typeof value === "string") return value;
  return throwFailure(fields);
}
