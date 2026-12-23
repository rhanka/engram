/** Historical and canonical authored tags for the v1 metamodel (§4.3). */
export const METAMODEL_V1_TAG = "engram.metamodel/v1" as const;
export const METAMODEL_010_TAG = "engram.metamodel/0.1.0" as const;

export const METAMODEL_V1_TAGS = Object.freeze([
  METAMODEL_V1_TAG,
  METAMODEL_010_TAG,
] as const);

export type MetamodelV1Tag = (typeof METAMODEL_V1_TAGS)[number];

/**
 * Accepts both exact authored v1 metamodel tags (`"engram.metamodel/v1"` and
 * `"engram.metamodel/0.1.0"`) without rewriting or coercing the authored tag.
 */
export function isMetamodelV1Tag(tag: unknown): tag is MetamodelV1Tag {
  return tag === METAMODEL_V1_TAG || tag === METAMODEL_010_TAG;
}
