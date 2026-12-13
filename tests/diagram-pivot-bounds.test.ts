import { describe, expect, it } from "vitest";
import {
  PULL_PAGE_BOUND,
  READ_BOUNDS,
  READ_FORBIDDEN,
  READ_LIMITS,
  checkArchiveRatio,
  checkLimit,
  codecKindOf,
  createBoundCounter,
  forbiddenRefusal,
} from "../src/diagram-pivot/codecs.js";
import type { ReadLimitName, Refused } from "../src/diagram-pivot/codecs.js";

// RED `codec-bounds` (NOTE-diagram-pivot.r4.md §7.2 guarantee 7, r3 §3): the
// reader bounds are frozen with the contract; each limit passes at the limit and
// is refused by name one over, on hand-built values no engram writer produced.
// The XML, archive and pulled readers (E4) share these counters. The pull page
// bound keeps its E1 owner (`port-check`): `bounds` reads it, never copies it.

const MiB = 1024 * 1024;

const TABLE: Record<string, number> = {
  "file.bytes": 128 * MiB,
  "pulled.responseBytes": 16 * MiB,
  "pulled.totalBytes": 256 * MiB,
  "pulled.items": 50_000,
  "pulled.pages": 500,
  "archive.entries": 4_096,
  "archive.nameBytes": 255,
  "archive.inflatedPerEntryBytes": 64 * MiB,
  "archive.inflatedTotalBytes": 512 * MiB,
  "archive.ratio": 200,
  "xml.depth": 64,
  "xml.elementsPerPart": 1_000_000,
  "xml.attributesPerElement": 256,
  "xml.nameBytes": 1_024,
  "xml.attributeBytes": 1 * MiB,
  "xml.textBytes": 8 * MiB,
  "xml.tokensPerFile": 8_000_000,
};

const CODE_BY_NAME: Record<string, string> = {
  "file.bytes": "codec-read-too-large",
  "pulled.responseBytes": "codec-read-too-large",
  "pulled.totalBytes": "codec-read-too-large",
  "pulled.items": "codec-read-too-many",
  "pulled.pages": "codec-read-too-many",
  "archive.entries": "codec-read-too-many",
  "archive.nameBytes": "codec-read-too-large",
  "archive.inflatedPerEntryBytes": "codec-read-too-large",
  "archive.inflatedTotalBytes": "codec-read-too-large",
  "archive.ratio": "codec-read-ratio",
  "xml.depth": "codec-read-too-deep",
  "xml.elementsPerPart": "codec-read-too-many",
  "xml.attributesPerElement": "codec-read-too-many",
  "xml.nameBytes": "codec-read-too-large",
  "xml.attributeBytes": "codec-read-too-large",
  "xml.textBytes": "codec-read-too-large",
  "xml.tokensPerFile": "codec-read-too-many",
};

function refusalOf(result: unknown): Refused {
  expect(result).toMatchObject({ status: "refused" });
  return result as Refused;
}

describe("codec-bounds: the frozen limits", () => {
  it("freezes the r4 §7.2 numbers with the contract", () => {
    expect(Object.isFrozen(READ_BOUNDS)).toBe(true);
    expect(Object.isFrozen(READ_LIMITS)).toBe(true);
    expect(READ_BOUNDS).toMatchObject({
      file: { bytes: 128 * MiB },
      pulled: { responseBytes: 16 * MiB, totalBytes: 256 * MiB, items: 50_000, pages: 500 },
      archive: { entries: 4_096, nameBytes: 255, inflatedPerEntryBytes: 64 * MiB, inflatedTotalBytes: 512 * MiB, ratio: 200 },
      xml: { depth: 64, elementsPerPart: 1_000_000, attributesPerElement: 256, nameBytes: 1_024, attributeBytes: MiB, textBytes: 8 * MiB, tokensPerFile: 8_000_000 },
    });
    expect(READ_LIMITS.map((entry) => entry.name).sort()).toEqual(Object.keys(TABLE).sort());
    for (const entry of READ_LIMITS) {
      expect(entry.limit, entry.name).toBe(TABLE[entry.name]);
      expect(entry.code, entry.name).toBe(CODE_BY_NAME[entry.name]);
      expect(codecKindOf(entry.code), entry.name).toBe("refused");
      expect(Object.isFrozen(entry), entry.name).toBe(true);
    }
  });

  it.each(["file", "pulled", "archive", "xml"] as const)("freezes the nested %s bounds table", (name) => {
    expect(Object.isFrozen(READ_BOUNDS[name])).toBe(true);
  });

  it("reads the pull page bound from its E1 owner instead of a second copy", () => {
    expect(PULL_PAGE_BOUND).toBe(500);
    expect(READ_BOUNDS.pulled.pages).toBe(PULL_PAGE_BOUND);
    expect(READ_LIMITS.find((entry) => entry.name === "pulled.pages")?.limit).toBe(PULL_PAGE_BOUND);
  });
});

