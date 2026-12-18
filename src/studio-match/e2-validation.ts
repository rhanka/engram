import { isMap, isProxy } from "node:util/types";
import { LinkedRefusal } from "../retrieval/linked/refusal.js";

export type ScoringRefusalReason = "invalid_comparison_input" | "invalid_anchor" | "invalid_candidate"
  | "invalid_vector" | "invalid_model" | "invalid_review" | "split_overlap"
  | "invalid_calibration_policy" | "invalid_assessment" | "invalid_sample";

export class ScoringRefusal extends LinkedRefusal {
  constructor(readonly reason: ScoringRefusalReason) {
    super("invalid_input");
  }
}

export function requireInput(valid: unknown, reason: ScoringRefusalReason): asserts valid {
  if (!valid) throw new ScoringRefusal(reason);
}

function safeKeys(value: object): boolean {
  return !Object.getOwnPropertyNames(value).some(key =>
    key === "__proto__" || key === "constructor" || key === "prototype"
    || !("value" in Object.getOwnPropertyDescriptor(value, key)!));
}

export function record(value: unknown): boolean {
  return value !== null && typeof value === "object"
    && !isProxy(value) && [Object.prototype, null].includes(Object.getPrototypeOf(value)) && safeKeys(value);
}

export function list(value: unknown): value is readonly unknown[] {
  return !isProxy(value) && Array.isArray(value) && Object.getPrototypeOf(value) === Array.prototype
    && Reflect.ownKeys(value).every(key => typeof key === "string" && (key === "length" || /^(0|[1-9]\d*)$/u.test(key)))
    && safeKeys(value);
}

export function nativeMap(value: unknown): boolean {
  return isMap(value) && Object.getPrototypeOf(value) === Map.prototype && Reflect.ownKeys(value).length === 0;
}

export function text(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

export function unit(value: number): boolean {
  return typeof value === "number" && value >= 0 && value <= 1;
}
