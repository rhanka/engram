import { FOCUS_COMPOSITION_PIN, FOCUS_COMPOSITION_SCHEMA } from "./composition-schema.js";
import { DIGEST_PATTERN } from "./keys.js";

export const PPTX_REQUIRED = Object.freeze(["composition", "compositionPin", "locale", "themePin"] as const);
export const PIN_MEMBERS = Object.freeze(["id", "version", "contentDigest"] as const);

// Draft 2020-12 patterns use Unicode semantics. A paired surrogate is one astral code point.
const text = {
  type: "string", pattern: "^\\S(?:[\\s\\S]*\\S)?$",
  allOf: [{ pattern: "^[^\\uD800-\\uDFFF]*$" }],
} as const;
const closedPin = { type: "object", additionalProperties: false, required: PIN_MEMBERS } as const;

export const deckProperties = {
  composition: FOCUS_COMPOSITION_SCHEMA,
  compositionPin: {
    ...closedPin,
    properties: {
      id: { const: FOCUS_COMPOSITION_PIN.id },
      version: { const: FOCUS_COMPOSITION_PIN.version },
      contentDigest: { const: FOCUS_COMPOSITION_PIN.contentDigest },
    },
  },
  locale: { enum: ["fr", "en"] },
  themePin: {
    ...closedPin,
    properties: { id: text, version: text, contentDigest: { type: "string", pattern: DIGEST_PATTERN.source } },
  },
} as const;

export const deckCondition = {
  if: { required: ["codec"], properties: { codec: { const: "pptx" } } },
  then: {
    required: PPTX_REQUIRED,
    properties: {
      diagrams: { type: "object", additionalProperties: { type: "object", required: ["shapes"] } },
    },
  },
  else: { properties: { themePin: false, composition: false, compositionPin: false, locale: false } },
} as const;
