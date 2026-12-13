import { describe, expect, it } from "vitest";
import { checkLedger, codecKindOf, occurrenceKey, readLedger } from "../src/diagram-pivot/codecs.js";
import type { LedgerEntry, Refused } from "../src/diagram-pivot/codecs.js";

// RED `codec-ledger` (NOTE-diagram-pivot.r5.md §2.6 and §8 E2 row: `ledger` 90):
// one entry per foreign object or connector, sorted by foreign id and sealed in
// the state; a key is recomputed, never trusted; live entries pair foreign ids
// and keys one to one, else `codec-binding-conflict` and `unverified`; a retired
// entry stays and is never rebound. A key above rank 0 is designed, not built
// (owner decision 12/12): refused with `codec-occurrence-repeated`.

const KEY_ENT1 = "k1ynfzf4hgxc3msuueynevyfpsde";
const KEY_ENT2 = "k1fwhyxmybj3rjdyg7wyqzu37a2h";

function keyFor(recordRef: string): string {
  const result = occurrenceKey({ viewId: "view-1", recordRef });
  expect(result).toMatchObject({ status: "ok" });
  return (result as { key: string }).key;
}

function entry(overrides: Partial<LedgerEntry> = {}): LedgerEntry {
  return {
    foreignId: "f-1",
    key: KEY_ENT1,
    viewId: "view-1",
    recordRef: "ent-1",
    n: 0,
    retired: false,
    ...overrides,
  };
}

function refusalOf(result: unknown): Refused {
  expect(result).toMatchObject({ status: "refused" });
  return result as Refused;
}

function codesOf(result: unknown): string[] {
  return refusalOf(result).diagnostics.map((diagnostic) => diagnostic.code);
}

describe("codec-ledger: the entries", () => {
  it("accepts a sorted, recomputed ledger and returns its entries", () => {
    const entries = [entry(), entry({ foreignId: "f-2", key: KEY_ENT2, recordRef: "ent-2" })];
    const result = checkLedger(entries);
    expect(result).toMatchObject({ status: "ok" });
    if (result.status !== "ok") throw new Error("unreachable");
    expect(result.entries).toEqual(entries);
  });

  it("sorts by foreign id in Unicode code point order and refuses anything else", () => {
    const sorted = checkLedger([
      entry({ foreignId: "a-first" }),
      entry({ foreignId: "\uFFFD-replacement", key: keyFor("ent-2"), recordRef: "ent-2" }),
      entry({ foreignId: "\u{1F600}-emoji", key: keyFor("ent-3"), recordRef: "ent-3" }),
    ]);
    expect(sorted).toMatchObject({ status: "ok" });
    const unsorted = checkLedger([
      entry({ foreignId: "b" }),
      entry({ foreignId: "a", key: KEY_ENT2, recordRef: "ent-2" }),
    ]);
    expect(codesOf(unsorted)).toEqual(["codec-input-invalid"]);
    expect(refusalOf(unsorted).diagnostics[0]!.path).toBe("bindings[1].foreignId");
  });

  it("refuses a malformed entry by name", () => {
    const cases: Array<[unknown, string]> = [
      [entry({ foreignId: "" }), "bindings[0].foreignId"],
      [entry({ key: "k1short" }), "bindings[0].key"],
      [entry({ viewId: "" }), "bindings[0].viewId"],
      [entry({ recordRef: "" }), "bindings[0].recordRef"],
      [entry({ n: -1 }), "bindings[0].n"],
      [entry({ retired: "no" as never }), "bindings[0].retired"],
      [{ ...entry(), extra: true }, "bindings[0].extra"],
    ];
    for (const [value, path] of cases) {
      const result = checkLedger([value]);
      expect(codesOf(result)).toEqual(["codec-input-invalid"]);
      expect(refusalOf(result).diagnostics[0]!.path).toBe(path);
    }
    expect(codesOf(checkLedger("bindings" as never))).toEqual(["codec-input-invalid"]);
  });

  it("recomputes the key of each entry and refuses a rank above 0", () => {
    expect(codesOf(checkLedger([entry({ key: "k1" + "a".repeat(26) })]))).toEqual(["codec-key-collision"]);
    expect(codesOf(checkLedger([entry({ viewId: "view-2" })]))).toEqual(["codec-key-collision"]);
    expect(codesOf(checkLedger([entry({ n: 1 })]))).toEqual(["codec-occurrence-repeated"]);
    expect(codecKindOf("codec-occurrence-repeated")).toBe("refused");
  });

  it("refuses a rank above 0 on the entry itself, before the key is recomputed", () => {
    // M06 of REPORT-port-E2 §9: the entry's rank rule and `verifyOccurrenceKey`'s
    // rank rule both refuse n > 0 under the same code, so one entry carrying
    // both faults is what tells the two layers apart. A malformed key is what
    // recomputation reports (`codec-input-invalid` at `.key`); the entry's own
    // check names `.n` and stops before recomputation can run.
    const both = checkLedger([entry({ n: 1, key: "k1short" })]);
    expect(codesOf(both)).toEqual(["codec-occurrence-repeated"]);
    expect(refusalOf(both).diagnostics[0]!.path).toBe("bindings[0].n");
    expect(refusalOf(both).diagnostics[0]!.message).toContain("rank above 0");
    // The same entry at rank 0 is refused by the key layer instead.
    expect(codesOf(checkLedger([entry({ key: "k1short" })]))).toEqual(["codec-input-invalid"]);
  });
});

