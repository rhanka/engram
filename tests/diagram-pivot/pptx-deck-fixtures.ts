import assert from "node:assert/strict";
import { canonicalBytes } from "../../src/ontology-guardian/canonical.js";
import { toPivot } from "../../src/diagram-pivot/to-pivot.js";
import type { Diagram, Plan } from "../../src/diagram-pivot/pptx/contracts.js";
import { makeBuildDeck } from "../../src/diagram-pivot/pptx/encode.js";
import { boxes, labels, layout, route } from "./pptx-edge-fixture.js";
import { slot, style } from "./pptx-node-fixture.js";
import { extract } from "./pptx-read-fixtures.js";

export const buildDeck = makeBuildDeck(extract, "none");

type Options = { node?: string; edge?: string; bend?: boolean; extra?: boolean };

export function prepared(sectionId = "s", options: Options = {}): Diagram {
  const { node = "grouping", edge = "assignment", bend, extra } = options;
  const profile = "archimate@2", viewId = "view-" + sectionId;
  const entity = (id: string, type = "grouping") =>
    ({ id, profile, type, attributes: { name: { kind: "text", value: id } } });
  const semanticSubgraph = {
    documentId: "doc", revision: 3, typeDefinitions: {},
    entities: { Alpha: entity("Alpha", node), Beta: entity("Beta"), Other: entity("Other") },
    relations: { r: {
      id: "r", type: edge, profile, attributes: { name: { kind: "text", value: "Build" } },
      endpoints: [{ role: "source", target: "Alpha" }, { role: "target", target: "Beta" }],
    } },
  };
  const viewDocument = {
    viewId, entityOccurrences: {
      n: { id: "n", entity: "Alpha" }, m: { id: "m", entity: "Beta" },
      ...(extra ? { o: { id: "o", entity: "Other" } } : {}),
    },
    relationOccurrences: { link: {
      id: "link", relation: "r", endpoints: [{ role: "source", occurrence: "n" }, { role: "target", occurrence: "m" }],
    } },
    zones: [{ zone: "area", members: ["n"], label: "Area" }],
  };
  const commitOid = "sha1:" + "a".repeat(40);
  const metadata = { label: sectionId, kind: "structural" };
  const pin = { sourcePin: { commitOid, sourceGraphDigestSha256: "a".repeat(64) } };
  const result = toPivot({ pin, metadata, semanticSubgraph, viewDocument, projectionDigestSha256: "b".repeat(64) });
  assert(result.status === "ok", JSON.stringify(result));
  const geometry = layout({
    view: viewId, labels, routes: { link: bend ? [route[0]!, { x: 85, y: 40 }, route[1]!] : route },
    ...(extra ? {
      boxes: { ...boxes, o: { ...boxes.n, x: 70 } },
      provenance: { ...layout().provenance, o: "approximate" as const },
    } : {}),
  });
  return {
    viewId, pivot: { ...result.pivot, format: "engram.diagram-pivot/0.2.0" }, frame: slot.frame, geometry,
    scene: geometry.zoneBoxes!.area!, sides: { link: { source: "right", target: "left" } },
    ranks: extra ? [] : [{ recordRef: "Other", highWater: -1, live: [] }],
    source: { commitOid, ...metadata, semantic: canonicalBytes(semanticSubgraph), view: canonicalBytes(viewDocument) },
  };
}

export function page(fragments: Plan[number]["fragments"], continuationIndex = 0, pageId = "Résumé"): Plan[number] {
  return { pageId, role: "body", continuationIndex, slideKey: JSON.stringify([pageId, continuationIndex]), fragments };
}

export function build(diagrams: ReadonlyMap<string, Diagram>, strict = false) {
  const plan = [...diagrams.keys()].map(id => page([{ ...slot, sectionId: id }], 0, id));
  return buildDeck(plan, diagrams, style, strict);
}
