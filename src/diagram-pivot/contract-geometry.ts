import { verifyPivotGeometry, type PivotGeometryCheck } from "./carrier-facets.js";
import { invalid } from "./check-internal.js";
import { BOX_FIELDS, POINT_FIELDS, PIVOT_FORMAT_0_2_0, type PivotDocument, type PivotValidation } from "./contract-fields.js";
import { checkPlacements, orderPlacementDiagnostics, type PlacementDiagnostic } from "./placement-check.js";
import { placementRefusal, type PlacementFlag, type PlacementRefusal } from "./placement-codes.js";

export type PivotPlacementValidation =
  | { readonly status: "ok"; readonly pivot: PivotDocument; readonly diagnostics?: readonly PlacementFlag[] }
  | { readonly status: "refused"; readonly diagnostics: readonly PlacementDiagnostic[] }
  | Extract<PivotGeometryCheck, { status: "unverified" }>;

function readOwn(value: object, key: string): unknown {
  return Object.getOwnPropertyDescriptor(value, key)?.value;
}

// Replace only data properties along known shape paths. Keep unrelated descriptors
// intact so canonical validation still rejects cycles, getters and exotic values.
function mapData(value: unknown, map: (key: string, child: unknown) => unknown): unknown {
  if (value === null || typeof value !== "object") return value;
  const descriptors = Object.getOwnPropertyDescriptors(value);
  let changed = false;
  for (const [key, descriptor] of Object.entries(descriptors)) {
    if (!descriptor.enumerable || !("value" in descriptor)) continue;
    const replacement = map(key, descriptor.value);
    if (!Object.is(replacement, descriptor.value)) {
      descriptor.value = replacement;
      changed = true;
    }
  }
  if (!changed) return value;
  const prototype = Object.getPrototypeOf(value);
  const copy = Array.isArray(value) ? Object.setPrototypeOf([], prototype) : Object.create(prototype);
  return Object.defineProperties(copy, descriptors);
}

function coordinatesForShape(
  value: unknown, path: string, isBox: boolean, nonFinite: PlacementRefusal[],
): unknown {
  const fields: readonly string[] = isBox ? BOX_FIELDS : POINT_FIELDS;
  return mapData(value, (field, coord) => {
    if (!fields.includes(field) || typeof coord !== "number") return coord;
    if (!Number.isFinite(coord)) {
      nonFinite.push(placementRefusal("codec-placement-non-finite", `${path}.${field}`, `${field} must be finite`));
      return 1;
    }
    // The existing shape reader enforces the legacy minimum. IP2 checks the
    // original dimensions after the digest, so let negative sizes reach it.
    if ((field === "width" || field === "height") && coord < 0) return 1;
    return coord;
  });
}

function geometryForShape(value: unknown, nonFinite: PlacementRefusal[]): unknown {
  if (!Array.isArray(value)) return value;
  return mapData(value, (index, entry) => mapData(entry, (map, placements) => {
    const path = `geometry[${index}].${map}`;
    switch (map) {
      case "boxes":
      case "labels":
      case "zoneBoxes":
        return mapData(placements, (key, box) => coordinatesForShape(box, `${path}.${key}`, true, nonFinite));
      case "routes":
        return mapData(placements, (key, route) => Array.isArray(route)
          ? mapData(route, (pointIndex, point) => coordinatesForShape(point, `${path}.${key}[${pointIndex}]`, false, nonFinite))
          : route);
      default:
        return placements;
    }
  }));
}

/** Validate shape via the exact-format reader, then seal and check 0.2.0 placement. */
export function validatePlacementGeometry(
  value: unknown, validateShape: (value: unknown) => PivotValidation,
): PivotPlacementValidation {
  try {
    if (value === null || typeof value !== "object" || readOwn(value, "format") !== PIVOT_FORMAT_0_2_0) {
      return validateShape(value);
    }
    const nonFinite: PlacementRefusal[] = [];
    const forShape = mapData(value, (key, child) => key === "geometry" ? geometryForShape(child, nonFinite) : child);
    const shape = validateShape(forShape);
    if (shape.status === "refused") return shape;
    const pivot = value as PivotDocument;
    // A non-finite coordinate has no RFC 8785 bytes to verify; IP2 key order runs first.
    if (nonFinite.length) { const checked = checkPlacements(pivot); return checked.diagnostics.length ? { status: "refused", diagnostics: checked.diagnostics } : { status: "refused", diagnostics: orderPlacementDiagnostics(nonFinite) }; }
    const digest = verifyPivotGeometry(pivot);
    if (digest.status !== "ok") return digest;
    const { diagnostics, flags } = checkPlacements(pivot);
    if (diagnostics.length) return { status: "refused", diagnostics };
    return flags.length ? { status: "ok", pivot, diagnostics: flags } : { status: "ok", pivot };
  } catch {
    return { status: "refused", diagnostics: [invalid("geometry", "placement geometry could not be read")] };
  }
}
