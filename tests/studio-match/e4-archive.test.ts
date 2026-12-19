import { expect, it } from "vitest";
import { buildOfflineArchive, readOfflineArchive } from "../../src/studio-match/archive.js";
import { archiveAliases } from "../../src/studio-match/archive-alignments.js";
import { approved, digest, emptyLogDigest, fixture, members, refused, zip } from "./e4-fixtures.js";
import { replayReview } from "../../src/studio-match/review.js";
import { decide, pair } from "./e3-fixtures.js";

const observation = (id: string) =>
  `{"digest":"${"b".repeat(64)}","field":"priority","id":"ob-${id}","locator":"sheet:A1","revision":"v1","source":"X"}`;
const assertion = (id: string, priority: boolean) =>
  `{"ends":[{"entity":"B1","role":"source"},{"entity":"S1","role":"target"}],"evidence":[${observation(id)}],"grade":"Verified","id":"${id}","qualifiers":{"priority":${priority}},"type":"realization"}`;
const ontologyJson = '{"aliases":[],"classes":[{"fields":["tier"],"id":"business-process"},{"fields":[],"id":"business-service"}],' +
  '"entities":[{"fields":{"tier":1},"id":"B1","label":"Process","type":"business-process"},{"fields":{},"id":"S1","label":"Service","type":"business-service"}],' +
  `"linkAlignments":[],"links":[${assertion("R3", true)},${assertion("R8", false)}],"predicates":[{"fields":["priority"],"id":"realization","roles":["source","target"]}],"profile":"archimate@2"}`;
const evolutionJson = `{"comparisonId":"demo-comparison","snapshots":[{"digest":"${"c".repeat(64)}","id":"v1"}]}`;

it("writes the independently specified member bytes and manifest in deterministic ZIP order", () => {
  const input = fixture();
  const bytes = buildOfflineArchive(input);
  const table = `"members":[{"name":"ontology.json","sha256":"${digest(ontologyJson)}"}]`;
  const unsigned = `{"decisionDigest":"${emptyLogDigest}","engramVersion":"0.33.0","inventories":[{"digest":"${"a".repeat(64)}","revision":"v1","source":"X"}],${table},"schema":"studio.offline-archive/1","scope":"demo"}`;
  const manifestJson = `{"archiveDigest":"${digest(unsigned)}",${unsigned.slice(1)}`;
  const literal = zip([
    { name: "manifest.json", bytes: Buffer.from(manifestJson) },
    { name: "ontology.json", bytes: Buffer.from(ontologyJson) },
  ]);
  expect(Buffer.from(bytes)).toEqual(Buffer.from(literal));
  expect(Buffer.from(buildOfflineArchive(input))).toEqual(Buffer.from(literal));
  expect(Buffer.from(buildOfflineArchive({
    ...input, ontology: { ...input.ontology, entities: [...input.ontology.entities].reverse(), links: [...input.ontology.links].reverse() },
  }))).toEqual(Buffer.from(literal));
  expect(readOfflineArchive(bytes)).toEqual({ ontology: JSON.parse(ontologyJson), manifest: JSON.parse(manifestJson) });
});

it("adds only the optional evolution payload and its manifest digest entry", () => {
  const input = fixture();
  const plain = members(buildOfflineArchive(input));
  const selected = buildOfflineArchive(input, { includeEvolution: true });
  expect(members(selected).map(member => member.name)).toEqual(["manifest.json", "ontology.json", "evolution.json"]);
  expect(plain.map(member => member.name)).toEqual(["manifest.json", "ontology.json"]);
  expect(Buffer.from(plain[1]!.bytes).toString()).toBe(ontologyJson);
  expect(Buffer.from(members(selected)[1]!.bytes).toString()).toBe(ontologyJson);
  expect(Buffer.from(members(selected)[2]!.bytes).toString()).toBe(evolutionJson);
  const { manifest, evolution } = readOfflineArchive(selected);
  expect(manifest.members).toEqual([
    { name: "ontology.json", sha256: digest(ontologyJson) },
    { name: "evolution.json", sha256: digest(evolutionJson) },
  ]);
  expect(evolution).toEqual(JSON.parse(evolutionJson));
  refused(() => buildOfflineArchive({ ...input, evolution: undefined }, { includeEvolution: true }), "unavailable_data", "evolution_unavailable");
});

it("keeps approved correspondences for authorized sources and omits the review journal", () => {
  const input = approved();
  const bytes = buildOfflineArchive(input);
  expect(readOfflineArchive(bytes).ontology.aliases).toEqual([[["X", "B1"], ["Y", "P1"]]]);
  expect(readOfflineArchive(bytes).manifest.inventories.map(row => row.source)).toEqual(["X", "Y"]);
  expect(readOfflineArchive(buildOfflineArchive(approved(false))).ontology.aliases).toEqual([]);
  expect(members(bytes).map(row => row.name)).toEqual(["manifest.json", "ontology.json"]);
  expect(Buffer.from(bytes).toString()).not.toMatch(/rev-1|synthetic|2026-12-18|approved/);
  expect(readOfflineArchive(bytes).manifest.decisionDigest).toBe(digest(
    `[{"evidenceDigest":"${input.log[0]!.evidenceDigest}","pairId":"approved","reason":"synthetic","reviewer":"rev-1","schema":"studio.match-decision/1","seq":1,"time":"2026-12-18T10:00:01Z","undoes":null,"verdict":"accept"}]`,
  ));
});

