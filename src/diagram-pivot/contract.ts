// Closed pivot schemas and runtime validation by exact format.
import schemaJson from "./schema/pivot-0.1.0.json" with { type: "json" };
import schemaJson020 from "./schema/pivot-0.2.0.json" with { type: "json" };
import { tryCanonicalBytes } from "../ontology-guardian/canonical.js";
import type { CodecDiagnostic } from "./port.js";
import { deepFreeze, invalid, isRecord, missing, refuse } from "./check-internal.js";
import {
  DIGESTS_FIELDS, ELEMENT_FIELDS, ELEMENT_REQUIRED, PART_FIELDS,
  PIVOT_FIELDS, PIVOT_FIELDS_0_2_0, PIVOT_FORMAT_0_1_0, PIVOT_FORMAT_0_2_0, PIVOT_REQUIRED, PROFILE_FIELDS,
  RELATION_FIELDS, RELATION_REQUIRED, REL_END_FIELDS, REL_END_REQUIRED, SOURCE_FIELDS, SOURCE_REF_FIELDS,
  type PivotDocument, type PivotValidation,
} from "./contract-fields.js";
import { checkDigest, checkNonBlank, checkObject, checkOptNonBlank, readViews } from "./contract-views.js";
import { checkNesting } from "./nesting-check.js";
import { validatePlacementGeometry } from "./contract-geometry.js";
import { downgradePlacements, interpretPlacements, readGeometry } from "./placement-fields.js";
import { metadataDowngradeLoss, readMetadata } from "./metadata-fields.js";

export * from "./contract-fields.js";
export { checkNesting, resolveNestingRelation, type NestingCheck, type NestingResolution } from "./nesting-check.js";
export const PIVOT_SCHEMA = deepFreeze(schemaJson);
export const PIVOT_SCHEMA_0_2_0 = deepFreeze(schemaJson020);

function readSource(value: unknown, path: string, diagnostics: CodecDiagnostic[]): void {
  if (!checkObject(value, SOURCE_FIELDS, SOURCE_FIELDS, path, diagnostics)) return;
  for (const f of ["entry", "fingerprint", "documentId", "revision"] as const) {
    if (value[f] !== undefined) checkNonBlank(value[f], `${path}.${f}`, diagnostics);
  }
  if (value.references === undefined) return;
  if (!Array.isArray(value.references)) { diagnostics.push(invalid(`${path}.references`, "references is an array")); return; }
  value.references.forEach((ref, i) => {
    const rp = `${path}.references[${i}]`;
    if (!checkObject(ref, SOURCE_REF_FIELDS, SOURCE_REF_FIELDS, rp, diagnostics)) return;
    if (ref.entry !== undefined) checkNonBlank(ref.entry, `${rp}.entry`, diagnostics);
    if (ref.fingerprint !== undefined) checkNonBlank(ref.fingerprint, `${rp}.fingerprint`, diagnostics);
  });
}

function readProfiles(value: unknown, path: string, diagnostics: CodecDiagnostic[]): void {
  if (!Array.isArray(value)) { diagnostics.push(invalid(path, "profiles is an array")); return; }
  value.forEach((p, i) => {
    const pp = `${path}[${i}]`;
    if (!checkObject(p, PROFILE_FIELDS, PROFILE_FIELDS, pp, diagnostics)) return;
    if (p.id !== undefined) checkNonBlank(p.id, `${pp}.id`, diagnostics);
    if (p.pin !== undefined) checkNonBlank(p.pin, `${pp}.pin`, diagnostics);
  });
}

function readElements(value: unknown, path: string, diagnostics: CodecDiagnostic[]): void {
  if (!Array.isArray(value)) { diagnostics.push(invalid(path, "elements is an array")); return; }
  value.forEach((el, i) => {
    const ep = `${path}[${i}]`;
    if (!checkObject(el, ELEMENT_FIELDS, ELEMENT_REQUIRED, ep, diagnostics)) return;
    for (const f of ["entity", "profile", "type"] as const) {
      if (el[f] !== undefined) checkNonBlank(el[f], `${ep}.${f}`, diagnostics);
    }
    checkOptNonBlank(el, "owner", ep, diagnostics);
    if (el.name !== undefined && typeof el.name !== "string") diagnostics.push(invalid(`${ep}.name`, "name is a string"));
    if (el.attributes !== undefined && !isRecord(el.attributes)) {
      diagnostics.push(invalid(`${ep}.attributes`, "attributes is an object"));
    }
    if (el.parts === undefined) return;
    if (!Array.isArray(el.parts)) { diagnostics.push(invalid(`${ep}.parts`, "parts is an array")); return; }
    el.parts.forEach((pt, pi) => {
      const pp = `${ep}.parts[${pi}]`;
      if (!checkObject(pt, PART_FIELDS, PART_FIELDS, pp, diagnostics)) return;
      if (pt.id !== undefined) checkNonBlank(pt.id, `${pp}.id`, diagnostics);
      if (pt.name !== undefined && typeof pt.name !== "string") diagnostics.push(invalid(`${pp}.name`, "name is a string"));
      if (pt.attributes !== undefined && !isRecord(pt.attributes)) {
        diagnostics.push(invalid(`${pp}.attributes`, "attributes is an object"));
      }
    });
  });
}

