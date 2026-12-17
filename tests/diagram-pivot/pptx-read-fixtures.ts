import assert from "node:assert/strict";
import { canonicalBytes } from "../../src/ontology-guardian/canonical.js";
import { toPivot } from "../../src/diagram-pivot/to-pivot.js";
import { archive } from "../../src/diagram-pivot/pptx/archive.js";
import { bind } from "../../src/diagram-pivot/pptx/bindings.js";
import { attach } from "../../src/diagram-pivot/pptx/carriers.js";
import type { Diagram, Part, Slide, TaggedDrawing } from "../../src/diagram-pivot/pptx/contracts.js";
import { sealCustomPart } from "../../src/diagram-pivot/pptx/custom-part.js";
import { makeExtract } from "../../src/diagram-pivot/pptx/extract.js";
import { pack } from "../../src/diagram-pivot/pptx/opc.js";
import { readArchive } from "../../src/diagram-pivot/pptx/read-archive.js";
import { render } from "../../src/diagram-pivot/pptx/shapes.js";
import { geometry, slot, style } from "./pptx-node-fixture.js";

export const extract = makeExtract(toPivot);

export function drawing(sectionId = "Équipe東京", slideId = 321, erd = false, reserved = new Set<number>(), named = true) {
  const profile = erd ? "erd-ie@1" : "archimate@2";
  const viewId = "v-" + sectionId;
  const name = (value: string) => ({ name: { kind: "text", value } });
  const entity = (id: string) => ({ id, profile, type: erd ? "entity" : "goal", attributes: name(id) });
  const semanticSubgraph = {
    documentId: "doc", revision: 3, typeDefinitions: {}, extensions: ["retained"],
    entities: { Alpha: entity("Alpha"), Beta: entity("Beta"), Other: entity("Other") },
    ports: erd ? { p: { id: "p", owner: "Alpha", name: "one" }, q: { id: "q", owner: "Beta", name: "two" } } : {},
    relations: { r: {
      id: "r", profile, type: erd ? "foreign-key" : "realization",
      attributes: { ...(named ? name("Build") : {}), ...(erd ? { pairs: [["p", "q"]] } : {}) },
      endpoints: [{ role: "source", target: "Alpha" }, { role: "target", target: "Beta" }],
    } },
  };
  const viewDocument = {
    viewId, presentation: { zoom: 1.25 },
    entityOccurrences: { a: { id: "a", entity: "Alpha" }, b: { id: "b", entity: "Beta" } },
    relationOccurrences: {
      e: { id: "e", relation: "r", endpoints: [{ role: "source", occurrence: "a" }, { role: "target", occurrence: "b" }] },
    },
    zones: [{ zone: "area", label: "Zone", members: ["a"] }],
  };
  const commitOid = "sha1:" + "a".repeat(40);
  const metadata = { label: sectionId, kind: erd ? profile : "structural" };
  const pin = { sourcePin: { commitOid, sourceGraphDigestSha256: "a".repeat(64) } };
  const projected = toPivot({ pin, metadata, semanticSubgraph, viewDocument, projectionDigestSha256: "b".repeat(64) });
  assert(projected.status === "ok", JSON.stringify(projected));
  const scene = { x: -1.23, y: 1, width: 213.765, height: 111.3 };
  const a = { x: 145.321, y: 30, width: 55, height: 65 }, b = { ...a, x: 1, y: 10 };
  const label = { x: 62, y: 40, width: 70, height: 30 };
  const row = (partId: string, box: typeof a) => ({ partId, box, sites: { left: 1, right: 3 } });
  const diagram: Diagram = {
    viewId, pivot: { ...projected.pivot, format: "engram.diagram-pivot/0.2.0" }, scene, frame: slot.frame,
    geometry: geometry({
      view: viewId, boxes: { a, b }, zoneBoxes: { area: scene }, labels: { e: label },
      routes: { e: [{ x: a.x, y: 62.5 }, { x: 56, y: 42.5 }] },
      provenance: { a: "approximate", b: "approximate", area: "approximate", e: "approximate" },
    }),
    sides: { e: { source: "left", target: "right" } },
    ...(erd ? { erd: { rows: { a: [row("p", a)], b: [row("q", b)] }, ends: { e: {
      source: { partId: "p", cardinality: "0..n", markerBox: label },
      target: { partId: "q", cardinality: "1", markerBox: label },
    } } } } : {}),
    ranks: [{ recordRef: "Other", live: [], highWater: -1 }],
    source: { commitOid, ...metadata, semantic: canonicalBytes(semanticSubgraph), view: canonicalBytes(viewDocument) },
  };
  const binding = bind({ slideId, slideKey: canonicalBytes([String(slideId), 0]) },
    { ...slot, sectionId }, diagram, [], reserved);
  assert(!("status" in binding));
  const native = render(binding.slot, diagram, binding.ids, style);
  assert(!("status" in native), "status" in native ? JSON.stringify(native) : "");
  const tagged = attach(native, binding, diagram);
  assert(!("status" in tagged), "status" in tagged ? JSON.stringify(tagged) : "");
  return tagged;
}

export function custom(...items: TaggedDrawing[]) {
  const part = sealCustomPart(items.map(d => d.record));
  assert(!("status" in part));
  return part;
}

export function deck(drawings: TaggedDrawing[], part: Part | null = custom(...drawings)) {
  const slides = new Map<number, Slide>();
  for (const { objects, tagParts, record: { slideId: id } } of drawings) {
    const before = slides.get(id);
    slides.set(id, { id, objects: [...before?.objects ?? [], ...objects], tagParts: [...before?.tagParts ?? [], ...tagParts] });
  }
  const bytes = pack(style.sizeEMU, style.theme, [...slides.values()], part ?? undefined);
  assert(bytes instanceof Uint8Array, "status" in bytes ? JSON.stringify(bytes) : "");
  return bytes;
}

export function edit(bytes: Uint8Array, change: (xml: string) => string, path = "ppt/slides/slide1.xml") {
  const graph = readArchive(bytes);
  assert(graph.status === "ok");
  const old = new TextDecoder().decode(graph.parts.get(path)!.bytes);
  const modified = change(old);
  assert.notEqual(modified, old);
  const result = archive([...graph.parts.values()].map(p => ({
    name: p.name, body: p.name === path ? new TextEncoder().encode(modified) : p.bytes,
  })));
  assert(result instanceof Uint8Array);
  return result;
}
