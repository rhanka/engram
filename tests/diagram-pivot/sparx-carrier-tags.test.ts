import { expect, it } from "vitest";
import { canonicalBytes } from "../../src/ontology-guardian/canonical.js";
import type { PivotElement, PivotRelation, PivotRelationEnd } from "../../src/diagram-pivot/contract-fields.js";
import type { PivotMetadataEntry } from "../../src/diagram-pivot/metadata-fields.js";
import { sparxRecordOf, sparxRowHash, sparxRowPreimage } from "../../src/diagram-pivot/sparx-carrier-tags.js";

const ID_A = `k1${"a".repeat(26)}`;
const ID_B = `k1${"b".repeat(26)}`;

const element = (entity = "el-1"): PivotElement => ({
  entity, profile: "archimate", type: "ApplicationComponent", name: "Alpha",
  attributes: { accessType: "access" },
  parts: [{ id: "p-1", name: "Left", attributes: { kind: "port" } }],
});
const relation = (over: Partial<PivotRelation> = {}): PivotRelation => ({
  relation: "cx-1", profile: "archimate", type: "Access", name: "reads", attributes: { accessType: "access" },
  ends: [{ role: "source", entity: "el-1" }, { role: "target", entity: "el-2", multiplicity: "1" }], ...over,
});
const withEnds = (first: Partial<PivotRelationEnd>, second: Partial<PivotRelationEnd>): PivotRelation =>
  relation({ ends: [{ role: "source", entity: "el-1", ...first }, { role: "target", entity: "el-2", multiplicity: "1", ...second }] });
const entry = (over: Partial<PivotMetadataEntry> = {}): PivotMetadataEntry => ({
  subject: "entity/el-1", kind: "entity", fields: { alias: "A1", keywords: ["k2", "k1"] },
  provenance: { alias: { origin: "manual" } }, ...over,
});
const hashEl = (record: PivotElement, over: { id?: string; entry?: PivotMetadataEntry } = {}): string | undefined =>
  sparxRowHash({ kind: "element", engram_id: over.id ?? ID_A, record, ...(over.entry === undefined ? {} : { entry: over.entry }) });
const hashCn = (record: PivotRelation): string | undefined => sparxRowHash({ kind: "connector", engram_id: ID_B, record });

it("pins the element row preimage vector", () => {
  const subject = { kind: "element" as const, engram_id: ID_A, record: element() };
  expect(sparxRowPreimage(subject)).toEqual([
    "engram.sparx-row/0.1", "element", ID_A,
    {
      entity: "el-1", profile: "archimate", type: "ApplicationComponent", name: "Alpha",
      attributes: { accessType: "access" }, parts: [{ id: "p-1", name: "Left", attributes: { kind: "port" } }],
    },
    null,
  ]);
  expect(canonicalBytes(sparxRowPreimage(subject))).toBe('["engram.sparx-row/0.1","element","k1aaaaaaaaaaaaaaaaaaaaaaaaaa",{"attributes":{"accessType":"access"},"entity":"el-1","name":"Alpha","parts":[{"attributes":{"kind":"port"},"id":"p-1","name":"Left"}],"profile":"archimate","type":"ApplicationComponent"},null]');
  expect(sparxRowHash(subject)).toBe("07fcbcf7f6577d93c04d00fdfa3fb182666ce76fae49837666db8953fb9169ce");
});

it("pins the connector row preimage vector", () => {
  const subject = { kind: "connector" as const, engram_id: ID_B, record: relation() };
  expect(sparxRowPreimage(subject)[3]).toEqual({
    relation: "cx-1", profile: "archimate", type: "Access", name: "reads", attributes: { accessType: "access" },
    ends: [{ role: "source", entity: "el-1" }, { role: "target", entity: "el-2", multiplicity: "1" }],
  });
  expect(canonicalBytes(sparxRowPreimage(subject))).toBe('["engram.sparx-row/0.1","connector","k1bbbbbbbbbbbbbbbbbbbbbbbbbb",{"attributes":{"accessType":"access"},"ends":[{"entity":"el-1","role":"source"},{"entity":"el-2","multiplicity":"1","role":"target"}],"name":"reads","profile":"archimate","relation":"cx-1","type":"Access"},null]');
  expect(sparxRowHash(subject)).toBe("cb1cd6dd7673dd701b8fd3208aecc7df25d32b096d157adab504bb4bc8f05204");
});