function readRelations(value: unknown, path: string, diagnostics: CodecDiagnostic[]): void {
  if (!Array.isArray(value)) { diagnostics.push(invalid(path, "relations is an array")); return; }
  value.forEach((rel, i) => {
    const rp = `${path}[${i}]`;
    if (!checkObject(rel, RELATION_FIELDS, RELATION_REQUIRED, rp, diagnostics)) return;
    for (const f of ["relation", "profile", "type"] as const) {
      if (rel[f] !== undefined) checkNonBlank(rel[f], `${rp}.${f}`, diagnostics);
    }
    checkOptNonBlank(rel, "owner", rp, diagnostics);
    if (rel.name !== undefined && typeof rel.name !== "string") diagnostics.push(invalid(`${rp}.name`, "name is a string"));
    if (rel.attributes !== undefined && !isRecord(rel.attributes)) {
      diagnostics.push(invalid(`${rp}.attributes`, "attributes is an object"));
    }
    if (rel.ends === undefined) return;
    if (!Array.isArray(rel.ends) || rel.ends.length !== 2) {
      diagnostics.push(invalid(`${rp}.ends`, "ends has length 2"));
      return;
    }
    rel.ends.forEach((end, ei) => {
      const ep = `${rp}.ends[${ei}]`;
      if (!checkObject(end, REL_END_FIELDS, REL_END_REQUIRED, ep, diagnostics)) return;
      if (end.role !== undefined) checkNonBlank(end.role, `${ep}.role`, diagnostics);
      if (end.entity !== undefined) checkNonBlank(end.entity, `${ep}.entity`, diagnostics);
      for (const opt of ["part", "multiplicity", "roleName"] as const) checkOptNonBlank(end, opt, ep, diagnostics);
    });
  });
}

function readDigests(value: unknown, path: string, diagnostics: CodecDiagnostic[]): void {
  if (!checkObject(value, DIGESTS_FIELDS, DIGESTS_FIELDS, path, diagnostics)) return;
  if (value.document !== undefined) checkDigest(value.document, `${path}.document`, diagnostics);
  if (value.projection === undefined) return;
  if (!isRecord(value.projection)) { diagnostics.push(invalid(`${path}.projection`, "projection is an object")); return; }
  for (const [view, digest] of Object.entries(value.projection)) {
    checkDigest(digest, `${path}.projection.${view}`, diagnostics);
  }
}

function validatePivot(value: unknown): PivotValidation {
  // Check the whole JSON domain before reading fields, including attribute trees and map keys.
  if (tryCanonicalBytes(value) === null) return refuse([invalid("", "pivot must be RFC 8785 JSON")]);
  const diagnostics: CodecDiagnostic[] = [];
  if (!isRecord(value)) return refuse([invalid("", "pivot is an object")]);
  const is020 = value.format === PIVOT_FORMAT_0_2_0;
  if (is020) {
    for (const k of Object.keys(value)) if (!(PIVOT_FIELDS_0_2_0 as readonly string[]).includes(k)) diagnostics.push({ kind: "refused", code: "codec-metadata-unknown-field", message: `unknown field: ${k}`, path: k });
    for (const f of PIVOT_REQUIRED) if (value[f] === undefined) diagnostics.push(missing(f, `${f} is required`));
  } else checkObject(value, PIVOT_FIELDS, PIVOT_REQUIRED, "", diagnostics);
  if (value.format !== undefined && value.format !== PIVOT_FORMAT_0_1_0 && !is020) {
    diagnostics.push(invalid("format", `format must be ${PIVOT_FORMAT_0_1_0} or ${PIVOT_FORMAT_0_2_0}`));
  }
  if (value.source !== undefined) readSource(value.source, "source", diagnostics);
  if (value.profiles !== undefined) readProfiles(value.profiles, "profiles", diagnostics);
  if (value.elements !== undefined) readElements(value.elements, "elements", diagnostics);
  if (value.relations !== undefined) readRelations(value.relations, "relations", diagnostics);
  if (value.views !== undefined) readViews(value.views, "views", diagnostics, is020);
  if (value.digests !== undefined) readDigests(value.digests, "digests", diagnostics);
  if (value.geometry !== undefined) readGeometry(value.geometry, "geometry", diagnostics, is020);
  if (is020 && value.metadata !== undefined) readMetadata(value.metadata, "metadata", diagnostics, value);
  if (diagnostics.length === 0 && is020) { const nesting = checkNesting(value as unknown as PivotDocument); if (nesting.status === "refused") diagnostics.push(...nesting.diagnostics); }
  return diagnostics.length === 0 ? { status: "ok", pivot: value as unknown as PivotDocument } : refuse(diagnostics);
}

/** Validates the original pivot against the schema selected by its exact format. */
export function validatePivotDocument(value: unknown): PivotValidation {
  try { return validatePivot(value); }
  catch { return refuse([invalid("", "pivot could not be read")]); }
}

/** Checks shape, entry digests and 0.2.0 placement semantics. */
export const validatePivotPlacements = (value: unknown) => validatePlacementGeometry(value, validatePivotDocument);
/** Reads validated placements, deriving approximate flags for 0.1.0. */
export function readPivotPlacements(value: unknown): ReturnType<typeof interpretPlacements> {
  try { return interpretPlacements(validatePivotDocument(value)); }
  catch { return refuse([invalid("geometry", "placements could not be read")]); }
}

/** Downgrades a validated pivot, refusing loss of nesting, placement or metadata data. */
export function downgradePivotDocument(value: unknown): PivotValidation {
  const checked = validatePivotDocument(value);
  if (checked.status === "refused") return checked;
  const down = downgradePlacements(checked);
  const loss = metadataDowngradeLoss(checked.pivot);
  if (loss.length === 0) return down;
  return refuse([...(down.status === "refused" ? down.diagnostics : []), ...loss]);
}
