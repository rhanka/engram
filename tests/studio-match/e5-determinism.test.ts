import { expect, it } from "vitest";
import { buildOfflineArchive, readOfflineArchive } from "../../src/studio-match/archive.js";
import {
  archiveEvolution, buildEvolutionGraph, diffReviewedStates, replayEvolutionGraph,
  type EvolutionGraph,
} from "../../src/studio-match/evolution.js";
import { replayReview } from "../../src/studio-match/review.js";
import { digest, emptyLogDigest, members } from "./e4-fixtures.js";
import { canonicalJson, pin } from "./e5-fixtures.js";

const reverseKeys = <T>(v: T): T => Array.isArray(v) ? v.map(reverseKeys) as T
  : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).reverse().map(([k, x]) => [k, reverseKeys(x)])) as T : v;

it("matches independently computed literal evolution JSON and hashes under reversed keys and shuffled inputs", () => {
  const inv = [pin("X", "v1", "a")];
  const v1OntJson = '{"aliases":[],"classes":[{"fields":["tier"],"id":"bp"}],'
    + '"entities":[{"fields":{"tier":1},"id":"B1","label":"One","type":"bp"}],"linkAlignments":[],"links":[],"predicates":[],"profile":"p@1"}';
  const v2OntJson = '{"aliases":[],"classes":[{"fields":["tier"],"id":"bp"}],'
    + '"entities":[{"fields":{"tier":2},"id":"B1","label":"One","type":"bp"}],"linkAlignments":[],"links":[],"predicates":[],"profile":"p@1"}';
  const h1 = digest(v1OntJson);
  const h2 = digest(v2OntJson);
  const d1 = digest(`{"decisionDigest":"${emptyLogDigest}","hash":"${h1}","inventories":[{"digest":"${"a".repeat(64)}","revision":"v1","source":"X"}]}`);
  const d2 = digest(`{"decisionDigest":"${emptyLogDigest}","hash":"${h2}","inventories":[{"digest":"${"a".repeat(64)}","revision":"v1","source":"X"}]}`);
  const expectedGraphJson = `{"base":${v1OntJson},"checkpoints":["v1","v2"],"edges":[`
    + `{"changes":[{"after":{"fields":{"tier":2}},"before":{"fields":{"tier":1}},"id":"B1","kind":"field_edit","target":"entity"}],`
    + `"child":"v2","childDigest":"${d2}","childHash":"${h2}","parent":"v1","parentDigest":"${d1}","parentHash":"${h1}"}],`
    + `"head":"v2","nodes":[`
    + `{"decisionDigest":"${emptyLogDigest}","hash":"${h1}","id":"v1","inventories":[{"digest":"${"a".repeat(64)}","revision":"v1","source":"X"}]},`
    + `{"decisionDigest":"${emptyLogDigest}","hash":"${h2}","id":"v2","inventories":[{"digest":"${"a".repeat(64)}","revision":"v1","source":"X"}]}],`
    + `"root":"v1","schema":"studio.evolution-graph/1"}`;
  const expectedEvoJson = `{"comparisonId":"cmp-1","graph":${expectedGraphJson},"snapshots":[{"digest":"${h1}","id":"v1"},{"digest":"${h2}","id":"v2"}]}`;

  const s1 = { id: "v1", ontology: JSON.parse(v1OntJson), inventories: inv, decisionDigest: emptyLogDigest };
  const s2 = { id: "v2", ontology: JSON.parse(v2OntJson), inventories: inv, decisionDigest: emptyLogDigest };
  const graph = buildEvolutionGraph({ root: "v1", head: "v2", states: [s1, s2], transitions: [{ parent: "v1", child: "v2" }] });
  expect(canonicalJson(graph)).toBe(expectedGraphJson);

  const permuted = buildEvolutionGraph(reverseKeys({
    root: "v1", head: "v2", states: [s2, s1], checkpoints: ["v2", "v1"], transitions: [{ parent: "v1", child: "v2" }],
  }));
  expect(canonicalJson(permuted)).toBe(expectedGraphJson);

  const replayed = replayEvolutionGraph(JSON.parse(expectedGraphJson) as EvolutionGraph);
  expect(replayed.headHash).toBe(h2);
  expect(canonicalJson(replayed.head)).toBe(v2OntJson);

  const zipBytes = buildOfflineArchive({
    scope: "demo", engramVersion: "0.33.0", inventories: inv,
    ontology: { profile: "p@1", classes: [{ id: "bp", fields: ["tier"] }], predicates: [], entities: [{ id: "B1", type: "bp", label: "One", fields: { tier: 2 } }], links: [] },
    pairs: [], log: [], reviewed: replayReview([], []),
    evolution: archiveEvolution("cmp-1", permuted),
  }, { includeEvolution: true });
  const zipMembers = members(zipBytes);
  expect(Buffer.from(zipMembers[1]!.bytes).toString("utf8")).toBe(v2OntJson);
  expect(Buffer.from(zipMembers[2]!.bytes).toString("utf8")).toBe(expectedEvoJson);
  expect(readOfflineArchive(zipBytes).manifest.members).toEqual([
    { name: "ontology.json", sha256: h2 },
    { name: "evolution.json", sha256: digest(expectedEvoJson) },
  ]);
});

it("produces identical change sets when entity, link, split and merge inputs are shuffled", () => {
  const inv = [pin("X", "v1", "a")];
  const base = {
    profile: "p@1", classes: [{ id: "c", fields: [] }], predicates: [],
    entities: [
      { id: "A", type: "c", label: "A", fields: {} },
      { id: "B", type: "c", label: "B", fields: {} },
      { id: "C", type: "c", label: "C", fields: {} },
    ],
    links: [], aliases: [], linkAlignments: [],
  };
  const next = {
    ...base,
    entities: [
      { id: "A1", type: "c", label: "A1", fields: {} },
      { id: "A2", type: "c", label: "A2", fields: {} },
      { id: "BC", type: "c", label: "BC", fields: {} },
    ],
  };
  const s1 = { id: "v1", ontology: base, inventories: inv, decisionDigest: emptyLogDigest };
  const s2 = { id: "v2", ontology: next, inventories: inv, decisionDigest: emptyLogDigest };
  const expectedChanges = [
    { kind: "split", target: "entity", lineageId: "A", from: "A", to: ["A1", "A2"], before: base.entities[0], after: [next.entities[0], next.entities[1]] },
    { kind: "merge", target: "entity", lineageId: "BC", from: ["B", "C"], to: "BC", before: [base.entities[1], base.entities[2]], after: next.entities[2] },
  ];
  const e1 = diffReviewedStates(s1, s2, {
    splits: [{ target: "entity", from: "A", to: ["A1", "A2"] }],
    merges: [{ target: "entity", from: ["B", "C"], to: "BC" }],
  });
  const e2 = diffReviewedStates(
    { ...s1, ontology: { ...base, entities: [...base.entities].reverse() } },
    { ...s2, ontology: { ...next, entities: [...next.entities].reverse() } },
    reverseKeys({
      splits: [{ target: "entity", from: "A", to: ["A2", "A1"] }],
      merges: [{ target: "entity", from: ["C", "B"], to: "BC" }],
    }),
  );
  expect(e1.changes).toEqual(expectedChanges);
  expect(canonicalJson(e2)).toBe(canonicalJson(e1));
});