it("preserves only direct, compatible, accepted link alignments between authorized sources", () => {
  const input = approved();
  const pairs = [
    ...input.pairs,
    pair("p1", ["X", "R3"], ["Y", "G7"], { kind: "link" }),
    pair("p2", ["X", "R8"], ["Y", "G7"], { kind: "link" }),
    pair("p3", ["X", "R3"], ["Y", "G9"], { kind: "link", reason: "missing_proof" }),
    pair("p4", ["X", "R8"], ["Z", "H2"], { kind: "link" }),
    pair("p5", ["Z", "H3"], ["Y", "G9"], { kind: "link" }),
    pair("p6", ["X", "R8"], ["Y", "G9"], { kind: "link" }),
    pair("p7", ["Y", "G7"], ["X", "R3"], { kind: "link" }),
  ];
  const log = pairs.slice(1).reduce((acc, p) => decide(acc, pairs, p.candidate.pairId,
    p.candidate.pairId === "p6" ? "reject" : "accept"), [...input.log]);
  const bytes = buildOfflineArchive({ ...input, pairs, log, reviewed: replayReview(pairs, log) });
  expect(readOfflineArchive(bytes).ontology.linkAlignments).toEqual([
    [["X", "R3"], ["Y", "G7"]], [["X", "R8"], ["Y", "G7"]],
  ]);
});

it("preserves declared fields, observation IDs and nonalphabetical role order", () => {
  const input = fixture(), { ontology } = input;
  const link = ontology.links[0]!;
  const bytes = buildOfflineArchive({
    ...input, ontology: {
      ...ontology,
      classes: [...ontology.classes, { id: "unused", fields: [] }],
      predicates: [{ id: "realization", fields: ["priority", "observedAt"], roles: ["worker", "process"] }],
      links: [{
        ...link, ends: [{ role: "worker", entity: "S1" }, { role: "process", entity: "B1" }],
        qualifiers: { priority: false, observedAt: "2026-11-07T00:00:00Z" },
        evidence: [{ ...link.evidence[0]!, id: "ob-z", field: "observedAt" }, { ...link.evidence[0]!, id: "ob-a" }],
      }],
    },
  });
  const archived = readOfflineArchive(bytes).ontology;
  expect(archived.classes.map(row => row.id)).toEqual(["business-process", "business-service", "unused"]);
  expect(archived.links[0]).toMatchObject({
    id: "R8", ends: [{ role: "worker", entity: "S1" }, { role: "process", entity: "B1" }],
    qualifiers: { observedAt: "2026-11-07T00:00:00Z", priority: false },
    evidence: [{ id: "ob-a", field: "priority" }, { id: "ob-z", field: "observedAt" }],
  });
});

const reverseKeys = <T>(v: T): T => Array.isArray(v) ? v.map(reverseKeys) as T
  : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).reverse().map(([k, x]) => [k, reverseKeys(x)])) as T : v;

it("produces identical archive bytes under reversed keys and shuffled pairs, log, aliases and inventories", () => {
  const base = approved();
  const inventories = [...base.inventories, { source: "X", revision: "v2", digest: "d".repeat(64) }, { source: "Z", revision: "v1", digest: "e".repeat(64) }];
  const pairs = [
    ...base.pairs, pair("e2", ["Y", "P1"], ["Z", "Q1"]), pair("e3", ["X", "S1"], ["Y", "T1"]),
    pair("l1", ["X", "R3"], ["Y", "G7"], { kind: "link" }), pair("l2", ["X", "R8"], ["Y", "G7"], { kind: "link" }),
  ];
  const ids = ["approved", "e2", "e3", "l1", "l2"];
  const log = ids.reduce((acc, id) => decide(acc, pairs, id, "accept"), [] as typeof base.log);
  const evolution = { comparisonId: "demo-comparison", snapshots: [{ id: "v2", digest: "f".repeat(64) }, ...base.evolution!.snapshots] };
  const full = { ...base, inventories, pairs, log, reviewed: replayReview(pairs, log), evolution };
  const expected = buildOfflineArchive(full, { includeEvolution: true });
  const shuffledPairs = [...pairs].reverse();
  const permuted = reverseKeys({
    ...full, inventories: [...inventories].reverse(), pairs: shuffledPairs, reviewed: replayReview(shuffledPairs, log),
    evolution: { ...evolution, snapshots: [...evolution.snapshots].reverse() },
    ontology: { ...full.ontology, classes: [...full.ontology.classes].reverse(), entities: [...full.ontology.entities].reverse(), links: [...full.ontology.links].reverse() },
  });
  expect(Buffer.from(buildOfflineArchive(permuted, { includeEvolution: true }))).toEqual(Buffer.from(expected));
  const revLog = [...ids].reverse().reduce((acc, id) => decide(acc, shuffledPairs, id, "accept"), [] as typeof base.log);
  const alt = buildOfflineArchive({ ...full, pairs: shuffledPairs, log: revLog, reviewed: replayReview(shuffledPairs, revLog) }, { includeEvolution: true });
  expect(Buffer.from(members(alt)[1]!.bytes)).toEqual(Buffer.from(members(expected)[1]!.bytes));
  const canonicalAliases = readOfflineArchive(expected).ontology.aliases;
  expect(archiveAliases([...canonicalAliases].reverse().map(g => [...g].reverse()), inventories)).toEqual(canonicalAliases);
});