describe("codec-ledger: live pairing and retirement", () => {
  it("refuses one live foreign id under two keys, and one live key under two ids", () => {
    const twoKeys = checkLedger([entry(), entry({ key: KEY_ENT2, recordRef: "ent-2" })]);
    expect(twoKeys.status).toBe("unverified");
    if (twoKeys.status !== "unverified") throw new Error("unreachable");
    expect(twoKeys.diagnostics[0]!.code).toBe("codec-binding-conflict");
    expect(twoKeys.diagnostics[0]!.kind).toBe("unverified");
    expect(codecKindOf("codec-binding-conflict")).toBe("unverified");
    const twoIds = checkLedger([entry({ foreignId: "f-1" }), entry({ foreignId: "f-2" })]);
    expect(twoIds.status).toBe("unverified");
    if (twoIds.status !== "unverified") throw new Error("unreachable");
    expect(twoIds.diagnostics[0]!.code).toBe("codec-binding-conflict");
  });

  it("keeps a retired entry and never rebinds its key or its foreign id", () => {
    const retiredOnly = checkLedger([entry({ retired: true })]);
    expect(retiredOnly).toMatchObject({ status: "ok" });
    const reboundKey = checkLedger([entry({ foreignId: "f-1", retired: true }), entry({ foreignId: "f-2" })]);
    expect(reboundKey.status).toBe("unverified");
    if (reboundKey.status !== "unverified") throw new Error("unreachable");
    expect(reboundKey.diagnostics[0]!.code).toBe("codec-binding-conflict");
    const reboundId = checkLedger([entry({ retired: true }), entry({ key: KEY_ENT2, recordRef: "ent-2" })]);
    expect(reboundId.status).toBe("unverified");
  });

  it("separates the structural read from the pairing verdict", () => {
    const conflict = [entry({ foreignId: "f-1" }), entry({ foreignId: "f-2" })];
    expect(checkLedger(conflict).status).toBe("unverified");
    expect(readLedger(conflict, "bindings")).toMatchObject({ status: "ok" });
    expect(codesOf(readLedger([entry({ n: 1 })], "bindings"))).toEqual(["codec-occurrence-repeated"]);
    expect(refusalOf(readLedger([entry({ n: 1 })], "state.payload.bindings")).diagnostics[0]!.path)
      .toBe("state.payload.bindings[0].n");
  });

  it("rejects duplicate retired foreign IDs after structural reading", () => {
    const entries = [entry({ retired: true }), entry({ retired: true, key: KEY_ENT2, recordRef: "ent-2" })];
    expect(readLedger(entries, "bindings")).toMatchObject({ status: "ok" });
    expect(checkLedger(entries)).toMatchObject({
      status: "unverified",
      diagnostics: [{ code: "codec-binding-conflict" }],
    });
  });
});
