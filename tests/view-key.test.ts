import { describe, expect, it } from "vitest";
import { decodeViewKey, encodeViewKey, VIEW_KEY_MAX_UNITS, type ViewKeyParts } from "../src/sheet-ontology/view-key.js";

// A2 (NOTE §3): a child bucket of `view:<viewId>` spells `<bucket>:<N>:<viewId>:<id>`, `N` being the viewId's
// UTF-16 length in positive canonical decimal, so a delimiter-bearing id round-trips under the §1 200-unit ceiling.
const CODES = ["invalid-key", "malformed-length", "key-too-long"];
const key = (p: ViewKeyParts): string => { const b = encodeViewKey(p); return b.ok ? b.key : `refused-${b.code}`; };
const read = (k: string): string => { const r = decodeViewKey(k); return r.ok ? [r.parts.bucket, r.parts.viewId, r.parts.id].join("|") : `refused-${r.code}`; };

describe("A2 view-scoped row keys (`view-key`)", () => {
  it("reads `N` as the viewId's UTF-16 length so delimiter-bearing ids round-trip", () => {
    const parts: ViewKeyParts[] = [{ bucket: "occ", viewId: "document:demo", id: "e1" }, { bucket: "summary", viewId: "v:1", id: "a:b" },
      { bucket: "pocc", viewId: "view.1/x", id: "e-1:2.3" }, { bucket: "group", viewId: "g:g", id: "d::e" }];
    expect(parts.map(key)).toEqual(["occ:13:document:demo:e1", "summary:3:v:1:a:b", "pocc:8:view.1/x:e-1:2.3", "group:3:g:g:d::e"]);
    // The prefix, not the delimiter, carries the boundary: decode returns the exact parts of each spelling.
    expect(parts.map((p) => read(key(p)))).toEqual(parts.map((p) => `${p.bucket}|${p.viewId}|${p.id}`));
    // So the spelling is canonical: every admitted key re-encodes to its own bytes.
    expect(parts.map(key).map((k) => { const r = decodeViewKey(k); return r.ok ? key(r.parts) : `refused-${r.code}`; })).toEqual(parts.map(key));
  });

  it("refuses a malformed length prefix instead of falling back to delimiter splitting", () => {
    expect(["occ:0:v:1", "occ:01:v:x", "occ:x:v:1", "occ:2:v:1", "occ:3:v:1", "occ:1:vv:1", "occ:5:v:1:a", "occ:300:a", "occ::v:1"].map(read))
      .toEqual(Array(9).fill("refused-malformed-length"));
  });

  it("admits exactly 200 units, refuses longer keys and keeps every refusal in the closed union", () => {
    const viewId = "0123456789", id = "x".repeat(182), parts: ViewKeyParts = { bucket: "occ", viewId, id };
    expect([VIEW_KEY_MAX_UNITS, encodeViewKey(parts)]).toEqual([200, { ok: true, key: `occ:10:${viewId}:${id}` }]);
    expect(read(`occ:10:${viewId}:${id}`)).toBe(`occ|${viewId}|${id}`);
    expect([encodeViewKey({ ...parts, id: `${id}x` }), read(`occ:10:${viewId}:${id}x`)]).toEqual([{ ok: false, code: "key-too-long" }, "refused-key-too-long"]);
    expect(["", "occ", ":1:v:x", "occ 1:v:x"].map(read)).toEqual(Array(4).fill("refused-invalid-key"));
    expect([{ viewId: "", id: "a" }, { viewId: "v", id: "" }, { bucket: "o:c", viewId: "v", id: "a" }].map((p) => key({ bucket: "occ", ...p })))
      .toEqual(["refused-malformed-length", "refused-invalid-key", "refused-invalid-key"]);
    expect(["occ:300:a", "occ:10:" + "x".repeat(190)].map((k) => read(k).slice(8)).every((c) => CODES.includes(c))).toBe(true);
  });

  it("refuses malformed runtime inputs without throwing or round-trip leaks", () => {
    const badParts: unknown[] = [null, undefined, 42, [], {}, { bucket: "occ", id: "x" },
      { viewId: "v", id: "x" }, { bucket: "occ", viewId: "v" }, { bucket: "occ", viewId: 42, id: "x" },
      { bucket: 42, viewId: "v", id: "x" }, { bucket: "occ", viewId: "v", id: 42 }];
    expect(badParts.map((p) => encodeViewKey(p as ViewKeyParts))).toEqual(Array(badParts.length).fill({ ok: false, code: "invalid-key" }));
    expect([null, undefined, 42, {}].map((k) => decodeViewKey(k as string))).toEqual(Array(4).fill({ ok: false, code: "invalid-key" }));
  });
});
