// EM-J3a (SPEC s5.2): the closed plain-record boundary for adapter inputs.
// Prototype exactly `Object.prototype`, every own key a string, enumerable
// and a data property, exact required/optional key sets: inherited, symbol,
// accessor and non-enumerable keys refuse before any value is read. The
// result is a frozen snapshot built from descriptors only, so no getter is
// ever invoked and a later mutation cannot swap a validated value.
import { failCite } from "./judge-bundle-write.js";

export function closedPlainRecord(
  value: unknown,
  required: readonly string[],
  optional: readonly string[],
  what: string,
): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    failCite("closed_input", `${what} must be an object`);
  }
  if (Object.getPrototypeOf(value) !== Object.prototype) {
    failCite("closed_input", `${what} must have Object.prototype as its prototype`);
  }
  const ownKeys = Reflect.ownKeys(value);
  for (const key of ownKeys) {
    if (typeof key !== "string") {
      failCite("closed_input", `${what} must not carry symbol keys`);
    }
  }
  const descriptors = Object.getOwnPropertyDescriptors(value);
  for (const key of ownKeys as string[]) {
    const descriptor = descriptors[key]!;
    if (!descriptor.enumerable || !("value" in descriptor)) {
      failCite("closed_input", `${what} keys must be enumerable data properties`);
    }
  }
  const allowed = [...required, ...optional];
  for (const key of ownKeys as string[]) {
    if (!allowed.includes(key)) {
      failCite("closed_input", `${what} must be closed`);
    }
  }
  for (const key of required) {
    if (!Object.hasOwn(value, key)) {
      failCite("closed_input", `${what} is missing required key ${key}`);
    }
  }
  const snapshot: Record<string, unknown> = {};
  for (const key of allowed) {
    const descriptor = descriptors[key];
    if (descriptor === undefined) {
      continue;
    }
    Object.defineProperty(snapshot, key, {
      value: descriptor.value,
      enumerable: true,
      writable: false,
      configurable: false,
    });
  }
  return Object.freeze(snapshot);
}

/** Closed array boundary: dense enumerable data elements only, extras refuse. */
export function closedArrayValues(value: unknown, what: string): readonly unknown[] {
  if (!Array.isArray(value)) {
    failCite("closed_input", `${what} must be an array`);
  }
  if (Object.getPrototypeOf(value) !== Array.prototype) {
    failCite("closed_input", `${what} must have Array.prototype as its prototype`);
  }
  const ownKeys = Reflect.ownKeys(value);
  for (const key of ownKeys) {
    if (typeof key !== "string") {
      failCite("closed_input", `${what} must not carry symbol keys`);
    }
  }
  const descriptors = Object.getOwnPropertyDescriptors(value);
  const values: unknown[] = [];
  for (let index = 0; index < value.length; index++) {
    const descriptor = descriptors[String(index)];
    if (descriptor === undefined) {
      failCite("closed_input", `${what} must not carry holes`);
    }
    if (!descriptor.enumerable || !Object.hasOwn(descriptor, "value")) {
      failCite("closed_input", `${what} elements must be enumerable data properties`);
    }
    values.push(descriptor.value);
  }
  for (const key of ownKeys as string[]) {
    if (key === "length") {
      continue;
    }
    const index = Number(key);
    if (!Number.isInteger(index) || index < 0 || index >= value.length || String(index) !== key) {
      failCite("closed_input", `${what} must not carry extra properties`);
    }
  }
  return Object.freeze(values);
}
