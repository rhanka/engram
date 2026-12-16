import { expect, it, vi } from "vitest";
import { READ_BOUNDS } from "../../src/diagram-pivot/bounds.js";
import { canon } from "../../src/refstd/canon.js";
import { reject, unwrap } from "../../src/refstd/codec-types.js";
import type { CodecOptions, MessageElement } from "../../src/refstd/codec-types.js";
import { decode } from "../../src/refstd/decode.js";
import { encode } from "../../src/refstd/encode.js";
import type { DeclarationRecord } from "../../src/refstd/record.js";

vi.mock("../../src/diagram-pivot/bounds.js", async (original) => {
  const module = await original<typeof import("../../src/diagram-pivot/bounds.js")>();
  return { ...module, READ_BOUNDS: { ...module.READ_BOUNDS, xml: { ...module.READ_BOUNDS.xml, tokensPerFile: 24 } } };
});

const root: DeclarationRecord = {
  kind: "element", path: "E{}packet", name: "{}packet", type: "string", min: "", max: "", nillable: false,
};
const options: CodecOptions = {
  records: [root], rootPath: root.path, namespaces: [],
  canonValue: (_datatype, value) => ({ ok: true, value }),
};
const bytes = (xml = "<packet>value</packet>") => new TextEncoder().encode(xml);
const invalid = { ok: false, code: "refstd-codec-invalid" };
const lexicalFailure = { ok: false, code: "refstd-lexical-invalid", message: "synthetic", path: root.path } as const;

it.each([
  { ...lexicalFailure, code: "invented" },
  { ...lexicalFailure, path: undefined },
  { ...lexicalFailure, ok: 0 },
  { ...lexicalFailure, extra: true },
  { ...lexicalFailure, [Symbol("extra")]: true },
  Object.defineProperty({ ...lexicalFailure }, "hidden", { value: true }),
])("r3_unwrap rejects malformed callback failures (%#)", (failure) => {
  const hostile = { ...options, canonValue: () => unwrap<never>(failure as never) };
  expect(decode(bytes(), hostile)).toMatchObject(invalid);
  expect(canon(bytes(), hostile)).toMatchObject(invalid);
});

it.each([
  () => reject("invented" as never, "synthetic"),
  () => reject("refstd-lexical-invalid", null as never),
  () => reject("refstd-lexical-invalid", "synthetic", 1 as never),
])("r3_reject refuses malformed callback failure arguments (%#)", (canonValue) => {
  expect(decode(bytes(), { ...options, canonValue })).toMatchObject(invalid);
});

it("r3_unwrap snapshots valid callback failure fields once", () => {
  const read = vi.fn((key: keyof typeof lexicalFailure) => lexicalFailure[key]);
  const failure = Object.fromEntries(Object.keys(lexicalFailure).map((key) => [key, undefined]));
  for (const key of Object.keys(lexicalFailure) as (keyof typeof lexicalFailure)[]) {
    Object.defineProperty(failure, key, { get: () => read(key) });
  }
  const result = decode(bytes(), { ...options, canonValue: () => unwrap<never>(failure as never) });
  expect(read.mock.calls.flat()).toEqual(Object.keys(lexicalFailure));
  expect(result).not.toBe(failure);
  expect(result).toEqual(lexicalFailure);
});

it("returns a closed failure when a callback throws a revoked proxy", () => {
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  const hostile = { ...options, canonValue() { throw proxy; } };
  expect(decode(bytes(), hostile)).toMatchObject(invalid);
  expect(canon(bytes(), hostile)).toMatchObject(invalid);
});

it.each([
  {},
  { ok: false, code: "invented", message: "synthetic" },
  { ok: false, code: "refstd-lexical-invalid" },
  { ok: false, code: "refstd-lexical-invalid", message: "synthetic", path: undefined },
  { ok: true, value: 1 },
  { ok: true, value: "value", [Symbol("extra")]: true },
  Object.defineProperty({ ok: true, value: "value" }, "hidden", { value: true }),
  Object.create({ ok: true, value: "value" }),
])("rejects malformed callback result (%#)", (result) => {
  const hostile = { ...options, canonValue: () => result as ReturnType<CodecOptions["canonValue"]> };
  expect(decode(bytes(), hostile)).toMatchObject(invalid);
});

