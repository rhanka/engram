import { readFileSync } from "node:fs";
import { expect } from "vitest";
import { HandoffSchemaError, type HandoffSchemas } from "../../src/corpus/index.js";

export const fixtureDigests = {
  session: "2df9cac46f38f5c1fa0caed38f2761bf476749ac8d1abb1124c4d11038997ee7",
  dream: "16734f13ef8c9eb942f17a60dc86f152c700312ce648f439c22c8601b57d4cd2",
};

const frame = "schemas/session-handoff-v1.json";
const query = "schemas/latent-query-v1.json";
const learning = "schemas/learning-receipt-v1.json";
const pins = {
  [frame]: "c57d88331e3fdb033027daa226bd72f14161ea74581bb2c12e57a374b96f114f",
  [query]: "0dc5216bc874f1b63ddcb5188a6f60b6adb0eab27421c877700b1a3d3a0f61ef",
  [learning]: "b81abbc3b269cf036805eb626ff1316b5b5f1e450fc9e1e39d265e5eb4449008",
};

export function readHandoffSchemas(read: (path: string) => Uint8Array): HandoffSchemas {
  return { [frame]: read(frame), [query]: read(query), [learning]: read(learning) };
}

export const schemas = readHandoffSchemas((path) =>
  readFileSync(new URL(`../fixtures/corpus/l04/${path}`, import.meta.url)));

export function expectSchemaRefusals(encode: (schemas: HandoffSchemas) => unknown): void {
  const refused = (input: object, schema: string, expectedDigest: string | null, reason: HandoffSchemaError["reason"]) => {
    const call = () => encode(input as HandoffSchemas);
    expect(call).toThrow(HandoffSchemaError);
    expect(call).toThrow(expect.objectContaining({
      schema, expectedDigest, reason,
      message: expect.stringContaining(expectedDigest ? `${schema} (expected SHA-256: ${expectedDigest})` : schema),
    }));
  };
  for (const schema of [frame, query, learning] as const) {
    const { [schema]: original, ...missing } = schemas;
    const changed = Uint8Array.from(original);
    changed[0] = changed[0]! ^ 1;
    refused({ ...schemas, [schema]: changed }, schema, pins[schema], "mismatch");
    refused(missing, schema, pins[schema], "missing");
  }
  refused({ ...schemas, [frame]: schemas[query], [query]: schemas[frame] }, frame, pins[frame], "mismatch");
  refused({ ...schemas, "extra.json": schemas[frame] }, "extra.json", null, "extra");
}
