import { describe, expect, it } from "vitest";
import { buildLexicalShard } from "../src/retrieval/linked/literal.js";
import { createLinkedSearch } from "../src/retrieval/linked/ranking.js";

function row(key: string, sourceOrdinal: number, name: string, extra = "", kind = "tree") {
  return { key, sourceOrdinal, name, kind, extra };
}
const west = { entryKey: "west", shard: buildLexicalShard([
  row("z", 12, "Red Oak Forest"),
  row("k", 1, "Redwood", "acorn", "oak"),
  row("q", 8, "Red/Oak"),
  row("u", 0, "Oak"),
]) };
const east = { entryKey: "east", shard: buildLexicalShard([
  row("s", 2, "Old Red Oak"),
  row("a", 12, "Red Oak Ridge"),
  row("w", 4, "Red Oak Valley"),
  row("t", 7, "Réd Oak"),
  row("b", 0, "Oak", "red"),
  row("v", 0, "Red"),
]) };
const binding = (key: string) => ({ destinationKey: "view/" + key, subjectRefs: ["ref/" + key] });

describe("linked-ranking", () => {
  it("orders four classes, then numeric ordinal and stable key, independently of shard order", async () => {
    const search = createLinkedSearch("forest", [west, east], binding);
    const page = await search("RÉD-oak");
    expect(page.hits.map(h => [h.key, h.matchClass])).toEqual([
      ["t", "exact"], ["q", "exact"],
      ["w", "prefix"], ["a", "prefix"], ["z", "prefix"],
      ["s", "substring"], ["b", "other"], ["k", "other"],
    ]);
    expect(page.hits[0]).toMatchObject({
      entryKey: "east", label: "Réd Oak", kind: "tree", destinationKey: "view/t", subjectRefs: ["ref/t"],
    });
    expect(page).toMatchObject({ total: 8, complete: true, reasons: [], snapshot: "forest" });
    expect(await search("red oak")).toEqual(page);
    expect(await createLinkedSearch("forest", [east, west], binding)("red oak")).toEqual(page);
  });

  it("requires every word across title, kind and extra, and applies both filters", async () => {
    const search = createLinkedSearch("forest", [east, west], binding);
    expect((await search("red oak corn")).hits.map(h => h.key)).toEqual(["k"]);
    expect((await search("red oak missing")).total).toBe(0);
    expect((await search("  / ")).total).toBe(0);
    const page = await search("red oak", { entries: ["west"], kinds: ["tree"] });
    expect(page.hits.map(h => h.key)).toEqual(["q", "z"]);
    expect(page.total).toBe(2);
  });
});
