import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { expect, it } from "vitest";
import { canonicalBytes } from "../../src/ontology-guardian/canonical.js";
import type { LedgerEntry } from "../../src/diagram-pivot/ledger.js";
import { sealCustomPart } from "../../src/diagram-pivot/pptx/custom-part.js";
import { pack } from "../../src/diagram-pivot/pptx/opc.js";
import { readXml } from "../../src/diagram-pivot/xml-read.js";
import { readZip } from "../../src/diagram-pivot/zip-read.js";
import { key } from "./pptx-binding-fixtures.js";
import { style } from "./pptx-node-fixture.js";
import { fixture, tagged } from "./pptx-sealing-fixtures.js";

const retired = (foreignId: string): LedgerEntry => ({
  foreignId, key: key(foreignId, "old"), recordRef: foreignId, viewId: "old", n: 0, retired: true,
});

it("writes a canonical UTF-8 seal in code point order and keeps retirements once per deck", () => {
  const a = tagged(fixture("\uE000")).record;
  const b = tagged(fixture("𐀀", 322)).record;
  const first = retired("300:10"), last = retired("300:2");
  const part = sealCustomPart(Object.freeze([b, a]), Object.freeze([last, first]));
  assert(!("status" in part));
  expect(part).toEqual(sealCustomPart([a, b], [first, last]));
  const xml = readXml(part.bytes);
  assert(xml.status === "ok");
  const body = { format: "engram.pptx/0.1.0", records: [a, b], retired: [first, last] };
  const digest = createHash("sha256").update(canonicalBytes(body), "utf8").digest("hex");
  expect(xml.root.children).toEqual([canonicalBytes({ body, digest })]);
  for (const record of body.records) {
    expect(record.carrier.ledger.every(row => !row.retired)).toBe(true);
    expect(record).not.toHaveProperty("retired");
    expect(record).not.toHaveProperty("objects");
  }
});

it("packages exactly one customXml/item1.xml related from the presentation", () => {
  const { record, ...objects } = tagged();
  const part = sealCustomPart([record]);
  assert(!("status" in part));
  const deck = pack(style.sizeEMU, style.theme, [{ id: record.slideId, ...objects }], part);
  assert(deck instanceof Uint8Array);
  const zip = readZip(deck);
  assert(zip.status === "ok");
  const items = zip.entries.filter(x => x.name.startsWith("customXml/"));
  expect(items.map(x => x.name)).toEqual(["customXml/item1.xml"]);
  expect(items[0]!.bytes).toEqual(part.bytes);
  const rels = zip.entries.filter(x => x.name.endsWith(".rels") && new TextDecoder().decode(x.bytes).includes("/customXml"));
  expect(rels.map(x => x.name)).toEqual(["ppt/_rels/presentation.xml.rels"]);
  const text = new TextDecoder().decode(rels[0]!.bytes);
  expect(text.match(/Target="\.\.\/customXml\/item1.xml"/g)).toHaveLength(1);
  expect(text).toContain('Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/customXml"');
  const xml = readXml(items[0]!.bytes);
  assert(xml.status === "ok");
  expect(JSON.parse(xml.root.children.join("")).body.retired).toEqual([]);
});

it("refuses duplicate sections, repeated retirements, live retirement rows and retired carrier rows", () => {
  const { record } = tagged();
  const old = retired("300:2");
  const live = record.carrier.ledger[0]!;
  const mixed = { ...record, carrier: { ...record.carrier, ledger: [old, ...record.carrier.ledger] } };
  for (const result of [
    sealCustomPart([record, record]), sealCustomPart([record], [old, old]),
    sealCustomPart([record], [live]), sealCustomPart([mixed]), sealCustomPart([record], [{ ...live, retired: true }]),
  ]) expect(result).toMatchObject({ status: "refused" });
});
