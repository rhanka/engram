import { describe, expect, it } from "vitest";
import { canonicalBytes, digestOfPreimage } from "../../src/ontology-guardian/canonical.js";
import {
  CARRIER_FORMAT,
  geometryEntryDigest,
  geometryFacetDigest,
  pivotFacetDigests,
  sealCarrier,
  semanticFacetDigest,
  verifyCarrier,
  verifyPivotGeometry,
  viewsFacetDigest,
} from "../../src/diagram-pivot/carrier.js";
import { VALID_KEY_A, makeCarrierInput, makeValidPivot } from "./fixtures.js";

describe("pivot facet digests and carrier verification (P1)", () => {
  it("uses full restricted semver 0.1.0 for carrier format", () => {
    expect(CARRIER_FORMAT).toBe("engram.carrier/0.1.0");
    expect(CARRIER_FORMAT).toMatch(/^engram\.[a-z][a-z-]*\/0\.\d+\.\d+$/);
  });

  it("changes only the geometry digest when a box moves in pivot geometry", () => {
    const before = makeValidPivot();
    const after = makeValidPivot();
    const movedBox = after.geometry![0]!.boxes["occ-1"]!;
    const updatedAfter = {
      ...after,
      geometry: [
        {
          ...after.geometry![0]!,
          boxes: { ...after.geometry![0]!.boxes, "occ-1": { ...movedBox, x: movedBox.x + 40 } },
        },
      ],
    };

    expect(semanticFacetDigest(updatedAfter)).toBe(semanticFacetDigest(before));
    expect(viewsFacetDigest(updatedAfter)).toBe(viewsFacetDigest(before));
    expect(geometryFacetDigest(updatedAfter)).not.toBe(geometryFacetDigest(before));
    expect(pivotFacetDigests(updatedAfter)).toEqual({
      semantic: pivotFacetDigests(before).semantic,
      views: pivotFacetDigests(before).views,
      geometry: geometryFacetDigest(updatedAfter),
    });
  });

  it("changes only geometryDigest when a box moves in a sealed carrier", () => {
    const inputA = makeCarrierInput();
    const inputB = {
      ...inputA,
      placements: { [VALID_KEY_A]: { box: [50, 20, 120, 60] as const } },
    };
    const sealedA = sealCarrier(inputA);
    const sealedB = sealCarrier(inputB);
    expect(sealedA.status).toBe("ok");
    expect(sealedB.status).toBe("ok");
    if (sealedA.status !== "ok" || sealedB.status !== "ok") throw new Error("unreachable");

    expect(sealedB.carrier.semanticDigest).toBe(sealedA.carrier.semanticDigest);
    expect(sealedB.carrier.viewDigest).toBe(sealedA.carrier.viewDigest);
    expect(sealedB.carrier.geometryDigest).not.toBe(sealedA.carrier.geometryDigest);
    expect(sealedB.carrier.carrierDigest).not.toBe(sealedA.carrier.carrierDigest);
  });

  it("verifies an intact carrier and marks missing or altered digests unverified", () => {
    const sealed = sealCarrier(makeCarrierInput());
    expect(sealed.status).toBe("ok");
    if (sealed.status !== "ok") throw new Error("unreachable");

    expect(verifyCarrier(sealed.carrier).status).toBe("ok");
    expect(verifyCarrier(null)).toMatchObject({
      status: "unverified",
      diagnostics: [{ kind: "unverified", code: "codec-carrier-missing" }],
    });

    const flipped = `${sealed.carrier.carrierDigest.slice(0, -1)}${sealed.carrier.carrierDigest.endsWith("0") ? "1" : "0"}`;
    expect(verifyCarrier({ ...sealed.carrier, carrierDigest: flipped })).toMatchObject({
      status: "unverified",
      diagnostics: [{ kind: "unverified", code: "codec-carrier-mismatch" }],
    });
    expect(verifyCarrier({ ...sealed.carrier, carrierDigest: "altered" })).toMatchObject({
      status: "unverified",
      diagnostics: [{ kind: "unverified", code: "codec-carrier-mismatch" }],
    });
    expect(verifyCarrier({ ...sealed.carrier, semanticDigest: "0".repeat(64) }).status).toBe("unverified");
    expect(verifyCarrier(sealed.carrier, { documentDigest: "9".repeat(64) }).status).toBe("unverified");

    const { carrierDigest: _d, ...rest } = sealed.carrier;
    const forgedBody = { ...rest, semantic: "{\"tampered\":true}" };
    const forged = { ...forgedBody, carrierDigest: digestOfPreimage(forgedBody) };
    expect(verifyCarrier(forged)).toMatchObject({
      status: "unverified",
      diagnostics: [{ kind: "unverified", code: "codec-carrier-mismatch", path: "semanticDigest" }],
    });
  });

  it("marks altered pivot geometry digest as unverified", () => {
    const pivot = makeValidPivot();
    const validGeo = { ...pivot.geometry![0]!, digest: geometryEntryDigest(pivot.geometry![0]!) };
    expect(verifyPivotGeometry({ ...pivot, geometry: [validGeo] }).status).toBe("ok");
    expect(verifyPivotGeometry(pivot)).toMatchObject({
      status: "unverified",
      diagnostics: [{ kind: "unverified", code: "codec-carrier-mismatch" }],
    });
  });

  it("is byte-deterministic across repeated runs and reversed input key order", () => {
    const first = sealCarrier(makeCarrierInput());
    const reversedInput = {
      placements: { [VALID_KEY_A]: { box: [10, 20, 120, 60] as const } },
      ledger: makeCarrierInput().ledger,
      tuples: makeCarrierInput().tuples,
      ranks: [],
      viewDocument: { nodes: ["occ-1"], viewId: "view-main" },
      semanticSubgraph: { relations: [], entities: [{ name: "Alpha", id: "ent-1" }] },
      projectionDigest: makeCarrierInput().projectionDigest,
      documentDigest: makeCarrierInput().documentDigest,
      frame: "engram-scene-px/1",
      viewId: "view-main",
      codec: "carrier-json",
    };
    const second = sealCarrier(reversedInput);
    expect(first.status).toBe("ok");
    expect(second.status).toBe("ok");
    if (first.status !== "ok" || second.status !== "ok") throw new Error("unreachable");
    expect(canonicalBytes(first.carrier)).toBe(canonicalBytes(second.carrier));
  });
});
