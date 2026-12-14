// One mxCell as one observed object. Refs come from the verified carrier
// tuples, never from the picture alone: a keyed cell must agree with its
// ledger entry and tuple, a keyless cell names only the ref it carries.
import type { KeyedTuple } from "../keys.js";
import type { ObservedObject } from "../observation.js";
import type { CodecDiagnostic } from "../port.js";
import type { Placement } from "../port-change.js";
import type { XmlElement } from "../xml-read.js";
import { DRAWIO_KEY_ATTRIBUTE, DRAWIO_REF_ATTRIBUTE, DRAWIO_TAG_ATTRIBUTE } from "./codec.js";

export interface CarrierMaps {
  readonly tuplesByKey: ReadonlyMap<string, KeyedTuple>;
  readonly ledgerByForeign: ReadonlyMap<string, string>;
}

export type CellRead =
  | { readonly object: ObservedObject; readonly key?: string }
  | { readonly diagnostic: CodecDiagnostic }
  | { readonly skip: true };

const malformed = (path: string, message: string): CodecDiagnostic =>
  ({ kind: "refused", code: "codec-read-malformed", message, path });

export function attrOf(element: XmlElement, name: string): string | undefined {
  return element.attributes.find((attribute) => attribute.name === name)?.value;
}

function numberOf(value: string | undefined): number | undefined {
  if (value === undefined || value.trim().length === 0) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

type GeometryRead = { readonly placement?: Placement } | { readonly diagnostic: CodecDiagnostic };

function geometryOf(cell: XmlElement, id: string): GeometryRead {
  const geometry = cell.children.find(
    (child): child is XmlElement => typeof child !== "string" && child.name === "mxGeometry",
  );
  if (geometry === undefined) return {};
  const box = [attrOf(geometry, "x"), attrOf(geometry, "y"), attrOf(geometry, "width"), attrOf(geometry, "height")];
  if (box.every((value) => value !== undefined)) {
    const numbers = box.map((value) => numberOf(value));
    if (numbers.some((value) => value === undefined)) {
      return { diagnostic: malformed(`mxCell[${id}].mxGeometry`, "the cell geometry is not numeric") };
    }
    return { placement: { box: numbers as [number, number, number, number] } };
  }
  const points = geometry.children.find(
    (child): child is XmlElement => typeof child !== "string" && child.name === "Array" && attrOf(child, "as") === "points",
  );
  if (points === undefined) return {};
  const waypoints: [number, number][] = [];
  for (const point of points.children) {
    if (typeof point === "string" || point.name !== "mxPoint") continue;
    const x = numberOf(attrOf(point, "x"));
    const y = numberOf(attrOf(point, "y"));
    if (x === undefined || y === undefined) {
      return { diagnostic: malformed(`mxCell[${id}].mxGeometry`, "a waypoint is not numeric") };
    }
    waypoints.push([x, y]);
  }
  return { placement: { waypoints } };
}

export function objectOf(cell: XmlElement, maps: CarrierMaps): CellRead {
  const id = attrOf(cell, "id");
  if (id === undefined || id.trim().length === 0) {
    return { diagnostic: malformed("mxCell.id", "a cell carries an id") };
  }
  const key = attrOf(cell, DRAWIO_KEY_ATTRIBUTE);
  const refAttribute = attrOf(cell, DRAWIO_REF_ATTRIBUTE);
  if ((id === "0" || id === "1") && key === undefined && refAttribute === undefined) return { skip: true };
  const conflict = (path: string, message: string): CellRead => ({ diagnostic: malformed(`mxCell[${id}].${path}`, message) });
  const ledgerKey = maps.ledgerByForeign.get(id);
  if (ledgerKey !== undefined && key === undefined) {
    return conflict(DRAWIO_KEY_ATTRIBUTE, "a bound cell carries its carrier key");
  }
  let ref = refAttribute;
  if (key !== undefined) {
    const tuple = maps.tuplesByKey.get(key);
    if (tuple === undefined) return conflict(DRAWIO_KEY_ATTRIBUTE, "the cell key has no carrier tuple");
    if (ledgerKey !== undefined && ledgerKey !== key) {
      return conflict(DRAWIO_KEY_ATTRIBUTE, "the cell key disagrees with its carrier ledger entry");
    }
    if (refAttribute !== undefined && refAttribute !== tuple.recordRef) {
      return conflict(DRAWIO_REF_ATTRIBUTE, "the cell ref disagrees with the carrier tuple its key names");
    }
    ref = tuple.recordRef;
  }
  const geometry = geometryOf(cell, id);
  if ("diagnostic" in geometry) return geometry;
  const parentAttribute = attrOf(cell, "parent");
  const blank = (value: string): boolean => value.trim().length === 0;
  const parent = parentAttribute === undefined ? undefined
    : parentAttribute === "0" || parentAttribute === "1" || blank(parentAttribute) ? null : parentAttribute;
  const ends: { role: string; foreignId: string | null }[] = [];
  for (const role of ["source", "target"] as const) {
    const glued = attrOf(cell, role);
    if (glued !== undefined) ends.push({ role, foreignId: blank(glued) ? null : glued });
  }
  const style = attrOf(cell, "style");
  const tag = attrOf(cell, DRAWIO_TAG_ATTRIBUTE);
  const text = attrOf(cell, "value");
  return {
    ...(key === undefined ? {} : { key }),
    object: {
      foreignId: id,
      ...(tag === undefined ? {} : { tag }),
      ...(ref === undefined ? {} : { ref }),
      ...(text === undefined ? {} : { text }),
      ...(geometry.placement === undefined ? {} : { placement: geometry.placement }),
      ...(parent === undefined ? {} : { parent }),
      ...(ends.length === 0 ? {} : { ends }),
      ...(style === undefined || blank(style) ? {} : { style }),
    },
  };
}
