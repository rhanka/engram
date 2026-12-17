import { describe, expect, it } from "vitest";
import { buildAssertionIndex } from "../src/retrieval/linked/assertions.js";
import { LinkedRefusal, WALK_DEFAULTS, WALK_MAX, type EntryPin, type RefusalCode } from "../src/retrieval/linked/index.js";
import { neighbors, walk, type WalkOptions, type WalkSource } from "../src/retrieval/linked/walk.js";
import fixture from "./fixtures/linked/three-graphs.json";

const pins = fixture.entries.map(e => e.binding as EntryPin);
const owner = fixture.entries[0]!.graph.key, far = fixture.entries[1]!.graph.key;
const key = (id: string) => owner.replace("entry/", "record/" + id);
const [a, b, c] = [key("a"), key("b"), key("c")] as const;
const index = await buildAssertionIndex({ pins, stubs: [] }, [
  { owner, source: "a", target: "c", id: "first" }, { owner, source: "a", target: "b", id: "last" },
  { owner, source_ref: b, target_ref: far, relation_type: "p", id: "cross" },
  { owner: far, source_ref: far, target_ref: c, relation_type: "q", id: "back" },
]);
const source: WalkSource = {
  snapshot: "a".repeat(64),
  blocks: ref => [{ owner: ref === far ? far : owner, block: "live" }],
  read: async () => index,
};

async function refuses(pending: Promise<unknown>, code: RefusalCode) {
  await expect(pending).rejects.toBeInstanceOf(LinkedRefusal);
  await expect(pending).rejects.toMatchObject({ code });
}

describe("linked-walk-budgets", () => {
  it.each([
    { limit: "seeds", refs: [a, a, b], max: 1, vertices: [a], hops: 0 },
    { limit: "nodes", refs: [a], max: 2, vertices: [a, b], hops: 1 },
    { limit: "edges", refs: [a], max: 1, vertices: [a, b], hops: 1 },
    { limit: "entries", refs: [a], max: 1, vertices: [a, b, c], hops: 2 },
    { limit: "nodes", refs: [a, b], max: 1, vertices: [a], hops: 0 },
    { limit: "entries", refs: [a, far], max: 1, vertices: [a], hops: 0 },
    { limit: "seeds", refs: [a], max: 0, vertices: [], hops: 1 },
    { limit: "edges", refs: [a], max: 0, vertices: [a], hops: 1 },
  ])("reports only $limit for cut %# and keeps a connected prefix", async ({ limit, refs, max, vertices, hops }) => {
    const result = await walk(source, refs, { [limit]: max, hops });
    expect(result).toMatchObject({ complete: false, partial: true, reasons: [limit] });
    expect(result.vertices.map(v => v.key)).toEqual(vertices);
    expect(result.assertions.map(v => v.reached)).toEqual(vertices.slice(1));
  });

  it("counts only actual cuts and still admits edges between visited vertices", async () => {
    const exact = await walk(source, [a, a], { seeds: 1, nodes: 4, entries: 2, edges: 3 });
    expect(exact.assertions.map(v => v.reached)).toEqual([b, c, far]);
    expect(exact).toMatchObject({ complete: true, reasons: [] });
    const cycle = await walk(source, [a, c], { nodes: 2 });
    expect(cycle.assertions.map(v => v.reached)).toEqual([c]);
    expect(cycle.reasons).toEqual(["nodes"]);
  });

  it("uses the default seed bound with explicit undefined and charges unique seeds only", async () => {
    const refs = Array.from({ length: WALK_DEFAULTS.seeds + 1 }, (_, i) => key(String(i)));
    const result = await walk(source, [a, a, ...refs], { seeds: undefined, hops: 0 });
    expect(result.vertices.map(v => v.key)).toEqual([a, ...refs.slice(0, WALK_DEFAULTS.seeds - 1)]);
    expect(result.reasons).toEqual(["seeds"]);
  });

  it.each(Object.entries(WALK_MAX))("refuses above the %s ceiling", async (field, max) => {
    await refuses(walk(source, [a], { [field]: max + 1 }), "invalid_input");
  });

  it("validates input even before the first read", async () => {
    for (const options of [
      null, { hops: -1 }, { direction: "sideways" }, { direction: null }, { predicates: "p" },
      { statuses: [false] }, { scope: [1] }, { scope: null }, { scope: [a] },
      { scope: ["bad"] }, { signal: {} }, { predicates: Array(1) },
    ]) await refuses(walk(source, [a], options as WalkOptions), "invalid_input");
    await refuses(neighbors(source, a, null as never), "invalid_input");
    await refuses(walk(source, a as never), "invalid_input");
    await refuses(walk(source, ["malformed"], { seeds: 0 }), "invalid_input");
  });

  it("cancels before zero hops and discards earlier layers on either outcome of an interrupted read", async () => {
    await refuses(walk(source, [a], { hops: 0, signal: AbortSignal.abort() }), "cancellation");
    for (const reject of [false, true]) {
      const controller = new AbortController();
      const pending = walk({ ...source, async read({ keys }, signal) {
        if (keys.includes(b)) {
          expect(signal).toBe(controller.signal);
          controller.abort();
          if (reject) throw new Error("interrupted");
        }
        return index;
      } }, [a], { signal: controller.signal });
      await refuses(pending, "cancellation");
    }
  });

  it("launches no further reads once the reader cancels", async () => {
    const controller = new AbortController();
    const calls: string[] = [];
    const pending = walk({ ...source,
      blocks: () => [{ owner, block: "one" }, { owner, block: "two" }],
      async read({ block }) {
        calls.push(block);
        controller.abort();
        return index;
      },
    }, [a], { signal: controller.signal });
    await refuses(pending, "cancellation");
    expect(calls).toEqual(["one"]);
  });

  it("settles on cancellation even while a shared block stays pending", async () => {
    const controller = new AbortController();
    let release!: (value: typeof index) => void;
    const blocked = new Promise<typeof index>(resolve => { release = resolve; });
    const pending = walk({ ...source, read: () => blocked }, [a], { signal: controller.signal });
    controller.abort();
    try {
      await refuses(Promise.race([pending, new Promise(resolve => setTimeout(resolve, 100))]), "cancellation");
    } finally { release(index); }
  });

  it("marks an absent optional block, retains good siblings and propagates hard failures", async () => {
    const optional = { owner, block: "optional" };
    const missing: WalkSource = { ...source, blocks: () => [optional], read: async () => undefined };
    expect(await walk(missing, [a])).toMatchObject({
      complete: false, partial: true, reasons: ["optional_block"], assertions: [],
    });
    const mixed = await walk({
      ...source, blocks: () => [optional, { owner, block: "live" }],
      read: async batch => batch.block === "live" ? index : undefined,
    }, [a]);
    expect(mixed.reasons).toEqual(["optional_block"]);
    expect(mixed.assertions.map(v => v.reached)).toEqual([b, c, far]);
    for (const code of ["integrity_failure", "unavailable_data"] as const) {
      await refuses(walk({ ...source, read: async () => { throw new LinkedRefusal(code); } }, [a]), code);
    }
  });
});