it("hashes the full record, never an extra key or an absent optional", () => {
  const stray = { ...element(), zone: "x" };
  expect(sparxRecordOf("element", stray)).toEqual(element());
  expect(hashEl(stray as PivotElement)).toBe(hashEl(element()));
  const owned = { ...element(), owner: "grp-1" };
  expect(hashEl(owned)).not.toBe(hashEl(element()));
  expect(sparxRecordOf("connector", relation({ name: undefined }))).not.toHaveProperty("name");
  expect(hashCn(relation({ name: undefined }))).not.toBe(hashCn(relation({ name: "" })));
});

it("changes the hash when an accessType flips", () => {
  const flipped = relation({ attributes: { accessType: "write" } });
  expect(hashCn(flipped)).not.toBe(hashCn(relation()));
});

it("changes the hash when a part is deleted", () => {
  const two = { ...element(), parts: [...element().parts, { id: "p-2", name: "Right", attributes: {} }] };
  expect(hashEl(two)).not.toBe(hashEl(element()));
  expect(hashEl({ ...element(), parts: [] })).not.toBe(hashEl(two));
});

it("changes the hash when two parts swap places", () => {
  const [left] = element().parts;
  const right = { id: "p-2", name: "Right", attributes: { kind: "port" } };
  const forward = { ...element(), parts: [left!, right] };
  const swapped = { ...element(), parts: [right, left!] };
  expect(sparxRecordOf("element", swapped)?.parts).toEqual([right, left]);
  expect(hashEl(swapped)).not.toBe(hashEl(forward));
});

it("changes the hash when an end's part or roleName flips", () => {
  const base = hashCn(relation());
  expect(hashCn(withEnds({ part: "p-1" }, {}))).not.toBe(base);
  expect(hashCn(withEnds({}, { roleName: "Reader" }))).not.toBe(base);
});

it("keeps the hash when record keys and a multi-key attributes object are reordered", () => {
  const multi: PivotElement = { ...element(), attributes: { accessType: "access", zone: "north", label: "L" } };
  const reordered: PivotElement = {
    parts: multi.parts, name: "Alpha", type: "ApplicationComponent", profile: "archimate",
    attributes: { label: "L", zone: "north", accessType: "access" }, entity: "el-1",
  };
  expect(Object.keys(multi.attributes)).toEqual(["accessType", "zone", "label"]);
  expect(hashEl(reordered)).toBe(hashEl(multi));
});

it("separates null metadata from empty metadata, all else equal", () => {
  const empty = entry({ fields: {} });
  const withEmpty = { kind: "element" as const, engram_id: ID_A, record: element(), entry: empty };
  expect(sparxRowPreimage(withEmpty)[4]).toEqual({});
  expect(sparxRowPreimage({ kind: "element", engram_id: ID_A, record: element() })[4]).toBeNull();
  expect(hashEl(element(), { entry: empty })).not.toBe(hashEl(element()));
});

it("never hashes the sealed notCovered facets", () => {
  const moved = entry({ provenance: { alias: { origin: "tool-file", ref: "x" } }, promotedKeys: ["accessType"], descriptionSync: { identity: "i", digest: "d" } });
  expect(hashEl(element(), { entry: moved })).toBe(hashEl(element(), { entry: entry() }));
  expect(hashEl(element(), { entry: entry({ fields: { alias: "A2" } }) })).not.toBe(hashEl(element(), { entry: entry() }));
  expect(hashEl(element(), { entry: entry() })).not.toBe(hashEl(element()));
});
