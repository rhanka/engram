// engram.codec-request/0.1 — the published schema (G-EN-A, r3 §3).
// One field table per level feeds both the schema and the runtime validator, so
// `codec-port-contract` runs the schema and the validator over one fixture list.
// JSON Schema cannot state every rank invariant: the rank object declares them
// under `x-engram-rules`, and `request-rank` applies exactly that list.
import { CODEC_REQUEST_FORMAT } from "./codes.js";

export const REQUEST_FIELDS = ["codec", "diagrams", "state", "strict"] as const;
export const DIAGRAM_FIELDS = ["envelope", "frame", "ranks", "shapes"] as const;
export const RANK_FIELDS = ["highWater", "live", "recordRef"] as const;
export const STATE_FIELDS = ["codec", "digest", "payload", "version"] as const;

export const REQUEST_REQUIRED = ["codec", "diagrams"] as const;
export const DIAGRAM_REQUIRED = ["envelope", "frame", "ranks"] as const;

/** Invariants JSON Schema cannot state; `request-rank` applies exactly these. */
export const RANK_RULES = ["ascending", "high-water-covers", "default-omitted"] as const;
export type RankRule = (typeof RANK_RULES)[number];

/** The same, over one diagram's rank list; applied by `readRanks` alone. */
export const RANKS_RULES = ["ordered-by-record-ref"] as const;
export type RanksRule = (typeof RANKS_RULES)[number];

export const CODEC_REQUEST_SCHEMA = {
  $id: CODEC_REQUEST_FORMAT,
  type: "object",
  additionalProperties: false,
  required: REQUEST_REQUIRED,
  properties: {
    codec: { type: "string", minLength: 1, pattern: "\\S" },
    strict: { type: "boolean" },
    // r5 §4: the prior state of the lineage. Form only: the seal is E2's.
    state: {
      type: "object",
      additionalProperties: false,
      required: STATE_FIELDS,
      properties: {
        codec: { type: "string", minLength: 1 },
        version: { type: "string", minLength: 1 },
        payload: { type: "string" },
        digest: { type: "string", pattern: "^[0-9a-f]{64}$" },
      },
    },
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
            "x-engram-rules": RANKS_RULES,
            items: {
              type: "object",
              additionalProperties: false,
              required: RANK_FIELDS,
              "x-engram-rules": RANK_RULES,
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
