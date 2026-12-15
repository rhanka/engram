import Ajv2020 from "ajv/dist/2020.js";
import { describe, expect, it } from "vitest";
import {
  downgradePivotDocument,
  PIVOT_FORMAT_0_2_0,
  PIVOT_SCHEMA,
  PIVOT_SCHEMA_0_2_0,
  readPivotPlacements,
  validatePivotDocument,
} from "../../src/diagram-pivot/contract.js";
import { makeValidPivot } from "./fixtures.js";
import { canonicalBytes } from "../../src/ontology-guardian/canonical.js";
import { geometryEntryDigest, pivotFacetDigests, verifyPivotGeometry } from "../../src/diagram-pivot/carrier-facets.js";

const ajv = new Ajv2020({ strict: true, allErrors: true });
const oldReader = ajv.compile(PIVOT_SCHEMA);
const currentSchema = ajv.compile(PIVOT_SCHEMA_0_2_0);
const box = { x: -5, y: -3, width: 10, height: 20, z: 2 };

function currentDocument(placement: Record<string, unknown> = {}) {
  const legacy = makeValidPivot();
  return {
    ...legacy,
    format: PIVOT_FORMAT_0_2_0,
    geometry: [{ ...legacy.geometry![0], ...placement }],
  };
}

describe("pivot placement shape (IP1)", () => {
  it.each([
    ["no maps", {}, true],
    ["mixed provenance and label/zone boxes", {
      origin: "preserved",
      labels: { "occ-1": box, "occ-e1": box },
      zoneBoxes: { "zone-1": box },
      provenance: { "occ-1": "author", "occ-2": "approximate", "occ-e1": "author", "zone-1": "approximate" },
    }, true],
    ["non-map labels", { labels: [] }, false],
    ["non-map zone boxes", { zoneBoxes: null }, false],
    ["non-map provenance", { provenance: "author" }, false],
    ["malformed label box", { labels: { "occ-1": { x: 0 } } }, false],
    ["malformed zone box", { zoneBoxes: { "zone-1": { ...box, z: "high" } } }, false],
    ["invalid provenance flag", { provenance: { "occ-1": "generated" } }, false],
    ["unpinned frame", { frame: "tool-px/1" }, false],
    ["zero size and short route left to IP2", {
      boxes: { "occ-1": { ...box, width: 0 } },
      routes: { "occ-e1": [{ x: 0, y: 0 }] },
    }, true],
  ] as const)("matches schema and runtime for %s", (_name, placement, accepted) => {
    const input = currentDocument(placement);
    expect([currentSchema(input), validatePivotDocument(input).status === "ok"]).toEqual([accepted, accepted]);
  });

  it.each([
    [{ extra: true }, "geometry[0].extra"],
    [{ labels: { "occ-1": { ...box, text: "Alpha" } } }, "geometry[0].labels.occ-1.text"],
    [{ zoneBoxes: { "zone-1": { ...box, members: [] } } }, "geometry[0].zoneBoxes.zone-1.members"],
  ] as const)("refuses unknown fields at %s", (placement, path) => {
    const input = currentDocument(placement);
    expect(currentSchema(input)).toBe(false);
    expect(validatePivotDocument(input)).toMatchObject({
      status: "refused",
      diagnostics: [{ code: "codec-input-invalid", path }],
    });
  });
});

describe("pivot placement version compatibility (IP1)", () => {
  it("reads every 0.1.0 box and route as approximate, including a preserved entry", () => {
    const legacy = makeValidPivot();
    const geometry = [{ ...legacy.geometry![0]!, origin: "preserved", frame: "legacy-px/1" }];
    const input = { ...legacy, geometry };
    expect(oldReader(input)).toBe(true);
    expect(validatePivotDocument(input)).toEqual({ status: "ok", pivot: input });
    expect(readPivotPlacements(input)).toEqual({
      status: "ok",
      geometry: [{
        ...geometry[0],
        origin: "scene",
        provenance: { "occ-1": "approximate", "occ-2": "approximate", "occ-e1": "approximate" },
      }],
    });
    expect(input.geometry[0]).not.toHaveProperty("provenance");
  });

  it("reads a 0.1.0 zero-width box and visual parent as approximate without mutating bytes or digests", () => {
    const legacy = makeValidPivot(); const boxes = { ...legacy.geometry![0]!.boxes, "occ-1": { ...legacy.geometry![0]!.boxes["occ-1"]!, width: 0 } };
    const entry = { ...legacy.geometry![0]!, boxes }; const input = { ...legacy, geometry: [{ ...entry, digest: geometryEntryDigest(entry) }] };
    const bytes = canonicalBytes(input); const digests = pivotFacetDigests(input);
    expect(validatePivotDocument(input).status).toBe("ok"); expect(verifyPivotGeometry(input).status).toBe("ok");
    const read = readPivotPlacements(input); expect(read.status).toBe("ok"); if (read.status !== "ok") return;
    expect(read.geometry[0]!.boxes["occ-1"]!.width).toBe(0); expect(read.geometry[0]!.provenance).toEqual({ "occ-1": "approximate", "occ-2": "approximate", "occ-e1": "approximate" });
    expect(canonicalBytes(input)).toBe(bytes); expect(pivotFacetDigests(input)).toEqual(digests); expect(input.views[0]!.nodes[1]!.parent).toBe("occ-1");
  });

  it("preserves authored flags when reading a current pivot", () => {
    const input = currentDocument({ origin: "preserved", provenance: { "occ-1": "author" } });
    expect(readPivotPlacements(input)).toEqual({ status: "ok", geometry: input.geometry });
  });

  it("has a closed 0.1.0 reader that refuses 0.2.0 and legacy payloads with new fields", () => {
    const input = currentDocument({ provenance: { "occ-1": "approximate" } });
    expect(oldReader(input)).toBe(false);
    const spoofed = { ...input, format: PIVOT_SCHEMA.$id };
    expect(oldReader(spoofed)).toBe(false);
    expect(validatePivotDocument(spoofed).status).toBe("refused");
  });

  it.each([
    { origin: "preserved", provenance: { "occ-1": "author" } },
    { labels: { "occ-1": box } },
    { zoneBoxes: { "zone-1": box } },
  ])("refuses a downgrade that would lose placement data in %s", (placement) => {
    expect(downgradePivotDocument(currentDocument(placement)).status).toBe("refused");
  });

  it("strips all three maps on a lossless downgrade and reseals geometry", () => {
    const input = currentDocument({
      labels: {}, zoneBoxes: {}, provenance: { "occ-1": "approximate", "occ-2": "approximate", "occ-e1": "approximate" },
    });
    const result = downgradePivotDocument(input); const legacy = makeValidPivot();
    expect(result).toEqual({ status: "ok", pivot: { ...legacy, geometry: [{ ...legacy.geometry![0]!, digest: geometryEntryDigest(legacy.geometry![0]!) }] } });
    if (result.status === "ok") { expect(oldReader(result.pivot)).toBe(true); expect(verifyPivotGeometry(result.pivot).status).toBe("ok"); }
  });

  it.each([null, {}, { geometry: null }, currentDocument({ provenance: [] })])(
    "returns refusals for malformed input %s",
    (input) => {
      expect(readPivotPlacements(input).status).toBe("refused");
      expect(downgradePivotDocument(input).status).toBe("refused");
    },
  );
});
