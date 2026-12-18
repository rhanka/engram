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

// Versions are opaque labels. Exclude range operators, wildcards and hyphen ranges.
export const VERSION_RANGE = /(?:^|\s)[~^<>=]|\*|\|\||\s-\s|^[vV]?(?:\d+\.){0,2}[xX](?:\.|$)/u;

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
    properties: {
      id: text,
      version: { ...text, not: { pattern: VERSION_RANGE.source } },
      contentDigest: { type: "string", pattern: DIGEST_PATTERN.source },
    },
  },
} as const;

// Focus already requires pages, blocks and kind. Only diagram blocks consume bindings.
const diagramBlock = { properties: { kind: { const: "diagram" } } };
const diagramPage = { properties: { blocks: { contains: diagramBlock } } };
const hasDiagrams = { properties: { pages: { contains: diagramPage } } };

export const deckCondition = {
  if: { required: ["codec"], properties: { codec: { const: "pptx" } } },
  then: {
    required: PPTX_REQUIRED,
    if: { properties: { composition: hasDiagrams } },
    then: { properties: { diagrams: { minProperties: 1 } } },
    else: { properties: { diagrams: { maxProperties: 0 } } },
    properties: {
      diagrams: {
        "x-engram-rules": ["one-per-diagram-section", "matching-frame"],
        additionalProperties: { required: ["shapes"] },
      },
    },
  },
  else: {
    properties: {
      themePin: false, composition: false, compositionPin: false, locale: false,
      diagrams: { minProperties: 1 },
    },
  },
} as const;
