import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { LinkedRefusal } from "../../src/retrieval/linked/refusal.js";
import { createContinuumReader } from "../../src/togaf/slices.js";

const read = (path: string) => JSON.parse(readFileSync(path, "utf8"));
const discovery = read("profiles/togaf/0.1.0/discovery.json");
const { coordinates } = read("tests/fixtures/togaf/reviews.json");
const header = { coordinates, decisionDigest: "d".repeat(64), evidenceDigest: "e".repeat(64) };
function setup() {
  const { nodes, edges } = read("tests/fixtures/togaf/blocks.json"), hidden = new Set<string>();
  const access = { header, enabled: true, governed: true, member: true, grid: true, graph: true, catalogue: true,
    allows: (_kind: string, id: string) => !hidden.has(id) };
  const data = { header, nodes, links: edges.map((e: any) => ({ ...e, active: true })), coverage: "complete" as const };
  const page = vi.fn(async () => data);
  const reader = createContinuumReader(discovery, header, () => ({ ...access }), page);
  return { ...reader, hidden, access, data, page };
}
async function refuses(result: Promise<unknown>, code: string) {
  const error = await result.catch(e => e);
  expect(error).toBeInstanceOf(LinkedRefusal);
  expect(error).toMatchObject({ code });
}

it("returns just typed visible refs, ordered levels and active continuum IDs on one plateau", async () => {
  const { slice, data } = setup();
  data.nodes[6].level = "foundation"; // Admitted cross-level guidance under the default policy.
  data.links.push({ ...data.links[7], id: "inactive", active: false });
  const handle = expect.stringMatching(/^[a-f0-9]{64}$/);
  expect(await slice("T")).toStrictEqual({
    plateauId: "T", levels: ["foundation", "common-systems", "industry", "organization-specific"],
    blocks: [
      { id: "aF", type: "ABB", row: "Architecture", level: "foundation", handle },
      { id: "a1", type: "ABB", row: "Architecture", level: "common-systems", handle },
      { id: "s1", type: "SBB", row: "Solutions", level: "foundation", handle },
    ],
    relations: [
      { id: "r8", predicate: "guides", from: "a1", to: "s1" },
      { id: "r9", predicate: "specializesAbb", from: "a1", to: "aF" },
    ],
    coverage: { status: "complete", reasons: [], total: 3 },
  });
});

it("filters each relation and both ends before matching or counting", async () => {
  for (const id of ["a1", "s1", "r8"]) {
    const { slice, hidden } = setup();
    hidden.add(id);
    const result = await slice("T");
    expect(result.relations.map(r => r.id)).toEqual(id === "a1" ? [] : ["r9"]);
    expect(result.coverage.total).toBe(id === "r8" ? 3 : 2);
  }
});

it("falls back on an empty authorized plateau even with other visible blocks", async () => {
  const { open, hidden, access } = setup();
  for (const id of ["aF", "a1", "s1"]) hidden.add(id);
  expect((await open("T")).view).toBe("graph");
  access.graph = false;
  expect((await open("T")).view).toBe("catalogue");
});

it("rejects stale authority and foreign pages, including colliding IDs", async () => {
  for (const key of Object.keys(coordinates)) {
    const { slice, access, page } = setup();
    access.header = { ...header, coordinates: { ...coordinates, [key]: key === "revision" ? 8 : "f".repeat(64) } };
    await refuses(slice("T"), "stale_snapshot");
    expect(page).not.toHaveBeenCalled();
  }
  for (const drift of [{ coordinates: { ...coordinates, tenant: "other" } },
    { coordinates: { ...coordinates, bundleDigest: "a".repeat(64) } },
    { evidenceDigest: "a".repeat(64) }, { decisionDigest: "a".repeat(64) }]) {
    const { slice, data } = setup();
    data.header = { ...header, ...drift };
    await refuses(slice("T"), "stale_snapshot");
  }
});

it("binds handles to one reader, reauthorizes on drill and strips paths", async () => {
  const { slice, drill, hidden, access } = setup();
  const handle = (await slice("T")).blocks[1]!.handle;
  expect(await drill("T", handle)).toStrictEqual({ id: "a1", type: "ABB", label: "Lookup contract" });
  await refuses(setup().drill("T", handle), "permission_loss");
  hidden.add("a1");
  await refuses(drill("T", handle), "permission_loss");
  access.member = false;
  await refuses(drill("T", handle), "permission_loss");
});

it("checks cancellation and authority around the bounded host read", async () => {
  const { slice, page, access } = setup();
  await refuses(slice("T", AbortSignal.abort()), "cancellation");
  expect(page).not.toHaveBeenCalled();
  const controller = new AbortController();
  const pending = slice("T", controller.signal);
  controller.abort();
  await refuses(pending, "cancellation");
  expect(page).toHaveBeenCalledWith({ header, plateauId: "T", limit: 256, signal: controller.signal });
  const stale = slice("T");
  access.header = { ...header, coordinates: { ...coordinates, snapshot: "next" } };
  await refuses(stale, "stale_snapshot");
  access.header = header;
  const revoked = slice("T");
  access.member = false;
  await refuses(revoked, "permission_loss");
});

it("admits only block types, including solution specializations", async () => {
  const { slice, data } = setup();
  data.nodes.push({ ...data.nodes[6], id: "s2" }, { ...data.nodes[6], id: "x", node_type: "other" });
  data.links.push({ id: "rs", source: "s2", target: "s1", relation: "specializesSbb", active: true });
  const view = await slice("T");
  expect(view.blocks.map(b => b.id)).toEqual(["aF", "a1", "s1", "s2"]);
  expect(view.relations.at(-1)).toEqual({ id: "rs", predicate: "specializesSbb", from: "s2", to: "s1" });
});
