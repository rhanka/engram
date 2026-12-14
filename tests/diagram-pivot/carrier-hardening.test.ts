import { expect, it } from "vitest";
import { canonicalBytes, digestOfPreimage } from "../../src/ontology-guardian/canonical.js";
import { pivotFacetDigests, sealCarrier, verifyCarrier, verifyPivotGeometry } from "../../src/diagram-pivot/carrier.js";
import type { CarrierInput } from "../../src/diagram-pivot/carrier.js";
import { VALID_KEY_A, makeCarrierInput, makeValidPivot } from "./fixtures.js";

it.each([
  { semanticSubgraph: { entities: [{ id: "ent-1", name: "A", box: [0, 0, 1, 1] }], relations: [] } },
  { semanticSubgraph: { entities: [], relations: [], geometry: [] } },
  { semanticSubgraph: { entities: [{ id: "ent-1", name: { x: 1 } }], relations: [] } },
  { semanticSubgraph: { entities: [], relations: [{ id: "r", routes: [] }] } },
  { semanticSubgraph: { entities: [] } },
  { viewDocument: { viewId: "view-main", nodes: [{ occurrence: "occ-1", x: 10 }] } },
  { viewDocument: { viewId: "view-main", nodes: ["occ-1"], routes: {} } },
  { viewDocument: { viewId: "view-main", nodes: ["occ-1"], edges: [{ waypoints: [] }] } },
  { viewDocument: { nodes: [] } },
])("refuses malformed carrier facets %#", (override) => {
  expect(sealCarrier({ ...makeCarrierInput(), ...override } as CarrierInput)).toMatchObject({ status: "refused" });
});

it.each(["semantic", "view"] as const)("rejects a rehashed carrier with geometry in its %s text", (facet) => {
  const sealed = sealCarrier(makeCarrierInput());
  if (sealed.status !== "ok") throw new Error("could not seal fixture");
  const { carrierDigest: _digest, ...body } = sealed.carrier;
  const semantic = { entities: [], geometry: [], relations: [] };
  const view = { viewId: "view-main", nodes: [], boxes: {} };
  const changed = facet === "semantic"
    ? { ...body, semantic: canonicalBytes(semantic), semanticDigest: digestOfPreimage(semantic) }
    : { ...body, view: canonicalBytes(view), viewDigest: digestOfPreimage([view, body.ranks]) };
  expect(verifyCarrier({ ...changed, carrierDigest: digestOfPreimage(changed) }).status).toBe("unverified");
});

it.each([
  { codec: "\ud800" },
  { ranks: [{ recordRef: "\udfff", live: [], highWater: -1 }] },
  { placements: { [VALID_KEY_A]: { box: Array(4) as [number, number, number, number] } } },
  { semanticSubgraph: { entities: [{ id: "ent-1", name: "\ud800" }], relations: [] } },
])("refuses non-canonical carrier input %#", (override) => {
  expect(sealCarrier({ ...makeCarrierInput(), ...override })).toMatchObject({ status: "refused" });
});

it("returns unverified when geometry cannot be canonicalized", () => {
  const pivot = makeValidPivot();
  const [geometry] = pivot.geometry!;
  expect(verifyPivotGeometry({ ...pivot, geometry: [{ ...geometry!, view: "\ud800" }] }).status).toBe("unverified");
});

it("seals a detached, deeply frozen snapshot", () => {
  const tuples = makeCarrierInput().tuples.map((tuple) => ({ ...tuple }));
  const ledger = makeCarrierInput().ledger!.map((entry) => ({ ...entry }));
  const ranks = [{ recordRef: "ent-2", live: [] as number[], highWater: -1 }];
  const box: [number, number, number, number] = [10, 20, 120, 60];
  const placements = { [VALID_KEY_A]: { box } };
  const sealed = sealCarrier({ ...makeCarrierInput(), tuples, ledger, ranks, placements });
  if (sealed.status !== "ok") throw new Error("could not seal fixture");
  const { carrier } = sealed;
  const before = structuredClone(carrier);

  Object.assign(tuples[0]!, { recordRef: "changed" });
  Object.assign(ledger[0]!, { retired: true });
  ranks[0]!.live.push(0);
  box[0] = 155;

  expect(carrier).toEqual(before);
  expect(verifyCarrier(carrier).status).toBe("ok");
  const nested = [
    carrier, carrier.tuples, carrier.tuples[0], carrier.ledger, carrier.ledger![0],
    carrier.ranks, carrier.ranks[0], carrier.ranks[0]!.live, carrier.placements,
    carrier.placements![VALID_KEY_A], (carrier.placements![VALID_KEY_A] as { box: unknown }).box,
  ];
  expect(nested.every((value) => Object.isFrozen(value))).toBe(true);
});

it("keeps pivot geometry independent of semantic and view edits", () => {
  const pivot = makeValidPivot();
  const before = pivotFacetDigests(pivot);
  const semantic = pivotFacetDigests({
    ...pivot, elements: pivot.elements.map((element) => ({ ...element, name: "Renamed" })),
  });
  const view = pivotFacetDigests({
    ...pivot, views: pivot.views.map((item) => ({ ...item, name: "Renamed" })),
  });
  expect(semantic).toEqual({ ...before, semantic: expect.not.stringMatching(before.semantic) });
  expect(view).toEqual({ ...before, views: expect.not.stringMatching(before.views) });
});

it("keeps carrier geometry independent of semantic and view edits", () => {
  const input = makeCarrierInput();
  const before = sealCarrier(input);
  const semantic = sealCarrier({ ...input, semanticSubgraph: { entities: [{ id: "ent-1", name: "Renamed" }], relations: [] } });
  const view = sealCarrier({ ...input, viewDocument: { viewId: input.viewId, nodes: ["occ-2"] } });
  if (before.status !== "ok" || semantic.status !== "ok" || view.status !== "ok") throw new Error("could not seal fixture");
  expect(semantic.carrier.geometryDigest).toBe(before.carrier.geometryDigest);
  expect(view.carrier.geometryDigest).toBe(before.carrier.geometryDigest);
  expect(semantic.carrier.semanticDigest).not.toBe(before.carrier.semanticDigest);
  expect(view.carrier.viewDigest).not.toBe(before.carrier.viewDigest);
  expect(semantic.carrier.viewDigest).toBe(before.carrier.viewDigest);
  expect(view.carrier.semanticDigest).toBe(before.carrier.semanticDigest);
});

it("seals structural relations and view edges", () => {
  const result = sealCarrier({
    ...makeCarrierInput(),
    semanticSubgraph: {
      entities: [{ id: "a", name: "A" }, { id: "b", name: "B" }],
      relations: [{ id: "r", ends: [{ role: "from", entity: "a" }, { role: "to", entity: "b" }] }],
    },
    viewDocument: {
      viewId: "view-main", nodes: ["a-node", "b-node"],
      edges: [{ occurrence: "r-edge", relation: "r", ends: [
        { role: "from", occurrence: "a-node" }, { role: "to", occurrence: "b-node" },
      ] }],
    },
  });
  if (result.status !== "ok") throw new Error("could not seal structural facets");
  expect(verifyCarrier(result.carrier).status).toBe("ok");
});
