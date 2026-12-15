// Closed metadata refusal codes (NOTE-metadata-hover-r2 §6, erratum E5).
// All twelve are created in MH1 and join the codec-port inventory in
// codes.ts; MH2/MH3 fire them, and MH3 creates none. Eleven are `refused`;
// the §3 tie code `codec-metadata-conflict` is `unverified`.
export const METADATA_REFUSED_CODES = Object.freeze([
  "codec-metadata-unknown-field",
  "codec-metadata-invalid-value",
  "codec-metadata-tagged-unmapped",
  "codec-metadata-provenance-missing",
  "codec-metadata-subject-unresolved",
  "codec-metadata-subject-duplicate",
  "codec-metadata-kind-mismatch",
  "codec-metadata-oversize",
  "codec-metadata-downgrade-loss",
  "codec-metadata-binding-opaque",
  "codec-metadata-guid-leaked",
] as const);
export const METADATA_UNVERIFIED_CODES = Object.freeze(["codec-metadata-conflict"] as const);
export const METADATA_CODES = Object.freeze([...METADATA_REFUSED_CODES, ...METADATA_UNVERIFIED_CODES] as const);
export type MetadataRefusedCode = (typeof METADATA_REFUSED_CODES)[number];
export type MetadataCode = (typeof METADATA_CODES)[number];
