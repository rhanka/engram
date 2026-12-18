import { expect, it } from "vitest";
import { blockCandidates, type Inventory } from "../../src/studio-match/index.js";
import { entity, link, policy, rows, side } from "./fixtures.js";

function stores(prefix: string, count: number) {
  return side(prefix, Array.from({ length: count }, (_, i) => entity(prefix + i, "Store")));
}

it("skips oversized terms before expanding 5,000 × 5,000 labels and counts both blocked passes", () => {
  // Check the boundary on a small product first, even if the cap regresses.
  const small = blockCandidates(stores("A", 1), stores("B", 2), { ...policy, termMax: 2 });
  expect(small.skipped.term_limit).toBe(1);
  expect(small.skipped.pairs).toBe(2);
  expect(rows(small.pairs)).toEqual(["A0 B0 token", "A0 B1 token"]);
  const large = blockCandidates(stores("A", 5000), stores("B", 5000), policy);
  expect(large.pairs).toEqual([]);
  expect(large.skipped).toEqual({ missing_type: 0, missing_predicate: 0, term_limit: 1,
    token_limit: 1, hub_limit: 0, budget_limit: 0, pairs: 50_000_000 });
});

it("charges each whole product before deduplication and discloses every over-budget block", () => {
  const a = stores("A", 2), b = stores("B", 2);
  const fit = blockCandidates(a, b, { ...policy, termMax: 4, pairBudget: 4 });
  expect(rows(fit.pairs)).toEqual(["A0 B0 term", "A0 B1 term", "A1 B0 term", "A1 B1 term"]);
  expect(fit.skipped).toMatchObject({ term_limit: 0, budget_limit: 1, pairs: 4 });
  const over = blockCandidates(a, b, { ...policy, pairBudget: 3 });
  expect(over.pairs).toEqual([]);
  expect(over.skipped).toMatchObject({ budget_limit: 2, pairs: 8 });
});

it("shares the budget across native entity and link IDs and ordered parallel link products", () => {
  const make = (s: string) => side(s, [entity("X"), entity("Y")],
    [link("common", "X", "Y"), link(s, "X", "Y")]);
  const a = make("A"), b = make("B");
  const native = blockCandidates(a, b, { ...policy, pairBudget: 2 });
  expect(rows(native.pairs)).toEqual(["X X native", "Y Y native"]);
  expect(native.skipped).toMatchObject({ budget_limit: 2, pairs: 5 });
  const short = blockCandidates(a, b, { ...policy, pairBudget: 6 });
  expect(rows(short.pairs)).toEqual(["X X native", "Y Y native", "common common native"]);
  expect(short.skipped).toMatchObject({ budget_limit: 1, pairs: 4 });
  expect(blockCandidates(a, b, { ...policy, pairBudget: 7 }).pairs).toHaveLength(6);
});

it("charges frozen neighbour products and link checks even when target pairs are absent", () => {
  const make = (s: string) => side(s, [entity("X"), entity(s + 1), entity(s + 2)],
    [link(s + 1, "X", s + 1), link(s + 2, "X", s + 2)]);
  const out = blockCandidates(make("A"), make("B"), { ...policy, neighbours: true, pairBudget: 4 });
  expect(rows(out.pairs)).toEqual(["X X native"]);
  expect(out.skipped).toMatchObject({ hub_limit: 0, budget_limit: 2, pairs: 8 });
});

it("keeps selection deterministic under row, alias and mapping permutations, even on a tight budget", () => {
  const make = (s: string) => side(s, [entity(s + 1, "Z", "module", ["Beta", "Alpha"]),
    entity(s + 2, "Alpha", "component", ["Gamma", "Beta"]), entity(s + 3, "Index", "service")],
    [link(s + 1, s + 1, s + 3), link(s + 2, s + 2, s + 3, "calls")]);
  function permute(x: Inventory) {
    return { ...x, classes: new Map([...x.classes].reverse()), predicates: new Map([...x.predicates].reverse()),
      links: [...x.links].reverse(), entities: [...x.entities].reverse().map(e =>
        ({ ...e, aliases: e.aliases && [...e.aliases].reverse() })) };
  }
  const a = make("A"), b = make("B");
  for (const pairBudget of [5, 23, 100]) {
    const config = { ...policy, pairBudget };
    const out = blockCandidates(a, b, config);
    expect(out.pairs.length).toBeGreaterThan(0);
    expect(blockCandidates(permute(a), permute(b), config)).toEqual(out);
    expect(blockCandidates(b, permute(a), config).pairs.map(p => p.pairId)).toEqual(out.pairs.map(p => p.pairId));
  }
});

it("rejects a large parallel product without materializing link pairs", () => {
  const make = (s: string, n: number) => side(s, [entity("X")],
    Array.from({ length: n }, (_, i) => link(s + i, "X", "X")));
  const check = (n: number) => blockCandidates(make("A", n), make("B", n), { ...policy, pairBudget: 2 });
  expect(check(2).skipped.pairs).toBe(4);
  const out = check(5000);
  expect(rows(out.pairs)).toEqual(["X X native"]);
  expect(out.skipped).toMatchObject({ budget_limit: 1, pairs: 25_000_000 });
});

it("orders native singleton blocks independently of input order", () => {
  const a = side("A", [entity("Z"), entity("A")]);
  const b = side("B", [...a.entities].reverse());
  for (const [x, y] of [[a, b], [b, a]] as const) {
    const out = blockCandidates(x, y, { ...policy, pairBudget: 1 });
    expect(rows(out.pairs)).toEqual(["A A native"]);
    expect(out.skipped).toMatchObject({ budget_limit: 1, pairs: 1 });
  }
});
