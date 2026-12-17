import { describe, expect, it } from "vitest";
import { buildAssertionIndex, type AssertionInput, type AssertionVisit } from "../src/retrieval/linked/assertions.js";
import { type EntryPin, parseKey } from "../src/retrieval/linked/index.js";
import { neighbors, walk, type WalkSource } from "../src/retrieval/linked/walk.js";
import fixture from "./fixtures/linked/three-graphs.json";

const pins = fixture.entries.map(e => e.binding as EntryPin);
const [first, second] = fixture.entries;
const owner = first!.graph.key, other = second!.graph.key;
const record = (id: string) => owner.replace("entry/", "record/" + id);
const edge = (id: string, source: string, target: string, relation = "p", status = "ok") =>
  ({ owner, id, source, target, relation, status });
const ids = (visits: readonly AssertionVisit[]) => visits.map(v => parseKey(v.assertion.key).localId);

async function graph(rows: AssertionInput[]) {
  const index = await buildAssertionIndex({ pins, stubs: [] }, rows);
  const batches: string[][] = [];
  const source: WalkSource = {
    snapshot: "b".repeat(64),
    blocks: () => [{ owner, block: "local" }, { owner, block: "local" }],
    async read({ keys }) {
      batches.push([...keys]);
      return { neighbors: key => [...index.neighbors(key)].reverse() };
    },
  };
  return { source, batches };
}

describe("linked-walk", () => {
  it("orders entire layers by seed rank, parent, endpoint, predicate and claim in UTF-16 order", async () => {
    const rows = [
      edge("late", "A", "a"), edge("z", "Z", "y", "a"), edge("A", "Z", "y", "a"),
      edge("b", "Z", "y", "Z"), edge("c", "Z", "x", "z"), edge("loop", "x", "x"),
      edge("viaY", "y", "m"), edge("viaX", "x", "m"), edge("back", "x", "Z"),
      edge("other", "a", "B"), edge("deep", "m", "a"), edge("short", "a", "t"),
      edge("long", "m", "t"), edge("end", "m", "n"),
    ];
    for (const input of [rows, rows.slice().reverse()]) {
      const { source, batches } = await graph(input);
      const result = await walk(source, ["Z", "A", "Z"].map(record), { hops: 4 });
      expect(result).toMatchObject({ snapshot: "b".repeat(64), complete: true, partial: false, reasons: [] });
      expect(ids(result.assertions)).toEqual([
        "c", "b", "A", "z", "late", "back", "viaX", "loop", "viaY", "other", "short", "deep", "end", "long",
      ]);
      expect(result.vertices.map(v => [parseKey(v.key).localId, v.distance, v.seedRank, ids(v.path)])).toEqual([
        ["Z", 0, 0, []], ["A", 0, 1, []], ["x", 1, 0, ["c"]], ["y", 1, 0, ["b"]],
        ["a", 1, 1, ["late"]], ["m", 2, 0, ["c", "viaX"]], ["B", 2, 1, ["late", "other"]],
        ["t", 2, 1, ["late", "short"]], ["n", 3, 0, ["c", "viaX", "end"]],
      ]);
      expect(batches).toEqual([["Z", "A"], ["x", "y", "a"], ["m", "B", "t"], ["n"]].map(a => a.map(record)));
    }
  });

  it("retains each incident claim once in both directions and traverses a self-loop out first", async () => {
    const { source, batches } = await graph([edge("ab", "a", "b"), edge("ba", "b", "a"), edge("aa", "a", "a")]);
    const result = await walk(source, [record("a")], { direction: "both", hops: 4 });
    expect(ids(result.assertions)).toEqual(["aa", "ab", "ba"]);
    expect(result.assertions.map(v => v.traversed)).toEqual(["out", "out", "in"]);
    expect(batches).toEqual([[record("a")], [record("b")]]);
  });

  it("filters before discovery and treats a one-step boundary as complete", async () => {
    const { source, batches } = await graph([
      edge("in", "b", "a"), edge("old", "a", "c", "p", "old"), edge("q", "a", "d", "q"),
      edge("ok", "a", "e"), edge("next", "e", "f"), { owner, id: "none", source: "a", target: "g", relation: "p" },
    ]);
    const filters = { predicates: ["p"], statuses: ["ok"] };
    const result = await walk(source, [record("a")], filters);
    expect(ids(result.assertions)).toEqual(["ok", "next"]);
    expect(batches).toEqual([[record("a")], [record("e")]]);
    const one = await neighbors(source, record("a"), filters);
    expect(one.complete).toBe(true);
    expect(ids(one.assertions)).toEqual(["ok"]);
    const incoming = await neighbors(source, record("a"), { direction: "in" });
    expect(ids(incoming.assertions)).toEqual(["in"]);
    expect(incoming.vertices[1]!.path).toMatchObject([{ traversed: "in", reached: record("b") }]);
    expect((await neighbors(source, record("a"), { predicates: [] })).assertions).toEqual([]);
  });

  it("narrows seeds, declaring blocks and reached entries before they can spend budget", async () => {
    const { source, batches } = await graph([
      edge("ok", "a", "z"),
      { owner: other, source_ref: record("a"), relation_type: "p", target_ref: owner, id: "outside" },
      { owner, source_ref: record("a"), relation_type: "p", target_ref: other, id: "cross" },
    ]);
    source.blocks = () => [{ owner: other, block: "hidden" }, { owner, block: "local" }];
    const result = await walk(source, [other, record("a")], { scope: [owner], entries: 1, seeds: 1 });
    expect(result.complete).toBe(true);
    expect(ids(result.assertions)).toEqual(["ok"]);
    expect(batches).toEqual([[record("a")], [record("z")]]);
  });

  it("uses parent key order after a layer discovered its vertices in reverse key order", async () => {
    const { source } = await graph([
      edge("sA", "s", "A"), edge("sB", "s", "B"), edge("Az", "A", "z"), edge("Ba", "B", "a"),
      edge("zx", "z", "x"), edge("ax", "a", "x"),
    ]);
    const result = await walk(source, [record("s")], { hops: 3 });
    expect(ids(result.assertions)).toEqual(["sA", "sB", "Az", "Ba", "ax", "zx"]);
    expect(ids(result.vertices.at(-1)!.path)).toEqual(["sB", "Ba", "ax"]);
  });

  it("keeps the original filters while a read is pending", async () => {
    const { source } = await graph([edge("shown", "a", "b"), edge("hidden", "a", "c", "q")]);
    const predicates = ["p"], scope = [owner], statuses = ["ok"];
    const pending = walk(source, [record("a")], { predicates, scope, statuses });
    predicates.push("q");
    scope.length = statuses.length = 0;
    expect(ids((await pending).assertions)).toEqual(["shown"]);
  });

  it("does no incident work at zero hops or with no seeds", async () => {
    const { source } = await graph([]);
    source.blocks = () => { throw new Error("unexpected directory lookup"); };
    const start = record("a");
    const result = await walk(source, [start, start], { hops: 0 });
    expect(result.vertices).toEqual([{ key: start, distance: 0, seedRank: 0, path: [] }]);
    expect(result.assertions).toEqual([]);
    expect(result.complete).toBe(true);
    expect((await walk(source, [])).vertices).toEqual([]);
  });
});
