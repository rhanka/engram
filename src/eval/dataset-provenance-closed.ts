// EM-M1b2 (L11b fix r1) shared closedness kernel for the provenance evidence parsers: the coded
// refusal contract and closed objects with optional members. Mirrors ./dataset-closed.js semantics
// (prototype exactly Object.prototype, exact own keys, inherited, symbol and non-enumerable keys
// refused) without reading values before the descriptor check. NOTE D-L11b §5 M1: the instant parser
// is the kernel's `instantValue`, not a second copy. Pure: no clock read, no egress, no randomness.
import { need } from "./dataset-closed.js";
import type { Rec } from "./dataset-closed.js";

export type { Rec };

export function fail(code: string, msg: string): never {
  throw Object.assign(new RangeError(`eval-dataset-provenance: ${code}: ${msg}`), { code });
}

function dataValue(value: object, key: string, what: string): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(value, key);
  need(descriptor?.enumerable && Object.hasOwn(descriptor, "value"), "closed",
    `${what} must contain only own enumerable data properties`);
  return descriptor.value as unknown;
}

// Closed object with required plus optional members: own keys must be strings drawn from
// required+optional, every required key present, every own value an enumerable data property.
export function closedOpt(value: unknown, required: readonly string[],
  optional: readonly string[], what: string): Rec {
  const keys: readonly string[] = [...required, ...optional];
  need(typeof value === "object" && value !== null && !Array.isArray(value), "closed",
    `${what} must be a plain object`);
  need(Object.getPrototypeOf(value) === Object.prototype, "closed", `${what} must be a plain object`);
  const own = Reflect.ownKeys(value);
  const label = `${what} must be closed to {${keys.join(", ")}}`;
  need(own.every((key) => typeof key === "string" && keys.includes(key)), "closed", label);
  need(required.every((key) => own.includes(key)), "closed", label);
  const result: Rec = Object.create(null);
  for (const key of own) {
    result[key as string] = dataValue(value, key as string, what);
  }
  return result;
}
