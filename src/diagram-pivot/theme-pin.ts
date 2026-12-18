import { tryCanonicalBytes } from "../ontology-guardian/canonical.js";
import { invalid, isRecord, missing } from "./check-internal.js";
import { DIGEST_PATTERN } from "./keys.js";
import { compareCodePoints } from "./order.js";
import type { CodecDiagnostic, ThemePin } from "./port.js";
import { PIN_MEMBERS, VERSION_RANGE } from "./request-deck-schema.js";

export class ThemeFailure {
  constructor(readonly diagnostic: CodecDiagnostic) {}
}

export function bad(path: string): never {
  throw new ThemeFailure(invalid(path, "invalid PPTX theme data"));
}

export function record(value: unknown, path: string) {
  if (!isRecord(value)) bad(path);
  return value;
}

// A missing binding is different from a binding whose destination cannot be resolved.
export function data(value: object, key: string, path: string, required = false): unknown {
  const d = Object.getOwnPropertyDescriptor(value, key);
  if (required && !(key in value)) throw new ThemeFailure(missing(path, "required theme field"));
  if (!d?.enumerable || !Object.hasOwn(d, "value")) bad(path);
  if (required && d.value === undefined) throw new ThemeFailure(missing(path, "required theme field"));
  return d.value;
}

export function closed(value: object, keys: readonly string[], path: string) {
  for (const key of Reflect.ownKeys(value).map(String).sort(compareCodePoints)) {
    if (!keys.includes(key)) bad(path + "." + key);
  }
}

export function bindings<K extends string>(value: unknown, keys: readonly K[], path: string) {
  const obj = record(value, path);
  const result = Object.fromEntries(keys.map(k => [k, data(obj, k, path + "." + k, true)]));
  closed(obj, keys, path);
  return result as Record<K, unknown>;
}

export function text(value: unknown, path: string): string {
  if (typeof value !== "string" || !value || value.trim() !== value) bad(path);
  return value;
}

/** Structural selection only. Approval requires an independent registry. */
export function readThemePin(selection: unknown): ThemePin {
  if (selection === undefined) throw new ThemeFailure(missing("themePin", "select a theme"));
  const raw = bindings(selection, PIN_MEMBERS, "themePin");
  const id = text(raw.id, "themePin.id"), version = text(raw.version, "themePin.version");
  if (tryCanonicalBytes(id) === null) bad("themePin.id");
  if (tryCanonicalBytes(version) === null) bad("themePin.version");
  if (VERSION_RANGE.test(version)) bad("themePin.version");
  const contentDigest = raw.contentDigest;
  if (typeof contentDigest !== "string" || !DIGEST_PATTERN.test(contentDigest)) bad("themePin.contentDigest");
  return { id, version, contentDigest };
}