describe("codec-bounds: each limit passes at the limit and refuses one over", () => {
  for (const [name, limit] of Object.entries(TABLE)) {
    it(`${name} accepts ${limit} and names ${CODE_BY_NAME[name]} one over`, () => {
      expect(checkLimit(name as ReadLimitName, limit)).toMatchObject({ status: "ok" });
      const refusal = refusalOf(checkLimit(name as ReadLimitName, limit + 1));
      expect(refusal.diagnostics[0]!.code).toBe(CODE_BY_NAME[name]);
      expect(refusal.diagnostics[0]!.path).toBe(name);
      expect(refusal.diagnostics[0]!.message).toContain(name);
      expect(refusal.diagnostics[0]!.kind).toBe("refused");
    });
  }

  it("refuses an unsound observation as malformed and an unknown limit as a fault", () => {
    expect(refusalOf(checkLimit("file.bytes", -1)).diagnostics[0]!.code).toBe("codec-read-malformed");
    expect(refusalOf(checkLimit("xml.depth", 2.5)).diagnostics[0]!.code).toBe("codec-read-malformed");
    expect(() => checkLimit("file.gigabytes" as never, 1)).toThrow();
    expect(() => checkLimit("nope" as never, 1)).toThrow();
  });
});

describe("codec-bounds: counters and the archive ratio", () => {
  it("accumulates charged bytes and refuses one over the total", () => {
    const counter = createBoundCounter("archive.inflatedTotalBytes");
    expect(counter.total()).toBe(0);
    expect(counter.charge(512 * MiB)).toMatchObject({ status: "ok" });
    expect(counter.total()).toBe(512 * MiB);
    const refusal = refusalOf(counter.charge(1));
    expect(refusal.diagnostics[0]!.code).toBe("codec-read-too-large");
    expect(refusal.diagnostics[0]!.path).toBe("archive.inflatedTotalBytes");
    const split = createBoundCounter("pulled.totalBytes");
    expect(split.charge(128 * MiB)).toMatchObject({ status: "ok" });
    expect(split.charge(128 * MiB)).toMatchObject({ status: "ok" });
    expect(split.charge(1)).toMatchObject({ status: "refused" });
    expect(refusalOf(createBoundCounter("pulled.totalBytes").charge(-1)).diagnostics[0]!.code)
      .toBe("codec-read-malformed");
    expect(() => createBoundCounter("file.bytes" as never)).toThrow();
  });

  it("passes a ratio of exactly 200 and refuses one more", () => {
    expect(checkArchiveRatio(1_024, 200 * 1_024)).toMatchObject({ status: "ok" });
    const refusal = refusalOf(checkArchiveRatio(1_024, 200 * 1_024 + 1));
    expect(refusal.diagnostics[0]!.code).toBe("codec-read-ratio");
    expect(refusal.diagnostics[0]!.path).toBe("archive.ratio");
    expect(refusalOf(checkArchiveRatio(0, 1)).diagnostics[0]!.code).toBe("codec-read-malformed");
    expect(checkArchiveRatio(0, 0)).toMatchObject({ status: "ok" });
  });
});

describe("codec-bounds: forbidden constructs are refused by name", () => {
  it("lists the constructs r4 §7.2 refuses and names each in its refusal", () => {
    expect(Object.isFrozen(READ_FORBIDDEN)).toBe(true);
    expect([...READ_FORBIDDEN].sort()).toEqual([
      "doctype",
      "duplicate-entry",
      "encryption",
      "entity",
      "external-target",
      "multi-disk",
      "overlapping-entry",
      "unsafe-name",
      "xinclude",
    ]);
    for (const name of READ_FORBIDDEN) {
      const refusal = refusalOf(forbiddenRefusal(name));
      expect(refusal.diagnostics[0]!.code).toBe("codec-read-forbidden");
      expect(refusal.diagnostics[0]!.message).toContain(name);
      expect(refusal.diagnostics[0]!.kind).toBe("refused");
    }
    expect(() => forbiddenRefusal("zip-bomb" as never)).toThrow();
  });
});
