import Ajv2020 from "ajv/dist/2020.js";
import { CODEC_REQUEST_SCHEMA } from "../../src/diagram-pivot/codecs.js";

export type SchemaNode = { readonly [keyword: string]: unknown };

const ajv = new Ajv2020({ strict: true, strictTypes: false, strictRequired: false, ownProperties: true });
ajv.addKeyword("x-engram-rules");
export const acceptsJson = ajv.compile(CODEC_REQUEST_SCHEMA);

// The original port fixtures also exercise JS-only own undefined fields.
// Ajv treats an optional undefined as absent. Keep the stricter JS assertion.
export function schemaAccepts(schema: SchemaNode, value: unknown): boolean {
  if (schema !== CODEC_REQUEST_SCHEMA) throw new Error("expected the published request schema");
  if (value && typeof value === "object" && Object.values(value).includes(undefined)) return false;
  return acceptsJson(value);
}
