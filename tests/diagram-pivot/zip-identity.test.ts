import { describe, expect, it } from "vitest";
import { readZip } from "../../src/diagram-pivot/zip-read.js";
import { writeZip } from "../../src/diagram-pivot/zip-write.js";
import { canonicalEntryIdentity, simpleCaseFold } from "../../src/diagram-pivot/zip-identity.js";
import type { Refused } from "../../src/diagram-pivot/port.js";
import { buildRawZip, storedEntry } from "./zip-fixture.js";

const enc = (s: string): Uint8Array => new TextEncoder().encode(s);

function expectRefused(res: unknown, code: string, text?: string): Refused {
  expect(res).toMatchObject({ status: "refused" });
  const ref = res as Refused;
  expect(ref.diagnostics[0]!.code).toBe(code);
  if (text) expect(ref.diagnostics[0]!.message).toContain(text);
  return ref;
}

function readPair(first: string, second: string): unknown {
  const plain = enc("same payload in both");
  return readZip(buildRawZip([storedEntry(first, plain), storedEntry(second, plain)]));
}

function writePair(first: string, second: string): unknown {
  return writeZip([
    { name: first, bytes: enc("1") },
    { name: second, bytes: enc("2") },
  ]);
}

describe("canonical entry identity: one policy for both directions", () => {
  it("folds Unicode simple case, NFC composition and a trailing slash", () => {
    expect(simpleCaseFold("ΟΔΥΣΣΕΥΣ")).toBe(simpleCaseFold("οδυσσευς"));
    expect(simpleCaseFold("\u03c2")).toBe(simpleCaseFold("\u03c3"));
    expect(canonicalEntryIdentity("Dir/É.xml")).toBe(canonicalEntryIdentity("dir/e\u0301.XML"));
    expect(canonicalEntryIdentity("a/")).toBe("a");
    expect(canonicalEntryIdentity("a/")).toBe(canonicalEntryIdentity("A"));
    expect(canonicalEntryIdentity("vue-é.xml")).toBe(canonicalEntryIdentity("VUE-E\u0301.XML"));
  });

  it("folds one code point at a time, upper then lower, never expanding", () => {
    expect(simpleCaseFold("\u017f")).toBe("s");
    expect(simpleCaseFold("\u212a")).toBe("k");
    expect(simpleCaseFold("\u212b")).toBe("\u00e5");
    expect(simpleCaseFold("\u03a3\u03c2\u03c3")).toBe("\u03c3\u03c3\u03c3");
    expect(simpleCaseFold("\u00df")).toBe("\u00df");
    expect(simpleCaseFold("\u1e9e")).toBe("\u00df");
    expect(simpleCaseFold("\u0131")).toBe("i");
    expect(simpleCaseFold("\u0130")).toBe("\u0130");
    expect(canonicalEntryIdentity("\u017f/ame.xml")).toBe(canonicalEntryIdentity("S/AME.XML"));
    expect(canonicalEntryIdentity("\u212aelvin")).toBe(canonicalEntryIdentity("kelvin"));
    expect(canonicalEntryIdentity("\u212b.xml")).toBe(canonicalEntryIdentity("\u00e5.xml"));
    expect(canonicalEntryIdentity("\u212a.xml")).toBe(canonicalEntryIdentity("k.xml"));
    expect(canonicalEntryIdentity("\u017f.xml")).toBe(canonicalEntryIdentity("s.xml"));
    expect(canonicalEntryIdentity("\u00df.xml")).not.toBe(canonicalEntryIdentity("ss.xml"));
  });

  it("refuses the simple-fold duplicates in both directions", () => {
    const pairs: readonly (readonly [string, string])[] = [
      ["\u017f-le.xml", "s-le.xml"],
      ["\u212a.xml", "k.xml"],
      ["\u212b.xml", "\u00e5.xml"],
      ["\u03c2.xml", "\u03c3.xml"],
      ["\u03a3.xml", "\u03c2.xml"],
    ];
    for (const [first, second] of pairs) {
      expectRefused(readPair(first, second), "codec-read-forbidden", "duplicate-entry");
      expectRefused(writePair(first, second), "codec-read-forbidden", "duplicate-entry");
    }
  });

  it("refuses the empty, dotted, absolute, backslash and redundant forms", () => {
    for (const bad of ["", ".", "..", "./a", "a/./b", "a//b", "a//", "/a", "\\a", "a\\b", "C:x", "c:/x", "a/../b", "..", "nul\0name"]) {
      expect(canonicalEntryIdentity(bad)).toBeNull();
    }
    expect(canonicalEntryIdentity("a/b.xml")).toBe("a/b.xml");
  });

  it("refuses named duplicates in the reader", () => {
    const pairs: readonly (readonly [string, string])[] = [
      ["A.xml", "a.xml"],
      ["dir/x", "DIR/X"],
      ["café", "cafe\u0301"],
      ["a", "a/"],
      ["Vue/É.xml", "vue/e\u0301.xml"],
    ];
    for (const [first, second] of pairs) {
      expectRefused(readPair(first, second), "codec-read-forbidden", "duplicate-entry");
    }
  });

  it("refuses named duplicates in the writer", () => {
    const pairs: readonly (readonly [string, string])[] = [
      ["A.txt", "a.TXT"],
      ["dir/x", "Dir/X"],
      ["café", "cafe\u0301"],
      ["a/", "a"],
    ];
    for (const [first, second] of pairs) {
      expectRefused(writePair(first, second), "codec-read-forbidden", "duplicate-entry");
    }
  });

  it("keeps distinct names and a lone trailing slash writable", () => {
    const written = writeZip([
      { name: "a.xml", bytes: enc("1") },
      { name: "b.xml", bytes: enc("2") },
      { name: "dir/", bytes: new Uint8Array(0) },
    ]);
    expect(written.status).toBe("ok");
    if (written.status !== "ok") return;
    const read = readZip(written.bytes);
    expect(read.status).toBe("ok");
    if (read.status !== "ok") return;
    expect(read.entries.map((entry) => entry.name)).toEqual(["a.xml", "b.xml", "dir/"]);
  });

  it("refuses redundant components in the reader and the writer", () => {
    for (const bad of ["a//b", "a/./b", "./a", "a/../b"]) {
      expectRefused(readPair(bad, "z.xml"), "codec-read-forbidden", "unsafe-name");
      expectRefused(writePair(bad, "z.xml"), "codec-read-forbidden", "unsafe-name");
    }
  });
});
