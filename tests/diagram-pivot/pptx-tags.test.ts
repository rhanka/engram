import { describe, expect, it } from "vitest";
import { readXml, type XmlElement } from "../../src/diagram-pivot/xml-read.js";
import { bind } from "../../src/diagram-pivot/pptx/bindings.js";
import type { Drawing } from "../../src/diagram-pivot/pptx/contracts.js";
import { pack } from "../../src/diagram-pivot/pptx/opc.js";
import { shapeOwners } from "../../src/diagram-pivot/pptx/shape-ids.js";
import { tagDrawing } from "../../src/diagram-pivot/pptx/tag-values.js";
import { element as el, P, R } from "../../src/diagram-pivot/pptx/xml.js";
import { key, slide, slot, withHelpers } from "./pptx-binding-fixtures.js";

function shape(id: number, connector = false) {
  return el(connector ? "p:cxnSp" : "p:sp", {}, [
    el(connector ? "p:nvCxnSpPr" : "p:nvSpPr", {}, [
      el("p:cNvPr", { id, name: "fixture", descr: "old" }), el(connector ? "p:cNvCxnSpPr" : "p:cNvSpPr"), el("p:nvPr"),
    ]), el("p:spPr"),
  ]);
}

const affine = { scale: 1, dx: 0, dy: 0 };
function drawing(objects: XmlElement[]): Drawing {
  return { objects, forward: affine, inverse: affine, writtenEMU: {}, styles: {}, parents: {}, approximations: {} };
}

function one(parent: XmlElement, name: string) {
  const items = parent.children.filter((x): x is XmlElement => typeof x !== "string" && x.name === name);
  expect(items).toHaveLength(1);
  return items[0]!;
}

function attr(item: XmlElement, name: string) {
  const attrs = item.attributes.filter(a => a.name === name);
  expect(attrs).toHaveLength(1);
  return attrs[0]!.value;
}

// Independent RFC 4648 oracle. Simulate the host folding every value to uppercase.
function decode(value: string) {
  expect(value).toMatch(/^[A-Z2-7]+$/);
  const bits = Array.from(value.toUpperCase(), c =>
    "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(c).toString(2).padStart(5, "0")).join("");
  const bytes = bits.match(/.{8}/g)!.map(b => Number.parseInt(b, 2));
  expect(bits.slice(bytes.length * 8)).toMatch(/^0{0,4}$/);
  return new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(bytes));
}

const digest = "a9".repeat(32);
const diagram = withHelpers();
const a = key("ent-1"), e = key("rel-1");
function bindings() {
  const result = bind(slide, slot, diagram, [], new Set());
  if ("status" in result) throw Error(JSON.stringify(result));
  return result;
}

