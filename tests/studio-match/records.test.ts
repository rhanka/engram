import { expect, it } from "vitest";
import { blockCandidates, MatchRefusal, type Inventory } from "../../src/studio-match/index.js";
import { entity, link, policy, rows, side } from "./fixtures.js";

const row = entity("x", "Store");
const edge = link("l", "x", "x");
const base = side("A", [row], [edge]);
const other = side("B", [row], [edge]);
it.each([
  ["label", { entities: [{ ...row, label: 5 }] }],
  ["null label", { entities: [{ ...row, label: null }] }],
  ["type", { entities: [{ ...row, type: 5 }] }],
  ["link type", { links: [{ ...edge, type: {} }] }],
  ["aliases", { entities: [{ ...row, aliases: "x" }] }],
  ["alias member", { entities: [{ ...row, aliases: ["x", 1] }] }],
  ["null entity", { entities: [null] }],
  ["null link", { links: [null] }],
  ["entities", { entities: {} }],
  ["links", { links: "x" }],
  ["classes", { classes: {} }],
  ["Map prototype without Map storage", { classes: Object.create(Map.prototype) }],
  ["predicates", { predicates: [] }],
  ["mapped class", { classes: new Map([["component", 5]]) }],
  ["mapped predicate", { predicates: new Map([["uses", {}]]) }],
  ["source_id", { links: [{ ...edge, source_id: 2 }] }],
  ["target_id", { links: [{ ...edge, target_id: null }] }],
  ["ownerKey", { entities: [{ ...row, ownerKey: "no" }] }],
] as const)("refuses malformed %s on either side before indexing", (_, patch) => {
  const bad = { ...base, ...patch } as unknown as Inventory;
  for (const [x, y] of [[bad, other], [other, bad]] as const) {
    let failure: unknown;
    try { blockCandidates(x, y, policy); } catch (error) { failure = error; }
    expect(failure).toBeInstanceOf(MatchRefusal);
    expect(failure).toMatchObject({ code: "invalid_input", reason: "invalid_record" });
  }
});

it("treats prototype property names as opaque entity IDs, link IDs and ordered endpoints", () => {
  const make = (s: string) => side(s, [entity("__proto__"), entity("constructor")],
    [link("__proto__", "__proto__", "constructor"), link("constructor", "constructor", "__proto__")]);
  const out = blockCandidates(make("A"), make("B"), policy);
  expect(rows(out.pairs)).toEqual(["__proto__ __proto__ endpoints native", "__proto__ __proto__ native",
    "constructor constructor endpoints native", "constructor constructor native"]);
  expect(new Set(out.pairs.map(p => p.pairId)).size).toBe(4);
});

it("refuses a null inventory or policy before reading qualifiers or limits", () => {
  for (const call of [
    () => blockCandidates(null!, other, policy),
    () => blockCandidates(base, null!, policy),
    () => blockCandidates(base, other, null!),
  ]) {
    expect(call).toThrowError(expect.objectContaining({ code: "invalid_input", reason: "invalid_record" }));
  }
});
