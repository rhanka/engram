import { expect, it } from "vitest";
import type { PivotElement, PivotRelation } from "../../src/diagram-pivot/contract-fields.js";
import type { CarrierSemanticSubgraph } from "../../src/diagram-pivot/carrier-projection.js";
import { OCCURRENCE_KEY_PATTERN, occurrenceKey } from "../../src/diagram-pivot/keys.js";
import { sparxViewId } from "../../src/diagram-pivot/sparx-carrier.js";
import type { SparxCarrierRow, SparxRecordKind, SparxSealInput } from "../../src/diagram-pivot/sparx-carrier.js";
import { sealSparxCarrier } from "../../src/diagram-pivot/sparx-carrier-seal.js";
import { frameSparxCarrier, readSparxCarrier } from "../../src/diagram-pivot/sparx-carrier-read.js";
import {
  checkReservedTags, extractSparxTags, isReservedTagName, mintSparxRow, reservedTagsIn, sparxRowHash,
} from "../../src/diagram-pivot/sparx-carrier-tags.js";

const ID_A = `k1${"a".repeat(26)}`;
const VIEW = sparxViewId(["el-1", "el-2", "cx-1"]);
const model = (): CarrierSemanticSubgraph => ({
  entities: [{ id: "el-1", name: "Alpha" }, { id: "el-2", name: "Beta" }],
  relations: [{ id: "cx-1", ends: [{ role: "source", entity: "el-1" }, { role: "target", entity: "el-2" }] }],
});
const element = (entity = "el-1"): PivotElement => ({
  entity, profile: "archimate", type: "ApplicationComponent", name: "Alpha",
  attributes: { accessType: "access" },
  parts: [{ id: "p-1", name: "Left", attributes: { kind: "port" } }],
});
const relation = (): PivotRelation => ({
  relation: "cx-1", profile: "archimate", type: "Access", name: "reads", attributes: { accessType: "access" },
  ends: [{ role: "source", entity: "el-1" }, { role: "target", entity: "el-2", multiplicity: "1" }],
});
const hashEl = (record: PivotElement, id: string): string | undefined => sparxRowHash({ kind: "element", engram_id: id, record });
const SEAM: readonly { recordRef: string; kind: SparxRecordKind; record: PivotElement | PivotRelation }[] = [
  { recordRef: "el-1", kind: "element", record: element("el-1") },
  { recordRef: "el-2", kind: "element", record: element("el-2") },
  { recordRef: "cx-1", kind: "connector", record: relation() },
];

function mintSeam(): readonly (SparxCarrierRow & { readonly recordRef: string })[] {
  return SEAM.map(({ recordRef, kind, record }) => {
    const minted = mintSparxRow({ viewId: VIEW, kind, record });
    if (minted.status !== "ok") throw new Error("the fixture did not mint");
    return { recordRef, kind, engram_id: minted.engram_id, engram_hash: minted.engram_hash };
  });
}

const rowsOf = (rows: readonly (SparxCarrierRow & { readonly recordRef: string })[]): SparxSealInput["rows"] =>
  rows.map(({ recordRef, kind, engram_hash }) => ({ recordRef, kind, engram_hash }));

it("refuses user input carrying a reserved engram_* name", () => {
  expect(checkReservedTags([{ name: "engram_id" }])).toMatchObject({ status: "refused" });
  expect(checkReservedTags([{ key: "engram_hash" }])).toMatchObject({ status: "refused" });
  expect(checkReservedTags([{ name: "note" }, { key: "alias" }])).toEqual({ status: "ok" });
  const tags = { taggedValues: [{ key: "engram_id", value: "x" }, { key: "engram_hash", value: "y" }, { key: "note", value: "z" }] };
  expect(reservedTagsIn(tags)).toEqual(["engram_id", "engram_hash"]);
  expect(reservedTagsIn(undefined)).toEqual([]);
  expect(isReservedTagName("engram_id")).toBe(true);
  expect(isReservedTagName("engram_idaho")).toBe(false);
});

