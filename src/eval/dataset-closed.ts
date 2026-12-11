// EM-M1b1 (L11a) shared closedness kernel for the `engram.eval.dataset/v1` parsers: the error
// contract, closed JSON objects and arrays, and scalar validators.
import { ALL_PARTITIONS } from "./task-card-types.js";
import type { DatasetPartition } from "./dataset-types.js";

export type Rec = Record<string, unknown>;

export function need(condition: unknown, code: string, msg: string): asserts condition {
  if (!condition) {
    throw Object.assign(new Error(`eval-dataset: ${code}: ${msg}`), { code });
  }
}
const isPlain = (value: unknown): value is Rec => typeof value === "object" && value !== null && !Array.isArray(value)
  && Object.getPrototypeOf(value) === Object.prototype;
export const text = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0 && value === value.trim();
export const nat = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
export const isPartition = (value: unknown): value is DatasetPartition =>
  (ALL_PARTITIONS as readonly unknown[]).includes(value);

// NOTE-D-L11b §5 M1: one instant parser. `new Date(s)` is a deterministic parse of the string,
// never a clock read: the round-trip identity rejects variable fractional precision and
// impossible calendar dates alike, because the engine either normalises them or returns invalid.
export function instantValue(value: unknown): string {
  need(typeof value === "string", "instant", "an instant must be a string");
  const parsed = new Date(value);
  need(Number.isFinite(parsed.getTime()) && parsed.toISOString() === value, "instant",
    "an instant must be the canonical millisecond UTC form of a real date (new Date(s).toISOString() === s)");
  return value;
}

function dataProperty(value: object, key: PropertyKey, what: string): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(value, key);
  need(descriptor?.enumerable && Object.hasOwn(descriptor, "value"), "closed", `${what} must contain only own enumerable data properties`);
  return descriptor.value as unknown;
}

// Read one member of a still-unvalidated plain object so a caller can pick the closed key list;
// descriptors are inspected exactly as `closed` does, before the value is used.
export function peek(value: unknown, key: string, what: string): unknown {
  need(isPlain(value), "closed", `${what} must be a plain object`);
  return dataProperty(value, key, what);
}

// Walk only schema-defined containers and inspect descriptors before reading values.
export function closed(value: unknown, keys: readonly string[], what: string): Rec {
  need(isPlain(value), "closed", `${what} must be a plain object`);
  const own = Reflect.ownKeys(value);
  const hasSeed = own.some((key) => typeof key === "string" && key.toLowerCase().includes("seed") && !keys.includes(key));
  need(!hasSeed, "seed", "raw seed refused: the manifest carries commitments only");
  const label = `${what} must be closed to {${keys.join(", ")}}`;
  need(own.length === keys.length, "closed", label);
  const result: Rec = Object.create(null);
  for (const key of own) {
    need(typeof key === "string" && keys.includes(key), "closed", label);
    result[key] = dataProperty(value, key, what);
  }
  return result;
}

export function closedArray(value: unknown, what: string): readonly unknown[] {
  need(Array.isArray(value) && Object.getPrototypeOf(value) === Array.prototype, "closed", `${what} must be a plain array`);
  const length: number = Object.getOwnPropertyDescriptor(value, "length")?.value;
  need(nat(length) && Reflect.ownKeys(value).length === length + 1, "closed", `${what} must be a closed, dense array`);
  const entries: unknown[] = [];
  for (let index = 0; index < length; index++) {
    entries.push(dataProperty(value, String(index), what));
  }
  return entries;
}
