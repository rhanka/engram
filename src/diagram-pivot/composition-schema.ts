// h2a @ d429631ee03effb5ad012fa928ef8fe31d55d2f4
// Byte copy of packages/focus/schemas/generated/focus-composition.v1.schema.json.
// Pin published in packages/focus/src/composition.generated.ts.
import schema from "./schema/focus-composition.v1.schema.json" with { type: "json" };
import { deepFreeze } from "./check-internal.js";

export const FOCUS_COMPOSITION_SCHEMA = deepFreeze(schema);
export const FOCUS_COMPOSITION_PIN = Object.freeze({
  id: "focus-composition",
  version: 1,
  contentDigest: "sha256:6d31c008d7919f52383456f03ab8770f79daa2a5c215a9378522d3cc4871f4a4",
} as const);
