import { privacyRefusal } from "../engram-memory/dist/privacy/pseudonym.js";
import { type Result } from "./session-front-contracts.js";
import { deepFreeze } from "./ontology-profile.js";

function refusal(
  code: Parameters<typeof privacyRefusal>[1],
  message: string,
  retryable = false,
): Result<never> {
  return deepFreeze(privacyRefusal<never>("capture", code, message, retryable));
}

const invalid = (message: string) => refusal("INVALID_SCHEMA", message);

function requireValue(condition: unknown): asserts condition {
  if (!condition) throw new Error("Invalid extraction input");
}

/** Detach each data descriptor once, even when two parts of the input share the same object. */
function snapshot(raw: unknown, seen = new WeakMap<object, object | null>()): unknown {
  if (raw === null || typeof raw !== "object") return raw;
  if (seen.has(raw)) {
    const prior = seen.get(raw);
    requireValue(prior);
    return prior;
  }
  seen.set(raw, null);
  if (!Array.isArray(raw)) {
    const copy = shallowRecord(raw, (value) => snapshot(value, seen));
    seen.set(raw, copy);
    return copy;
  }
  requireValue(Object.getPrototypeOf(raw) === Array.prototype);
  const keys = Reflect.ownKeys(raw);
  const count = keys.length - 1;
  requireValue(
    keys[count] === "length" && Reflect.getOwnPropertyDescriptor(raw, "length")?.value === count,
  );
  const copy: unknown[] = [];
  for (const key of keys) {
    if (key === "length") continue;
    requireValue(key === String(copy.length));
    const descriptor = Reflect.getOwnPropertyDescriptor(raw, key);
    requireValue(descriptor?.enumerable && "value" in descriptor);
    copy.push(snapshot(descriptor.value, seen));
  }
  seen.set(raw, copy);
  return Object.freeze(copy);
}

function shallowRecord(raw: unknown, read = (value: unknown) => value): Record<string, unknown> {
  requireValue(raw !== null && typeof raw === "object" && !Array.isArray(raw));
  const proto = Object.getPrototypeOf(raw);
  requireValue(proto === null || proto === Object.prototype);
  const record: Record<string, unknown> = {};
  for (const key of Reflect.ownKeys(raw)) {
    requireValue(typeof key === "string" && key !== "__proto__");
    const member = Reflect.getOwnPropertyDescriptor(raw, key);
    requireValue(member?.enumerable && "value" in member);
    Object.defineProperty(record, key, {
      value: read(member.value),
      enumerable: true,
    });
  }
  return Object.freeze(record);
}