describe("pptx-tags", () => {
  it("recovers all fields from distinct linked parts and reserves bare markers for primaries", () => {
    const bound = bindings();
    const { ids } = bound;
    const entity = { OCCURRENCE: "occ-1", ENTITY: "ent-1", PROFILE: "neutral-profile", TYPE: "box" };
    const edge = { OCCURRENCE: "occ-e1", RELATION: "rel-1", PROFILE: "neutral-profile", TYPE: "link" };
    const cases = [
      [ids.zones["zone-Ab"]!, "zone-Ab", "zone", {}],
      [ids.primary[a]!, a, "primary", entity],
      [ids.primary[key("ent-2")]!, key("ent-2"), "primary", { ...entity, ENTITY: "ent-2", OCCURRENCE: "occ-2" }],
      [ids.primary[e]!, e, "primary", edge],
      [ids.edgeLabels[e]!, e, "edge-label", edge],
      [ids.erdRows[a]!["𐀀"]!, a, "erd-row", entity],
      [ids.erdRows[a]!["\uE000"]!, a, "erd-row", entity],
      [ids.erdMarkers[e]!.source!, e, "erd-marker", edge],
      [ids.erdMarkers[e]!.target!, e, "erd-marker", edge],
    ] as const;
    const source = drawing(cases.map(([id]) => shape(id, id === ids.primary[e])));
    const before = structuredClone(source);
    const result = tagDrawing(source, bound, diagram, digest);
    if ("status" in result) throw Error(JSON.stringify(result));
    expect(source).toEqual(before);
    expect(result.objects).toHaveLength(cases.length);
    expect(result.tagParts).toHaveLength(cases.length);
    expect(new Set(result.tagParts.map(p => p.name)).size).toBe(cases.length);
    const unused = new Map(result.tagParts.map(p => [p.relId, p]));
    cases.forEach(([id, owner, role, fields], i) => {
      const nv = one(result.objects[i]!, id === ids.primary[e] ? "p:nvCxnSpPr" : "p:nvSpPr");
      const props = one(nv, "p:cNvPr");
      const suffix = role === "primary" ? owner : owner + ":" + role;
      expect(attr(props, "id")).toBe(String(id));
      expect(attr(props, "name")).toBe("engram-" + suffix);
      expect(attr(props, "descr")).toBe("[engram:" + suffix + "]");
      const link = one(one(one(nv, "p:nvPr"), "p:custDataLst"), "p:tags");
      const relId = attr(link, "r:id");
      expect(link.attributes[0]!.namespaceURI).toBe(R);
      const part = unused.get(relId)!;
      expect(unused.delete(relId)).toBe(true);
      expect(part.name).toMatch(/^ppt\/tags\/[^/]+\.xml$/);
      expect(part.relType).toBe(R + "/tags");
      expect(part.contentType).toBe("application/vnd.openxmlformats-officedocument.presentationml.tags+xml");
      const read = readXml(part.bytes);
      if (read.status !== "ok") throw Error("invalid tags");
      expect(read.root).toMatchObject({ name: "p:tagLst", namespaceURI: P });
      const tags = read.root.children.map(item => {
        if (typeof item === "string") throw Error("unexpected text");
        expect(item).toMatchObject({ name: "p:tag", namespaceURI: P });
        return [attr(item, "name"), decode(attr(item, "val"))];
      });
      const values = Object.fromEntries(tags);
      expect(tags).toHaveLength(Object.keys(values).length);
      expect(values).toEqual({ SECTION: slot.sectionId, KEY: owner, ROLE: role, CARRIER_DIGEST: digest,
        FOREIGN_ID: "321:" + id, ...fields });
    });
  });

  it("refuses an ID shared by a primary and a zone even when emitted once", () => {
    const bound = bindings();
    const id = bound.ids.primary[a]!;
    const ids = { ...bound.ids, zones: { "zone-Ab": id } };
    expect.soft(shapeOwners(ids)?.get(id)).toBeUndefined();
    expect(tagDrawing(drawing([shape(id)]), { ...bound, ids }, diagram, digest)).toMatchObject({ status: "refused" });
  });

  it("allows an unused label reservation but refuses unknown or duplicate shape IDs", () => {
    const bound = bindings();
    const objects = Object.values(bound.ids.primary).map(id => shape(id, id === bound.ids.primary[e]));
    expect(tagDrawing(drawing(objects), bound, diagram, digest)).toHaveProperty("tagParts.length", 3);
    for (const extra of [shape(1), objects[0]!]) {
      expect(tagDrawing(drawing([...objects, extra]), bound, diagram, digest)).toMatchObject({ status: "refused" });
    }
  });

  it("packs distinct tag paths for the same local IDs on different slides", () => {
    const slides = [321, 322].map(slideId => {
      const d = { ...diagram, viewId: "v" + slideId, pivot: { ...diagram.pivot,
        views: [{ ...diagram.pivot.views[0]!, view: "v" + slideId }] } };
      const identity = { slideId, slideKey: JSON.stringify([d.viewId, 0]) };
      const bound = bind(identity, { ...slot, sectionId: d.viewId }, d, [], new Set());
      if ("status" in bound) throw Error(JSON.stringify(bound));
      const objects = Object.values(bound.ids.primary).map(id => shape(id, id === bound.ids.primary[key("rel-1", d.viewId)]));
      const result = tagDrawing(drawing(objects), bound, d, digest);
      if ("status" in result) throw Error(JSON.stringify(result));
      return { id: slideId, ...result };
    });
    const colours = {
      dk1: "101010", lt1: "FAFAFA", dk2: "102030", lt2: "EFEFEF",
      accent1: "112233", accent2: "334455", accent3: "556677", accent4: "778899",
      accent5: "99AABB", accent6: "BBAA99", hlink: "0000FF", folHlink: "990099",
    };
    const theme = { colours, majorFont: "A", minorFont: "B" };
    expect(pack({ width: 12192000, height: 6858000 }, theme, slides)).toBeInstanceOf(Uint8Array);
  });
});
