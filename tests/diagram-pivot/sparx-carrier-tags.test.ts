import { expect, it } from "vitest";
import { canonicalBytes } from "../../src/ontology-guardian/canonical.js";
import type { PivotElement, PivotRelation } from "../../src/diagram-pivot/contract-fields.js";
import type { PivotMetadataEntry } from "../../src/diagram-pivot/metadata-fields.js";
import { OCCURRENCE_KEY_PATTERN, occurrenceKey } from "../../src/diagram-pivot/keys.js";
import { sparxViewId } from "../../src/diagram-pivot/sparx-carrier.js";
import { sealSparxCarrier } from "../../src/diagram-pivot/sparx-carrier-seal.js";
import { readSparxCarrier, frameSparxCarrier } from "../../src/diagram-pivot/sparx-carrier-read.js";
import {
  checkReservedTags, extractSparxTags, isReservedTagName, mintSparxRow, reservedTagsIn,
  sparxRecordOf, sparxRowHash, sparxRowPreimage,
} from "../../src/diagram-pivot/sparx-carrier-tags.js";

const ID_A = `k1${"a".repeat(26)}`;
const ID_B = `k1${"b".repeat(26)}`;
const VIEW = sparxViewId(["el-1", "el-2", "cx-1"]);

const element = (entity = "el-1"): PivotElement => ({
  entity, profile: "archimate", type: "ApplicationComponent", name: "Alpha",
  attributes: { accessType: "access" },
  parts: [{ id: "p-1", name: "Left", attributes: { kind: "port" } }],
});
const relation = (over: Partial<PivotRelation> = {}): PivotRelation => ({
  relation: "cx-1", profile: "archimate", type: "Access", name: "reads", attributes: { accessType: "access" },
  ends: [{ role: "source", entity: "el-1" }, { role: "target", entity: "el-2", multiplicity: "1" }], ...over,
});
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

it("fails a row transplanted from another seal", () => {
  const here = mintSparxRow({ viewId: VIEW, kind: "element", record: element() });
  const elsewhere = mintSparxRow({ viewId: sparxViewId(["el-1"]), kind: "element", record: element() });
  if (here.status !== "ok" || elsewhere.status !== "ok") throw new Error("the fixture did not mint");
  expect(hashEl(element(), { id: elsewhere.engram_id })).not.toBe(here.engram_hash);
  expect(hashEl(element(), { id: ID_B })).not.toBe(here.engram_hash);
});

it("hashes a record whose keys and keyed lists are reordered identically", () => {
  const reordered: PivotElement = {
    parts: element().parts, name: "Alpha", type: "ApplicationComponent", profile: "archimate",
    attributes: { accessType: "access" }, entity: "el-1",
  };
  expect(hashEl(reordered)).toBe(hashEl(element()));
  const two = { id: "p-2", name: "Right", attributes: { kind: "port" } };
  const parts = [...element().parts, two];
  expect(hashEl({ ...element(), parts: [two, ...element().parts] })).toBe(hashEl({ ...element(), parts }));
});

it("never hashes the sealed notCovered facets", () => {
  const moved = entry({ provenance: { alias: { origin: "tool-file", ref: "x" } }, promotedKeys: ["accessType"], descriptionSync: { identity: "i", digest: "d" } });
  expect(hashEl(element(), { entry: moved })).toBe(hashEl(element(), { entry: entry() }));
  expect(hashEl(element(), { entry: entry({ fields: { alias: "A2" } }) })).not.toBe(hashEl(element(), { entry: entry() }));
  expect(hashEl(element(), { entry: entry() })).not.toBe(hashEl(element()));
});

it("refuses user input carrying a reserved engram_* name", () => {
  expect(checkReservedTags([{ name: "engram_id" }])).toMatchObject({ status: "refused" });
  expect(checkReservedTags([{ key: "engram_hash" }])).toMatchObject({ status: "refused" });
  expect(checkReservedTags([{ name: "note" }, { key: "alias" }])).toEqual({ status: "ok" });
  expect(reservedTagsIn({ taggedValues: [{ key: "engram_id", value: "x" }, { key: "note", value: "y" }] })).toEqual(["engram_id"]);
  expect(reservedTagsIn(undefined)).toEqual([]);
  expect(isReservedTagName("engram_id")).toBe(true);
  expect(isReservedTagName("engram_idaho")).toBe(false);
});

it("extracts the carrier tags and leaves user tags alone", () => {
  expect(extractSparxTags([{ name: "note", value: "n" }, { name: "engram_id", value: ID_A, type: "string" }]))
    .toEqual({ ids: [ID_A], hashes: [] });
  expect(extractSparxTags([{ name: "engram_hash", value: "x" }, { name: "engram_hash", value: "y" }]))
    .toEqual({ ids: [], hashes: ["x", "y"] });
  expect(extractSparxTags("not a tag list")).toEqual({ ids: [], hashes: [] });
});

it("mints the row from the view and the record, and refuses what it cannot name", () => {
  const minted = mintSparxRow({ viewId: VIEW, kind: "element", record: element() });
  const derived = occurrenceKey({ viewId: VIEW, recordRef: "el-1", n: 0 });
  if (minted.status !== "ok" || derived.status !== "ok") throw new Error("the fixture did not mint");
  expect(minted.engram_id).toBe(derived.key);
  expect(minted.engram_id).toMatch(OCCURRENCE_KEY_PATTERN);
  expect(minted.engram_hash).toBe(hashEl(element(), { id: derived.key }));
  expect(mintSparxRow({ viewId: VIEW, kind: "element", record: relation() })).toMatchObject({ status: "refused" });
  expect(mintSparxRow({ viewId: "", kind: "element", record: element() })).toMatchObject({ status: "refused" });
  expect(mintSparxRow({ viewId: VIEW, kind: "element", record: element("  ") })).toMatchObject({ status: "refused" });
});

it("hands the derived hashes to the L1 seal unchanged", () => {
  const sealed = sealSparxCarrier({
    semanticSubgraph: {
      entities: [{ id: "el-1", name: "Alpha" }, { id: "el-2", name: "Alpha" }],
      relations: [{ id: "cx-1", ends: [{ role: "source", entity: "el-1" }, { role: "target", entity: "el-2" }] }],
    },
    rows: [
      { recordRef: "el-1", kind: "element", engram_hash: hashEl(element("el-1"))! },
      { recordRef: "el-2", kind: "element", engram_hash: hashEl(element("el-2"), { id: ID_B })! },
      { recordRef: "cx-1", kind: "connector", engram_hash: hashCn(relation())! },
    ],
  });
  if (sealed.status !== "ok") throw new Error("the fixture did not seal");
  expect(readSparxCarrier(frameSparxCarrier(sealed.envelope)).status).toBe("ok");
});
