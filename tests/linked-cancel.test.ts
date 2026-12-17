import { describe, expect, it, vi } from "vitest";
import { buildLexicalShard } from "../src/retrieval/linked/literal.js";
import { createLinkedSearch } from "../src/retrieval/linked/ranking.js";

function block(entryKey: string) {
  return { entryKey, shard: buildLexicalShard([
    { key: entryKey, sourceOrdinal: 0, name: "rain", kind: "weather", extra: "" },
  ]) };
}
const binding = (key: string) => ({ destinationKey: key, subjectRefs: [] });
const cancelled = { code: "cancellation" };

describe("linked-cancel", () => {
  it("rejects an already aborted request even for an empty scope", async () => {
    const search = createLinkedSearch("sky", [], binding);
    await expect(search("rain", { signal: AbortSignal.abort() })).rejects.toMatchObject(cancelled);
  });

  it("yields between blocks and discards accumulated hits on cancellation", async () => {
    const controller = new AbortController();
    const second = block("south");
    const read = vi.spyOn(second.shard.dictionary, "forEach");
    const search = createLinkedSearch("sky", [block("north"), second], binding);
    setTimeout(() => controller.abort(), 0);
    await expect(search("rain", { signal: controller.signal })).rejects.toMatchObject(cancelled);
    expect(read).not.toHaveBeenCalled();
    expect(await search("rain")).toMatchObject({ complete: true, total: 2 });
  });
});
