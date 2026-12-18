import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { LinkedRefusal } from "../../src/retrieval/linked/refusal.js";
import { TogafRefusal } from "../../src/togaf/diagnostics.js";
import { createContinuumReader } from "../../src/togaf/slices.js";

const read = (path: string) => JSON.parse(readFileSync(path, "utf8"));
const discovery = read("profiles/togaf/0.1.0/discovery.json");
const { coordinates } = read("tests/fixtures/togaf/reviews.json");
const header = { coordinates, decisionDigest: "d".repeat(64), evidenceDigest: "e".repeat(64) };
const { nodes } = read("tests/fixtures/togaf/blocks.json");
const info = { views: [{ id: "continuum", family: "graph", version: "0.1.0" }] };
const access = { header, enabled: true, governed: true, member: true, grid: true,
  graph: true, catalogue: true, allows: () => true };
function setup(overrides = {}) {
  const page = vi.fn(async () => ({ header, nodes, links: [], coverage: "complete" as const }));
  return { reader: createContinuumReader(discovery, header, () => ({ ...access, ...overrides }), page), page };
}

it("advertises only lot 1's continuum and opens the populated grid first", async () => {
  const options = { grid: true }, { reader } = setup(options);
  const opening = await reader.open("T");
  expect(opening).toStrictEqual({ info, view: "continuum" });
  opening.info.views.length = 0;
  expect(await reader.open("T")).toStrictEqual({ info, view: "continuum" });
  const pending = reader.open("T");
  options.grid = false;
  expect(await pending).toStrictEqual({ info, view: "graph" });
});

it.each(["enabled", "governed", "member", "plateau"])("withholds discovery without %s access", async key => {
  const { reader, page } = setup(key === "plateau" ? { allows: (_: string, id: string) => id !== "T" } : { [key]: false });
  expect(await reader.open("T")).toStrictEqual({ info: { views: [] }, view: "graph" });
  const result = await reader.slice("T").catch(e => e);
  expect(result).toBeInstanceOf(LinkedRefusal);
  expect(result.code).toBe("permission_loss");
  expect(page).not.toHaveBeenCalled();
});

it("negotiates only authorized fallbacks, even when no view is available", async () => {
  for (const [graph, catalogue, view] of [[true, true, "graph"], [false, true, "catalogue"], [false, false, null]]) {
    const { reader, page } = setup({ grid: false, graph, catalogue });
    expect(await reader.open("T")).toStrictEqual({ info, view });
    expect(page).not.toHaveBeenCalled();
  }
});

it("checks the release template and native pin before invoking the host", () => {
  const host = vi.fn();
  const extra = { ...discovery, info: { views: [...info.views, { id: "other" }] } };
  const badPin = (change: object) => ({ ...header, coordinates: { ...coordinates, ...change } });
  const pack = { code: "togaf-pack-invalid", path: "pack", subjectRef: "pack[0]" };
  const review = { code: "togaf-evidence-invalid", path: "review", subjectRef: "snapshot" };
  function check(template: unknown, pins: typeof header, diagnostic: typeof pack) {
    try { createContinuumReader(template, pins, host, host); }
    catch (error) {
      expect(error).toBeInstanceOf(diagnostic === pack ? TogafRefusal : LinkedRefusal);
      expect(error).toMatchObject({ code: "invalid_input", diagnostics: [{ severity: "error", ...diagnostic }] });
      return;
    }
    expect.fail("accepted invalid discovery binding");
  }
  check(extra, header, pack);
  for (const key of ["nativeDigest", "manifestDigest", "bundleDigest"]) check(discovery, badPin({ [key]: "" }), pack);
  check(discovery, badPin({ nativeDigest: "f".repeat(64), tenant: "" }), pack);
  for (const key of ["tenant", "dataset", "model", "ontologyEntry", "snapshot"])
    for (const value of ["", ["x"]]) check(discovery, badPin({ [key]: value }), review);
  for (const revision of [0, 1.5]) check(discovery, badPin({ revision }), review);
  for (const key of ["decisionDigest", "evidenceDigest"]) check(discovery, { ...header, [key]: "" }, review);
  expect(host).not.toHaveBeenCalled();
});

it("pins the initial scope even if the caller later mutates its own header", async () => {
  const current = structuredClone(header), page = vi.fn();
  const reader = createContinuumReader(discovery, current, () => ({ ...access, grid: false, header: current }), page);
  current.coordinates.snapshot = "replacement";
  const error = await reader.open("T").catch(e => e);
  expect(error).toBeInstanceOf(LinkedRefusal);
  expect(error.code).toBe("stale_snapshot");
  expect(page).not.toHaveBeenCalled();
});

it("never infers exact totals from unknown or partial inventories", async () => {
  for (const coverage of ["unknown", "partial"] as const) {
    const reader = createContinuumReader(discovery, header, () => access, async () => ({ header, nodes, links: [], coverage }));
    expect((await reader.slice("T")).coverage).toStrictEqual({
      status: coverage, reasons: ["inventory-" + coverage], total: null,
    });
  }
});

it("bounds both collections even if the host over-delivers", async () => {
  const many = Array.from({ length: 257 }, (_, i) => ({ ...nodes[4], id: String(i) }));
  const links = many.map(({ id }) => ({ id, source: "a1", target: "aF", relation: "specializesAbb", active: true }));
  const over = createContinuumReader(discovery, header, () => access, async () =>
    ({ header, nodes: many, links: [], coverage: "unknown" }));
  expect((await over.slice("T")).coverage).toEqual({ status: "unknown", reasons: ["inventory-unknown", "limit"], total: null });
  for (const blocks of [true, false]) {
    const reader = createContinuumReader(discovery, header, () => access, async () =>
      ({ header, nodes: blocks ? many : nodes, links: blocks ? [] : links, coverage: "complete" }));
    const result = await reader.slice("T");
    expect(blocks ? result.blocks : result.relations).toHaveLength(256);
    expect(result.coverage).toStrictEqual({ status: "partial", reasons: ["limit"], total: null });
  }
});
