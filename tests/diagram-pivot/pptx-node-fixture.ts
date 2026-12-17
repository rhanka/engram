import { geometryEntryDigest } from "../../src/diagram-pivot/carrier-facets.js";
import type { PivotGeometry } from "../../src/diagram-pivot/contract.js";
import type { Placed, ShapeIds, Slot, Style } from "../../src/diagram-pivot/pptx/contracts.js";
import type { XmlElement } from "../../src/diagram-pivot/xml-read.js";

export const slot: Slot = {
  kind: "diagram", blockId: "drawing", sectionId: "s", frame: "slide-16:9",
  boxEMU: { x: 30, y: 40, width: 4000000, height: 2000000 },
};
export const style: Style = {
  locale: "en", sizeEMU: { width: 12192000, height: 6858000 },
  theme: {
    majorFont: "Aptos Display", minorFont: "Aptos",
    colours: {
      dk1: "101010", lt1: "FFFFFF", dk2: "123456", lt2: "EFEFEF",
      accent1: "112233", accent2: "334455", accent3: "556677", accent4: "778899",
      accent5: "99AABB", accent6: "BBAA99", hlink: "0000FF", folHlink: "990099",
    },
  },
  layerColours: {
    application: "A01111", business: "B02222", technology: "C03333", physical: "D04444",
    motivation: "E05555", strategy: "F06666", implementation: "A07777",
    grouping: "B08888", junction: "C09999", location: "D0AAAA",
  },
};
export const ids: ShapeIds = {
  keyOf: { n: "key" }, primary: { key: 7 }, edgeLabels: {}, erdRows: {}, erdMarkers: {}, zones: { area: 9 },
};

const scene = { x: -1, y: 2, width: 200, height: 100 };
export function geometry(patch: Partial<PivotGeometry> = {}): PivotGeometry {
  const body = {
    view: "v", frame: "engram-scene-px/1", origin: "scene" as const,
    boxes: { n: { x: 1.23456, y: 20, width: 175, height: 70 } }, routes: {},
    zoneBoxes: { area: scene }, provenance: { n: "approximate", area: "approximate" } as const,
    ...patch,
  };
  return { ...body, digest: geometryEntryDigest(body) };
}

export function page(type = "business-actor", attributes: Record<string, unknown> = {}): Placed {
  const profile = "archimate@2";
  const digest = "a".repeat(64);
  return {
    frame: slot.frame, scene, sides: {}, viewId: "v", geometry: geometry(),
    pivot: {
      format: "engram.diagram-pivot/0.2.0",
      source: { entry: "x", fingerprint: digest, documentId: "d", revision: "r", references: [] },
      digests: { document: digest, projection: { v: digest } }, profiles: [{ id: profile, pin: "2" }],
      elements: [{ entity: "e", name: "Équipe & <A>", profile, type, attributes, parts: [] }], relations: [],
      views: [{
        view: "v", name: "Diagram", kind: "archimate", nodes: [{ entity: "e", occurrence: "n" }], edges: [],
        zones: [{ zone: "area", members: ["n"], label: "Area A" }],
      }],
    },
  };
}

export function children(parent: XmlElement, name: string): XmlElement[] {
  return parent.children.filter((n): n is XmlElement => typeof n !== "string" && n.name === name);
}
export function child(parent: XmlElement, name: string): XmlElement {
  const matches = children(parent, name);
  if (matches.length !== 1) throw Error(`expected one ${name} inside ${parent.name}`);
  return matches[0]!;
}
export const attr = (node: XmlElement, name: string) => node.attributes.find(a => a.name === name)?.value;
