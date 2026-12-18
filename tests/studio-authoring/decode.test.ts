import { it, expect } from "vitest";
import { decode, extension } from "../../src/studio-authoring/index.js";
import { a, r, ext, context, refused, add, connect, set } from "./sample.js";

it("binds only the signed extension", () => {
  expect(extension("a".repeat(64), "b".repeat(64))).toMatchObject({
    id: ext, schemaDigest: "a".repeat(64), buildDigest: "b".repeat(64),
    decode, lower: expect.any(Function), validate: expect.any(Function) });
  for (const extensions of [undefined, [], [ext, ext], ["other"], [ext, "other"]])
    refused(decode(add, { ...context(), extensions }), "extension-mismatch", "extensions", []);
  refused(decode(add, { ...context(), profile: "archimate@2" }), "profile-mismatch", "profile", []);
});
it("admits only exact, typed shapes", () => {
  for (const value of [add, connect, set, { ...set, op: "test" }]) expect(decode(value, context())).toEqual(value);
  for (const value of [null, [], 2, { ...add, id: [a] }, { ...connect, id: [r] }, { ...add, attributes: "A" }, { ...connect, op: "command" }, { ...set, op: "command" }, { ...set, field: "" }, { ...set, value: undefined },
    { ...set, value: Infinity }, { ...set, value: {} }, { ...set, id: "a" }, { ...add, id: r }, { ...add, type: "" },
    { ...add, attributes: [] }, { ...add, attributes: null }, { ...add, attributes: { age: [] } },
    { ...add, inverse: {} }, { ...set, raw: 1 }, { ...connect, id: a }, { ...connect, source: r },
    { ...connect, target: "entity:-" }, { ...connect, sourceRole: "" }, { ...connect, targetRole: 1 },
    { ...connect, internalRestore: true }, { ...connect, type: "" }, { ...connect, attributes: null }])
    refused(decode(value, context()), "invalid-operation", "op", []);
});
