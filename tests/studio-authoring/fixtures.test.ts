import { expect, it } from "vitest";
import { readFileSync } from "node:fs";
import Ajv from "ajv";
import { canonicalBytes, sha256Hex } from "@sentropic/diagram-core";
import { add, connect, set, ext, context, refused } from "./sample.js";
import { decode, studioIdentity } from "../../src/studio-authoring/index.js";
import { LinkedRefusal } from "../../src/retrieval/linked/index.js";

const file = (path: string) => readFileSync("contracts/studio/" + path, "utf8");
const read = (path: string) => JSON.parse(file(path));
const core = { canonicalBytes, sha256Hex };
const h = (value: unknown) => studioIdentity(core).digest(value);
it("pins the declaration to exact variant schemas, including all additional intent names", () => {
  const schema = read("ontology-authoring-v1.json");
  expect(schema["x-extension"]).toEqual([ext]);
  expect(Object.keys(schema["x-intents"])).toEqual(["defineType","changeType","retireType","mergeMatch","splitEntity",
    "rejectMatch","bindCitation","unbindCitation","bindProcess","unbindProcess","dismissProcessChoices"]);
  const valid = new Ajv({ strict: false }).compile(schema);
  for (const op of [add, connect, set, { ...set, op: "test" }]) {
    expect(valid(op)).toBe(true);
    expect(decode(op, context())).toEqual(op);
    expect(valid({ ...op, inverse: "raw" })).toBe(false);
    refused(decode({ ...op, inverse: "raw" }, context()), "invalid-operation", "op", []);
  }
});
it("replays the §2 cross-vectors and §5 method + original wire identity", () => {
  const { canonical, requests } = read("fixtures/vectors.json");
  expect(canonical.map(v => v.digest)).toEqual([
    "43258cff783fe7036d8a43033f830adfc60ec037382473548ac742b888292777",
    "1adb3cb35193af74318258f99f97edd4a18a9c7dc6037341a88b31c8c389479c"]);
  for (const v of canonical) {
    expect(canonicalBytes(JSON.parse(v.input))).toBe(v.bytes);
    expect(h(JSON.parse(v.input))).toBe(v.digest);
  }
  expect(requests.map(x => x.digest)).toEqual([
    "0eacfdd87fb55f11644434aa4eed7b78814e0f6edaf58bf68c0e91e2adffd9dd",
    "e74f21ec8271a9465635d937d0d4f112197a7e855137eec7946d09dc658df7e0",
    "1f52a46caf2c70a7e01d6ba05aca32f384c264d94b61c9ce56a403e3fcbbd112"]);
  for (const v of requests) {
    expect(h(JSON.parse(v.text))).toBe(canonical[0].digest);
    expect(studioIdentity(core).wireDigest(v.method, v.text)).toBe(v.digest);
  }
  for (const value of [{ a: undefined }, [undefined], "\ud800", NaN, Array(1)]) {
    const result = (() => { try { return h(value); } catch (e) { return e; } })();
    expect(result).toBeInstanceOf(LinkedRefusal);
    expect(result.code).toBe("invalid_input");
  }
});
it("preserves scene-only identity, opaque revision and full base separately from reviewedBase", () => {
  const { batch, acceptance, views, revision } = read("fixtures/scene.json");
  expect(views).toEqual({});
  expect(studioIdentity(core).scene("catalogue","roster")).toEqual({ documentId: batch.documentId, viewId: batch.viewId });
  expect(revision).toBe("001");
  expect(batch.documentId).toBe("document:studio-" + h(["catalogue","roster"]));
  expect(batch.viewId).toBe("view:scene-" + h([batch.documentId,"instance",1]));
  expect(JSON.parse(canonicalBytes(batch)).base).toEqual({ revision: 0, projectDigest: "a".repeat(64),
    viewHeads: { [batch.viewId]: "b".repeat(64) } });
  expect(acceptance.reviewedBase).toBe("a".repeat(64));
  expect(batch.ops).toEqual([add,connect,set,{ ...set, op: "test" }]);
});
it("verifies every reviewed byte with Core", () => {
  for (const [name,digest] of Object.entries(read("sha256.json"))) {
    expect(sha256Hex(file(name))).toBe(digest);
    if (name.startsWith("fixtures/")) expect(file(name)).toBe(canonicalBytes(read(name)));
  }
});
