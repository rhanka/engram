// engram.codec-request/0.1 — the published schema (G-EN-A, r3 §3).
// One field table per level feeds both the schema and the runtime validator, so
// `codec-port-contract` can assert that the published schema and the validator
// declare exactly the same fields, with extra fields refused everywhere.
import { CODEC_REQUEST_FORMAT } from "./codes.js";

export const REQUEST_FIELDS = ["codec", "diagrams", "strict"] as const;
export const DIAGRAM_FIELDS = ["envelope", "frame", "ranks", "shapes"] as const;
export const RANK_FIELDS = ["highWater", "live", "recordRef"] as const;

export const REQUEST_REQUIRED = ["codec", "diagrams"] as const;
export const DIAGRAM_REQUIRED = ["envelope", "frame", "ranks"] as const;

export const CODEC_REQUEST_SCHEMA = {
  $id: CODEC_REQUEST_FORMAT,
  type: "object",
  additionalProperties: false,
  required: REQUEST_REQUIRED,
  properties: {
    codec: { type: "string", minLength: 1 },
    strict: { type: "boolean" },
    diagrams: {
      type: "object",
      minProperties: 1,
      additionalProperties: {
        type: "object",
        additionalProperties: false,
        required: DIAGRAM_REQUIRED,
        properties: {
          envelope: {},
          frame: { type: "string", minLength: 1 },
          ranks: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              required: RANK_FIELDS,
              properties: {
                recordRef: { type: "string", minLength: 1 },
                live: { type: "array", items: { type: "integer", minimum: 0 }, uniqueItems: true },
                highWater: { type: "integer", minimum: -1 },
              },
            },
          },
          shapes: {},
        },
      },
    },
  },
} as const;
