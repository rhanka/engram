// EM-J3a (SPEC s5.2): the closed plain-record boundary for adapter inputs.
// Prototype exactly `Object.prototype`, every own key a string, enumerable
// and a data property, exact required/optional key sets: inherited, symbol
// and non-enumerable keys refuse before any value is read.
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
  return value as Record<string, unknown>;
}
