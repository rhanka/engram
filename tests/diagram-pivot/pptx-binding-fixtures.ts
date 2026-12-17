import { occurrenceKey } from "../../src/diagram-pivot/keys.js";
import type { PivotView } from "../../src/diagram-pivot/contract-fields.js";
import type { Diagram, Identity, Slot } from "../../src/diagram-pivot/pptx/contracts.js";
import { makeValidPivot } from "./fixtures.js";

export const slide: Identity = { slideId: 321, slideKey: '["p",0]' };
const box = { x: 0, y: 0, width: 400, height: 150 };
export const slot: Slot = { kind: "diagram", sectionId: "Équipe東京Ab", blockId: "b", boxEMU: box, frame: "wide" };
const pivot = makeValidPivot();
export const view: PivotView = {
  ...pivot.views[0]!, zones: [{ zone: "zone-Ab", members: ["occ-1"] }],
};

export function diagram(v = view): Diagram {
  return {
    pivot: { ...pivot, format: "engram.diagram-pivot/0.2.0", views: [v] },
    viewId: v.view, frame: slot.frame, scene: box, geometry: { ...pivot.geometry![0]!, view: v.view },
    sides: {}, ranks: [], source: { commitOid: "a".repeat(40), label: "Main", kind: v.kind, semantic: "{}", view: "{}" },
  };
}

export function withHelpers(v = view): Diagram {
  const row = (partId: string) => ({ partId, box, sites: {} });
  return { ...diagram(v), erd: {
    rows: { "occ-1": [row("𐀀"), row("\uE000")] },
    ends: { "occ-e1": {
      target: { partId: "b", cardinality: "1", markerBox: box },
      source: { partId: "𐀀", cardinality: "0..n", markerBox: box },
    } },
  } };
}

export function key(recordRef: string, viewId = view.view) {
  const result = occurrenceKey({ viewId, recordRef, n: 0 });
  if (result.status !== "ok") throw Error("bad fixture");
  return result.key;
}
