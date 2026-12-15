// Intake of lot N5b: one private copy of every caller value, each field read
// once, no symbol or hidden companion admitted, and no accessor invoked. A
// helper returns null instead of refusing, so an entry turns that into a code
// and a document can never make a public result throw.
import { createHash } from "node:crypto";

/** Wider than the widest record the lot emits (a particle carries nine fields). */
const MAX_FIELDS = 12;
const MAX_ITEMS = 1_000_000;

/** The own data fields of one plain record; null on a symbol, a hidden field or an accessor. */
export function fieldsOf(value: unknown): Map<string, unknown> | null {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return null;
  const fields = new Map<string, unknown>();
  try {
    if (Object.getOwnPropertySymbols(value).length > 0) return null;
    const names = Object.getOwnPropertyNames(value);
    if (names.length > MAX_FIELDS) return null;
    for (const name of names) {
      const descriptor = Object.getOwnPropertyDescriptor(value, name);
      if (descriptor === undefined || !descriptor.enumerable || !("value" in descriptor)) return null;
      fields.set(name, descriptor.value);
    }
  } catch {
    return null;
  }
  return fields;
}

/** A private copy of one list, read once per index; null when it is not a list. */
export function listOf(value: unknown): readonly unknown[] | null {
  if (!Array.isArray(value)) return null;
  const copy: unknown[] = [];
  try {
    const length: unknown = value.length;
    if (typeof length !== "number" || !Number.isSafeInteger(length) || length < 0 || length > MAX_ITEMS) return null;
    for (let index = 0; index < length; index++) copy.push(value[index]);
  } catch {
    return null;
  }
  return copy;
}

/** A private copy of one document's bytes, taken before any digest or parse. */
export function bytesOf(value: unknown): Uint8Array | null {
  if (!(value instanceof Uint8Array)) return null;
  try {
    const copy = new Uint8Array(value.length);
    copy.set(value);
    return copy;
  } catch {
    return null;
  }
}

export function digestOf(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}
