import { describe, expect, it, vi } from "vitest";
import { LinkedRefusal, type RefusalCode } from "../src/retrieval/linked/index.js";
import { buildLexicalShard } from "../src/retrieval/linked/literal.js";
import { createLinkedSearch } from "../src/retrieval/linked/ranking.js";

function block(entryKey: string) {
  return { entryKey, shard: buildLexicalShard([
    { key: entryKey, sourceOrdinal: 0, name: "rain", kind: "weather", extra: "" },
  ]) };
}
const binding = (key: string) => ({ destinationKey: key, subjectRefs: [] });

async function refused(request: Promise<unknown>, code: RefusalCode) {
  await expect(request).rejects.toBeInstanceOf(LinkedRefusal);
  await expect(request).rejects.toMatchObject({ code });
}

describe("linked-cancel", () => {
  it("rejects malformed signals", async () => {
    const search = createLinkedSearch("sky", [], binding);
    for (const signal of [null, {}, { aborted: 1 }]) {
      await refused(search("rain", { signal: signal as never }), "invalid_input");
    }
  });

  it("rejects an already aborted request before validating the limit, even for an empty scope", async () => {
    const search = createLinkedSearch("sky", [], binding);
    const signal = AbortSignal.abort();
    await refused(search("rain", { signal }), "cancellation");
    await refused(search("rain", { signal, limit: 0 }), "cancellation");
  });

  it("yields between blocks and discards accumulated hits on cancellation", async () => {
    const controller = new AbortController();
    const second = block("south");
    const read = vi.spyOn(second.shard.dictionary, "forEach");
    const search = createLinkedSearch("sky", [block("north"), second], binding);
    setTimeout(() => controller.abort(), 0);
    await refused(search("rain", { signal: controller.signal }), "cancellation");
    expect(read).not.toHaveBeenCalled();
    expect(await search("rain")).toMatchObject({ complete: true, total: 2 });
  });

  it("stops before binding if the final shard read aborts the request", async () => {
    const controller = new AbortController();
    const { entryKey, shard } = block("north");
    const source = { ...shard, get rows() { controller.abort(); return shard.rows; } };
    const bind = vi.fn(binding);
    const search = createLinkedSearch("sky", [{ entryKey, shard: source }], bind);
    await refused(search("rain", { signal: controller.signal }), "cancellation");
    expect(bind).not.toHaveBeenCalled();
  });

  it("discards the page if binding aborts the request", async () => {
    const controller = new AbortController();
    const search = createLinkedSearch("sky", [block("north")], key => {
      controller.abort();
      return binding(key);
    });
    await refused(search("rain", { signal: controller.signal }), "cancellation");
  });
});
