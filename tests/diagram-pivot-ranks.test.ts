import { describe, expect, it } from "vitest";
import {
  occurrenceKey,
  rankFacts,
  rankTable,
  rankedOccurrence,
} from "../src/diagram-pivot/codecs.js";
import type { Rank, Refused } from "../src/diagram-pivot/codecs.js";

// RED `codec-keys` with ranks (NOTE-diagram-pivot.r5.md §8 E2 row: `ranks` 50;
// §2.3 rank 0 is the only rank the first lots build). The canonical view layer
// owns the live ranks and the high-water mark; the port reads them. Owner
// decision 12/12: a rank above 0 is designed, not built, and is refused with
// `codec-occurrence-repeated`; a retired rank 0 is never reused
// (`codec-occurrence-unresolved`).

const OCCURRENCE = "k1ynfzf4hgxc3msuueynevyfpsde";

function rank(overrides: Partial<Rank> = {}): Rank {
  return { recordRef: "ent-1", live: [0], highWater: 0, ...overrides };
}

function refusalOf(result: unknown): Refused {
  expect(result).toMatchObject({ status: "refused" });
  return result as Refused;
}

function codesOf(result: unknown): string[] {
  return refusalOf(result).diagnostics.map((diagnostic) => diagnostic.code);
}

function tableOf(ranks: readonly Rank[]) {
  const result = rankTable(ranks);
  expect(result).toMatchObject({ status: "ok" });
  if (result.status !== "ok") throw new Error("unreachable");
  return result.table;
}

describe("codec-keys: the rank table reads the view layer's facts", () => {
  it("defaults an absent record to rank 0 live at high-water 0", () => {
    const table = tableOf([]);
    expect(rankFacts(table, "ent-1")).toMatchObject({ recordRef: "ent-1", live: [0], highWater: 0, retired: [] });
    expect(rankedOccurrence(table, { viewId: "view-1", recordRef: "ent-1" })).toMatchObject({ status: "ok", key: OCCURRENCE });
  });

  it("carries live ranks, the high-water mark and the retired ranks", () => {
    const live = tableOf([]);
    expect(rankFacts(live, "ent-1")).toMatchObject({ live: [0], highWater: 0, retired: [] });
    const retired = tableOf([rank({ live: [], highWater: 0 })]);
    expect(rankFacts(retired, "ent-1")).toMatchObject({ live: [], highWater: 0, retired: [0] });
    expect(Object.isFrozen(rankFacts(retired, "ent-1"))).toBe(true);
  });

  it("refuses a rank above 0 with the closed repeat code (owner decision 12/12)", () => {
    const repeatedLive = refusalOf(rankTable([rank({ live: [1], highWater: 1 })]));
    expect(repeatedLive.diagnostics[0]!.code).toBe("codec-occurrence-repeated");
    expect(repeatedLive.diagnostics[0]!.path).toBe("ranks[0].live");
    const repeatedWater = refusalOf(rankTable([rank({ highWater: 1 })]));
    expect(repeatedWater.diagnostics[0]!.code).toBe("codec-occurrence-repeated");
    expect(repeatedWater.diagnostics[0]!.path).toBe("ranks[0].highWater");
    expect(codesOf(rankTable([rank({ live: [0, 2], highWater: 2 })]))).toEqual(["codec-occurrence-repeated"]);
  });

  it("refuses a malformed entry or a repeated record by name", () => {
    expect(codesOf(rankTable("ranks" as never))).toEqual(["codec-input-invalid"]);
    expect(codesOf(rankTable([rank({ recordRef: "" })]))).toEqual(["codec-input-invalid"]);
    expect(codesOf(rankTable([rank({ live: "0" as never })]))).toEqual(["codec-input-invalid"]);
    expect(codesOf(rankTable([rank({ highWater: 0.5 })]))).toEqual(["codec-input-invalid"]);
    const retired = rank({ live: [] });
    const duplicated = rankTable([retired, retired]);
    expect(codesOf(duplicated)).toEqual(["codec-input-invalid"]);
    expect(refusalOf(duplicated).diagnostics[0]!.path).toBe("ranks[1].recordRef");
  });

  it.each([
    ["an unknown field", { ...rank({ live: [] }), extra: true }, "extra"],
    ["duplicate live ranks", rank({ live: [0, 0] }), "live"],
    ["the explicitly encoded default", rank(), "live"],
  ])("refuses %s", (_name, entry, field) => {
    expect(rankTable([entry])).toMatchObject({
      status: "refused",
      diagnostics: [{ code: "codec-input-invalid", path: `ranks[0].${field}` }],
    });
  });

  it("accepts the pre-draw state and refuses a live rank above that high-water mark", () => {
    const table = tableOf([rank({ live: [], highWater: -1 })]);
    expect(rankFacts(table, "ent-1")).toMatchObject({ live: [], highWater: -1, retired: [] });
    expect(codesOf(rankedOccurrence(table, { viewId: "view-1", recordRef: "ent-1" })))
      .toEqual(["codec-occurrence-unresolved"]);
    expect(codesOf(rankTable([rank({ highWater: -1 })]))).toEqual(["codec-input-invalid"]);
    expect(codesOf(rankTable([rank({ live: [], highWater: -2 })]))).toEqual(["codec-input-invalid"]);
  });
});

describe("codec-keys: addressing an occurrence through the table", () => {
  it("returns the occurrenceKey of a live rank 0", () => {
    const table = tableOf([]);
    expect(rankedOccurrence(table, { viewId: "view-1", recordRef: "ent-1", n: 0 }))
      .toMatchObject({ status: "ok", key: OCCURRENCE });
    expect(rankedOccurrence(table, { viewId: "view-1", recordRef: "ent-1" }))
      .toMatchObject({ status: "ok", key: OCCURRENCE });
    expect((occurrenceKey({ viewId: "view-1", recordRef: "ent-1" }) as { key: string }).key).toBe(OCCURRENCE);
  });

  it("refuses a retired rank 0 and a rank above 0 with distinct codes", () => {
    const retired = tableOf([rank({ live: [], highWater: 0 })]);
    const unresolved = refusalOf(rankedOccurrence(retired, { viewId: "view-1", recordRef: "ent-1" }));
    expect(unresolved.diagnostics[0]!.code).toBe("codec-occurrence-unresolved");
    expect(unresolved.diagnostics[0]!.path).toBe("ranks[ent-1]");
    const table = tableOf([]);
    expect(codesOf(rankedOccurrence(table, { viewId: "view-1", recordRef: "ent-1", n: 1 })))
      .toEqual(["codec-occurrence-repeated"]);
    expect(codesOf(rankedOccurrence(table, { viewId: "view-1", recordRef: "ent-1", n: -1 })))
      .toEqual(["codec-input-invalid"]);
  });

  it("reads an absent record as rank 0 live, never as unresolved", () => {
    const table = tableOf([rank({ recordRef: "ent-9", live: [] })]);
    expect(rankedOccurrence(table, { viewId: "view-1", recordRef: "ent-1" }))
      .toMatchObject({ status: "ok", key: OCCURRENCE });
  });
});
