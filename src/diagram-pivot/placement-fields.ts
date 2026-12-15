import { invalid, isRecord, refuse } from "./check-internal.js";
import {
  BOX_FIELDS, BOX_REQUIRED, GEOMETRY_FIELDS, GEOMETRY_FIELDS_0_2_0, POINT_FIELDS,
  PIVOT_FORMAT_0_1_0, PIVOT_FORMAT_0_2_0, PIVOT_PLACEMENT_FRAME, type PivotGeometry, type PivotValidation,
} from "./contract-fields.js";
import { checkDigest, checkNonBlank, checkObject } from "./contract-views.js";
import { geometryEntryDigest } from "./carrier-facets.js";
import { compareCodePoints } from "./order.js";
import type { CodecDiagnostic, Refused } from "./port.js";

type Diagnostics = CodecDiagnostic[];
type FieldReader = (value: unknown, path: string, diagnostics: Diagnostics) => void;

function readMap(value: unknown, path: string, diagnostics: Diagnostics, readEntry: FieldReader): void {
  if (value === undefined) return;
  if (!isRecord(value)) { diagnostics.push(invalid(path, "placement map is an object")); return; }
  for (const [key, entry] of Object.entries(value)) readEntry(entry, `${path}.${key}`, diagnostics);
}

function readCoordinates(value: unknown, path: string, diagnostics: Diagnostics, isBox: boolean): void {
  const fields = isBox ? BOX_FIELDS : POINT_FIELDS;
  if (!checkObject(value, fields, isBox ? BOX_REQUIRED : POINT_FIELDS, path, diagnostics)) return;
  for (const field of fields) {
    const coordinate = value[field];
    if (coordinate === undefined) continue;
    const size = field === "width" || field === "height";
    if (typeof coordinate !== "number" || !Number.isFinite(coordinate) || (size && coordinate < 0)) {
      diagnostics.push(invalid(`${path}.${field}`, `${field} is a finite number${size ? " >= 0" : ""}`));
    }
  }
}

const readBox: FieldReader = (value, path, diagnostics) => readCoordinates(value, path, diagnostics, true);
const readRoute: FieldReader = (value, path, diagnostics) => {
  if (!Array.isArray(value)) { diagnostics.push(invalid(path, "route is an array")); return; }
  value.forEach((point, index) => readCoordinates(point, `${path}[${index}]`, diagnostics, false));
};
const readProvenance: FieldReader = (value, path, diagnostics) => {
  if (value !== "author" && value !== "approximate") diagnostics.push(invalid(path, "provenance is author or approximate"));
};

export function readGeometry(value: unknown, path: string, diagnostics: Diagnostics, is020: boolean): void {
  if (!Array.isArray(value)) { diagnostics.push(invalid(path, "geometry is an array")); return; }
  value.forEach((entry, index) => {
    const base = `${path}[${index}]`;
    if (!checkObject(entry, is020 ? GEOMETRY_FIELDS_0_2_0 : GEOMETRY_FIELDS, GEOMETRY_FIELDS, base, diagnostics)) return;
    if (entry.view !== undefined) checkNonBlank(entry.view, `${base}.view`, diagnostics);
    if (entry.frame !== undefined) {
      if (!is020) checkNonBlank(entry.frame, `${base}.frame`, diagnostics);
      else if (entry.frame !== PIVOT_PLACEMENT_FRAME) diagnostics.push(invalid(`${base}.frame`, `frame must be ${PIVOT_PLACEMENT_FRAME}`));
    }
    if (entry.origin !== undefined && entry.origin !== "scene" && entry.origin !== "preserved") {
      diagnostics.push(invalid(`${base}.origin`, "origin is scene or preserved"));
    }
    if (entry.digest !== undefined) checkDigest(entry.digest, `${base}.digest`, diagnostics);
    readMap(entry.boxes, `${base}.boxes`, diagnostics, readBox);
    readMap(entry.routes, `${base}.routes`, diagnostics, readRoute);
    if (is020) {
      readMap(entry.labels, `${base}.labels`, diagnostics, readBox);
      readMap(entry.zoneBoxes, `${base}.zoneBoxes`, diagnostics, readBox);
      readMap(entry.provenance, `${base}.provenance`, diagnostics, readProvenance);
    }
  });
}

/** Interprets legacy placements while retaining the source frame and wire digest. */
export function interpretPlacements(result: PivotValidation): { status: "ok"; geometry: readonly PivotGeometry[] } | Refused {
  if (result.status === "refused") return result;
  const geometry = result.pivot.geometry ?? [];
  if (result.pivot.format === PIVOT_FORMAT_0_2_0) return { status: "ok", geometry };
  return { status: "ok", geometry: geometry.map((entry) => ({
    ...entry,
    origin: "scene",
    provenance: Object.fromEntries([...Object.keys(entry.boxes), ...Object.keys(entry.routes)].map((key) => [key, "approximate"])),
  })) };
}

const downgradeLoss = (path: string, message: string): CodecDiagnostic => ({ kind: "refused", code: "codec-pivot-downgrade-loss", path, message });

export function downgradePlacements(result: PivotValidation): PivotValidation {
  if (result.status === "refused") return result;
  const pivot = result.pivot; const diagnostics: Diagnostics = [];
  pivot.views.forEach((view, vi) => {
    view.nodes.forEach((node, ni) => {
      if (node.nestedBy !== undefined) diagnostics.push(downgradeLoss(`views[${vi}].nodes[${ni}].nestedBy`, `downgrade to ${PIVOT_FORMAT_0_1_0} would lose formal nesting by relation ${node.nestedBy}`));
      if (node.collapsed === true) diagnostics.push(downgradeLoss(`views[${vi}].nodes[${ni}].collapsed`, `downgrade to ${PIVOT_FORMAT_0_1_0} would lose the collapse flag on occurrence ${node.occurrence}`));
    });
    if ((view.zones ?? []).length > 0) diagnostics.push(downgradeLoss(`views[${vi}].zones`, `downgrade to ${PIVOT_FORMAT_0_1_0} would lose ${view.zones!.length} zone(s)`));
  });
  (pivot.geometry ?? []).forEach((entry, gi) => {
    for (const key of Object.keys(entry.labels ?? {}).sort(compareCodePoints)) diagnostics.push(downgradeLoss(`geometry[${gi}].labels.${key}`, `downgrade to ${PIVOT_FORMAT_0_1_0} would lose the label on ${key}`));
    for (const key of Object.keys(entry.zoneBoxes ?? {}).sort(compareCodePoints)) diagnostics.push(downgradeLoss(`geometry[${gi}].zoneBoxes.${key}`, `downgrade to ${PIVOT_FORMAT_0_1_0} would lose the zone box on ${key}`));
    for (const [key, flag] of Object.entries(entry.provenance ?? {}).sort(([a], [b]) => compareCodePoints(a, b))) if (flag === "author") diagnostics.push(downgradeLoss(`geometry[${gi}].provenance.${key}`, `downgrade to ${PIVOT_FORMAT_0_1_0} would lose author provenance on ${key}`));
  });
  if (diagnostics.length) return refuse(diagnostics);
  const views = pivot.views.map((view) => { if ((view.zones ?? []).length === 0 && view.zones !== undefined) { const { zones, ...rest } = view; return rest; } return view; });
  const geometry = pivot.geometry?.map(({ labels, zoneBoxes, provenance, ...entry }) => ({ ...entry, digest: geometryEntryDigest(entry) }));
  return { status: "ok", pivot: { ...pivot, format: PIVOT_FORMAT_0_1_0, views, ...(geometry === undefined ? {} : { geometry }) } };
}
