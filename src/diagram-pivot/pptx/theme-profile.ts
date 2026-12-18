import { canonicalBytes, digestOfPreimage, tryCanonicalBytes } from "../../ontology-guardian/canonical.js";
import { NOTATION_VOCABULARY } from "../notation-table.js";
import type { ThemePin } from "../port.js";
import { PIN_MEMBERS } from "../request-deck-schema.js";
import { bad, bindings, data, readThemePin, record, text, ThemeFailure } from "../theme-pin.js";

export { bad, bindings, closed, data, record, ThemeFailure } from "../theme-pin.js";
export type { ThemePin } from "../port.js";
export type ThemeRegistry = readonly Readonly<{ pin: ThemePin; body: unknown }>[];
const fields = ["id", "version", "source", "notationPin", "colours", "fonts", "layers", "rgb", "faces"] as const;

function select(registry: ThemeRegistry, selection: unknown) {
  const pin = readThemePin(selection);
  let matches = Array.from({ length: registry.length }, (_, i) => {
    const entry = record(data(registry, String(i), "themePin"), "themePin");
    return { entry, approved: record(data(entry, "pin", "themePin"), "themePin") };
  });
  for (const key of PIN_MEMBERS) {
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
