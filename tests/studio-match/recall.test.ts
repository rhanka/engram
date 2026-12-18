import { expect, it } from "vitest";
import { blockCandidates } from "../../src/studio-match/index.js";
import { entity, link, parallel, policy, side } from "./fixtures.js";

it("measures blocking recall against the full Cartesian product, including an unobservable rename", () => {
  const { a, b } = parallel();
  const left = { ...a, entities: [...a.entities, entity("D1", "Winter"), entity("I1", "Delta"),
    entity("C1", "Cluster", "module", ["Spectrum v1"]), entity("B3", "Blue")],
    links: [...a.links, link("R1", "D1", "S1"), link("R2", "B1", "C1")] };
  const right = { ...b, entities: [...b.entities, entity("D2", "Summer"), entity("I2", "Gamma"),
    entity("C2", "Spectrum v2"), entity("B4", "Blue")],
    links: [...b.links, link("G3", "D2", "S2"), link("R2", "B2", "I2")] };
  // Frozen judgments independent of blocking. Every other combination is a nonmatch.
  const entityGold = ["B1:B2", "B3:B4", "S1:S2", "D1:D2", "I1:I2", "C1:C2"];
  const linkGold = ["R3:G7", "R8:G9", "R1:G3", "R2:R2"];
  for (const neighbours of [false, true]) {
    const { pairs } = blockCandidates(left, right, { ...policy, neighbours });
    for (const kind of ["entity", "link"] as const) {
      const entities = kind === "entity";
      const records = entities ? "entities" : "links";
      const all = left[records].flatMap(x => right[records].map(y => x.id + ":" + y.id));
      const matches = all.filter(key => (entities ? entityGold : linkGold).includes(key));
      const blocked = pairs.filter(p => p.kind === kind).map(p => p.left + ":" + p.right);
      const hits = matches.filter(key => blocked.includes(key));
      expect(all).toHaveLength(entities ? 36 : 24);
      expect(matches).toHaveLength(entities ? 6 : 4);
      expect(hits.length / matches.length).toBe(entities ? (neighbours ? 5 : 4) / 6 : (neighbours ? 4 : 3) / 4);
      expect(matches.filter(key => !hits.includes(key))).toEqual(entities
        ? (neighbours ? ["I1:I2"] : ["D1:D2", "I1:I2"]) : (neighbours ? [] : ["R1:G3"]));
      expect(blocked).toHaveLength(neighbours ? 10 : entities ? 6 : 5);
    }
  }
});

it("recovers at least 90% of the gold pairs in a seeded 80 × 80 Cartesian corpus", () => {
  let seed = 993;
  function shuffled<T>(items: readonly T[]) {
    const copy = [...items];
    for (let i = copy.length - 1; i > 0; i--) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const j = seed % (i + 1);
      [copy[i], copy[j]] = [copy[j]!, copy[i]!];
    }
    return copy;
  }
  const ids = shuffled(Array.from({ length: 80 }, (_, i) => i));
  // Freeze correspondence before shuffling. Include homonyms, aliases, token-only clues and blind renames.
  const corpus = ids.map((id, i) => {
    const label = "Vault" + (id % 40);
    const x = entity("A" + i, label, "module");
    const y = entity("B" + id, i % 10 < 4 ? label : i % 10 < 7 ? label + " revised" : "Depot" + id,
      "component", i % 10 === 7 || i % 10 === 8 ? [label] : []);
    return { x, y };
  });
  const gold = new Map(corpus.map(({ x, y }) => [x.id, y.id]));
  const a = side("A", shuffled(corpus.map(r => r.x)));
  const b = side("B", shuffled(corpus.map(r => r.y)));
  const all = a.entities.flatMap(x => b.entities.map(y => ({ left: x.id, right: y.id })));
  const truth = all.filter(p => gold.get(p.left) === p.right);
  const out = blockCandidates(a, b, policy);
  const retrieved = new Set(out.pairs.map(p => p.left + ":" + p.right));
  const hits = truth.filter(p => retrieved.has(p.left + ":" + p.right));
  expect(all).toHaveLength(6400);
  expect(truth).toHaveLength(80);
  expect(hits.length / truth.length).toBeGreaterThanOrEqual(0.9);
  expect(retrieved.size).toBeLessThan(all.length / 10);
  expect(blockCandidates({ ...a, entities: shuffled(a.entities) }, { ...b, entities: shuffled(b.entities) }, policy))
    .toEqual(out);
});