it("reads callback failure fields once and returns an independent copy", () => {
  const message = vi.fn(() => "synthetic");
  const failure = { ok: false, code: "refstd-lexical-invalid", get message() { return message(); }, path: root.path } as const;
  const result = decode(bytes(), { ...options, canonValue: () => failure });
  expect(result === failure).toBe(false);
  expect(result).toEqual({ ok: false, code: "refstd-lexical-invalid", message: "synthetic", path: root.path });
  expect(message).toHaveBeenCalledTimes(1);
});

it("bounds compositor depth before building or matching the grammar", () => {
  const type = "T{}Packet";
  const records: DeclarationRecord[] = [
    { ...root, type },
    { kind: "type", path: type, content: "element-only", datatype: "" },
  ];
  let path = type;
  for (let index = 0; index < 64; index++) {
    path += "/1";
    records.push({ kind: "compositor", path, model: "sequence", min: 1, max: 1 });
  }
  records.push({ ...root, path: path + "/1", name: "{}leaf", min: 1, max: 1 });
  const message = bytes("<packet><leaf/></packet>");
  expect(decode(message, { ...options, records })).toMatchObject({ ok: false, code: "refstd-match-limit" });
  records.splice(-2, 2, { ...root, path, name: "{}leaf", min: 1, max: 1 });
  expect(decode(message, { ...options, records })).toMatchObject({ ok: true });
});

const tree: MessageElement = { path: root.path, name: root.name, carried: false, attributes: [], children: ["value"] };

it("charges aggregate tokens before reading a second shared text list", () => {
  const read = vi.fn(() => "value");
  const shared = Array<string>(12).fill("value");
  Object.defineProperty(shared, "0", { enumerable: true, get: read });
  const leaf = { ...tree, children: shared };
  expect(encode({ ...tree, children: [leaf, leaf] }, options))
    .toMatchObject({ ok: false, code: "refstd-xml-invalid", message: expect.stringContaining("tokensPerFile") });
  expect(read).toHaveBeenCalledTimes(1);
});

it("allows exactly the XML token limit, including start and end tokens", () => {
  const type = "T{}Packet";
  const config: CodecOptions = { ...options, records: [
    { ...root, type },
    { kind: "type", path: type, content: "element-only", datatype: "" },
    { ...root, path: type + "/1", name: "{}leaf", min: 0, max: "unbounded" },
  ] };
  const leaf = { ...tree, name: "{}leaf", path: type + "/1", children: [] };
  const children = Array<MessageElement>(READ_BOUNDS.xml.tokensPerFile - 2).fill(leaf);
  expect(encode({ ...tree, children }, config)).toMatchObject({ ok: true });
  expect(encode({ ...tree, children: [...children, leaf] }, config))
    .toMatchObject({ ok: false, code: "refstd-xml-invalid", message: expect.stringContaining("tokensPerFile") });
});

it("reads tree fields and child items once during encode", () => {
  const children = ["value"];
  const readItem = vi.fn(() => "value");
  Object.defineProperty(children, "0", { enumerable: true, get: readItem });
  const readChildren = vi.fn(() => children);
  expect(encode({ ...tree, get children() { return readChildren(); } }, options)).toMatchObject({ ok: true });
  expect(readChildren).toHaveBeenCalledTimes(1);
  expect(readItem).toHaveBeenCalledTimes(1);
});

it.each([
  Object.defineProperty({ ...tree }, "hidden", { value: true }),
  { ...tree, [Symbol("extra")]: true },
  { ...tree, children: Object.defineProperty(["value"], "hidden", { value: true }) },
])("rejects extra tree and list fields (%#)", (input) => {
  expect(encode(input, options)).toMatchObject(invalid);
});

it("reads original options and declaration fields once during canon", () => {
  const path = vi.fn(() => root.path);
  const record = { ...root, get path() { return path(); } };
  const namespaces = vi.fn(() => []);
  expect(canon(bytes(), { ...options, records: [record], get namespaces() { return namespaces(); } }))
    .toMatchObject({ ok: true });
  expect(path).toHaveBeenCalledTimes(1);
  expect(namespaces).toHaveBeenCalledTimes(1);
});

it("rejects hidden declaration fields", () => {
  const record = Object.defineProperty({ ...root }, "hidden", { value: true });
  expect(decode(bytes(), { ...options, records: [record] })).toMatchObject({ ok: false });
});
