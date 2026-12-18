import { expect, it } from "vitest";
import { LinkedRefusal } from "../../src/retrieval/linked/refusal.js";
import { blockCandidates, MatchRefusal, type Policy } from "../../src/studio-match/index.js";
import { entity, link, parallel, policy, rows, side } from "./fixtures.js";

it("hashes canonical qualified IDs, independent of row order and which side opens comparison", () => {
  const { a, b } = parallel();
  // SHA-256 of ["inventory",kind,[[source,domain,namespace,partition,keyKind,id],...]].
  const expected = [
    "225fd9165bbd67d667f7a616225116c4721a98e0177e9423b7966f8cc4edd3a3 R8 G9",
    "6f6f820367fef3016eec3e8aecf28209d31f531ff43621241f1d9a77ffa56e4c R3 G9",
    "82bdb2ba7c1e6abd8ab197db3e397272abae216da60aa52cea938b94ec392353 R3 G7",
    "90d6f499afc15ae6688ec9f8341bd05757884322c30e59b7a54bfe8ae37d7fe8 R8 G7",
    "c3224967cae7c265598887286cdc55486486b6a8719e83e97de50826a5898737 B1 B2",
    "c7b52b8afa86168cfcaadad043071e7ebfaea467d0985b1f02c6623c6d0208a3 S1 S2",
  ];
  const flip = (x: typeof a) => ({ ...x, entities: [...x.entities].reverse(), links: [...x.links].reverse() });
  for (const [x, y] of [[a, b], [flip(a), flip(b)], [b, flip(a)]] as const) {
    const out = blockCandidates(x, y, policy);
    expect(out.pairs.map(p => [p.pairId, ...(x.source === "A" ? [p.left, p.right] : [p.right, p.left])].join(" ")))
      .toEqual(expected);
  }
});

it("separates entity and link IDs even when both use the same opaque strings", () => {
  const a = side("A", [entity("R3", "Store")], [link("R3", "R3", "R3")]);
  const b = side("B", [entity("G7", "Store")], [link("G7", "G7", "G7")]);
  expect(blockCandidates(a, b, policy).pairs.map(p => [p.kind, p.pairId])).toEqual([
    ["entity", "04d2ae40b6b9cedae19fc0f58d215e9139aae3280c9d324fa6123c171a59cee0"],
    ["link", "82bdb2ba7c1e6abd8ab197db3e397272abae216da60aa52cea938b94ec392353"],
  ]);
});

it("never joins opaque keys by spelling alone across domains, namespaces, key origins or leading zeros", () => {
  const a = side("A", [entity("001")], [link("R1", "001", "001")]);
  const b = { ...a, source: "B" };
  for (const override of [{ domain: "other" }, { namespace: "other" }]) {
    expect(rows(blockCandidates(a, { ...b, ...override }, policy).pairs)).toEqual([]);
  }
  const local = side("B", [{ id: "001", ownerKey: true, type: "component" }, entity("1")],
    [{ ...link("R1", "1", "1"), ownerKey: true }]);
  for (const [x, y] of [[a, local], [local, a]] as const) {
    expect(rows(blockCandidates(x, y, policy).pairs)).toEqual([]);
  }
});

it("uses durable owner keys in pair identity when native IDs are absent", () => {
  const a = side("A", [{ ...entity("001", "Store"), ownerKey: true }]);
  const b = side("B", [{ ...entity("1", "Store"), ownerKey: true }]);
  expect(blockCandidates(a, b, policy).pairs).toEqual([{
    left: "001", right: "1", kind: "entity", reasons: ["term", "token"],
    pairId: "0dd202969baf7b7889cd0ecf5cf257550f16c22e42eba169466a3376662e95b8",
  }]);
});

const base = side("A", [entity("B1")]);
const other = side("B", [entity("B2")]);
const edge = link("R1", "B1", "B1");
it.each([
  ["invalid_key", side("A", [{ id: 1 as unknown as string }])],
  ["invalid_key", { ...base, domain: " " }],
  ["invalid_key", side("A", [{ id: "\ud800" }])],
  ["invalid_key", side("A", [{ id: "" }])],
  ["invalid_key", { ...base, links: [{ ...edge, id: "" }] }],
  ["invalid_key", base, { ...policy, scope: "" }],
  ["partition_denied", { ...base, partition: "Q" }],
  ["source_collision", other],
  ["duplicate_entity", side("A", [entity("B1"), entity("B1")])],
  ["duplicate_entity", side("A", [entity("B1"), { ...entity("B1"), ownerKey: true }])],
  ["duplicate_link", side("A", [entity("B1")], [edge, edge])],
  ["duplicate_link", side("A", [entity("B1")], [edge, { ...edge, ownerKey: true }])],
  ["dangling_endpoint", { ...base, links: [link("R1", "C1", "B1")] }],
  ["dangling_endpoint", { ...base, links: [link("R1", "B1", "C1")] }],
  ["invalid_limit", base, { ...policy, tokenMax: 0 }],
  ["invalid_limit", base, { ...policy, termMax: 0 }],
  ["invalid_limit", base, { ...policy, pairBudget: 1.5 }],
  ["invalid_limit", base, { ...policy, hubMax: 1.5 }],
] as const)("refuses %s", (reason, a, config?: Policy) => {
  for (const [x, y] of [[a, other], [other, a]] as const) {
    let failure: unknown;
    try { blockCandidates(x, y, config ?? policy); } catch (error) { failure = error; }
    expect(failure).toBeInstanceOf(LinkedRefusal);
    expect(failure).toBeInstanceOf(MatchRefusal);
    expect(failure).toMatchObject({ code: reason === "partition_denied" ? "permission_loss" : "invalid_input", reason });
  }
});

it("keeps native continuity through a rename and an unmapped predicate without folding opaque IDs", () => {
  const a = side("A", [entity("B1", "Vault"), entity("S1")], [link("R1", "B1", "S1")]);
  const b = side("B", [entity("B1", "Safe"), entity("b1"), entity(" S1")], [link("R1", "B1", "b1", "new")]);
  const out = blockCandidates(a, b, policy);
  expect(rows(out.pairs)).toEqual(["B1 B1 native", "R1 R1 native"]);
  expect(out.skipped.missing_predicate).toBe(1);
});