it("extracts each carrier tag as its name, value and type", () => {
  expect(extractSparxTags([
    { name: "note", value: "n" },
    { name: "engram_id", value: ID_A, type: "string" },
    { name: "engram_hash", value: "x", type: "string" },
    { name: "engram_hash", value: "x" },
  ])).toEqual({
    ids: [{ name: "engram_id", value: ID_A, type: "string" }],
    hashes: [{ name: "engram_hash", value: "x", type: "string" }, { name: "engram_hash", value: "x" }],
  });
  expect(extractSparxTags([{ name: "engram_hash", value: "x" }]).hashes).toStrictEqual([{ name: "engram_hash", value: "x" }]);
  expect(extractSparxTags("not a tag list")).toEqual({ ids: [], hashes: [] });
});

it("mints the row from the view and the record, and refuses what it cannot name", () => {
  const minted = mintSparxRow({ viewId: VIEW, kind: "element", record: element() });
  const derived = occurrenceKey({ viewId: VIEW, recordRef: "el-1", n: 0 });
  if (minted.status !== "ok" || derived.status !== "ok") throw new Error("the fixture did not mint");
  expect(minted.engram_id).toBe(derived.key);
  expect(minted.engram_id).toMatch(OCCURRENCE_KEY_PATTERN);
  expect(minted.engram_hash).toBe(hashEl(element(), derived.key));
  expect(mintSparxRow({ viewId: VIEW, kind: "element", record: relation() })).toMatchObject({ status: "refused" });
  expect(mintSparxRow({ viewId: "", kind: "element", record: element() })).toMatchObject({ status: "refused" });
  expect(mintSparxRow({ viewId: VIEW, kind: "element", record: element("  ") })).toMatchObject({ status: "refused" });
});

it("fails a row transplanted from another seal", () => {
  const here = mintSparxRow({ viewId: VIEW, kind: "element", record: element() });
  const elsewhere = mintSparxRow({ viewId: sparxViewId(["el-1"]), kind: "element", record: element() });
  if (here.status !== "ok" || elsewhere.status !== "ok") throw new Error("the fixture did not mint");
  expect(hashEl(element(), elsewhere.engram_id)).not.toBe(here.engram_hash);
  expect(hashEl(element(), `k1${"b".repeat(26)}`)).not.toBe(here.engram_hash);
});

it("seals exactly the rows minted from the view it derives", () => {
  const rows = mintSeam();
  const sealed = sealSparxCarrier({ semanticSubgraph: model(), rows: rowsOf(rows) });
  if (sealed.status !== "ok") throw new Error("the fixture did not seal");
  const byId = new Map(sealed.envelope.rows.map((row) => [row.engram_id, row]));
  for (const row of rows) {
    expect(byId.get(row.engram_id)).toEqual({ engram_id: row.engram_id, kind: row.kind, engram_hash: row.engram_hash });
  }
  const read = readSparxCarrier(frameSparxCarrier(sealed.envelope));
  expect(read.status === "ok" ? read.envelope.rows : []).toEqual(sealed.envelope.rows);
});

it("refuses a row minted under another view", () => {
  const rows = mintSeam();
  const elsewhere = mintSparxRow({ viewId: sparxViewId(["el-1"]), kind: "element", record: element() });
  if (elsewhere.status !== "ok") throw new Error("the fixture did not mint");
  expect(elsewhere.engram_id).not.toBe(rows[0]!.engram_id);
  const foreign: SparxSealInput = {
    semanticSubgraph: model(),
    rows: [{ recordRef: elsewhere.engram_id, kind: "element", engram_hash: elsewhere.engram_hash }, ...rowsOf(rows.slice(1))],
  };
  const refused = sealSparxCarrier(foreign);
  expect(refused.status).toBe("refused");
  expect(refused.status === "refused" ? refused.diagnostics.map((diag) => diag.message) : []).toContain("a row names no semantic record");
});
