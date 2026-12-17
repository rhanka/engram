import { describe, expect, it } from "vitest";
import { formatKey, parseKey, LinkedRefusal, type LogicalKey } from "../src/retrieval/linked/index.js";

const base: LogicalKey = { namespace: "example-catalog", entryId: "ALPHA", kind: "record", localId: "seed" };
const prefix = "engram:example-catalog/ALPHA/";
const invalid = () => expect.objectContaining({ code: "invalid_input" });

describe("linked-keys", () => {
  it.each(["entry", "record", "assertion", "presentation"] as const)("round trips %s without normalization", kind => {
    const localId = kind === "entry" ? "" : "aZ09-._~ /%2f!'()*é💡e\u0301";
    const key = { ...base, kind, localId };
    const encoded = kind === "entry" ? "" : "aZ09-._~%20%2F%252f%21%27%28%29%2A%C3%A9%F0%9F%92%A1e%CC%81";
    expect(formatKey(key)).toBe(prefix + kind + "/" + encoded);
    expect(parseKey(formatKey(key))).toEqual(key);
  });

  it("encodes each boundary once and preserves literal percent sequences", () => {
    const key = { ...base, namespace: "a/b", entryId: "B?#", localId: "%41" };
    expect(formatKey(key)).toBe("engram:a%2Fb/B%3F%23/record/%2541");
    expect(parseKey(formatKey(key))).toEqual(key);
  });

  it("rejects a null key with invalid_input", () => {
    expect(() => formatKey(null as never)).toThrow(invalid());
  });

  it("rejects null input to parseKey with invalid_input", () => {
    expect(() => parseKey(null as never)).toThrow(invalid());
  });

  it.each([
    "", "ALPHA", "ALPHA/seed", "ENGRAM:x/A/entry/", "x:x/A/entry/", "engram:/A/entry/",
    "engram:x//entry/", "engram:%78/A/entry/", "engram:x/%41/entry/", "engram:x/A/%65ntry/",
    ...["entry", "entry/seed", "record/", "assertion/", "presentation/", "Record/a", "link/a",
      "record/a/b", "record/a/", "record/a?b", "record/a#b", "record/é", "record/!", "record/a\n",
      "record/%2f", "record/%c3%A9", "record/%7E", "record/%61", "record/%", "record/%A",
      "record/%GG", "record/%C0%AF", "record/%ED%A0%80", "record/%F4%90%80%80", "record/\uD800",
    ].map(tail => prefix + tail),
  ])("rejects noncanonical input %#", input => {
    expect(() => parseKey(input)).toThrow(invalid());
  });

  it.each([
    { namespace: "" }, { entryId: "" }, { kind: "entry" }, { kind: "other" }, { localId: "" },
    { entryId: "\uDC00" }, { namespace: "\uD800" }, { localId: "\uDFFF" }, { localId: 1 },
    { kind: "entry", localId: undefined }, { namespace: null },
  ])("refuses ambiguous or malformed components %#", patch => {
    expect(() => formatKey({ ...base, ...patch } as LogicalKey)).toThrow(invalid());
  });

  it("does not leak a native decoding error", () => {
    expect(() => parseKey(prefix + "record/%FF")).toThrow(LinkedRefusal);
  });
});
