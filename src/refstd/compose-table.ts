// Reference-standard@1 composition match table (lot N4, r4 §4).
import type { MappingMatch } from "./mapping-types.js";

export const COMPOSED_LEFT_MATCHES = Object.freeze(["same", "org-broader", "org-narrower", "partial"] as const);
export type PositiveMatch = (typeof COMPOSED_LEFT_MATCHES)[number];

export const DERIVED_MATCH_VALUES = Object.freeze([
  "same",
  "org-broader",
  "org-narrower",
  "partial",
  "no-counterpart",
  "undetermined",
] as const);
export type DerivedMatch = (typeof DERIVED_MATCH_VALUES)[number];

export type ComposeMatchResult =
  | { readonly ok: true; readonly match: DerivedMatch }
  | { readonly ok: false; readonly code: "refstd-input-invalid"; readonly reason: string };

/** Closed 4x5 composition table under set semantics (r4 §4); three r3 cells become undetermined. */
export const COMPOSITION_TABLE: Readonly<Record<PositiveMatch, Readonly<Record<MappingMatch, DerivedMatch>>>> =
  Object.freeze({
    same: Object.freeze({
      same: "same", "org-broader": "org-broader", "org-narrower": "org-narrower",
      partial: "partial", "no-counterpart": "no-counterpart",
    }),
    "org-broader": Object.freeze({
      same: "org-broader", "org-broader": "org-broader", "org-narrower": "undetermined",
      partial: "undetermined", "no-counterpart": "undetermined",
    }),
    "org-narrower": Object.freeze({
      same: "org-narrower", "org-broader": "undetermined", "org-narrower": "org-narrower",
      partial: "undetermined", "no-counterpart": "no-counterpart",
    }),
    partial: Object.freeze({
      same: "partial", "org-broader": "undetermined", "org-narrower": "undetermined",
      partial: "undetermined", "no-counterpart": "undetermined",
    }),
  });

/** Pure closed composition of org->core match with core->standard bridge match; never throws. */
export function composeMatch(orgToCore: unknown, bridge: unknown): ComposeMatchResult {
  if (typeof orgToCore !== "string" || typeof bridge !== "string") {
    return { ok: false, code: "refstd-input-invalid", reason: "Composition match values must be strings." };
  }
  if (!Object.hasOwn(COMPOSITION_TABLE, orgToCore)) {
    return { ok: false, code: "refstd-input-invalid", reason: `Invalid org->core composition match "${orgToCore}".` };
  }
  const row = COMPOSITION_TABLE[orgToCore as PositiveMatch];
  if (!Object.hasOwn(row, bridge)) {
    return { ok: false, code: "refstd-input-invalid", reason: `Invalid bridge composition match "${bridge}".` };
  }
  return { ok: true, match: row[bridge as MappingMatch] };
}
