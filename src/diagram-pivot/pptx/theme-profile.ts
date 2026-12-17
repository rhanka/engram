import { canonicalBytes, digestOfPreimage, tryCanonicalBytes } from "../../ontology-guardian/canonical.js";
import { invalid, isRecord, missing } from "../check-internal.js";
import { DIGEST_PATTERN } from "../keys.js";
import { NOTATION_VOCABULARY } from "../notation-table.js";
import type { CodecDiagnostic } from "../port.js";

export type ThemePin = Readonly<{ id: string; version: string; contentDigest: string }>;
export type ThemeRegistry = readonly Readonly<{ pin: ThemePin; body: unknown }>[];
const members = ["id", "version", "contentDigest"] as const;
const fields = ["id", "version", "source", "notationPin", "colours", "fonts", "layers", "rgb", "faces"] as const;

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
  return d.value;
}

export function closed(value: object, keys: readonly string[], path: string) {
  for (const key of Reflect.ownKeys(value)) {
    if (!keys.includes(String(key))) bad(path + "." + String(key));
  }
}

export function bindings<K extends string>(value: unknown, keys: readonly K[], path: string) {
  const obj = record(value, path);
  const result = Object.fromEntries(keys.map(k => [k, data(obj, k, path + "." + k, true)]));
  closed(obj, keys, path);
  return result as Record<K, unknown>;
}

function text(value: unknown, path: string): string {
  if (typeof value !== "string" || !value || value.trim() !== value) bad(path);
  return value;
}

function select(registry: ThemeRegistry, selection: unknown) {
  if (selection === undefined) throw new ThemeFailure(missing("themePin", "select a theme"));
  const raw = bindings(selection, members, "themePin");
  const pin = {
    id: text(raw.id, "themePin.id"), version: text(raw.version, "themePin.version"),
    contentDigest: text(raw.contentDigest, "themePin.contentDigest"),
  };
  if (tryCanonicalBytes(pin.id) === null) bad("themePin.id");
  if (tryCanonicalBytes(pin.version) === null) bad("themePin.version");
  if (!DIGEST_PATTERN.test(pin.contentDigest)) bad("themePin.contentDigest");
  let matches = Array.from({ length: registry.length }, (_, i) => {
    const entry = record(data(registry, String(i), "themePin"), "themePin");
    return { entry, approved: record(data(entry, "pin", "themePin"), "themePin") };
  });
  for (const key of members) {
    matches = matches.filter(({ approved }) => data(approved, key, "themePin." + key) === pin[key]);
    if (!matches.length) throw new ThemeFailure({
      kind: "refused", code: "codec-contract-unsupported", path: "themePin." + key, message: "unapproved theme pin",
    });
  }
  if (matches.length !== 1) bad("themePin");
  return { pin, body: record(data(matches[0]!.entry, "body", "theme.body"), "theme.body") };
}

export function readProfile(registry: ThemeRegistry, selection: unknown) {
  const { pin, body } = select(registry, selection);
  const profile = bindings(body, fields, "theme");
  if (profile.id !== pin.id) bad("theme.id");
  if (profile.version !== pin.version) bad("theme.version");
  const source = bindings(profile.source, ["theme", "mode", "themes", "tokens"], "theme.source");
  for (const [key, value] of Object.entries(source)) text(value, "theme.source." + key);
  if (tryCanonicalBytes(profile.notationPin) !== canonicalBytes(NOTATION_VOCABULARY.pin)) bad("theme.notationPin");

  // Defer hashing until the caller has diagnosed dangling references at their use sites.
  function verify() {
    if (digestOfPreimage(body) !== pin.contentDigest) bad("theme.body");
  }
  return { pin, profile, verify };
}
