// engram.carrier-json/0.1.0 — one read of a host value (lot E3, r3 family).
// The envelope and the request are host input: a value can hide an own field
// no table names behind a symbol key or a non-enumerable descriptor, serve a
// field from an accessor whose second read differs from its first, or share a
// child with the caller. This module takes such a value once, from its own
// descriptors, into a plain tree the caller no longer holds.
export type Detached = { readonly ok: true; readonly value: unknown } | { readonly ok: false };

/**
 * One read of a host value, into a plain tree this module owns: own data
 * properties only, taken from the descriptors and descended once. A
 * non-enumerable or symbol own property, an accessor, a class prototype, a
 * cycle or a non-finite number refuses here, so no field is ever read twice
 * and no later read can see a value that validation did not.
 */
export function detachHostValue(value: unknown, seen = new Set<object>()): Detached {
  if (value === undefined || value === null || typeof value === "string" || typeof value === "boolean") {
    return { ok: true, value };
  }
  if (typeof value === "number") return Number.isFinite(value) ? { ok: true, value } : { ok: false };
  if (typeof value !== "object") return { ok: false };
  if (seen.has(value)) return { ok: false };
  const array = Array.isArray(value);
  if (!array && ![Object.prototype, null].includes(Object.getPrototypeOf(value))) return { ok: false };
  const descriptors = Object.getOwnPropertyDescriptors(value);
  if (Object.getOwnPropertySymbols(descriptors).length) return { ok: false };
  const keys = Object.keys(descriptors).filter((key) => !(array && key === "length"));
  if (array && keys.length !== descriptors.length!.value) return { ok: false };
  if (array && keys.some((key, index) => key !== String(index))) return { ok: false };
  const out: unknown[] | Record<string, unknown> = array ? [] : {};
  seen.add(value);
  for (const key of keys) {
    const descriptor = descriptors[key]!;
    if (!descriptor.enumerable || !("value" in descriptor)) return { ok: false };
    const nested = detachHostValue(descriptor.value, seen);
    if (!nested.ok || (nested.value === undefined && array)) return { ok: false };
    if (array) (out as unknown[]).push(nested.value);
    // Defined, not assigned: an own `__proto__` stays an ordinary field the
    // closed tables refuse, instead of becoming the copy's prototype.
    else Object.defineProperty(out, key, { value: nested.value, enumerable: true, configurable: true, writable: true });
  }
  seen.delete(value);
  return { ok: true, value: out };
}
